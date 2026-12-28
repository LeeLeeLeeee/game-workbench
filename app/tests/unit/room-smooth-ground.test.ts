import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { type MapSettings } from '../../src/shared/maker/map'
import { renderRoomGround, roomImage, type RoomImage, type RoomTiles } from '../../src/shared/maker/roomGround'
import { diamondPixel, readTilesetOutput, tileEntries, tilesetMasks, type TilesetSettings } from '../../src/shared/maker/tileset'

const settings: MapSettings = { view: 'quarter', size: [8, 8], tileSize: 8, tilesets: [], props: [], description: '' }
const light = Array.from({ length: 64 * 32 }, (_, i) => i % 33 - 16)
const terrains = ['path', 'grass', 'stone'].map(id => ({ id, name: id, color: '#ffffff' }))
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

it('keeps the pre-change pixel bake byte for byte and explains mixed and raised floors', () => {
  const map = { terrain, terrains }
  const original = renderRoomGround(settings, map, [pixel]).image
  expect(createHash('sha256').update(original.data).digest('hex')).toBe('548d4bfabc083902e2fc5af6ee691b565ac73bd804cebfa3f8b5b58076d8e3c5')
  const raised = renderRoomGround(settings, { ...map, heights: ['1' + '0'.repeat(7), ...Array(7).fill('00000000')] }, [smooth])
  expect(raised.smoothStop).toBe('height')
  expect(raised.image.display).toBeUndefined()
  const stone = { ...pixel, upper: 'stone' }
  expect(renderRoomGround(settings, map, [smooth, stone]).image.display).toBe('smooth')
  expect(renderRoomGround(settings, map, [stone, { ...pixel, lower: 'stone' }, smooth]).smoothStop).toBe('mixed')
  const mixed = { terrains, terrain: terrain.map(row => ['stone', ...row.slice(1)]) }
  const result = renderRoomGround(settings, mixed, [smooth, stone])
  expect(result.smoothStop).toBe('mixed')
  expect(result.image).toEqual(renderRoomGround(settings, mixed, [pixel, stone]).image)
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
  for (let i = 3; i < full.data.length; i += 4) expect(full.data[i]).toBe(base.data[i])
})
