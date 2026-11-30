import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { mapTileHeight, type MapSettings, type MapV2 } from '../../src/shared/maker/map'
import { renderRoomGround, roomImage, type RoomImage, type RoomTiles } from '../../src/shared/maker/roomGround'
import { diamondPixel, tilesetMasks, type TilesetLayout } from '../../src/shared/maker/tileset'

import { roomResources } from '../../src/main/maker/roomResources'
import { copyRoomExample, roomTiles } from '../fixtures/rooms'

const ids = ['🌋', 'stone', '\uE000']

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

function pythonGround(settings: MapSettings, cases: Pick<MapV2, 'terrain' | 'terrains'>[], sets: RoomTiles[]) {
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
    'def draw(m):',
    '    img, missing, junctions = render_ground(s, m["terrain"], m["terrains"], sets)',
    '    return [list(img.size), missing, junctions, base64.b64encode(img.tobytes()).decode()]',
    'print(json.dumps([draw(m) for m in maps]))'
  ].join('\n')], {
    input: JSON.stringify([settings, cases, sets.map((set) => ({
      ...set, lowerImage: encode(set.lowerImage), tiles: Object.fromEntries(Object.entries(set.tiles).map(([key, tile]) => [key, encode(tile)]))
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
