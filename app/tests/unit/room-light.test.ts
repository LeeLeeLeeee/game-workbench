import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import rules from '../../src/shared/maker/roomLightRules.json'
import { roomImage } from '../../src/shared/maker/roomGround'
import { finishedPropSettings, isPropFix, isPropSettings, propFixProblem, propLight, propLightRangeLabel, propLightSummary } from '../../src/shared/maker/prop'
import { ROOM_LIGHT_API, lightRoomImage, roomLights, roomLitPreview, roomOutsideFloor } from '../../src/shared/maker/roomLight'

const addon = readFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), 'utf8')
const constant = (name: string) => Number(addon.match(new RegExp(`^const ${name} := ([0-9.]+)$`, 'm'))?.[1])

it('keeps the copied Godot addon on the shared room light constants', () => {
  expect(constant('OUTSIDE_FLOOR')).toBe(rules.outsideFloor)
  expect(constant('LIGHT_ENERGY')).toBe(rules.lightEnergy)
  expect(constant('LIGHT_FLATTEN')).toBe(rules.lightFlatten)
  expect(constant('LIGHT_API')).toBe(ROOM_LIGHT_API)
})

it('dims a room and lights a flat ellipse around a light prop', () => {
  const floor = roomImage(64, 8)
  for (let i = 0; i < floor.data.length; i += 4) floor.data.set([200, 100, 40, 255], i)
  expect(lightRoomImage(floor, 0, 0, [], 100)).toBe(floor)
  const dim = lightRoomImage(floor, 0, 0, [], 50)
  expect([...dim.data.subarray(0, 4)]).toEqual([100, 50, 20, 255])
  const sprite = { kind: 'prop', x: 0, y: 0, width: 4, prop: { image: roomImage(4, 4), light: propLight({ color: 'white', range: 'small' }, [2, 2]) } }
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

it('accepts a light only on props that give off light, inside the picture', () => {
  const settings = { footprint: [1, 1] as [number, number], tileSize: 16, heightAllowance: 2, shadow: false, view: 'quarter' as const }
  const lit = { ...settings, light: { color: 'warm' as const, range: 'large' as const } }
  expect(isPropSettings(lit)).toBe(true)
  expect(isPropSettings({ ...settings, light: { color: 'blue', range: 'large' } })).toBe(false)
  expect(isPropFix({ light: [8, 4] })).toBe(true)
  expect(propFixProblem(settings, { light: [8, 4] })).toMatch('빛을 내는 프롭만')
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
`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/make'), input: JSON.stringify({ ground: [...ground.data], lamp: [...lamp.data] }), encoding: 'utf8' })
  expect(app.geometry).toEqual({ size: [56, 32], origin: [0, 4] })
  const expected = JSON.parse(python) as number[]
  const gaps = [...app.image.data].map((value, i) => Math.abs(value - expected[i]))
  expect(Math.max(...gaps), `${gaps.filter((gap) => gap > 0).length} channels differ`).toBe(0)
  // The corner outside the diamond is the darker floor, not transparent.
  expect(app.image.data[3]).toBe(255)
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

it('checks a finishing fix against the light the last finishing run made, not only the request', () => {
  const settings = { footprint: [1, 1] as [number, number], tileSize: 16, heightAllowance: 2, shadow: false, view: 'quarter' as const }
  const lit = finishedPropSettings(settings, { anchor: [8, 48], light: { color: '#ffffff', radius: 64, at: [8, 4] } })
  expect(lit.light).toEqual({ color: 'white', range: 'small' })
  expect(propFixProblem(lit, { light: [8, 6] })).toBeNull()
  // Turned off on the finishing screen: the saved prop.json has no light even though the request had one.
  expect(finishedPropSettings({ ...settings, light: { color: 'warm', range: 'large' } }, { anchor: [8, 48] }).light).toBeUndefined()
  expect(finishedPropSettings(settings, null)).toBe(settings)
})
