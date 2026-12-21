import { expect, it } from 'vitest'
import type { MapSettings } from '../../src/shared/maker/map'
import type { RoomPlacement, RoomSnapshot } from '../../src/shared/maker/room'
import { renderRoomGround, roomImage } from '../../src/shared/maker/roomGround'
import { moveTerrainInOrder } from '../../src/shared/maker/terrainOrder'
import { tilesetMasks } from '../../src/shared/maker/tileset'
import { blockedNotice, overlayBlockCells } from '../../src/renderer/assets/maker/RoomEditor'

const tile = (layout: 16 | 47, displayName: string, lowerEmpty?: true): RoomSnapshot['tiles'][string] => {
  const image = roomImage(8, 8)
  image.data.fill(255)
  return { layout, upper: 'u', lower: lowerEmpty ? 'words:빈 곳' : 'l', displayName, lowerImage: image,
    tiles: Object.fromEntries(tilesetMasks(layout).map((mask) => [mask, image])), lowerEmpty }
}
const tiles: RoomSnapshot['tiles'] = { way: tile(47, '잔디길'), sandCover: tile(16, '모래 덮개', true) }
const room = (terrainOrder: string[], extra: Partial<RoomPlacement> = {}) => ({
  size: [2, 2],
  terrain: [['grass', 'grass'], ['sand', 'sand']],
  terrains: [
    { id: 'grass', name: 'grass', label: '풀밭', color: '#40a040', pass: 'walk' },
    { id: 'sand', name: 'sand', label: '모래', color: '#c0a060', pass: 'walk' }
  ],
  tilesets: [{ name: 'way', upper: 'grass', lower: 'sand' }], terrainOrder, ...extra
}) as unknown as RoomPlacement
const previewFor = (map: RoomPlacement, images = tiles) => {
  const settings: MapSettings = { size: map.size, tileSize: 8, view: 'top-down', tilesets: [], props: [], description: '' }
  const sets = map.tilesets.map((link) => ({ ...images[link.name], ...link }))
  return { settings, sets }
}

it('names the overlay of the side that is above in the layer order now (W84 리뷰)', () => {
  expect(blockedNotice('layout47', 'way', tiles, room(['sand', 'grass']), undefined))
    .toBe('「잔디길」(47장)은 층으로 겹치지 않음 · 풀밭 덮개 타일셋을 연결하면 그 경계는 덮개로 그림')
  // The tileset's upper side 풀밭 is below 모래 in this room: the edge needs a 모래 overlay, not a 풀밭 one.
  expect(blockedNotice('layout47', 'way', tiles, room(['grass', 'sand']), undefined))
    .toBe('「잔디길」(47장)은 층으로 겹치지 않음 · 모래 덮개 타일셋을 연결하면 그 경계는 덮개로 그림')
})

it('asks for no overlay the room already links, and says a repeated material keeps the edge (W84 리뷰)', () => {
  const covered = room(['grass', 'sand'], { tilesets: [{ name: 'way', upper: 'grass', lower: 'sand' }, { name: 'sandCover', upper: 'sand', lower: null }] })
  expect(blockedNotice('layout47', 'way', tiles, covered, undefined)).toBe('「잔디길」(47장)은 층으로 겹치지 않음')
  const textured = room(['sand', 'grass'])
  textured.terrains[1] = { ...textured.terrains[1], material: 'stone' }
  expect(blockedNotice('layout47', 'way', tiles, textured, { stone: roomImage(1, 1) }))
    .toBe('「잔디길」(47장)은 층으로 겹치지 않음 · 반복 재질 지형 「모래」 때문에 덮개로 못 바꿈')
  // A material the game does not have draws nothing, so the overlay can still take the edge.
  expect(blockedNotice('layout47', 'way', tiles, textured, {}))
    .toBe('「잔디길」(47장)은 층으로 겹치지 않음 · 풀밭 덮개 타일셋을 연결하면 그 경계는 덮개로 그림')
})

it('advises the one layer step the room can take when a 47-piece tileset stays out for a single reason (W86)', () => {
  const title = '「잔디길」(47장)은 층으로 겹치지 않음'
  const reversed = room(['grass', 'sand'])
  expect(blockedNotice('layout47', 'way', tiles, reversed, undefined, ['reversed'], previewFor(reversed)))
    .toBe(`${title} · 층 순서에서 「풀밭」 지형을 「모래」 바로 위로 옮기면 겹쳐 그림`)
  expect(blockedNotice('layout47', 'way', tiles, room(['sand', 'grass']), undefined, ['several']))
    .toBe(`${title} · 47장은 한 방에 하나만 겹침 · 풀밭 덮개 타일셋을 연결하면 그 경계는 덮개로 그림`)
  const covered = room(['sand', 'grass'], { tilesets: [{ name: 'way', upper: 'grass', lower: 'sand' }, { name: 'sandCover', upper: 'grass', lower: null }] })
  expect(blockedNotice('layout47', 'way', tiles, covered, undefined, ['several'])).toBe(`${title} · 47장은 한 방에 하나만 겹침`)
  // Two reasons, or a reason the order cannot fix, keep the overlay advice: moving the layer would not be enough.
  expect(blockedNotice('layout47', 'way', tiles, room(['grass', 'sand']), undefined, ['emptyLower', 'reversed']))
    .toBe(`${title} · 모래 덮개 타일셋을 연결하면 그 경계는 덮개로 그림`)
  expect(blockedNotice('layout47', 'way', tiles, room(['sand', 'grass']), undefined, ['view']))
    .toBe(`${title} · 풀밭 덮개 타일셋을 연결하면 그 경계는 덮개로 그림`)
  // The advice reads the actual pair, including unlocalized asset names.
  const swapped = room(['sand', 'grass'], { tilesets: [{ name: 'way', upper: 'sand', lower: 'grass' }] })
  swapped.terrains = swapped.terrains.map((terrain) => ({ ...terrain, label: terrain.id === 'sand' ? 'stone' : 'grass' }))
  expect(blockedNotice('layout47', 'way', tiles, swapped, undefined, ['reversed'], previewFor(swapped)))
    .toBe(`${title} · 층 순서에서 「stone」 지형을 「grass」 바로 위로 옮기면 겹쳐 그림`)
})

it('checks if moving the reversed layer exposes a second 47-piece candidate', () => {
  const terrainOrder = ['grass', 'water', 'sand']
  const map = room(terrainOrder)
  map.terrain[1][0] = 'water'
  map.terrains.push({ id: 'water', name: 'water', color: '#5088c8', pass: 'block' })
  map.tilesets.push({ name: 'bank', upper: 'grass', lower: 'water' }, { name: 'waterCover', upper: 'water', lower: null })
  const images = { ...tiles, bank: tile(47, '물가'), waterCover: tile(16, '물 덮개', true) }
  const preview = previewFor(map, images)
  const current = renderRoomGround(preview.settings, map, preview.sets)
  expect(current.stops47).toEqual([{ name: 'way', reasons: ['reversed'] }])

  const movedOrder = moveTerrainInOrder(terrainOrder, map.terrains, 'grass', terrainOrder.indexOf('sand'))
  expect(movedOrder).toEqual(['water', 'sand', 'grass'])
  const moved = renderRoomGround(preview.settings, { ...map, terrainOrder: movedOrder }, preview.sets)
  expect(moved.layer47).toBeNull()
  expect(moved.stops47.filter(({ reasons }) => reasons.includes('several')).map(({ name }) => name)).toEqual(['way', 'bank'])
  const otherOrder = moveTerrainInOrder(terrainOrder, map.terrains, 'sand', terrainOrder.indexOf('grass'))
  expect(otherOrder).toEqual(['sand', 'grass', 'water'])
  expect(renderRoomGround(preview.settings, { ...map, terrainOrder: otherOrder }, preview.sets).layer47).toBe('way')
  expect(blockedNotice('layout47', 'way', images, map, undefined, current.stops47[0].reasons, preview))
    .toBe('「잔디길」(47장)은 층으로 겹치지 않음 · 층 순서에서 「모래」 지형을 「풀밭」 바로 아래로 옮기면 겹쳐 그림')
})

it('counts as color blocks only the overlay cells the ground leaves as blocks: no repeated material, no hidden terrain (W84 리뷰)', () => {
  const map = {
    terrain: [['grass', 'grass', 'sand'], ['grass', 'sand', 'sand']],
    terrains: [
      { id: 'grass', name: 'grass', color: '#40a040', pass: 'walk' },
      { id: 'sand', name: 'sand', color: '#c0a060', pass: 'walk' }
    ],
    tilesets: [{ name: 'sandCover', upper: 'grass', lower: null }]
  } as unknown as RoomPlacement
  expect(overlayBlockCells(map, tiles, undefined)).toBe(3)
  expect(overlayBlockCells({ ...map, terrainOrder: ['sand', 'grass'] }, tiles, undefined)).toBe(0)
  const textured = { ...map, terrains: [{ ...map.terrains[0], material: 'stone' }, map.terrains[1]] }
  expect(overlayBlockCells(textured, tiles, { stone: roomImage(1, 1) })).toBe(0)
  // A material the game does not have draws nothing: the cells stay blocks.
  expect(overlayBlockCells(textured, tiles, {})).toBe(3)
  expect(overlayBlockCells({ ...map, terrains: [{ ...map.terrains[0], draw: false }, map.terrains[1]] }, tiles, undefined)).toBe(0)
})
