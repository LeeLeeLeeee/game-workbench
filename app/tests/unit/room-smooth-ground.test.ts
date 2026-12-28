import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { type MapSettings } from '../../src/shared/maker/map'
import { renderRoomGround, roomImage, type RoomImage, type RoomTiles } from '../../src/shared/maker/roomGround'
import { diamondPixel, readTilesetOutput, tileEntries, tilesetMasks, type TilesetSettings } from '../../src/shared/maker/tileset'

const settings: MapSettings = { view: 'quarter', size: [8, 8], tileSize: 8, tilesets: [], props: [], description: '' }
const light = Array.from({ length: 64 * 32 }, (_, i) => i % 33 - 16)
const terrains = ['path', 'grass', 'stone'].map(id => ({ id, name: id, color: '#ffffff', pass: 'walk' as const }))
const terrain = Array.from({ length: 8 }, (_, j) => Array.from({ length: 8 }, (_, i) => i === j ? 'path' : 'grass'))
function tile(n: number) {
  const image = roomImage(8, 4)
  for (let i = 0; i < 32; i++) {
    if (diamondPixel(i % 8, i >> 3, 8, 4)) image.data.set([n, 128, 250, 255], i * 4)
  }
  return image
}
const pixel: RoomTiles = { layout: 47, upper: 'path', lower: 'grass', lowerImage: tile(4),
  tiles: Object.fromEntries(tilesetMasks(47).map(mask => [mask, tile(mask)])) }
const smooth: RoomTiles = { ...pixel, display: 'smooth', light }
function crop(image: RoomImage, x: number, y: number, w: number, h: number) {
  return Buffer.concat(Array.from({ length: h }, (_, i) => {
    const start = ((y + i) * image.width + x) * 4
    return image.data.subarray(start, start + 4 * w)
  }))
}

it('accepts the paired smooth flag and 64×32 signed light only on still quarter blobs', () => {
  const words = { source: 'words' as const, description: 'grass' }
  const spec: TilesetSettings = { tileSize: 8, layout: 47, view: 'quarter', upper: words, lower: words }
  const raw = { ...spec, version: 1, columns: 8, tileWidth: 8, tileHeight: 4, tiles: tileEntries(spec), pairs: 0, mismatches: [] }
  const lit = { ...raw, display: 'smooth', light }
  expect(readTilesetOutput(raw, spec)).toEqual(raw)
  expect(readTilesetOutput(lit, spec)).toEqual(lit)
  for (const change of [{ display: undefined }, { light: undefined }, { light: light.slice(1) }, { motion: {} },
    ...[-17, 17, 0.5, '1'].map(n => ({ light: [n, ...light.slice(1)] }))]) {
    expect(readTilesetOutput({ ...lit, ...change }, spec)).toBeNull()
  }
})

it('keeps the pre-change pixel bake byte for byte and explains mixed floors', () => {
  const map = { terrain, terrains }
  const original = renderRoomGround(settings, map, [pixel]).image
  expect(createHash('sha256').update(original.data).digest('hex')).toBe('548d4bfabc083902e2fc5af6ee691b565ac73bd804cebfa3f8b5b58076d8e3c5')
  const stone = { ...pixel, upper: 'stone' }
  expect(renderRoomGround(settings, map, [smooth, stone]).image.display).toBe('smooth')
  expect(renderRoomGround(settings, map, [stone, { ...pixel, lower: 'stone' }, smooth]).smoothStop).toBe('mixed')
  const mixed = { terrains, terrain: terrain.map(row => ['stone', ...row.slice(1)]) }
  const result = renderRoomGround(settings, mixed, [smooth, stone])
  expect(result.smoothStop).toBe('mixed')
  expect(result.image).toEqual(renderRoomGround(settings, mixed, [pixel, stone]).image)
})

it('lights raised tiles and stairs but only fades the flat part of the outside edge', () => {
  const map = { terrain, terrains, heights: ['10000000', ...Array<string>(7).fill('00000000')],
    stairs: [{ cell: [1, 0] as [number, number], up: 'W' as const }] }
  const raised = renderRoomGround(settings, map, [smooth])
  const original = renderRoomGround(settings, map, [pixel]).image
  expect(raised.smoothStop).toBeUndefined()
  expect(raised.image.display).toBe('smooth')
  const corner = (i: number) => 4 * (2 * i * raised.image.width + 32 + 4 * i)
  expect(raised.image.data[corner(0) + 1]).toBe(original.data[corner(0) + 1] + light[32])
  expect([0, 1, 2].map(i => raised.image.data[corner(i) + 3])).toEqual([255, 255, 64])
})

it('lights smooth pairs once in tileset order, regardless of the first visible terrain', () => {
  const stone = { ...smooth, upper: 'stone', light: light.map(n => -n) }
  const mixed = { terrains, terrain: terrain.map(row => ['stone', 'grass', ...row.slice(2)]) }
  const lit = renderRoomGround(settings, mixed, [smooth, stone])
  expect(lit.image.display).toBe('smooth')
  expect(lit.image).toEqual(renderRoomGround(settings, mixed, [smooth, { ...stone, light }]).image)
  expect(lit.image.data).not.toEqual(renderRoomGround(settings, mixed, [stone, smooth]).image.data)
})

it('goes back to pixels when a cell beside a hidden terrain stays a color block', () => {
  const beside = { terrain: terrain.map(() => ['path', ...Array<string>(6).fill('grass'), 'void']), terrains: [...terrains, { id: 'void', name: 'void', color: '#000000', draw: false }] }
  const plain = renderRoomGround(settings, beside, [smooth])
  expect(plain.smoothStop).toBe('mixed')
  expect(plain.image).toEqual(renderRoomGround(settings, beside, [pixel]).image)
  const layered = { ...beside, terrainOrder: ['void', 'grass', 'path', 'stone'] }
  expect(renderRoomGround(settings, layered, [smooth]).image.display).toBe('smooth')
})

it('samples the same light across a crop and after extending both dimensions', () => {
  const full = renderRoomGround(settings, { terrain, terrains }, [smooth]).image
  expect(full.display).toBe('smooth')
  const partial = renderRoomGround(settings, { terrain, terrains }, [smooth], undefined, undefined,
    { bounds: [7, 5, 50, 21] }).image
  expect(Buffer.from(partial.data)).toEqual(crop(full, 7, 5, 43, 16))
  const larger = renderRoomGround({ ...settings, size: [10, 10] }, {
    terrains, terrain: [...terrain.map(row => [...row, 'grass', 'grass']), ...Array.from({ length: 2 }, () => Array<string>(10).fill('grass'))]
  }, [smooth]).image
  expect(crop(larger, 24, 8, 32, 14)).toEqual(crop(full, 16, 8, 32, 14))
  const base = renderRoomGround(settings, { terrain, terrains }, [pixel]).image
  const p = 4 * (8 * full.width + 32)
  expect(full.data[p + 1]).toBe(base.data[p + 1] + light[64 + 32])
  // Only the last pixels before the diamond's edge let the outside floor through; everything further in is as before.
  let faded = 0
  for (let i = 3; i < full.data.length; i += 4) {
    const x = (i >> 2) % full.width, y = Math.floor((i >> 2) / full.width)
    const u = 2 * x + 4 * y + 3 - 64, v = 4 * y - 2 * x + 1 + 64
    const inset = Math.min(u, 128 - u, v, 128 - v)
    const rim = inset > 0 && inset < 7
    if (rim && base.data[i]) faded++
    expect(full.data[i]).toBe(rim ? Math.round(base.data[i] * (inset + 1) / 8) : base.data[i])
  }
  expect(faded).toBeGreaterThan(0)
})

it('keeps the edge opaque where nothing continues under it, and the sides of a thick floor', () => {
  const alphas = (image: RoomImage) => new Set(image.data.filter((_, i) => i % 4 === 3))
  const busy = terrain.map((row, y) => row.map((_, x) => (x + y) % 3 ? 'grass' : 'path'))
  const copies = renderRoomGround(settings, { terrain: busy, terrains }, [smooth]).image
  expect(copies.display).toBe('smooth')
  expect(alphas(copies)).toEqual(new Set([0, 255]))
  const sides = { drop: 1, left: 80, right: 60 }
  const thick = renderRoomGround({ ...settings, floorThickness: 4 }, { terrain, terrains }, [{ ...smooth, quarterSides: sides }]).image
  const flat = renderRoomGround(settings, { terrain, terrains }, [pixel]).image
  let side = 0
  for (let y = 16; y < thick.height; y++) for (let x = 0; x < thick.width; x++) {
    const alpha = thick.data[(y * thick.width + x) * 4 + 3]
    if (!alpha) continue
    if (y >= flat.height || !flat.data[(y * flat.width + x) * 4 + 3]) side++
    // The lower half has only the lower edges, which the sides hang from.
    if (y > 18) expect(alpha).toBe(255)
  }
  expect(side).toBeGreaterThan(0)
})

it('only borrows soil from a used pair on an unconfigured smooth step', () => {
  const raised = { terrain, terrains, heights: ['10000000', ...Array<string>(7).fill('00000000')] }
  const soil = tile(197)
  for (let i = 2; i < soil.data.length; i += 4) soil.data[i] = 82
  const pair = { ...smooth, lowerImage: soil }
  const style = { left: 86, right: 66, drop: 0 }
  const cliff = (sets: RoomTiles[], floorThickness = 0) =>
    renderRoomGround({ ...settings, floorThickness }, raised, sets).image.smoothCliff
  expect(cliff([pixel])).toBeUndefined()
  expect(cliff([pair], 4)).toBeUndefined()
  expect(cliff([{ ...pair, quarterSides: style }])).toBeUndefined()
  expect(cliff([smooth, { ...pair, upper: 'stone', lower: 'sand' }])).toEqual(style)
  expect(cliff([pair])).toEqual({ ...style, color: '#c58052' })
  expect(cliff([{ ...smooth, tiles: { ...smooth.tiles, 255: soil } }])).toEqual({ ...style, color: '#c58052' })
})
