import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { renderGroundMotion } from '../../src/shared/maker/groundMotion'
import { unprojectHeight } from '../../src/shared/maker/heightGeometry'
import { DESIGN_BACKGROUND_ID, mapCanvas, mapCellAt, mapCellPosition, mapTileHeight, type MapSettings, type MapV2, type MapV3 } from '../../src/shared/maker/map'
import { compositeRoomImage, hasDesignBackground, quarterFloor, renderRoomGround, roomImage, type RoomImage, type RoomTileFrame, type RoomTiles } from '../../src/shared/maker/roomGround'
import { chooseTilesetVariant, diamondPixel, tileEntries, tilesetMasks, type TilesetLayout, type TilesetSettings } from '../../src/shared/maker/tileset'

import { hashRoomMaterial } from '../../src/main/maker/roomMaterialRevisions'
import { roomResources } from '../../src/main/maker/roomResources'
import { stepEdge } from '../fixtures/step-edge'
import { copyRoomExample, roomTiles } from '../fixtures/rooms'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const ids = ['🌋', 'stone', '\uE000']

it('composites a side-view rock edge like the legacy room over its backdrop', () => {
  const settings: MapSettings = { size: [2, 2], tileSize: 4, view: 'side', tilesets: [], props: [], description: '' }
  const rock = [95, 82, 66, 255], edge = [66, 44, 26, 255], air = [5, 9, 20, 255], backdrop = [55, 85, 105, 255]
  const imageWithRows = (width: number, rows: number[][]): RoomImage => ({
    width, height: rows.length, data: Uint8Array.from(rows.flatMap((pixel) => Array.from({ length: width }, () => pixel).flat()))
  })
  const lowerImage = imageWithRows(4, [air, air, air, air])
  const { image } = renderRoomGround(settings, {
    terrain: [['rock', 'rock'], ['air', 'air']],
    terrains: [{ id: 'rock', name: 'rock', color: '#5f5242' }, { id: 'air', name: 'air', color: '#050914', draw: false }]
  }, [{
    layout: 16, upper: 'rock', lower: 'air', lowerImage,
    tiles: { 0: lowerImage, 3: imageWithRows(4, [rock, rock, edge, air]), 15: imageWithRows(4, [rock, rock, rock, rock]) }
  }])
  const composite = imageWithRows(8, Array<number[]>(8).fill(backdrop))
  compositeRoomImage(composite, image, 0, 0)
  // The corner tile is centered on the boundary, so its edge extends into the air row.
  expect(composite).toEqual(imageWithRows(8, [rock, rock, rock, rock, edge, backdrop, backdrop, backdrop]))
})

it.each([16, 47] as const)('identifies the painted tile under each pixel in a %s-tile brush', (layout) => {
  const settings: MapSettings = { size: [8, 8], tileSize: 8, view: 'side', tilesets: [], props: [], description: '' }
  const terrains = [{ id: 'upper', name: 'upper', color: '#ffffff' }, { id: 'lower', name: 'lower', color: '#000000' }]
  const terrain = Array.from({ length: 8 }, () => Array<string>(8).fill('lower'))
  terrain[3][3] = terrain[0][0] = 'upper'
  const tile = (mask: number) => {
    const image = roomImage(8, 8)
    for (let i = 0; i < image.data.length; i += 4) image.data.set([0, 0, mask, 255], i)
    return image
  }
  const sets: RoomTiles[] = [{
    layout, upper: 'upper', lower: 'lower', lowerImage: tile(layout === 47 ? 100 : 0),
    tiles: Object.fromEntries(tilesetMasks(layout).map((mask) => [mask, tile(mask)]))
  }]
  const [width, height] = mapCanvas(settings)
  const picked = new Int16Array(width * height)
  const result = renderRoomGround(settings, { terrain, terrains }, sets, picked)
  expect(result).toEqual(renderRoomGround(settings, { terrain, terrains }, sets))
  expect(renderRoomGround(settings, { terrain, terrains, passEdits: [{ x: 3, y: 3, pass: 'block' }, { x: 4, y: 4, pass: 'hazard' }] }, sets)).toEqual(result)
  const samples = layout === 47
    ? [[28, 28, 0], [36, 28, -1], [4, 4, 193]]
    : [[26, 26, 4], [30, 26, 8], [26, 30, 2], [30, 30, 1], [36, 28, 0]]
  for (const [x, y, mask] of samples) {
    const i = y * width + x
    expect(picked[i]).toBe(mask)
    expect(result.image.data[i * 4 + 2]).toBe(mask === -1 ? 100 : mask)
  }
})

function fixture(settings: MapSettings, layout: TilesetLayout): RoomTiles {
  const w = settings.tileSize, h = mapTileHeight(settings)
  const alpha = [0, 40, 128, 200, 255]
  const tile = (mask: number): RoomImage => {
    const image = roomImage(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (settings.view === 'quarter' && !diamondPixel(x, y, w, h)) continue
      const sample = (x + y) % 3
      const split = layout === 16 ? 15 : 255
      const tint = mask === 0 || mask === split ? mask : sample === 0 ? 0 : sample === 1 ? split : mask
      image.data.set([x * 13, y * 11, tint, alpha[(x * 7 + y + tint) % alpha.length]], (y * w + x) * 4)
    }
    return image
  }
  return { layout, upper: ids[0], lower: ids[1], lowerImage: tile(0), tiles: Object.fromEntries(tilesetMasks(layout).map((mask) => [mask, tile(mask)])) }
}

it.each([16, 47] as const)('identifies lower material in a %s-tile quarter-view brush', (layout) => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view: 'quarter', tilesets: [], props: [], description: '' }
  const terrain = Array.from({ length: 8 }, () => Array<string>(8).fill(ids[1]))
  terrain[3][3] = ids[0]
  const terrains = ids.slice(0, 2).map((id) => ({ id, name: id, color: '#101010' }))
  const [w, h] = mapCanvas(settings)
  const picked = new Int16Array(w * h)
  const { image } = renderRoomGround(settings, { terrain, terrains }, [fixture(settings, layout)], picked)
  const visible = new Set(picked.filter((_, index) => image.data[index * 4 + 3] > 0))
  expect(visible.has(-1)).toBe(layout === 47)
  expect(visible.has(0)).toBe(true)
})

type Ground = Parameters<typeof renderRoomGround>[1]
type GroundDiagnostics = Omit<ReturnType<typeof renderRoomGround>, 'image'>
type MotionFixture = NonNullable<ReturnType<typeof renderGroundMotion>>['motion']
type PythonGround = [number[], MapV2['missingTilesets'], number, string, GroundDiagnostics?, [string, MotionFixture]?]

/** A case may have its own `size`: rooms of several sizes in one Python run, since starting Python is most of the time. */
function pythonGround(settings: MapSettings, cases: (Ground & { size?: [number, number] })[], sets: readonly (RoomTiles & { name?: string })[],
  materials: Readonly<Record<string, RoomImage>> = {}): PythonGround[] {
  const encode = (image: RoomImage) => ({ ...image, data: Buffer.from(image.data).toString('base64') })
  const encodeFrame = (frame: RoomTileFrame) => ({
    lowerImage: encode(frame.lowerImage), tiles: Object.fromEntries(Object.entries(frame.tiles).map(([key, tile]) => [key, encode(tile)])),
    variants: frame.variants && {
      upper: { ...frame.variants.upper, images: frame.variants.upper.images.map(encode) },
      lower: { ...frame.variants.lower, images: frame.variants.lower.images.map(encode) }
    }
  })
  const script = [
    'import base64, json, sys',
    'from PIL import Image',
    'from map_geometry import render_ground, render_ground_motion',
    'def image(d): return Image.frombytes("RGBA", (d["width"], d["height"]), base64.b64decode(d["data"]))',
    'def frame(t):',
    '    t["tiles"] = {int(k): image(v) for k, v in t["tiles"].items()}',
    '    t["lowerImage"] = image(t["lowerImage"])',
    '    for v in t.get("variants", {}).values(): v["images"] = [image(i) for i in v["images"]]',
    'with open(sys.argv[1], encoding="utf-8") as src: s, maps, sets, materials = json.load(src)',
    'materials = {name: image(i) for name, i in materials.items()}',
    'for t in sets:',
    '    frame(t)',
    '    for cut in t.get("motion", {}).get("cuts", []): frame(cut)',
    'def raw(img): return base64.b64encode(img.tobytes()).decode()',
    'def draw(m):',
    '    diagnostics = {}',
    '    blocks = not any(p["id"] == "design-background" and p["layer"] == "back" for p in m.get("pictures", []))',
    '    here = {**s, "size": m.get("size", s["size"])}',
    '    img, missing, junctions = render_ground(here, m["terrain"], m["terrains"], sets, m.get("seed", 1),',
    '        color_blocks=blocks, materials=materials, terrain_order=m.get("terrainOrder"), diagnostics=diagnostics,',
    '        heights=m.get("heights"), stairs=m.get("stairs", []))',
    '    result = [list(img.size), missing, junctions, raw(img)]',
    '    if "terrainOrder" not in m: return result',
    '    result.append(diagnostics)',
    '    motion = render_ground_motion(here, m, sets, materials=materials, color_blocks=blocks)',
    '    if motion: result.append([raw(motion[0]), motion[1]])',
    '    return result',
    'print(json.dumps([draw(m) for m in maps]))'
  ].join('\n')
  // On macOS, Python sometimes blocks reading the synchronous child process input.
  const dir = mkdtempSync(join(tmpdir(), 'wb-ground-input-'))
  try {
    const input = join(dir, 'input.json')
    writeFileSync(input, JSON.stringify([settings, cases, sets.map((set) => ({
      ...set, ...encodeFrame(set), motion: set.motion && { ...set.motion, cuts: set.motion.cuts.map(encodeFrame) }
    })), Object.fromEntries(Object.entries(materials).map(([id, material]) => [id, encode(material)]))]))
    return JSON.parse(execFileSync('python3', ['-c', script, input], {
      timeout: 30_000, killSignal: 'SIGKILL',
      env: { ...process.env, PYTHONPATH: resolve('../tools/map') }, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
    }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function expectLayerParity(settings: MapSettings, map: Ground, sets: readonly (RoomTiles & { name?: string })[],
  materials?: Readonly<Record<string, RoomImage>>) {
  const [expected] = pythonGround(settings, [map], sets, materials)
  const result = renderRoomGround(settings, map, sets, undefined, materials)
  const { image, ...diagnostics } = result
  expect([image.width, image.height, diagnostics]).toEqual([...expected[0], expected[4]])
  const pixels = Buffer.from(expected[3], 'base64')
  const firstMismatch = image.data.findIndex((byte, offset) => byte !== pixels[offset])
  expect(firstMismatch, `byte ${firstMismatch}: TS ${image.data[firstMismatch]}, Python ${pixels[firstMismatch]}`).toBe(-1)
  return { result, motion: expected[5] }
}

it('ignores an overlay-only link in the legacy ground rules in both runtimes', () => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view: 'quarter', tilesets: [], props: [], description: '' }
  const base = fixture(settings, 16)
  const sets: RoomTiles[] = [base, { ...base, lower: null, lowerEmpty: true }]
  const map: Ground = {
    terrains: ids.slice(0, 2).map((id) => ({ id, name: id, color: '#112233', pass: 'walk' })),
    terrain: Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => ids[Number(x > y)]))
  }
  const result = renderRoomGround(settings, map, sets)
  expect(result).toEqual(renderRoomGround(settings, map, [base]))
  expect(pythonGround(settings, [map], sets)).toEqual(pythonGround(settings, [map], [base]))
  expect(pythonGround(settings, [map], sets)[0]).toEqual([
    [result.image.width, result.image.height], result.missingTilesets, result.junctions, Buffer.from(result.image.data).toString('base64')
  ])
})

it.each([[16, 'quarter'], [47, 'quarter'], [16, 'side'], [47, 'side']] as const)(
  'matches Python byte for byte for %s tiles in %s view', (layout, view) => {
    const settings: MapSettings = { size: [8, 9], tileSize: view === 'quarter' ? 10 : 9, view, tilesets: [], props: [], description: '' }
    const sets = [fixture(settings, layout)]
    let state = 18429
    const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
    const cases = Array.from({ length: 16 }, (_, sample) => ({
      terrains: ids.map((id, i) => ({
        id, name: id, color: ['#b24550', '#223344', '#c7c484'][i], pass: 'walk' as const, draw: i === 2 || !(sample & (1 << i))
      })),
      terrain: Array.from({ length: settings.size[1] }, (_, y) => Array.from({ length: settings.size[0] }, (_, x) => {
        if (sample >= 8 && sample < 12 && x > 3 && y > 4) return ids[2]
        if (sample >= 12) return ids[(sample >> 1) & 1]
        return random() < (sample % 2 === 0 ? 0.35 : 0.7) ? ids[0] : ids[1]
      }))
    }))
    const expected = pythonGround(settings, cases, sets)
    for (const [i, map] of cases.entries()) {
      const { image, missingTilesets, junctions } = renderRoomGround(settings, map, sets)
      const [size, missing, joins, pixels] = expected[i]
      expect([image.width, image.height, missingTilesets, junctions], `sample ${i}`).toEqual([...size, missing, joins])
      const reference = Buffer.from(pixels, 'base64')
      const firstMismatch = image.data.findIndex((byte, offset) => byte !== reference[offset])
      expect(firstMismatch, `sample ${i}, byte ${firstMismatch}: TS ${image.data[firstMismatch]}, Python ${reference[firstMismatch]}`).toBe(-1)
    }
  }
)

it.each([16, 47] as const)('shares seeded pure choices and skips hidden terrain with layout %s', (layout) => {
  const settings: MapSettings = { size: [8, 9], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
  const base = fixture(settings, layout)
  const tint = (source: RoomImage, blue: number): RoomImage => {
    const data = source.data.slice()
    for (let i = 2; i < data.length; i += 4) data[i] = blue
    return { ...source, data }
  }
  const sets = [{ ...base, variants: {
    upper: { images: [tint(base.tiles[layout === 47 ? 255 : 15], 155), tint(base.lowerImage, 121)], weights: [1, 3, 1] },
    lower: { images: [tint(base.lowerImage, 92), tint(base.lowerImage, 70)], weights: [1, 0, 1] }
  } }]
  const cases: Ground[] = [0, 1, 2].flatMap((mode) => [1, 0xffffffff, 193300].map((seed) => ({
    seed,
    terrains: ids.slice(0, 2).map((id) => ({ id, name: id, color: '#223344', pass: 'walk' as const, draw: mode !== 2 })),
    terrain: Array.from({ length: 9 }, (_, y) => Array.from({ length: 8 }, (_, x) =>
      mode === 0 ? ids[0] : mode === 1 ? ids[Number(x + y >= 8)] : ids[1]))
  })))
  for (const [index, [, , , pixels]] of pythonGround(settings, cases, sets).entries()) {
    const map = cases[index]
    const image = renderRoomGround(settings, map, sets).image
    const plain = renderRoomGround(settings, map, [base]).image
    expect(Buffer.from(image.data)).toEqual(Buffer.from(pixels, 'base64'))
    if (index >= 6) expect(image.data.every((byte) => byte === 0)).toBe(true)
    else expect(image.data).not.toEqual(plain.data)
    if (index < 6 && index % 3 > 0) expect(image.data).not.toEqual(renderRoomGround(settings, cases[index - 1], sets).image.data)
  }
})

it('mixes consecutive seeds into independent 16×12 patterns', () => {
  const weights = [1, 1, 1, 1, 1]
  const patterns = [1, 2, 3].map((seed) =>
    Array.from({ length: 192 }, (_, i) => chooseTilesetVariant(seed, i % 16, Math.floor(i / 16), weights)))
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
    const same = patterns[a].filter((tile, i) => tile === patterns[b][i]).length / 192
    expect(Math.abs(same - 1 / weights.length)).toBeLessThan(0.08)
  }
})

it('renders the same registered pixels in TypeScript and Python when the maker tileset differs', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-tiles-files-'))
  try {
    copyRoomExample(resolve('.'), game)
    const maker = join(game, 'art/make', roomTiles)
    cpSync(resolve('../examples/sprite-lab/art/make', roomTiles), maker, { recursive: true })
    const settings: MapSettings = { size: [8, 9], tileSize: 16, view: 'quarter', tilesets: [roomTiles], props: [], description: '' }
    const file = join(maker, 'tiles.png')
    const atlas = PNG.sync.read(readFileSync(file))
    const alpha = atlas.data.subarray(0, atlas.width * mapTileHeight(settings) * 4)
      .findIndex((byte, index) => index % 4 === 3 && byte === 255 && Math.floor(index / 4) % atlas.width < settings.tileSize)
    expect(alpha).toBeGreaterThanOrEqual(0)
    const pixel = (alpha - 3) / 4
    const x = pixel % atlas.width, y = Math.floor(pixel / atlas.width)
    const registered = PNG.sync.read(readFileSync(join(game, 'assets/characters', roomTiles, 'tiles.png')))
    atlas.data[pixel * 4] = registered.data[pixel * 4] ^ 0xff
    writeFileSync(file, PNG.sync.write(atlas))
    const ts = roomResources(game, settings, { terrains: [], tilesets: [], props: [] }, []).tiles[roomTiles]
    const python = execFileSync('python3', ['-c', [
      'import base64, json, sys',
      'from pathlib import Path',
      'from map import resources',
      'from map_geometry import render_ground',
      'settings = json.load(sys.stdin)',
      'terrains, [tileset], _, _ = resources(Path(sys.argv[1]), settings)',
      'terrain = [[tileset["lower"]] * settings["size"][0] for _ in range(settings["size"][1])]',
      'ground, _, _ = render_ground(settings, terrain, terrains, [tileset])',
      'print(json.dumps({"upper": tileset["upper"], "lower": tileset["lower"], "terrains": terrains, "terrain": terrain,',
      '    "ground": base64.b64encode(ground.tobytes()).decode()}))'
    ].join('\n'), join(game, 'art/make/room')], {
      timeout: 30_000, killSignal: 'SIGKILL',
      input: JSON.stringify(settings), env: { ...process.env, PYTHONPATH: resolve('../tools/map') }, encoding: 'utf8'
    })
    const { upper, lower, terrains, terrain, ground } = JSON.parse(python) as Pick<MapV2, 'terrains' | 'terrain'> & {
      upper: string; lower: string; ground: string
    }
    const drawn = renderRoomGround(settings, { terrains, terrain }, [{ ...ts, upper, lower }])
    expect(ts.lowerImage.data[(y * settings.tileSize + x) * 4]).toBe(registered.data[pixel * 4])
    expect(Buffer.from(drawn.image.data)).toEqual(Buffer.from(ground, 'base64'))
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

const w = 16, h = 8
const motionSettings: MapSettings = { size: [10, 10], tileSize: w, view: 'quarter', tilesets: ['lake', 'brook'], props: [], description: '' }
const material = (name: string) => ({ source: 'words' as const, description: name })
const libraryId = 'fixture'
const lakeBank = { source: 'asset' as const, assetId: '381b1fb2-c75c-4691-977b-3a96f994da11', name: 'lake-bank' }
const upper = (name: string) => name === 'lake' ? `aixel:${libraryId}/${lakeBank.assetId}` : 'words:' + name + '-bank'
const lower = (name: string) => 'words:' + name + '-water'
const png = (image: RoomImage): Buffer => {
  const file = new PNG({ width: image.width, height: image.height })
  file.data.set(image.data)
  return PNG.sync.write(file, { filterType: 0, deflateLevel: 6, deflateStrategy: 3 })
}

function animatedSet(name: string, layout: TilesetLayout, length: number, transparentBank = false) {
  const tint = name === 'brook' ? 60 : 120
  const pureUpper = layout === 16 ? 15 : 255
  const cuts = Array.from({ length }, (_, cut): RoomTileFrame => {
    const tile = (mask: number, variant = false) => {
      const image = roomImage(w, h)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!diamondPixel(x, y, w, h)) continue
        const bank = mask === pureUpper || (mask !== 0 && x < 8)
        // Cut 1 water has the hidden bank's color. Those water pixels must survive.
        if (bank && transparentBank && x % 2 === 0) continue
        const channel = bank ? 90 : cut === 1 && !variant ? 90 : 10 + cut * 4 + Number(variant)
        image.data.set([tint, channel, 20, 255], (y * w + x) * 4)
      }
      return image
    }
    const tiles = Object.fromEntries(tilesetMasks(layout).map((mask) => [mask, tile(mask)]))
    return { tiles, lowerImage: tiles[0] ?? tile(0), variants: layout === 47 ? {
      upper: { images: [], weights: [1] },
      lower: { images: [tile(0, true)], weights: [1, 3] }
    } : undefined }
  })
  return {
    ...cuts[0], name, layout, upper: upper(name), lower: lower(name),
    motion: { cuts, durations: cuts.map((_, i) => 80 + 20 * i) }
  } satisfies RoomTiles & { name: string }
}

function installSet(game: string, set: ReturnType<typeof animatedSet>) {
  const folder = join(game, 'assets/characters', set.name)
  mkdirSync(join(folder, 'motion'), { recursive: true })
  const { layout, motion: { cuts, durations } } = set
  const pair = { upper: set.name === 'lake' ? lakeBank : material(set.name + '-bank'), lower: material(set.name + '-water') }
  const tileSettings: TilesetSettings = { layout, tileSize: w, view: 'quarter', ...pair }
  const tiles = tileEntries(tileSettings)
  const files = { tiles: 'motion/tiles.png', lower: 'motion/lower.png', ...(set.variants ? { variants: 'motion/variants.png' } : {}) }
  const metadata = Buffer.from(JSON.stringify({
    version: 1, layout, tileSize: w, view: 'quarter', tileWidth: w, tileHeight: h, columns: 8, tiles, pairs: 0, mismatches: [],
    ...(set.variants ? { variants: { file: 'variants.png', upper: 0, lower: 1, weights: { upper: [1], lower: [1, 3] } } } : {}),
    motion: { version: 1, side: 'lower', cuts: cuts.length, durations, files }
  }))
  writeFileSync(join(folder, 'tileset.json'), metadata)
  writeFileSync(join(folder, '.workbench-registration'), JSON.stringify({
    version: 1, kind: 'tileset', source: { type: 'asset-tool', libraryId }, materials: pair
  }))
  const revision: Buffer[] = [metadata]
  const histories: Buffer[] = []
  const part = (name: string, width: number, height: number, paste: (image: RoomImage, frame: RoomTileFrame, y: number) => void) => {
    const first = roomImage(width, height), sheet = roomImage(width, height * cuts.length)
    paste(first, cuts[0], 0)
    cuts.forEach((cut, k) => paste(sheet, cut, k * height))
    const still = png(first), history = png(sheet)
    writeFileSync(join(folder, name + '.png'), still)
    writeFileSync(join(folder, 'motion', name + '.png'), history)
    if (name !== 'lower' || layout === 47) revision.push(still)
    histories.push(history)
  }
  part('tiles', w * 8, h * Math.ceil(layout / 8), (image, frame, y) => {
    for (const { atlas, bitmask } of tiles) compositeRoomImage(image, frame.tiles[bitmask], atlas[0] * w, y + atlas[1] * h)
  })
  part('lower', w, h, (image, frame, y) => compositeRoomImage(image, frame.lowerImage, 0, y))
  if (set.variants) part('variants', w, h, (image, frame, y) => compositeRoomImage(image, frame.variants!.lower.images[0], 0, y))
  return hashRoomMaterial(...revision, ...histories)
}

function pythonGroundMotion(room: string, settings: MapSettings, map: Parameters<typeof renderGroundMotion>[1], paving?: RoomImage) {
  const dir = join(room, 'art/make/room')
  mkdirSync(dir, { recursive: true })
  const result = execFileSync('python3', ['-c', [
    'import base64, json, sys, time',
    'from pathlib import Path',
    'from PIL import Image',
    'from map import resources',
    'from map_geometry import render_ground_motion, ground_motion_png',
    'settings, room, paving, color_blocks = json.load(sys.stdin)',
    '_, sets, _, _ = resources(Path(sys.argv[1]), settings, record_revisions=True)',
    'materials = {"paving": Image.frombytes("RGBA", (16, 16), base64.b64decode(paving))} if paving else None',
    'start = time.perf_counter()',
    'atlas, motion = render_ground_motion(settings, room, sets, materials=materials, color_blocks=color_blocks)',
    'ms = (time.perf_counter() - start) * 1000',
    'print(json.dumps([base64.b64encode(ground_motion_png(atlas)).decode(), json.dumps(motion, separators=(",", ":")),',
    '                  [tileset["revision"] for tileset in sets], ms]))'
  ].join('\n'), dir], {
    input: JSON.stringify([settings, map, paving && Buffer.from(paving.data).toString('base64'), !hasDesignBackground(map.pictures)]),
    env: { ...process.env, PYTHONPATH: resolve('../tools/map') }, encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024
  })
  return JSON.parse(result) as [string, string, string[], number]
}

it('bakes registered 16 and 47 tiles with identical TypeScript and Python atlases and revisions', () => {
  const room = mkdtempSync(join(tmpdir(), 'wb-ground-motion-'))
  try {
    const sets = [animatedSet('lake', 47, 4), animatedSet('brook', 16, 8)]
    const revisions = sets.map((set) => installSet(room, set))
    const map = {
      seed: 9,
      terrain: Array.from({ length: 10 }, (_, y) => Array.from({ length: 10 }, (_, x) => {
        const name = x < 5 ? 'brook' : 'lake'
        return x === 4 ? 'path' : y === 3 && (x === 2 || x === 7) ? upper(name) : lower(name)
      })),
      terrains: [
        ...sets.flatMap((set) => [{ id: set.upper, draw: false }, { id: set.lower }]),
        { id: 'path', material: 'paving' }
      ].map((terrain) => ({ ...terrain, name: terrain.id, color: '#103020' })),
      heights: Array.from({ length: 10 }, (_, y) => y === 1 ? '0010000000' : '0000000000'),
      stairs: [{ cell: [7, 1] as [number, number], up: 'N' }] satisfies MapV3['stairs']
    }
    const materials = { paving: roomImage(w, w) }
    for (let i = 0; i < materials.paving.data.length; i += 4) materials.paving.data.set([i % 255, 32, 71, 255], i)
    const base = renderRoomGround(motionSettings, map, sets, undefined, materials).image
    const baked = renderGroundMotion(motionSettings, map, sets, materials, base)!
    expect(baked.motion.groups.map(({ tileset }) => tileset)).toEqual(['brook', 'lake'])
    expect(baked.image.width).toBe(8 * w)
    expect(renderGroundMotion(motionSettings, map, sets.map(({ motion, ...set }) => set), materials)).toBeNull()
    const design = { id: DESIGN_BACKGROUND_ID, layer: 'back' } as NonNullable<MapV3['pictures']>[number]
    const withBackdrop = { ...map, pictures: [design] }
    const backdropGround = renderRoomGround(motionSettings, withBackdrop, sets, undefined, materials).image
    const animatedBackdrop = renderGroundMotion(motionSettings, withBackdrop, sets, materials, backdropGround)
    expect(animatedBackdrop?.motion.groups.map(({ tileset }) => tileset)).toEqual(['brook', 'lake'])
    const [backdropPng, backdropMotion] = pythonGroundMotion(room, motionSettings, withBackdrop, materials.paving)
    expect(Buffer.from(backdropPng, 'base64')).toEqual(png(animatedBackdrop!.image))
    expect(backdropMotion).toBe(JSON.stringify(animatedBackdrop!.motion))

    const clipped = new Set<string>()
    const occupied = new Set<number>()
    for (const group of baked.motion.groups) {
      expect(group.places.length).toBeGreaterThan(group.rows[1])
      const set = sets.find(({ name }) => name === group.tileset)!
      const applied = { ...base, data: base.data.slice() }
      for (const [x, y, row] of group.places) {
        const start = ((group.rows[0] + row) * h * baked.image.width + w) * 4
        const block = roomImage(w, h)
        for (let dy = 0; dy < h; dy++) {
          const offset = start + dy * baked.image.width * 4
          block.data.set(baked.image.data.subarray(offset, offset + w * 4), dy * w * 4)
          for (let dx = 0; dx < w; dx++) {
            if (block.data[(dy * w + dx) * 4 + 3] === 0) continue
            const pixel = (y + dy) * base.width + x + dx
            expect(occupied.has(pixel)).toBe(false)
            occupied.add(pixel)
          }
        }
        compositeRoomImage(applied, block, x, y)
      }
      const cut1 = set.motion.cuts[1]
      const expected = renderRoomGround(motionSettings, map, sets, undefined, materials,
        { cut: { set, frame: cut1 }, hiddenPixels: new Map() }).image
      for (let i = 0; i < base.data.length; i += 4) {
        const pos = i / 4
        const [u, v] = unprojectHeight(motionSettings, [pos % base.width + 0.5, Math.floor(pos / base.width) + 0.5]).map(Math.floor)
        if ((v === 1 && (u === 2 || u === 7)) && base.data[i + 3] === 255 && expected.data[i + 1] !== base.data[i + 1]) {
          expected.data.set(base.data.subarray(i, i + 4), i)
          clipped.add([u, v].join())
        }
      }
      expect(Buffer.from(applied.data).equals(Buffer.from(expected.data))).toBe(true)
    }
    expect(clipped).toEqual(new Set(['2,1', '7,1']))
    const [pythonPng, pythonMotion, pythonRevisions] = pythonGroundMotion(room, motionSettings, map, materials.paving)
    expect(Buffer.from(pythonPng, 'base64')).toEqual(png(baked.image))
    expect(pythonMotion).toBe(JSON.stringify(baked.motion))
    expect(pythonRevisions).toEqual(revisions)
  } finally {
    rmSync(room, { recursive: true, force: true })
  }
})

it('keeps the two groups disjoint when both use one atlas block', () => {
  const lake = animatedSet('lake', 47, 4)
  const brook = { ...animatedSet('brook', 16, 8, true), upper: lake.lower }
  const sets = [lake, brook]
  const map = {
    terrain: Array.from({ length: 10 }, () => Array.from({ length: 10 }, (_, x) => x < 5 ? brook.lower : lake.lower)),
    terrains: [brook.lower, lake.lower, lake.upper].map((id) => ({ id, name: id, color: '#103020' }))
  }
  const { image, motion: { groups } } = renderGroundMotion(motionSettings, map, sets)!
  expect(groups).toHaveLength(2)
  const [a, b] = groups
  const shared = a.places.flatMap(([x, y, row]) => {
    const match = b.places.find(([bx, by]) => x === bx && y === by)
    return match ? [[row + a.rows[0], match[2] + b.rows[0]]] : []
  })
  expect(shared.length).toBeGreaterThan(0)
  for (const [ar, br] of shared) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const alpha = (row: number) => image.data[((row * h + y) * image.width + x) * 4 + 3]
      expect(alpha(ar) * alpha(br)).toBe(0)
    }
  }
})

it('bakes two 16-cut sets in a 60×60 room', { timeout: 30_000 }, () => {
  const room = mkdtempSync(join(tmpdir(), 'wb-large-ground-motion-'))
  try {
    const largeSettings: MapSettings = { ...motionSettings, size: [60, 60] }
    const sets = [animatedSet('lake', 47, 16), animatedSet('brook', 16, 16)]
    sets.forEach((set) => installSet(room, set))
    const map = {
      terrains: [...sets.flatMap((set) => [set.upper, set.lower]), 'path'].map((id) => ({ id, name: id, color: '#103020' })),
      terrain: Array.from({ length: 60 }, () => Array.from({ length: 60 }, (_, x) =>
        x === 29 ? 'path' : lower(x < 29 ? 'brook' : 'lake')))
    }
    const start = performance.now()
    const baked = renderGroundMotion(largeSettings, map, sets)!
    const tsMs = performance.now() - start
    const [pythonPng, pythonMotion, , pythonMs] = pythonGroundMotion(room, largeSettings, map)
    console.log(`60×60, 2 × 16 cuts: TypeScript ${tsMs.toFixed(0)} ms, Python ${pythonMs.toFixed(0)} ms`)
    expect(baked.motion.groups).toHaveLength(2)
    expect(Buffer.from(pythonPng, 'base64')).toEqual(png(baked.image))
    expect(pythonMotion).toBe(JSON.stringify(baked.motion))
  } finally {
    rmSync(room, { recursive: true, force: true })
  }
})

const layerIds = ['sand', 'grass', 'stone', 'water']
const layerColors = ['#d5ad6f', '#689b57', '#ac9497', '#598fbc']
const layerTerrains = layerIds.map((id, index) => ({ id, name: id, color: layerColors[index] }))
const layerRoom = (size: number, ids: [string, string, string, string] = ['sand', 'grass', 'stone', 'water']): Ground => ({
  terrainOrder: layerIds, terrains: layerTerrains,
  terrain: Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) =>
    ids[Number(y >= size / 2) * 2 + Number(x >= size / 2)]))
})

function layerTiles(settings: MapSettings, id: string, color: string, alpha = 255): RoomTiles & { name: string } {
  const w = settings.tileSize, h = mapTileHeight(settings)
  const code = parseInt(color.slice(1), 16)
  const tiles = Object.fromEntries(tilesetMasks(16).map((mask) => {
    const tile = roomImage(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (settings.view === 'quarter' && !diamondPixel(x, y, w, h)) continue
      const u = (x + 0.5) / w, v = (y + 0.5) / h
      const s = settings.view === 'quarter' ? u + v - 0.5 : u
      const t = settings.view === 'quarter' ? v - u + 0.5 : v
      const coverage = [ (1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t ]
        .reduce((sum, weight, bit) => sum + ((mask & (1 << bit)) ? weight : 0), 0)
      if (mask !== 15 && coverage <= 0.48) continue
      const shade = ((x * 11 + y * 19) % 17 === 0 ? -11 : 0)
      tile.data.set([((code >> 16) & 255) + shade, ((code >> 8) & 255) + shade, (code & 255) + shade, alpha], (y * w + x) * 4)
    }
    return [mask, tile]
  }))
  return { name: id, upper: id, lower: null, lowerEmpty: true, lowerImage: tiles[0], layout: 16, tiles }
}

const pixel = ({ data, width }: RoomImage, x: number, y: number) =>
  Array.from(data.subarray((y * width + x) * 4, (y * width + x + 1) * 4))

it('requires no transition set across three disconnected levels without terrainOrder', () => {
  const { settings, map } = stepEdge()
  delete map.terrainOrder
  map.stairs = []
  map.terrains.push({ id: 'clay', name: 'clay', color: '#660000', pass: 'walk' })
  map.terrain = map.terrain.map((row, y) => row.map((_, x) => y >= 4 ? 'grass' : x < 4 ? 'sand' : 'clay'))
  map.heights = map.terrain.map((_, y) => y >= 4 ? '00000000' : '11112222')
  const { missingTilesets, junctions } = renderRoomGround(settings, map, [])
  const [[, missing, joins]] = pythonGround(settings, [map], [])
  expect([missingTilesets, junctions, missing, joins]).toEqual([[], 0, [], 0])
})

it.each([[47, true], [47, false], [16, false]] as const)(
  'separates a paired %i-tile cliff (saved terrain order: %s) but keeps a west stair landing', (layout, ordered) => {
    const { settings, map, sets: [sand, grass] } = stepEdge()
    settings.floorThickness = 0
    map.terrain = map.terrain.map(row => row.map((_, x) => x < 4 ? 'sand' : 'grass'))
    map.stairs = []
    map.heights = map.terrain.map(() => '11110000')
    if (!ordered) delete map.terrainOrder
    const lowerImage = sand.tiles[15]
    const tiles = Object.fromEntries(tilesetMasks(layout).map(mask => {
      const tile = { ...lowerImage, data: lowerImage.data.slice() }
      if (layout === 16) compositeRoomImage(tile, grass.tiles[mask], 0, 0)
      else {
        // A painted sand strip on the west edge of a grass tile.
        for (let y = 0; y < tile.height; y++) for (let x = 0; x < tile.width; x++) {
          if (!(mask & 64) && x >= 3 && x + 2 * y < 23) continue
          const i = (y * tile.width + x) * 4
          tile.data.set(grass.tiles[15].data.subarray(i, i + 4), i)
        }
      }
      return [mask, tile]
    }))
    const sets = [{ layout, upper: 'grass', lower: 'sand', lowerImage, tiles }]
    const flat = { ...map, heights: undefined }
    const landing = { ...map, stairs: map.terrain.map((_, y) => ({ cell: [4, y] as [number, number], up: 'W' as const })) }
    const scenes = [flat, map, landing]
    const python = pythonGround(settings, scenes, sets)
    const [plain, cliff, joined] = scenes.map((scene, index) => {
      const { image } = renderRoomGround(settings, scene, sets)
      expect(Buffer.from(image.data).equals(Buffer.from(python[index][3], 'base64'))).toBe(true)
      return image
    })
    const wrongSide = (image: RoomImage) => {
      let count = 0
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
        const i = (y * image.width + x) * 4
        const [u] = unprojectHeight(map, [x + 0.5, y + 0.5])
        if (image.data[i + 3] && image.data[i] !== (u < 4 ? 213 : 104)) count++
      }
      return count
    }
    if (layout === 47) expect(wrongSide(plain)).toBe(480)
    else expect(wrongSide(plain)).toBeGreaterThan(0)
    expect(wrongSide(cliff)).toBe(0)
    expect(Buffer.from(joined.data).equals(Buffer.from(plain.data))).toBe(true)
  })

it('keeps lower grass off a sand cliff without flattening the connected stair landing', () => {
  for (const width of [32, 30]) {
    const { settings, map, sets } = stepEdge(5, 'quarter', width)
    const { result: { image } } = expectLayerParity(settings, map, sets)
    const flat = renderRoomGround(settings, { ...map, heights: undefined, stairs: [] }, sets).image
    // The odd-height diamond has transparent seams. Compare against the same geometry in sand.
    const sand = renderRoomGround(settings, {
      ...map, terrain: map.terrain.map(row => row.map(id => id === 'grass' ? 'sand' : id))
    }, sets).image
    // Sample the baked tops before the runtime raises them or adds rims.
    let leaks = 0, landing = 0, changed = 0
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
      const [u, v] = unprojectHeight(map, [x + 0.5, y + 0.5])
      if (u < 4 || u >= 5 || v < 1 || v >= 4) continue
      const i = (y * image.width + x) * 4
      if (v < 2 || v >= 3) {
        if (image.data[i] !== sand.data[i] || image.data[i + 3] !== sand.data[i + 3]) leaks++
      } else {
        if (flat.data[i] === 104) landing++
        if (image.data[i] !== flat.data[i]) changed++
      }
    }
    expect(leaks, 'cliff ' + width).toBe(0)
    expect(landing, 'stair ' + width).toBeGreaterThan(0)
    expect(changed, 'stair ' + width).toBe(0)
  }
})

it('keeps the flat curve across both ends of parallel north and west stairs', () => {
  for (const up of ['N', 'W'] as const) {
    const { settings, map, sets } = stepEdge()
    settings.floorThickness = 0
    const axis = (x: number, y: number) => up === 'N' ? y : x
    map.stairs = []
    for (let i = 0; i < 8; i++) map.stairs.push({ cell: up === 'N' ? [i, 4] : [4, i], up })
    map.heights = map.terrain.map((row, y) => row.map((_, x) => Number(axis(x, y) < 4)).join(''))
    map.terrain = map.terrain.map((row, y) => row.map((_, x) => axis(x, y) === 4 ? 'grass' : 'sand'))
    const { result: { image } } = expectLayerParity(settings, map, sets)
    const flat = renderRoomGround(settings, { ...map, heights: undefined, stairs: [] }, sets).image
    expect(Buffer.from(image.data).equals(Buffer.from(flat.data))).toBe(true)
  }
})

it('composes cumulative corner masks for three and four terrains', () => {
  const settings: MapSettings = { size: [4, 4], tileSize: 16, view: 'top-down', tilesets: [], props: [], description: '' }
  const sets = layerTerrains.map(({ id, color }) => layerTiles(settings, id, color))
  const map = layerRoom(4)
  const { result } = expectLayerParity(settings, map, sets)
  const picked = new Int16Array(result.image.width * result.image.height)
  renderRoomGround(settings, map, sets, picked)
  for (const [x, y, mask] of [[26, 26, 15], [37, 26, 14], [26, 37, 12], [37, 37, 4]]) {
    expect(picked[y * result.image.width + x]).toBe(mask)
  }
  const three = layerRoom(4, ['sand', 'grass', 'stone', 'grass'])
  for (const input of [map, three]) {
    const { result: { image, ...diagnostics } } = input === map ? { result } : expectLayerParity(settings, input, sets)
    expect(diagnostics).toEqual({ missingTilesets: [], junctions: 0, missingOverlays: [], missingJunctionOverlays: [], blockedCorners: 0,
      blockedCells: 0, blockedReasons: [], blockedTilesets: [], motionOverlaps: 0, layer47: null, stops47: [] })
    expect(image.data.filter((_, index) => index % 4 === 3).every((alpha) => alpha === 255)).toBe(true)
  }
  const { result: missing } = expectLayerParity(settings, map, sets.slice(0, 2))
  expect(missing.missingOverlays).toEqual([
    { terrain: 'stone', under: 'sand' }, { terrain: 'water', under: 'grass' }, { terrain: 'water', under: 'stone' }
  ])
  expect(missing.missingJunctionOverlays).toEqual([{ terrain: 'stone', corners: 1 }, { terrain: 'water', corners: 1 }])
  expect(missing.blockedCorners).toBeGreaterThan(0)
  expect(missing.junctions).toBe(1)
  expect(pixel(missing.image, 37, 37)).toEqual([89, 143, 188, 255])
})

it('keeps pair-only transitions and prioritizes the existing pure variant alongside an overlay', () => {
  const settings: MapSettings = { size: [4, 4], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
  const grass = layerTiles(settings, 'grass', layerColors[1])
  const sand = layerTiles(settings, 'sand', layerColors[0])
  const variant = layerTiles(settings, 'grass', '#d0a42e').tiles[15]
  const paired = {
    ...grass, lower: 'sand', lowerEmpty: undefined, lowerImage: sand.tiles[15],
    tiles: Object.fromEntries(Object.entries(grass.tiles).map(([mask, tile]) => {
      const image = { ...sand.tiles[15], data: sand.tiles[15].data.slice() }
      compositeRoomImage(image, tile, 0, 0)
      return [mask, image]
    })),
    variants: { upper: { images: [variant], weights: [0, 1] }, lower: { images: [], weights: [1] } }
  }
  const map = layerRoom(4, ['sand', 'grass', 'sand', 'grass'])
  const legacy = renderRoomGround(settings, { terrains: map.terrains, terrain: map.terrain }, [paired])
  const { result } = expectLayerParity(settings, map, [paired])
  expect(result).toEqual(legacy)
  const overlay = layerTiles(settings, 'grass', '#477cab')
  const { result: preferable } = expectLayerParity(settings, map, [overlay, paired])
  expect(pixel(preferable.image, 50, 14)).toEqual(pixel(legacy.image, 50, 14))
  expect(pixel(preferable.image, 34, 14)).not.toEqual(pixel(legacy.image, 34, 14))
})

function layerPair(upper: ReturnType<typeof layerTiles>, lower: ReturnType<typeof layerTiles>, shade: number) {
  return {
    ...upper, name: upper.name + '_' + lower.name, lower: lower.upper, lowerEmpty: undefined, lowerImage: lower.tiles[15],
    tiles: Object.fromEntries(Object.entries(upper.tiles).map(([mask, tile]) => {
      const image = { ...lower.tiles[15], data: lower.tiles[15].data.slice() }
      if (mask !== '0' && mask !== '15') {
        for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3]) image.data[i] += shade
      }
      compositeRoomImage(image, tile, 0, 0)
      return [mask, image]
    }))
  }
}

it('uses the pair in terrain order even when the reverse pair was registered first', () => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view: 'top-down', tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'grass', 'sand', 'grass'])
  const grass = layerTiles(settings, 'grass', layerColors[1])
  const sand = layerTiles(settings, 'sand', layerColors[0])
  const forward = layerPair(grass, sand, 5)
  const reverse = layerPair(sand, grass, 25)
  const expected = expectLayerParity(settings, map, [forward]).result
  expect(expected.blockedCorners).toBe(0)
  expect(expected.missingOverlays).toEqual([])
  const legacy = { terrain: map.terrain, terrains: map.terrains }
  const legacyExpected = renderRoomGround(settings, legacy, [reverse]).image.data
  expect(legacyExpected).not.toEqual(expected.image.data)
  for (const sets of [[forward, reverse], [reverse, forward]]) {
    expect(expectLayerParity(settings, map, sets).result).toEqual(expected)
    const image = renderRoomGround(settings, legacy, sets).image
    expect(image.data).toEqual(sets[0] === reverse ? legacyExpected : expected.image.data)
    expect(Buffer.from(image.data).toString('base64')).toBe(pythonGround(settings, [legacy], sets)[0][3])
  }
})

it.each([true, false])('keeps paired side-view platform ends and counts the missing cover at junctions (hidden background: %s)', (hidden) => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
  const terrains = layerTerrains.map((entry) => entry.id === 'sand' ? { ...entry, draw: !hidden } : entry)
  const platform = Array.from({ length: 8 }, () => Array<string>(8).fill('sand'))
  platform[3].fill('grass', 2, 6)
  const sand = layerTiles(settings, 'sand', layerColors[0])
  const grass = layerTiles(settings, 'grass', layerColors[1])
  const pair = layerPair(grass, sand, 0)
  const maps = { terrain: platform, terrains }
  const { image: legacy } = renderRoomGround(settings, maps, [pair])
  const terrain = platform.map((row) => [...row])
  terrain[2][3] = 'stone'
  terrain[2][4] = 'water'
  const map = { ...maps, terrain, terrainOrder: layerIds }
  const { result } = expectLayerParity(settings, map, [pair, layerTiles(settings, 'stone', layerColors[2]),
    layerTiles(settings, 'water', layerColors[3])])
  const { image } = result
  // The uncovered ends use the original pair pixel for pixel.
  for (const left of [24, 88]) {
    for (let y = 40; y < 72; y++) for (let x = left; x < left + 16; x++) {
      expect(pixel(image, x, y)).toEqual(pixel(legacy, x, y))
    }
  }
  // The lower paired edge and the higher cover both draw at the junction.
  expect(pixel(image, 47, 47)).toEqual([104, 155, 87, 255])
  expect(pixel(image, 53, 42).slice(0, 3)).toEqual([172, 148, 151])
  expect(result.missingOverlays).toEqual([])
  expect(result.missingJunctionOverlays).toEqual([{ terrain: 'grass', corners: 2 }])
  expect(result.blockedCorners).toBe(0)
  expect(result.junctions).toBe(0)
})

it.each(['side', 'top-down', 'quarter'] as const)('paints a four-terrain junction with a lower pair and partial or complete covers in %s view', (view) => {
  const settings: MapSettings = { size: [4, 4], tileSize: 16, view, tilesets: [], props: [], description: '' }
  const map = layerRoom(4)
  const sand = layerTiles(settings, 'sand', layerColors[0])
  const grass = layerTiles(settings, 'grass', layerColors[1])
  const stone = layerTiles(settings, 'stone', layerColors[2])
  const sets = [layerPair(grass, sand, 5), stone]
  const { result } = expectLayerParity(settings, map, sets)

  expect(result.missingJunctionOverlays).toEqual([{ terrain: 'grass', corners: 1 }, { terrain: 'water', corners: 1 }])
  expect(result.blockedCorners).toBe(5)
  expect(result.junctions).toBe(1)
  const sandPixelY = view === 'quarter' ? 14 : 31
  expect(pixel(result.image, 31, sandPixelY)).toEqual([213, 173, 111, 255])
  expect(pixel(result.image, 32, view === 'quarter' ? 17 : 32)).toEqual([89, 143, 188, 255])

  // With both upper covers present, only the side view can use the pair at the junction.
  const water = layerTiles(settings, 'water', layerColors[3])
  const { result: complete } = expectLayerParity(settings, map, [...sets, water])
  expect(complete.missingJunctionOverlays).toEqual([{ terrain: 'grass', corners: 1 }])
  const blocked = view === 'side' ? 0 : 1
  expect(complete.blockedCorners).toBe(blocked)
  expect(complete.junctions).toBe(blocked)
  expect(pixel(complete.image, 31, sandPixelY)).toEqual(view === 'side' ? [104, 155, 87, 255] : [213, 173, 111, 255])
})

it('uses a paired corner’s lower side style for shaded lower pixels', () => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, floorThickness: 3, view: 'quarter', tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'grass', 'sand', 'grass'])
  const sand = layerTiles(settings, 'sand', '#bd9563')
  const grass = layerTiles(settings, 'grass', '#617e55')
  const style = { left: 100, right: 100, drop: 0, color: '#d08040' }
  const sets = [
    { ...sand, quarterSides: style },
    { ...layerPair(grass, sand, 1), quarterSides: { ...style, color: '#607030' } }
  ]
  const { result: { image } } = expectLayerParity(settings, map, sets)
  const top = renderRoomGround({ ...settings, floorThickness: undefined }, map, sets).image
  let shadedEdges = 0
  for (let y = 0; y < top.height; y++) for (let x = 0; x < top.width; x++) {
    if (!([190, 179].includes(pixel(top, x, y)[0])) || (y + 1 < top.height && pixel(top, x, y + 1)[3])) continue
    expect(pixel(image, x, y + 1)).toEqual([208, 128, 64, 255])
    shadedEdges++
  }
  expect(shadedEdges).toBeGreaterThan(0)
})

it('leaves below-sky transparent and keeps visible overlay spill in the room footprint', () => {
  const settings: MapSettings = { size: [4, 4], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
  const map = layerRoom(4, ['sand', 'sand', 'grass', 'stone'])
  map.terrains = map.terrains.map((terrain) => ({ ...terrain, draw: terrain.id !== 'sand' }))
  const sets = [
    { ...layerTiles(settings, 'grass', layerColors[1]), lower: 'sand' },
    layerTiles(settings, 'stone', layerColors[2])
  ]
  const { result: { image } } = expectLayerParity(settings, map, sets)
  expect(pixel(image, 10, 6)).toEqual([0, 0, 0, 0])
  expect(pixel(image, 42, 40)[3]).toBe(255)
  // Edge pixels can extend over a transparent lower tile even when no terrain is hidden.
  const protruding = { ...sets[0], tiles: { ...sets[0].tiles, 12: sets[0].tiles[15] } }
  const two = { ...map, terrain: map.terrain.map((row) => row.map((id) => id === 'stone' ? 'grass' : id)) }
  const legacy = { ...two, terrainOrder: undefined, terrains: layerTerrains }
  expect(expectLayerParity(settings, two, [protruding]).result.image.data).toEqual(renderRoomGround(settings, legacy, [protruding]).image.data)
  const legacyImage = renderRoomGround(settings, legacy, [protruding]).image
  expect(pixel(legacyImage, 15, 27)[3]).toBe(255)
  expect(Buffer.from(legacyImage.data).toString('base64')).toBe(pythonGround(settings, [legacy], [protruding])[0][3])
})

it('uses the painted layer for quarter-view edge color and excludes the empty lower link from styles', () => {
  const settings: MapSettings = { size: [4, 4], tileSize: 10, floorThickness: 4, view: 'quarter', tilesets: [], props: [], description: '' }
  const map = layerRoom(4, ['sand', 'grass', 'stone', 'grass'])
  map.terrains = map.terrains.map((terrain) => ({ ...terrain, draw: terrain.id !== 'sand' }))
  const grass = layerTiles(settings, 'grass', layerColors[1])
  const stone = layerTiles(settings, 'stone', layerColors[2])
  const style = { left: 100, right: 100, drop: 0, color: '#c62079' }
  const sets = [grass, { ...grass, lower: 'sand', quarterSides: style },
    { ...stone, tiles: Object.fromEntries(tilesetMasks(16).map((mask) => [mask, stone.tiles[mask === 0 ? 0 : 15]])),
      quarterSides: { ...style, color: '#154ca4' } }]
  expect(quarterFloor(settings, map, sets)).toEqual({
    thickness: 4, styles: { grass: style, stone: { ...style, color: '#154ca4' } }
  })
  const { result: { image } } = expectLayerParity(settings, map, sets)
  const { result: { image: top } } = expectLayerParity({ ...settings, floorThickness: undefined }, map, sets)
  const edgeColors = new Set<string>()
  for (let y = 0; y < top.height; y++) for (let x = 0; x < top.width; x++) {
    const source = pixel(top, x, y)
    if (!source[3] || (y + 1 < top.height && pixel(top, x, y + 1)[3])) continue
    const cell = mapCellAt(settings, x + 0.5, y + 0.5) ?? mapCellAt(settings, x + 0.5, y)
    if (cell && map.terrain[cell[1]][cell[0]] !== 'stone' && source[0] > 150) {
      edgeColors.add(pixel(image, x, y + 1).join())
    }
  }
  expect(edgeColors.has('21,76,164,255')).toBe(true)
  expectLayerParity(settings, { ...map, heights: map.terrain.map((row, y) => row.map((_, x) => Number(x === 2 && y === 3)).join('')) }, sets)
})

it.each(['top-down', 'quarter'] as const)('freezes overlapping motion in %s and bakes both overlays elsewhere', (view) => {
  const settings: MapSettings = { size: [8, 8], tileSize: view === 'quarter' ? 10 : 16, view, tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'grass', 'sand', 'stone'])
  const moving = (id: string, first: string, second: string, alpha: number) => {
    const still = layerTiles(settings, id, first, alpha)
    // Make stone's boundary appear only in the last cut.
    if (id === 'stone') for (const mask of tilesetMasks(16)) {
      if (mask !== 15) still.tiles[mask] = still.tiles[0]
    }
    const later = layerTiles(settings, id, second, alpha)
    return { ...still, motion: { cuts: [still, still, still, later], durations: [120, 100, 160, 200] } }
  }
  const sets = [layerTiles(settings, 'sand', layerColors[0]),
    moving('grass', layerColors[1], '#bb9757', 255), moving('stone', layerColors[2], '#8599ad', 168)]
  const { result, motion } = expectLayerParity(settings, map, sets)
  const blocks = new Map<number, Uint8Array>()
  renderRoomGround(settings, map, sets, undefined, undefined, { motionOverlapBlocks: blocks })
  const w = settings.tileSize, h = mapTileHeight(settings)
  const collisionCount = [...blocks.values()].reduce((sum, block) => sum + block.reduce((n, value) => n + value, 0), 0)
  expect(result.motionOverlaps).toBe(collisionCount)
  expect(result.motionOverlaps).toBeGreaterThan(0)
  const baked = renderGroundMotion(settings, map, sets, undefined, result.image)!
  expect(baked.motion.groups.map(({ tileset }) => tileset)).toEqual(['grass', 'stone'])
  expect([Buffer.from(baked.image.data).toString('base64'), baked.motion]).toEqual(motion)
  for (const { rows, places } of baked.motion.groups) {
    for (const [left, top, row] of places) {
      const block = blocks.get(top * result.image.width + left)
      if (!block) continue
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!block[y * w + x]) continue
        for (let k = 0; k < 4; k++) expect(pixel(baked.image, x + k * w, (rows[0] + row) * h + y)[3]).toBe(0)
      }
    }
  }
})

it('keeps animations in separate areas without allocating collision blocks', () => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view: 'top-down', tilesets: [], props: [], description: '' }
  const map = layerRoom(8)
  map.terrain = map.terrain.map((row) => row.map((_, x) => x < 2 ? 'grass' : x >= 6 ? 'stone' : 'sand'))
  const sets = layerTerrains.slice(0, 3).map(({ id, color }) => {
    const still = layerTiles(settings, id, color)
    if (id === 'sand') return still
    const later = layerTiles(settings, id, '#89777f')
    return { ...still, motion: { cuts: [still, later, still, later], durations: [100, 140, 180, 200] } }
  })
  const blocks = new Map<number, Uint8Array>()
  const { result, motion } = expectLayerParity(settings, map, sets)
  renderRoomGround(settings, map, sets, undefined, undefined, { motionOverlapBlocks: blocks })
  expect(result.motionOverlaps).toBe(0)
  expect(blocks.size).toBe(0)
  const baked = renderGroundMotion(settings, map, sets)!
  expect(baked.motion.groups.map(({ tileset }) => tileset)).toEqual(['grass', 'stone'])
  expect([Buffer.from(baked.image.data).toString('base64'), baked.motion]).toEqual(motion)
})

it.each(['top-down', 'quarter'] as const)('uses overlays over a 47-tile boundary in %s view', (view) => {
  const settings: MapSettings = { size: [4, 4], tileSize: 16, view, tilesets: [], props: [], description: '' }
  const map = layerRoom(4, ['sand', 'grass', 'sand', 'stone'])
  const sand = layerTiles(settings, 'sand', '#987654')
  const sandPixels = sand.tiles[15].data
  for (let i = 0; i < sandPixels.length; i += 4) {
    if (sandPixels[i + 3]) sandPixels.set([152, 118, 84, 255], i)
  }
  const grass = layerTiles(settings, 'grass', layerColors[1])
  const stone = layerTiles(settings, 'stone', layerColors[2])
  const blob = { ...fixture(settings, 47), name: 'grass_path', upper: 'grass', lower: 'sand', lowerImage: sand.tiles[15] }
  const { result } = expectLayerParity(settings, map, [blob, grass, stone])
  const overlayOnly = renderRoomGround(settings, map, [sand, grass, stone])
  expect(Buffer.compare(Buffer.from(result.image.data), Buffer.from(overlayOnly.image.data))).toBe(0)
  expect([result.blockedCorners, result.blockedCells, result.blockedTilesets]).toEqual([0, 0, []])
  expect(result.missingOverlays).toEqual([])

  const unsupported = expectLayerParity(settings, map, [blob, stone]).result
  expect(unsupported.blockedCorners).toBeGreaterThan(0)
  expect(unsupported.blockedCells).toBeGreaterThan(0)
  expect(unsupported.blockedTilesets).toEqual([{ reason: 'layout47', name: 'grass_path' }])
  expect(unsupported.image.data).not.toEqual(result.image.data)

  const legacy = { ...map, terrainOrder: undefined }
  expect(renderRoomGround(settings, legacy, [blob, grass, stone])).toEqual(renderRoomGround(settings, legacy, [blob]))
})

it.each([['top-down', false], ['top-down', true], ['quarter', false], ['quarter', true]] as const)(
  'uses the retained 47-tile boundary material inside the lower layer in %s view (reversed pair: %s)', (view, reversed) => {
    const settings: MapSettings = { size: [8, 8], tileSize: 16, view, tilesets: [], props: [], description: '' }
    const map = layerRoom(8, ['sand', 'grass', 'sand', 'grass'])
    const sand = layerTiles(settings, 'sand', '#987654')
    const grass = layerTiles(settings, 'grass', layerColors[1])
    const pureSand = [128, 80, 48, 255], pureGrass = [32, 80, 32, 255], edge = [196, 96, 40, 255]
    const w = settings.tileSize, h = mapTileHeight(settings)
    const tile = (color: number[]) => {
      const image = roomImage(w, h)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (view !== 'quarter' || diamondPixel(x, y, w, h)) image.data.set(color, (y * w + x) * 4)
      }
      return image
    }
    const boundary = tile(pureSand)
    boundary.data.set(edge, (h / 2 * w + w / 2) * 4)
    const blob: RoomTiles = {
      layout: 47, name: 'grass_path', upper: reversed ? 'sand' : 'grass', lower: reversed ? 'grass' : 'sand',
      lowerImage: tile(reversed ? pureGrass : pureSand),
      tiles: Object.fromEntries(tilesetMasks(47).map((mask) => [mask, mask === 255 ? tile(reversed ? pureSand : pureGrass) : boundary]))
    }
    const { result } = expectLayerParity(settings, map, [blob, sand])
    const sample = (x: number, dx = 0) => {
      const [left, top] = mapCellPosition(settings, x, 3)
      return pixel(result.image, left + w / 2 + dx, top + h / 2)
    }
    const boundaryX = reversed ? 3 : 4
    expect(sample(boundaryX)).toEqual(edge)
    expect(sample(boundaryX, -1)).toEqual(pureSand)
    expect(sample(1)).toEqual(pureSand)

    const covered = renderRoomGround(settings, map, [blob, sand, grass]).image
    expect(covered).toEqual(renderRoomGround(settings, map, [sand, grass]).image)
    const sandOnly = { ...map, terrain: map.terrain.map((row) => row.map(() => 'sand')) }
    expect(renderRoomGround(settings, sandOnly, [blob, sand]).image).toEqual(renderRoomGround(settings, sandOnly, [sand]).image)
  })

it('reports mixed 47-tile and direct-material edges while keeping unsupported terrain cellwise', () => {
  const settings: MapSettings = { size: [4, 4], tileSize: 16, view: 'top-down', tilesets: [], props: [], description: '' }
  const map = layerRoom(4)
  map.terrains = map.terrains.map((terrain) => terrain.id === 'water' ? { ...terrain, material: 'water-texture' } : terrain)
  const sets = layerTerrains.slice(0, 2).map(({ id, color }) => layerTiles(settings, id, color))
  const blob = { ...fixture(settings, 47), upper: 'stone' }
  sets.push(
    { ...blob, name: 'stone_path', lower: 'sand' },
    { ...blob, name: 'stone_bank', lower: 'water' },
    { ...blob, name: 'water_path', upper: 'water', lower: 'sand' }
  )
  const direct = layerTiles(settings, 'water', layerColors[3]).tiles[15]
  const { result } = expectLayerParity(settings, map, sets, { 'water-texture': direct })
  expect(result.blockedReasons).toEqual(['directMaterial', 'layout47'])
  expect(result.blockedTilesets).toEqual([
    { reason: 'directMaterial', name: 'water-texture' },
    { reason: 'layout47', name: 'stone_bank' },
    { reason: 'layout47', name: 'stone_path' },
    { reason: 'layout47', name: 'water_path' }
  ])
  expect(result.blockedCorners).toBeGreaterThan(0)
  expect(result.blockedCells).toBeGreaterThan(0)
  expect(pixel(result.image, 50, 50)).toEqual(pixel(direct, 2, 2))
})

// Shared 47-tile layer fixtures from tools/map/tests/layer47: hand-stamped expected scenes and pre-change baselines.
interface Layer47Input {
  name: string; settings: MapSettings; map: Ground; sets: (RoomTiles & { name: string })[]
  materials: Record<string, RoomImage>
}

interface Layer47Case extends Layer47Input {
  expected: { image: RoomImage; diagnostics: Record<string, unknown>; motion: { image: RoomImage; motion: MotionFixture } | null }
}

function layer47Cases(kind: 'expected' | 'baseline'): Layer47Case[]
function layer47Cases(kind: 'motion'): Layer47Input[]
function layer47Cases(kind: 'expected' | 'baseline' | 'motion'): Layer47Input[] {
  const output = execFileSync('python3', [resolve('../tools/map/tests/layer47/cases.py'), kind], {
    timeout: 30_000, killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
  })
  return JSON.parse(output, (key, value: unknown) => {
    if (key === 'lowerEmpty' && value === false) return undefined
    if (value && typeof value === 'object' && 'width' in value && 'data' in value && typeof value.data === 'string') {
      return { ...value, data: new Uint8Array(Buffer.from(value.data, 'base64')) }
    }
    return value
  }) as Layer47Input[]
}

const expectSamePixels = (actual: RoomImage, expected: RoomImage, label: string) => {
  expect([actual.width, actual.height], label).toEqual([expected.width, expected.height])
  const mismatch = actual.data.findIndex((byte, offset) => byte !== expected.data[offset])
  const at = Math.floor(mismatch / 4)
  expect(mismatch, `${label}: first different pixel (${at % actual.width}, ${Math.floor(at / actual.width)})`).toBe(-1)
}

it.each(layer47Cases('expected').map((scene) => [scene.name, scene] as const))('draws the hand-stamped 47-tile layer scene %s', (_, scene) => {
  const { image, ...diagnostics } = renderRoomGround(scene.settings, scene.map, scene.sets, undefined, scene.materials)
  expect(diagnostics).toEqual(scene.expected.diagnostics)
  expectSamePixels(image, scene.expected.image, scene.name)
})

it.each(layer47Cases('baseline').map((scene) => [scene.name, scene] as const))('keeps the pre-change ground for the out-of-scope room %s', (_, scene) => {
  const { image, layer47, stops47, ...diagnostics } = renderRoomGround(scene.settings, scene.map, scene.sets, undefined, scene.materials)
  expect(diagnostics).toEqual(scene.expected.diagnostics)
  expect(layer47).toBeNull()
  if (!scene.map.terrainOrder) expect(stops47).toEqual([])
  expectSamePixels(image, scene.expected.image, scene.name)
  const motion = renderGroundMotion(scene.settings, scene.map, scene.sets, scene.materials)
  if (!scene.expected.motion) return expect(motion).toBeNull()
  expect(motion?.motion).toEqual(scene.expected.motion.motion)
  expectSamePixels(motion!.image, scene.expected.motion.image, `${scene.name} motion`)
})

it('names the reasons each used 47-tile pair stays out of the layers like Python', () => {
  const layered = layer47Cases('baseline').filter(({ map }) => map.terrainOrder)
  const reasons = Object.fromEntries(layered.map((scene) => {
    const { stops47 } = renderRoomGround(scene.settings, scene.map, scene.sets, undefined, scene.materials)
    expect(stops47, scene.name).toEqual(pythonGround(scene.settings, [scene.map], scene.sets, scene.materials)[0][4]?.stops47)
    return [scene.name, stops47.map(({ name, reasons }) => `${name}: ${reasons.join(' ')}`)]
  }))
  expect(reasons).toMatchObject({
    reversed: ['way: reversed'], several: ['way: several', 'ws: several'], 'several-shared-upper': ['way: several', 'gw: pure reversed several'],
    hidden: ['way: hidden'], material: ['way: material pure'], 'empty-lower': ['way: emptyLower pure translucent'],
    'translucent-tile': ['way: translucent'], 'motion-47': ['way: motion'], pure: ['way: pure'],
    'view-quarter': ['way: translucent view'], 'view-side': ['way: view'], 'covered-47': [], 'covers-only': []
  })
})

it('rejects the layered 47-tile pair if its unpainted base comes from a translucent 47-tile pair', () => {
  const { settings, map, sets } = layer47Cases('expected').find(({ name }) => name === 'a-three-sand-grass-water')!
  const [way, water] = sets
  const unpainted = { ...map, terrain: [['grass', 'grass', 'water'], ['grass', 'water', 'water'], ['water', 'water', 'water']],
    terrains: [...map.terrains, { id: 'void', name: 'void', color: '#101018' }], terrainOrder: ['void', 'sand', 'water', 'grass'] }
  const foundation = { ...way, name: 'foundation', upper: 'sand', lower: 'void' }
  expect(expectLayerParity(settings, unpainted, [foundation, way, water]).result.layer47).toBe('way')

  const upper = { ...foundation.tiles[255], data: foundation.tiles[255].data.map((byte, i) => i % 4 === 3 ? 192 : byte) }
  const translucent = { ...foundation, tiles: { ...foundation.tiles, 255: upper } }
  const { result } = expectLayerParity(settings, unpainted, [translucent, way, water])
  expect(result.layer47).toBeNull()
  expect(result.stops47).toEqual([{ name: 'way', reasons: ['translucent'] }])
  expect(result.image.data.every((byte, i) => i % 4 !== 3 || byte === 255)).toBe(true)
})

it('matches Python and keeps every layered 47-tile room seamless across random rooms', () => {
  const scenes = layer47Cases('expected')
  const sources = ['a-three-sand-grass-water', 'g-odd-variants', 'i-four-terrain-edge'].map((name) => scenes.find((scene) => scene.name === name)!)
  let seed = 7
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 2 ** 32 * n)
  }
  for (const source of sources) {
    const order = source.map.terrainOrder!
    const rooms: Ground[] = Array.from({ length: 12 }, (_, index) => {
      const [cols, rows] = [3 + random(4), 3 + random(4)]
      // Keep the original order for half the rooms; shuffle the rest, including reversed pairs.
      const shuffled = [...order]
      if (index % 2) for (let i = shuffled.length - 1; i > 0; i--) {
        const j = random(i + 1)
        const terrain = shuffled[i]
        shuffled[i] = shuffled[j]
        shuffled[j] = terrain
      }
      return { ...source.map, terrainOrder: shuffled, seed: 1 + random(9),
        terrain: Array.from({ length: rows }, () => Array.from({ length: cols }, () => order[random(order.length)])) }
    })
    const settings = (room: Ground) => ({ ...source.settings, size: [room.terrain[0].length, room.terrain.length] as [number, number] })
    expect(new Set(rooms.map((room) => settings(room).size.join())).size).toBeGreaterThan(1)
    let layeredWithAllTerrains = false
    const python = pythonGround(source.settings, rooms.map((room) => ({ ...room, size: settings(room).size })), source.sets)
    rooms.forEach((room, index) => {
      const expected = python[index]
      const { image, ...diagnostics } = renderRoomGround(settings(room), room, source.sets)
      expect(diagnostics, `${source.name} #${index}`).toEqual(expected[4])
      expect(Buffer.from(image.data).toString('base64'), `${source.name} #${index}`).toBe(expected[3])
      if (diagnostics.layer47 !== null && new Set(room.terrain.flat()).size === order.length) layeredWithAllTerrains = true
      if (diagnostics.layer47 === null || room.terrainOrder![0] !== 'sand' || source.name === 'a-three-sand-grass-water') return
      // With a cover on every upper terrain, the lowest-sand rooms leave no corner or pixel unpainted.
      expect(diagnostics.blockedCorners).toBe(0)
      expect(image.data.every((byte, offset) => offset % 4 !== 3 || byte === 255)).toBe(true)
    })
    expect(layeredWithAllTerrains, source.name).toBe(true)
  }
})

it('crops the layered 47-tile ground and marks tile masks on its pieces', () => {
  const scene = layer47Cases('expected').find(({ name }) => name === 'a-three-sand-grass-water')!
  const { settings, map, sets } = scene
  const full = renderRoomGround(settings, map, sets)
  for (const bounds of [[3, 2, 17, 21], [8, 8, 24, 24], [0, 0, 5, 5]] as const) {
    const part = renderRoomGround(settings, map, sets, undefined, undefined, { bounds: [...bounds] })
    expectSamePixels(part.image, cropGround(full.image, bounds), `bounds ${bounds.join()}`)
  }
  const picked = new Int16Array(full.image.width * full.image.height)
  renderRoomGround(settings, map, sets, picked)
  // Marker tiles of the first set are red 40 with the 47-tile mask in green, and red 41 for its lower base.
  let checked = 0
  for (let i = 0; i < picked.length; i++) {
    const [r, g] = full.image.data.subarray(i * 4, i * 4 + 2)
    if (r !== 40 && r !== 41) continue
    expect(picked[i], `pixel ${i}`).toBe(r === 40 ? g : -1)
    checked++
  }
  expect(checked).toBeGreaterThan(picked.length / 2)
})

function cropGround(image: RoomImage, [left, top, right, bottom]: readonly [number, number, number, number]): RoomImage {
  const crop = roomImage(right - left, bottom - top)
  for (let y = 0; y < crop.height; y++) {
    const start = ((y + top) * image.width + left) * 4
    crop.data.set(image.data.subarray(start, start + crop.width * 4), y * crop.width * 4)
  }
  return crop
}

it.each(layer47Cases('motion').map((scene) => [scene.name, scene] as const))(
  'crops layered 47-tile ground frame by frame and matches the Python motion bake for %s', (_, { settings, map, sets, materials }) => {
    const { result, motion } = expectLayerParity(settings, map, sets, materials)
    expect(result.layer47).toBe('way')
    expect(result.motionOverlaps).toBeGreaterThan(0)

    const used = new Map<RoomTiles, [number, number, number, number]>()
    renderRoomGround(settings, map, sets, undefined, materials, { used })
    const size = settings.tileSize
    for (const set of sets) {
      if (!set.motion) continue
      const bounds = used.get(set)!
      for (const [index, frame] of set.motion.cuts.entries()) {
        const cut = { set, frame }
        const full = renderRoomGround(settings, map, sets, undefined, materials, { cut }).image
        for (const area of [bounds, [2, 3, size + 2, size + 4], [size + 1, size + 1, 2 * size, 2 * size]] as const) {
          const part = renderRoomGround(settings, map, sets, undefined, materials, { bounds: [...area], cut }).image
          expectSamePixels(part, cropGround(full, area), `${set.name} cut ${index}, bounds ${area.join()}`)
        }
      }
    }

    const baked = renderGroundMotion(settings, map, sets, materials, result.image)!
    expect(baked.motion.groups.map(({ tileset }) => tileset)).toEqual(['rcov', 'wcov'])
    expect([Buffer.from(baked.image.data).toString('base64'), baked.motion]).toEqual(motion)
  })

it.each(['side', 'top-down', 'quarter'] as const)('ignores a hidden repeat beneath a 47-tile overlay replacement in %s', view => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view, tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'grass', 'sand', 'grass'])
  const terrains = map.terrains.map(t => t.id === 'sand' ? { ...t, draw: false as const, material: 'repeat' } : t)
  const sets = [{ ...fixture(settings, 47), name: 'path', upper: 'grass', lower: 'sand' }, layerTiles(settings, 'grass', layerColors[1])]
  const repeat = roomImage(16, 16)
  repeat.data.fill(255)
  const { result } = expectLayerParity(settings, { ...map, terrains }, sets, { repeat })
  expect(result.blockedCorners).toBe(0)
  expect(result).toEqual(renderRoomGround(settings, { ...map, terrains }, sets))
})

it('preserves rectangular quarter tiles outside the corner layer footprint', () => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view: 'quarter', tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'grass', 'sand', 'grass'])
  const pair = { ...fixture(settings, 16), upper: 'grass', lower: 'sand' }
  for (const tile of [...Object.values(pair.tiles), pair.lowerImage]) {
    for (let i = 3; i < tile.data.length; i += 4) tile.data[i] = 255
  }
  const legacy = renderRoomGround(settings, { terrains: map.terrains, terrain: map.terrain }, [pair])
  const { result } = expectLayerParity(settings, map, [pair])
  expect(pixel(legacy.image, 57, 0)[3]).toBe(255)
  expect(result.image.data.filter((value, i) => value !== legacy.image.data[i]).length).toBe(0)
})

it.each([[10, 1496], [8, 1024]])('composites a translucent quarter overlay once at tile width %i', (tileSize, painted) => {
  const settings: MapSettings = { size: [8, 8], tileSize, view: 'quarter', tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'sand', 'sand', 'sand'])
  const sand = layerTiles(settings, 'sand', layerColors[0], 128)
  const grass = layerTiles(settings, 'grass', layerColors[1])
  for (const set of tileSize === 8 ? [sand] : [sand, layerPair(grass, sand, 0)]) {
    const { result } = expectLayerParity(settings, map, [set])
    const alpha = result.image.data.filter((value, i) => i % 4 === 3 && value > 0)
    expect(alpha.length).toBe(painted)
    expect(alpha.filter(value => value !== 128).length, set.name).toBe(0)
  }
})

it('preserves the cell and corner blend of an existing 8×4 translucent quarter pair', () => {
  const settings: MapSettings = { size: [8, 8], tileSize: 8, view: 'quarter', tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'sand', 'sand', 'sand'])
  const pair = layerPair(layerTiles(settings, 'grass', layerColors[1]), layerTiles(settings, 'sand', layerColors[0], 128), 0)
  const legacy = renderRoomGround(settings, { terrains: map.terrains, terrain: map.terrain }, [pair])
  const { result } = expectLayerParity(settings, map, [pair])
  expect(result.image.data.filter((value, i) => i % 4 === 3 && value === 192)).toHaveLength(1024)
  expectSamePixels(result.image, legacy.image, 'no shared edges at even height')
})

const moving = (first: RoomTiles & { name: string }, last: RoomTiles) =>
  ({ ...first, motion: { cuts: [first, first, first, last], durations: [120, 100, 160, 200] } })

it('keeps the same cliff masks in still and animated ground cuts', () => {
  const { settings, map, sets: [sand, grass] } = stepEdge(5)
  const later = stepEdge(5).sets[1]
  for (const tile of Object.values(later.tiles)) {
    for (let i = 0; i < tile.data.length; i += 4) if (tile.data[i + 3]) tile.data[i] = 80
  }
  const sets = [sand, moving(grass, later)]
  const { result, motion } = expectLayerParity(settings, map, sets)
  const baked = renderGroundMotion(settings, map, sets, undefined, result.image)!
  expect(baked.motion.groups).toHaveLength(1)
  expect([Buffer.from(baked.image.data).toString('base64'), baked.motion]).toEqual(motion)
})

it.each(['side', 'top-down', 'quarter'] as const)('keeps moving pairs and covers disjoint in Godot draw order in %s', view => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view, tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'grass', 'sand', 'stone'])
  const pair = (upper: string, lower: string) =>
    layerPair(layerTiles(settings, 'grass', upper), layerTiles(settings, 'sand', lower), 0)
  const cover = (color: string) => {
    const set = layerTiles(settings, 'stone', color, 128)
    // Leave an opaque interior that must keep moving away from the shared edge.
    set.tiles[15] = layerTiles(settings, 'stone', color).tiles[15]
    return set
  }
  const sets = [moving(pair(layerColors[1], layerColors[0]), pair('#ad564c', '#896154')),
    moving(cover(layerColors[2]), cover('#324d62'))]
  const { result, motion } = expectLayerParity(settings, map, sets)
  const baked = renderGroundMotion(settings, map, sets, undefined, result.image)!
  expect([Buffer.from(baked.image.data).toString('base64'), baked.motion]).toEqual(motion)
  expect(baked.motion.groups.map(group => group.tileset)).toEqual(['grass_sand', 'stone'])
  const w = settings.tileSize, h = mapTileHeight(settings)
  const drawn = new Set<number>()
  let covered = 0
  for (const { rows, places, durations } of baked.motion.groups) {
    const group = new Set<number>()
    for (const [left, top, row] of places) {
      for (let k = 0; k < durations.length; k++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (pixel(baked.image, x + k * w, (rows[0] + row) * h + y)[3]) group.add((top + y) * result.image.width + left + x)
      }
    }
    for (const i of group) {
      if (drawn.has(i)) covered++
      drawn.add(i)
    }
  }
  // These pixels were drawn twice in the atlas before paired layers participated in overlap checks.
  expect(covered).toBe(0)
  expect(result.motionOverlaps).toBe({ side: 939, 'top-down': 896, quarter: 224 }[view])
})

it('tracks an animated unpainted 47-tile foundation under a moving cover', () => {
  const { settings, map, sets } = layer47Cases('expected').find(({ name }) => name === 'a-three-sand-grass-water')!
  const [way] = sets
  const room = { ...map, terrain: [['grass', 'grass', 'water'], ['grass', 'water', 'water'], ['water', 'water', 'water']],
    terrains: [...map.terrains, { id: 'void', name: 'void', color: '#101018' }], terrainOrder: ['void', 'sand', 'water', 'grass'] }
  const foundation = { ...way, name: 'foundation', upper: 'sand', lower: 'void' }
  const later = { ...foundation, tiles: { ...foundation.tiles, 255: layerTiles(settings, 'sand', '#607890').tiles[15] } }
  const water = layerTiles(settings, 'water', layerColors[3], 128)
  const { result } = expectLayerParity(settings, room, [moving(foundation, later), way,
    moving(water, layerTiles(settings, 'water', '#487890', 128))])
  expect(result.layer47).toBe('way')
  expect(result.motionOverlaps).toBeGreaterThan(0)
})

it('discards the motion of a cell replaced by an overlay next to hidden terrain', () => {
  const settings: MapSettings = { size: [8, 8], tileSize: 16, view: 'top-down', tilesets: [], props: [], description: '' }
  const map = layerRoom(8, ['sand', 'grass', 'sand', 'grass'])
  const terrains = map.terrains.map(t => t.id === 'sand' ? { ...t, draw: false as const } : t)
  const pair = (color: string) => layerPair(layerTiles(settings, 'grass', color), layerTiles(settings, 'sand', layerColors[0]), 0)
  const { result } = expectLayerParity(settings, { ...map, terrains }, [
    moving(pair(layerColors[1]), pair('#ad564c')),
    moving(layerTiles(settings, 'grass', layerColors[2]), layerTiles(settings, 'grass', '#324d62'))])
  expect(result.motionOverlaps).toBe(0)
})

function movingWater() {
  const size = 8, tileSize = 16
  const settings: MapSettings = { size: [size, size], tileSize, view: 'top-down', tilesets: [], props: [], description: '' }
  const map = layerRoom(size, ['sand', 'water', 'sand', 'water'])
  map.terrain[size - 1][size / 2 - 1] = 'water'
  const sand = layerTiles(settings, 'sand', layerColors[0])
  const pair = (color: string) => layerPair(layerTiles(settings, 'grass', color), sand, 0)
  const cover = (color: string) => {
    const set = layerTiles(settings, 'water', color, 128)
    set.tiles[15] = layerTiles(settings, 'water', color).tiles[15]
    return set
  }
  const sets = [moving(pair(layerColors[1]), pair('#ad564c')), moving(cover(layerColors[3]), cover('#324d62'))]
  return { settings, map, sets }
}

it('keeps water moving over static parts of a moving pair', () => {
  const { settings, map, sets } = movingWater()
  // The eight boundary tiles have 126 water pixels each. The rest are fully underwater or dry.
  for (const frame of new Set(sets[1].motion.cuts)) {
    const color = frame.tiles[15].data.slice(0, 4)
    color[3] = 128
    for (const mask of [4, 6, 14]) {
      const data = frame.tiles[mask].data
      data.fill(0)
      if (mask !== 4) for (let i = 0; i < 126; i++) data.set(color, i * 4)
    }
  }
  const { result } = expectLayerParity(settings, map, sets)
  const baked = renderGroundMotion(settings, map, sets)!
  const [water] = baked.motion.groups
  let count = 0
  for (const [, , row] of water.places) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (pixel(baked.image, x, (water.rows[0] + row) * 16 + y)[3]) count++
    }
  }
  expect([water.tileset, count, result.motionOverlaps]).toEqual(['water', 8304, 0])
})

it('renders the still without sampling motion cuts on every terrain edit', () => {
  const { settings, map, sets } = movingWater()
  let reads = 0
  for (const { motion } of sets) {
    const cuts = motion.cuts
    Object.defineProperty(motion, 'cuts', { get() { reads++; return cuts } })
  }
  expect(renderRoomGround(settings, map, sets).image.width).toBe(128)
  expect(reads).toBe(0)
})

it('locates overlapping motion by cell and tileset in both renderers', () => {
  const { settings, map, sets } = movingWater()
  sets[0].motion.cuts[3] = layerPair(layerTiles(settings, 'grass', layerColors[1]), layerTiles(settings, 'sand', '#895f40'), 0)
  const { result } = expectLayerParity(settings, map, sets)
  expect(result.motionOverlapCells).toContainEqual({ cell: [4, 0], tilesets: ['grass_sand', 'water'] })
})
