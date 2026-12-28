import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import rules from '../../src/shared/maker/roomLightRules.json'
import type { MapPicture } from '../../src/shared/maker/map'
import { roomImage } from '../../src/shared/maker/roomGround'
import { isPropFix, isPropSettings, propFixProblem, propLightRangeLabel, propLightSummary } from '../../src/shared/maker/prop'
import { ROOM_LIGHT_API, lightRoomImage, mixRoomLight, roomLights, roomEdgeColor, roomLitPreview, roomOutsideFloor } from '../../src/shared/maker/roomLight'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const addon = readFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), 'utf8')
const constant = (name: string) => Number(addon.match(new RegExp(`^const ${name} := ([0-9.]+)$`, 'm'))?.[1])

it('keeps the copied Godot addon on the shared room light constants', () => {
  expect(constant('OUTSIDE_FLOOR')).toBe(rules.outsideFloor)
  expect(constant('LIGHT_ENERGY')).toBe(rules.lightEnergy)
  expect(constant('LIGHT_FLATTEN')).toBe(rules.lightFlatten)
  expect(constant('LIGHT_API')).toBe(ROOM_LIGHT_API)
})

// W60f: side rooms light their props too, as a circle (map.gd scales the PointLight2D by 1, not LIGHT_FLATTEN).
it('lights a side room with circles and a quarter room with flat ellipses', () => {
  const sprite = { kind: 'prop', x: 0, y: 0, width: 4, prop: { image: roomImage(4, 4), light: { color: '#ffffff', radius: 64, at: [2, 2] as [number, number] } } }
  const [side] = roomLights([sprite], 'side')
  const [quarter] = roomLights([sprite])
  expect(side.flatten).toBe(1)
  expect(quarter.flatten).toBe(rules.lightFlatten)
  const floor = roomImage(64, 64)
  for (let i = 0; i < floor.data.length; i += 4) floor.data.set([100, 100, 100, 255], i)
  const at = (image: typeof floor, x: number, y: number) => image.data[(y * 64 + x) * 4]
  const circle = lightRoomImage(floor, 0, 0, [{ ...side, x: 32, y: 32 }], 50)
  const ellipse = lightRoomImage(floor, 0, 0, [{ ...quarter, x: 32, y: 32 }], 50)
  // 24 px below the light: as bright as 24 px beside it in a side room, darker in a quarter room.
  expect(at(circle, 32, 56)).toBe(at(circle, 56, 32))
  expect(at(ellipse, 32, 56)).toBeLessThan(at(ellipse, 56, 32))
  expect(roomLitPreview(floor, floor, { view: 'side', size: [4, 4], tileSize: 16, brightness: 50 }, []).image.data[0]).toBe(50)
  expect(roomLitPreview(floor, floor, { view: 'top-down', size: [4, 4], tileSize: 16, brightness: 50 }, []).image.data[0]).toBe(100)
})

it('dims a room and lights a flat ellipse around a light prop', () => {
  const floor = roomImage(64, 8)
  for (let i = 0; i < floor.data.length; i += 4) floor.data.set([200, 100, 40, 255], i)
  expect(lightRoomImage(floor, 0, 0, [], 100)).toBe(floor)
  const dim = lightRoomImage(floor, 0, 0, [], 50)
  expect([...dim.data.subarray(0, 4)]).toEqual([100, 50, 20, 255])
  const sprite = { kind: 'prop', x: 0, y: 0, width: 4, prop: { image: roomImage(4, 4), light: { color: '#ffffff', radius: 64, at: [2, 2] as [number, number] } } }
  // Door frames on show give their light too (W6-B review P2-8); walls and actors never do.
  expect(roomLights([{ ...sprite, kind: 'exit' }])).toHaveLength(1)
  expect(roomLights([{ ...sprite, kind: 'wall' }])).toEqual([])
  const [light] = roomLights([sprite])
  expect(light).toMatchObject({ x: 2, y: 2, radius: 64 })
  const lit = lightRoomImage(floor, 0, 0, [light], 50)
  // At the light the floor gets 0.5 + 1.1 × 251/255 ≈ 1.583 times its color: 200 clamps to 255, 100 → 158, 40 → 63.
  expect([...lit.data.subarray((2 * 64 + 2) * 4, (2 * 64 + 2) * 4 + 4)]).toEqual([255, 158, 63, 255])
  // 62 px away it is still dimmer than near the light but brighter than the dim room.
  const far = lit.data[(2 * 64 + 63) * 4]
  expect(far).toBeGreaterThan(100)
  expect(far).toBeLessThan(255)
})

it('blends the cached lit and unlit pixels without changing alpha', () => {
  const base = roomImage(1, 1)
  base.data.set([200, 100, 40, 128])
  const lit = lightRoomImage(base, 0, 0, [], 50)
  expect(mixRoomLight(base, lit, 0)).toBe(base)
  expect(mixRoomLight(base, lit, 1)).toBe(lit)
  expect([...mixRoomLight(base, lit, 0.5).data]).toEqual([150, 75, 30, 128])
})

it('accepts a light only on props that give off light, inside the picture', () => {
  const settings = { footprint: [1, 1] as [number, number], tileSize: 16, heightAllowance: 2, shadow: false, view: 'quarter' as const }
  const lit = { ...settings, light: { color: 'warm' as const, range: 'large' as const } }
  expect(isPropSettings(lit)).toBe(true)
  expect(isPropSettings({ ...settings, light: { color: 'blue', range: 'large' } })).toBe(false)
  expect(isPropFix({ light: [8, 4] })).toBe(true)
  expect(propFixProblem(settings, { light: [8, 4] })).toMatch('빛을 내는 소품만')
  expect(propFixProblem(lit, { light: [8, 4] })).toBeNull()
  expect(propFixProblem(lit, { light: [99, 4] })).toMatch('그림 안')
})

it('fills only the empty corners of a quarter room with its darker floor', () => {
  const ground = roomImage(4, 2)
  ground.data.set([200, 100, 50, 255], 0)
  const map = { view: 'quarter', size: [1, 1], tileSize: 4 }
  const stage = roomOutsideFloor(ground, map)
  expect([...stage.data.subarray(0, 4)]).toEqual([200, 100, 50, 255])
  // The copy one room to the lower right starts at (2, 1).
  expect([...stage.data.subarray((1 * 4 + 2) * 4, (1 * 4 + 2) * 4 + 4)]).toEqual([84, 42, 21, 255])
  expect(roomOutsideFloor(ground, { ...map, view: 'side' })).toBe(ground)
})

it('samples plain floor cells by hash and fades each outside pixel', () => {
  const ground = roomImage(32, 16)
  const pixel = (x: number, y: number) => (y * ground.width + x) * 4
  ground.data.set([200, 100, 50, 255], pixel(18, 10))
  ground.data.set([100, 200, 40, 128], pixel(17, 6))
  const map = {
    view: 'quarter', size: [4, 4], tileSize: 8,
    terrain: Array.from({ length: 4 }, () => Array(4).fill('stone')),
    terrains: [{ id: 'stone', name: 'Stone', color: '#333333', pass: 'walk' as const }]
  }
  const sample = (x: number, y: number, options = map, modern = true) =>
    [...roomOutsideFloor(roomImage(1, 1), options, ground, x, y, 1, 1, modern).data]
  // (-1, 0) picks (2, 2), samples (18, 10), and has D = 1.
  expect(sample(14, 0)).toEqual([114, 57, 29, 255])
  // The new floor does not sample into the room's cells.
  expect(sample(17, 2)).toEqual([0, 0, 0, 0])
  expect(sample(14, 0, map, false)).toEqual([0, 0, 0, 0])
  expect(sample(14, 0, { ...map, terrain: [] })).toEqual(sample(14, 0, map, false))
  const odd = { ...map, tileSize: 10 }
  expect(sample(14, 0, odd)).toEqual(sample(14, 0, odd, false))
})

it('keeps the old copy under a translucent room rim pixel', () => {
  const ground = roomImage(32, 16)
  ground.data.set([170, 132, 67, 128], (2 * 32 + 17) * 4)
  // The old copy from the upper right carries this spill pixel into (17, 2).
  ground.data.set([63, 91, 154, 100], (10 * 32 + 1) * 4)
  const map = {
    view: 'quarter', size: [4, 4], tileSize: 8,
    terrain: Array.from({ length: 4 }, () => Array(4).fill('stone')),
    terrains: [{ id: 'stone', name: 'Stone', color: '#333333', pass: 'walk' as const }]
  }
  const old = roomOutsideFloor(ground, map, ground, 17, 2, 1, 1)
  expect(old.data[3]).toBeGreaterThan(128)
  expect(roomOutsideFloor(ground, map, ground, 17, 2, 1, 1, true).data).toEqual(old.data)
  expect([...roomOutsideFloor(ground, map, ground, 17, 2, 1, 1, true, 1, 0).data]).toEqual([170, 132, 67, 128])
})

it('saves the same lit room picture with its outside floor from the app and from map.py', () => {
  // A 4×3 room of 16px cells: a striped diamond floor, a 2× lamp that gives light, at 50% brightness.
  const ground = roomImage(56, 28)
  for (let y = 0; y < 28; y++) for (let x = 0; x < 56; x++) {
    const inside = 2 * y >= 24 - x && 2 * y >= x - 24 && 2 * y <= x + 32 && 2 * y <= 88 - x
    if (inside) ground.data.set([60 + (x % 5) * 30, 90 + (y % 3) * 40, 200 - (x + y) % 7 * 20, 255], (y * 56 + x) * 4)
  }
  const lamp = roomImage(8, 12)
  for (let i = 0; i < lamp.data.length; i += 4) lamp.data.set([180, 100, 60, 255], i)
  const light = { color: '#ffc773', radius: 24, at: [4, 2] as [number, number] }
  const map = { view: 'quarter', size: [4, 3] as [number, number], tileSize: 16, brightness: 50 }
  const sprite = { kind: 'prop', x: 30, y: -4, width: 16, height: 24, prop: { image: lamp, light } }
  const app = roomLitPreview(ground, ground, map, [sprite])
  const python = execFileSync('python3', ['-B', '-c', `
import json, sys
from PIL import Image
from map_geometry import outside_floor, light_image, LIGHT_RULES
data = json.load(sys.stdin)
ground = Image.frombytes("RGBA", (56, 28), bytes(data["ground"]))
lamp = Image.frombytes("RGBA", (8, 12), bytes(data["lamp"])).resize((16, 24), Image.NEAREST)
s = {"view": "quarter", "size": [4, 3], "tileSize": 16}
left, top, width, height = 0, -4, 56, 32
rgb = [int("ffc773"[k:k + 2], 16) / 255 * LIGHT_RULES["lightEnergy"] for k in (0, 2, 4)]
lights = [((30 + 4 * 2, -4 + 2 * 2), rgb, 24)]
image = light_image(outside_floor(ground, ground, s, left, top, width, height), left, top, lights, 50)
image.alpha_composite(light_image(lamp, 30, -4, lights, 50), (30 - left, -4 - top))
print(json.dumps(list(image.tobytes())))
`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify({ ground: [...ground.data], lamp: [...lamp.data] }), encoding: 'utf8' })
  expect(app.geometry).toEqual({ size: [56, 32], origin: [0, 4] })
  const expected = JSON.parse(python) as number[]
  const gaps = [...app.image.data].map((value, i) => Math.abs(value - expected[i]))
  expect(Math.max(...gaps), `${gaps.filter((gap) => gap > 0).length} channels differ`).toBe(0)
  // The corner outside the diamond is the darker floor, not transparent.
  expect(app.image.data[3]).toBe(255)
})

it('W159: lights a picture by its own value the same in the app and Python previews', () => {
  const solid = (width: number, height: number, color: number[]) => {
    const image = roomImage(width, height)
    for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i)
    return image
  }
  const ground = solid(56, 28, [0, 0, 0, 0])
  const lamp = solid(8, 12, [180, 100, 60, 255]), wall = solid(20, 10, [100, 120, 140, 255])
  const light = { color: '#ffc773', radius: 24, at: [4, 2] as [number, number] }
  const pictures: MapPicture[] = [true, false, undefined].map((lit, index) => ({ id: `wall-${index}`, file: `pictures/wall-${index}.png`,
    at: [index * 18, 4], layer: 'front', order: 0, ...(lit !== undefined && { lit }) }))
  const map = { view: 'quarter', size: [4, 3], tileSize: 16, brightness: 50, pictures }
  const app = roomLitPreview(ground, ground, map, [{ kind: 'prop', x: 24, y: 6, width: 8, height: 12, prop: { image: lamp, light } }],
    Object.fromEntries(pictures.map(({ id }) => [id, { image: wall, hash: '' }])))
  const python = execFileSync('python3', ['-B', '-c', `
import json, sys
from PIL import Image
import map_geometry as g
data = json.load(sys.stdin)
def image(info):
    return Image.frombytes("RGBA", (info["width"], info["height"]), bytes(info["data"]))
g.prop_position = lambda s, p, prop: (24, 6)
prop = {"image": image(data["lamp"]), "anchor": [4, 12], "footprint": [1, 1], "light": data["light"]}
preview, bounds = g.render_preview(data["map"], image(data["ground"]), [{"name": "lamp", "x": 1, "y": 1}], {"lamp": prop},
                                   brightness=50, pictures=[(p, image(data["wall"])) for p in data["map"]["pictures"]])
print(json.dumps(list(preview.tobytes())))
`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), encoding: 'utf8',
    input: JSON.stringify({ map, light, ...Object.fromEntries(Object.entries({ ground, lamp, wall }).map(([name, image]) => [name, { ...image, data: [...image.data] }])) }) })
  expect(JSON.parse(python)).toEqual([...app.image.data])
  const pixel = (x: number, y: number) => [...app.image.data.subarray((y * 56 + x) * 4, (y * 56 + x + 1) * 4)]
  expect(pixel(17, 8)[0]).toBeGreaterThan(60)
  expect(pixel(30, 8)).toEqual([100, 120, 140, 255])
  expect(pixel(50, 8)).toEqual([50, 60, 70, 255])
})

it('composites clipped room pictures at camera zero in the same order in the app and Python previews', () => {
  const solid = (width: number, height: number, color: number[]) => {
    const image = roomImage(width, height)
    for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i)
    return image
  }
  const ground = roomImage(12, 6)
  ground.data.set([0, 200, 0, 255], 0)
  const sprite = solid(3, 3, [20, 40, 220, 255])
  const back = solid(8, 4, [160, 0, 0, 255])
  const front = solid(5, 3, [200, 100, 20, 255])
  const lower = solid(1, 1, [0, 100, 200, 255])
  const pictures: MapPicture[] = [
    { id: 'front', file: 'pictures/front.png', at: [4, -1], layer: 'front', order: 2, display: 'smooth', resolution: 2.5 },
    { id: 'back', file: 'pictures/back.png', at: [-2, -1], layer: 'back', order: 0, parallax: 0.5 },
    { id: 'lower', file: 'pictures/lower.png', at: [4, -1], layer: 'front', order: 1 }
  ]
  const sources = { back: { image: back, hash: '' }, front: { image: front, hash: '' }, lower: { image: lower, hash: '' } }
  const map = { view: 'quarter', size: [3, 3], tileSize: 4, brightness: 50, pictures }
  const app = roomLitPreview(ground, ground, map, [
    { kind: 'actor', x: 4, y: -1, width: 3, height: 3, prop: { image: sprite } },
    { kind: 'prop', x: 4, y: 0, width: 3, height: 3, prop: { image: sprite } }
  ], sources)
  const python = execFileSync('python3', ['-B', '-c', `
import json, sys
from PIL import Image
from map_geometry import render_preview
data = json.load(sys.stdin)
def image(name):
    info = data[name]
    return Image.frombytes("RGBA", (info["width"], info["height"]), bytes(info["data"]))
s = data["map"]
sprites = [((0, 0, 0), 4, -1, image("sprite")), ((0, 0, 1), 4, 0, image("sprite"))]
preview, bounds = render_preview(s, image("ground"), [], {}, actors=sprites, brightness=s["brightness"],
                                 pictures=[(p, image(p["id"])) for p in s["pictures"]])
print(json.dumps([bounds, list(preview.tobytes())]))
`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), encoding: 'utf8',
    input: JSON.stringify({ map, ...Object.fromEntries(Object.entries({ ground, sprite, back, front, lower })
      .map(([name, image]) => [name, { ...image, data: [...image.data] }])) }) })
  const [geometry, data] = JSON.parse(python) as [typeof app.geometry, number[]]
  expect(app.geometry).toEqual({ size: [12, 7], origin: [0, 1] })
  expect([geometry, data]).toEqual([app.geometry, [...app.image.data]])
  const pixel = (x: number, y: number) => [...app.image.data.subarray(((y + 1) * 12 + x) * 4, ((y + 1) * 12 + x + 1) * 4)]
  expect(pixel(0, 0)).toEqual([0, 100, 0, 255])
  expect(pixel(1, 0)).toEqual([80, 0, 0, 255])
  expect(pixel(4, -1)).toEqual([100, 50, 10, 255])
  expect(pixel(4, 0)).toEqual([28, 26, 90, 255])
  expect(pixel(6, -1)).toEqual([10, 20, 110, 255])
})

it('W159: repeats and crops room pictures alike in the app and Python previews', () => {
  const ground = roomImage(24, 12)
  const source = roomImage(7, 5)
  for (let i = 0; i < source.data.length; i++) source.data[i] = i * 37 % 256
  const repeat = 'x' as const
  const pictures: MapPicture[] = [
    { id: 'plain', file: 'pictures/plain.png', at: [-3, 0], layer: 'back', order: 0, repeat, lit: false },
    { id: 'cut', file: 'pictures/cut.png', at: [5, 3], layer: 'front', order: 1, repeat, crop: [1, 1, 5, 3], lit: true },
    { id: 'fine', file: 'pictures/fine.png', at: [2, 6], layer: 'front', order: 2, repeat, crop: [2, 0, 5, 5], display: 'smooth', resolution: 1.7 },
    { id: 'once', file: 'pictures/once.png', at: [14, 7], layer: 'front', order: 3, crop: [0, 2, 4, 3] }
  ]
  const map = { view: 'quarter', size: [3, 3], tileSize: 8, brightness: 60, pictures }
  const app = roomLitPreview(ground, ground, map, [], Object.fromEntries(pictures.map(({ id }) => [id, { image: source, hash: '' }])))
  const python = execFileSync('python3', ['-B', '-c', `
import json, sys
from PIL import Image
from map_geometry import render_preview
data = json.load(sys.stdin)
def image(info):
    return Image.frombytes("RGBA", (info["width"], info["height"]), bytes(info["data"]))
s = data["map"]
preview, bounds = render_preview(s, image(data["ground"]), [], {}, brightness=s["brightness"], pictures=[(p, image(data["source"])) for p in s["pictures"]])
print(json.dumps(list(preview.tobytes())))
`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), encoding: 'utf8',
    input: JSON.stringify({ map, ground: { ...ground, data: [...ground.data] }, source: { ...source, data: [...source.data] } }) })
  const worst = Math.max(...(JSON.parse(python) as number[]).map((value, i) => Math.abs(value - app.image.data[i])))
  expect(worst).toBeLessThanOrEqual(1)
})

it('names a light with its range in cells of the game', () => {
  expect(propLightRangeLabel('medium', 32)).toBe('보통 · 약 3칸')
  expect(propLightSummary({ color: '#ffc773', radius: 96, at: [1, 1] }, 32)).toBe('빛 · 따뜻한 색 · 보통 · 약 3칸')
  expect(propLightSummary({ color: '#123456', radius: 50, at: [1, 1] }, 32)).toBe('빛 · #123456 · 50px')
})

it.each([10, 55, 70, 100])('keeps all channel values byte-for-byte with no lights at %i percent', (brightness) => {
  const image = roomImage(256, 1)
  for (let value = 0; value < 256; value++) image.data.set([value, 255 - value, value, 255], value * 4)
  const expected = image.data.map((value, i) => i % 4 === 3 ? value : Math.round(255 * (value / 255 * (brightness / 100))))
  expect(lightRoomImage(image, 0, 0, [], brightness).data).toEqual(expected)
})

it('samples the visible edge and keeps a rebuilt quarter design aligned with its floor', () => {
  const floor = roomImage(32, 16), image = roomImage(36, 18)
  expect(roomEdgeColor(image)).toBeUndefined()
  for (let x = 0; x < 36; x++) image.data.set([38, 55, 115, 255], (36 * 9 + x) * 4)
  image.data.set([255, 255, 255, 255], (36 * 9 + 2) * 4)
  expect(roomEdgeColor(image)).toBe('#263773')
  const id = 'design-background--2'
  const pictures: MapPicture[] = [{ id, file: 'pictures/' + id + '.png', at: [-2, -1], layer: 'back', order: 0, lit: true }]
  const map = { view: 'quarter', size: [2, 2], tileSize: 16, pictures }
  const sources = { [id]: { image, hash: '' } }
  expect(roomLitPreview(floor, floor, map, [], sources).image.data[3]).toBe(0)
  const preview = roomLitPreview(floor, floor, { ...map, backdrop: '#263773' }, [], sources)
  expect(preview.geometry).toEqual({ size: [36, 18], origin: [2, 1] })
  expect([...preview.image.data.slice(0, 4)]).toEqual([38, 55, 115, 255])
  expect(preview.image.data[(36 * 9 + 2) * 4]).toBe(255)
})
