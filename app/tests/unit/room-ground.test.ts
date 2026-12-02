import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { mapCanvas, mapTileHeight, type MapSettings, type MapV2 } from '../../src/shared/maker/map'
import { compositeRoomImage, renderRoomGround, roomImage, type RoomImage, type RoomTiles } from '../../src/shared/maker/roomGround'
import { chooseTilesetVariant, diamondPixel, tilesetMasks, type TilesetLayout } from '../../src/shared/maker/tileset'

import { roomResources } from '../../src/main/maker/roomResources'
import { copyRoomExample, roomTiles } from '../fixtures/rooms'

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

type Ground = Pick<MapV2, 'terrain' | 'terrains'> & Partial<Pick<MapV2, 'seed'>>

function pythonGround(settings: MapSettings, cases: Ground[], sets: RoomTiles[]) {
  const encode = (image: RoomImage) => ({ ...image, data: Buffer.from(image.data).toString('base64') })
  return JSON.parse(execFileSync('python3', ['-c', [
    'import base64, json, sys',
    'from PIL import Image',
    'from map_geometry import render_ground',
    'def image(d): return Image.frombytes("RGBA", (d["width"], d["height"]), base64.b64decode(d["data"]))',
    's, maps, sets = json.load(sys.stdin)',
    'for t in sets:',
    '    t["tiles"] = {int(k): image(v) for k, v in t["tiles"].items()}',
    '    t["lowerImage"] = image(t["lowerImage"])',
    '    for v in t.get("variants", {}).values(): v["images"] = [image(i) for i in v["images"]]',
    'def draw(m):',
    '    img, missing, junctions = render_ground(s, m["terrain"], m["terrains"], sets, m.get("seed", 1))',
    '    return [list(img.size), missing, junctions, base64.b64encode(img.tobytes()).decode()]',
    'print(json.dumps([draw(m) for m in maps]))'
  ].join('\n')], {
    timeout: 30_000, killSignal: 'SIGKILL',
    input: JSON.stringify([settings, cases, sets.map((set) => ({
      ...set, variants: set.variants && {
        upper: { ...set.variants.upper, images: set.variants.upper.images.map(encode) },
        lower: { ...set.variants.lower, images: set.variants.lower.images.map(encode) }
      }, lowerImage: encode(set.lowerImage), tiles: Object.fromEntries(Object.entries(set.tiles).map(([key, tile]) => [key, encode(tile)]))
    }))]),
    env: { ...process.env, PYTHONPATH: resolve('../tools/make') }, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
  })) as [number[], MapV2['missingTilesets'], number, string][]
}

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

it('renders registered pixels when maker and registered tilesets differ', () => {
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
      input: JSON.stringify(settings), env: { ...process.env, PYTHONPATH: resolve('../tools/make') }, encoding: 'utf8'
    })
    const { upper, lower, terrains, terrain, ground } = JSON.parse(python) as Pick<MapV2, 'terrains' | 'terrain'> & {
      upper: string; lower: string; ground: string
    }
    const drawn = renderRoomGround(settings, { terrains, terrain }, [{ ...ts, upper, lower }])
    expect(ts.lowerImage.data[(y * settings.tileSize + x) * 4]).toBe(registered.data[pixel * 4])
    expect(Buffer.from(drawn.image.data)).not.toEqual(Buffer.from(ground, 'base64'))
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
