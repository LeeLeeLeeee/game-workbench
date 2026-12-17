import { describe, expect, it } from 'vitest'
import type { MapSettings } from '../../src/shared/maker/map'
import type { RoomPlacement, RoomSnapshot } from '../../src/shared/maker/room'
import { renderRoomGround, roomImage, type RoomTiles } from '../../src/shared/maker/roomGround'
import { tilesetMasks } from '../../src/shared/maker/tileset'
import { addTilesetTerrains, tilesetLinkDefaults, tilesetPaintsCells } from '../../src/shared/maker/tilesetTerrains'

const GRASS = 'aixel:lib/11111111-1111-4111-8111-111111111111'
const LAKE = 'aixel:lib/22222222-2222-4222-8222-222222222222'
const STONE = 'aixel:lib/33333333-3333-4333-8333-333333333333'
const NAMES: Record<string, string> = { [GRASS]: '풀밭', [LAKE]: '호수', [STONE]: '돌바닥' }

function tileset(upper: string, lower: string, displayName: string): RoomSnapshot['tiles'][string] {
  const solid = (blue: number) => {
    const image = roomImage(8, 8)
    for (let i = 0; i < image.data.length; i += 4) image.data.set([40, 120, blue, 255], i)
    return image
  }
  return {
    layout: 16, upper, lower, displayName, lowerImage: solid(0),
    tiles: Object.fromEntries(tilesetMasks(16).map((mask) => [mask, solid(mask)])),
    ...(upper.startsWith('aixel:') && { materialNames: { upper: NAMES[upper], lower: NAMES[lower] } })
  }
}

const tiles: RoomSnapshot['tiles'] = {
  'grass-lake': tileset(GRASS, LAKE, '풀밭-호수'),
  'grass-stone': tileset(GRASS, STONE, '풀밭-돌바닥'),
  'stone-lake': tileset(STONE, LAKE, '돌바닥-호수'),
  'lake-grass': tileset(LAKE, GRASS, '호수-풀밭'),
  'grass-overlay': { ...tileset(GRASS, 'words:빈 곳', '풀밭 덮개'), lowerEmpty: true },
  'stone-overlay': { ...tileset(STONE, 'words:빈 곳', '돌바닥 덮개'), lowerEmpty: true },
  mud: tileset('words:진흙', 'words:물', '진흙-물')
}

const room = (): RoomPlacement => ({
  terrain: Array.from({ length: 8 }, () => Array<string>(8).fill('color:0')),
  terrains: [{ id: 'color:0', name: '바탕', color: '#000000', pass: 'walk' }], tilesets: []
}) as unknown as RoomPlacement

function add(current: RoomPlacement, name: string) {
  const result = addTilesetTerrains(current, name, tiles)
  if (!result || 'problem' in result) throw new Error(result ? result.problem : 'no result')
  return result
}

it.each([
  { view: 'top-down', hidden: false, lower: null },
  { view: 'quarter', hidden: true, lower: null },
  { view: 'side', hidden: false, lower: null },
  { view: 'side', hidden: true, lower: 'color:0' }
] as const)('adds two $view overlays without duplicating empty terrain (hidden: $hidden)', ({ view, hidden, lower }) => {
  const start = room()
  const placement = { ...start, view, terrains: [{ ...start.terrains[0], draw: !hidden }], terrainOrder: ['color:0'] }
  const first = add(placement, 'grass-overlay')
  const second = add(first.placement, 'stone-overlay')
  expect(second.placement.terrains.map(({ id }) => id)).toEqual(['color:0', GRASS, STONE])
  expect(second.placement.terrainOrder).toEqual(['color:0', GRASS, STONE])
  expect(second.placement.tilesets).toEqual([
    { name: 'grass-overlay', upper: GRASS, lower }, { name: 'stone-overlay', upper: STONE, lower }
  ])
})

describe('M54 타일셋으로 새 지형: 같은 재질의 지형을 함께 쓴다', () => {
  it('풀밭–호수 다음 풀밭–돌바닥은 풀밭 지형을 함께 쓰고, 칠해도 막힌 칸이 없다', () => {
    const first = add(room(), 'grass-lake')
    expect(first.placement.terrains.slice(1).map(({ id, name }) => [id, name])).toEqual([[GRASS, '풀밭'], [LAKE, '호수']])
    expect(first).toMatchObject({ brush: GRASS, status: null })
    const second = add(first.placement, 'grass-stone')
    expect(second.placement.terrains.map(({ id }) => id)).toEqual(['color:0', GRASS, LAKE, STONE])
    expect(second.placement.tilesets).toEqual([{ name: 'grass-lake', upper: GRASS, lower: LAKE }, { name: 'grass-stone', upper: GRASS, lower: STONE }])
    expect(second.status).toBe('「풀밭」 지형을 함께 씁니다.')
    expect(second.brush).toBe(STONE)
    // Grass everywhere, a lake and a stone patch apart: every boundary is grass–lake or grass–stone.
    const terrain = Array.from({ length: 8 }, () => Array<string>(8).fill(GRASS))
    terrain[1][1] = terrain[1][2] = LAKE
    terrain[5][5] = terrain[6][5] = STONE
    const settings: MapSettings = { size: [8, 8], tileSize: 8, view: 'top-down', tilesets: [], props: [], description: '' }
    const sets: RoomTiles[] = second.placement.tilesets.map((link) => ({ ...tiles[link.name], upper: link.upper, lower: link.lower }))
    const ground = renderRoomGround(settings, { terrain, terrains: second.placement.terrains }, sets)
    expect(ground.missingTilesets ?? []).toEqual([])
    expect(ground.junctions).toBe(0)
  })

  it('두 쪽 모두 있는 지형이면 새 지형 없이 둘을 알리고 붓은 위 지형', () => {
    const both = add(add(add(room(), 'grass-lake').placement, 'grass-stone').placement, 'stone-lake')
    expect(both.placement.terrains).toHaveLength(4)
    expect(both.placement.tilesets.at(-1)).toEqual({ name: 'stone-lake', upper: STONE, lower: LAKE })
    expect(both.status).toBe('「돌바닥」, 「호수」 지형을 함께 씁니다.')
    expect(both.brush).toBe(STONE)
  })

  it('같은 두 지형에 교체를 제안하고 새 타일셋의 위·아래에 맞춰 기존 지형을 연결한다', () => {
    const linked = add(add(room(), 'grass-lake').placement, 'grass-stone').placement
    const current = { ...linked, terrain: [[GRASS, LAKE, STONE]], unusedTilesets: ['lake-grass', 'mud'] }
    const result = addTilesetTerrains(current, 'lake-grass', tiles)
    expect(result).toMatchObject({
      problem: '「풀밭-호수」 타일셋이 이미 「호수」, 「풀밭」 두 지형 사이를 칠합니다. 같은 두 지형에는 타일셋 하나만 씁니다.',
      replacement: { from: '풀밭-호수', to: '호수-풀밭' }
    })
    if (!result || !('problem' in result) || !result.replacement) throw new Error('no replacement')
    const { placement } = result.replacement
    expect(placement.terrains).toBe(current.terrains)
    expect(placement.terrain).toBe(current.terrain)
    expect(placement.tilesets).toEqual([{ name: 'lake-grass', upper: LAKE, lower: GRASS }, linked.tilesets[1]])
    expect(placement.unusedTilesets).toEqual(['mud', 'grass-lake'])
    expect(current.tilesets[0]).toEqual({ name: 'grass-lake', upper: GRASS, lower: LAKE })
  })

  it('예전 지형 id로 이어 둔 타일셋도 aixel 재질이 같으면 그 지형을 함께 쓴다', () => {
    // A room painted before M54: its tileset links keep the registered-asset terrain ids.
    const yard = { ...tileset('asset:stone', 'asset:wall', '마당'), aixelMaterials: { upper: STONE, lower: 'aixel:lib/44444444-4444-4444-8444-444444444444' } }
    const old: RoomPlacement = { ...room(), terrains: [...room().terrains,
      { id: 'asset:stone', name: '돌바닥', color: '#555555', pass: 'walk' }, { id: 'asset:wall', name: '벽', color: '#222222', pass: 'block' }],
    tilesets: [{ name: 'yard', upper: 'asset:stone', lower: 'asset:wall' }] }
    const result = addTilesetTerrains(old, 'grass-stone', { ...tiles, yard })
    if (!result || 'problem' in result) throw new Error('no result')
    expect(result.placement.terrains.map(({ id }) => id)).toEqual(['color:0', 'asset:stone', 'asset:wall', GRASS])
    expect(result.placement.tilesets.at(-1)).toEqual({ name: 'grass-stone', upper: GRASS, lower: 'asset:stone' })
    expect(result.status).toBe('「돌바닥」 지형을 함께 씁니다.')
  })

  it('「타일셋 연결」로 다른 재질 지형에 이어 둔 쪽은 따라가지 않고 새 지형을 만든다', () => {
    const MUD = 'aixel:lib/55555555-5555-4555-8555-555555555555'
    const withMud = { ...tiles, 'grass-mud': { ...tileset(GRASS, LAKE, '풀밭-진흙'), lower: MUD, materialNames: { upper: '풀밭', lower: '진흙' } } }
    const seeded = add(room(), 'stone-lake').placement
    // By hand: 돌바닥–호수 now paints 돌바닥 over the room's 바탕, and 풀밭–호수 paints 돌바닥 and 호수.
    const linked: RoomPlacement = { ...seeded, tilesets: [{ ...seeded.tilesets[0], lower: 'color:0' }, { name: 'grass-lake', upper: STONE, lower: LAKE }] }
    const result = addTilesetTerrains(linked, 'grass-mud', withMud)
    if (!result || 'problem' in result) throw new Error('no result')
    expect(result.placement.tilesets.at(-1)).toEqual({ name: 'grass-mud', upper: GRASS, lower: MUD })
    expect(result.placement.terrains.map(({ id }) => id)).toEqual(['color:0', STONE, LAKE, GRASS, MUD])
    expect(result.status).toBeNull()
  })

  it('말로 설명한 재질은 지금처럼 타일셋마다 새 지형을 만든다', () => {
    const first = add(room(), 'mud')
    expect(first.placement.terrains.slice(1).map(({ id, name }) => [id, name]))
      .toEqual([['tileset:mud:upper', '진흙-물 · 위 지형'], ['tileset:mud:lower', '진흙-물 · 아래 지형']])
    expect(first.status).toBeNull()
  })
})

it('starts the link fields of an overlay as 「빈 곳 · 덮개」 under its upper material, also after it was unlinked (W84)', () => {
  const grass = add(room(), 'grass-lake').placement
  expect(tilesetLinkDefaults(grass, tiles, 'grass-overlay')).toEqual({ upper: GRASS, lower: null })
  expect(tilesetLinkDefaults(grass, tiles, 'stone-overlay')).toEqual({ upper: undefined, lower: null })
  expect(tilesetLinkDefaults(grass, tiles, 'grass-lake')).toEqual({ upper: GRASS, lower: LAKE })
  expect(tilesetLinkDefaults(grass, tiles, 'mud')).toBeUndefined()
  // Linked once and unlinked again: the defaults do not depend on the saved link.
  const linked = add(grass, 'grass-overlay').placement
  expect(tilesetLinkDefaults({ ...linked, tilesets: linked.tilesets.filter(({ name }) => name !== 'grass-overlay') }, tiles, 'grass-overlay'))
    .toEqual({ upper: GRASS, lower: null })
  // A side room links an overlay under its sky, as 「타일셋으로 새 지형」 does.
  const start = room()
  const side = { ...grass, view: 'side', terrains: [{ ...start.terrains[0], draw: false }, ...grass.terrains.slice(1)] } as RoomPlacement
  expect(tilesetLinkDefaults(side, tiles, 'grass-overlay')).toEqual({ upper: GRASS, lower: 'color:0' })
})

it('starts the link fields from the link this editor undid while its terrains remain, and leaves an unknown side empty (W84 리뷰)', () => {
  // The overlay was linked to a terrain whose id is not its material: only the undone link knows the relation.
  const start = room()
  const grass = { ...start, terrains: [...start.terrains, { id: 'color:#40a040', name: 'color:#40a040', color: '#40a040', pass: 'walk' as const }] }
  expect(tilesetLinkDefaults(grass, tiles, 'stone-overlay')).toEqual({ upper: undefined, lower: null })
  expect(tilesetLinkDefaults(grass, tiles, 'stone-overlay', { upper: 'color:#40a040', lower: null })).toEqual({ upper: 'color:#40a040', lower: null })
  // A terrain of the undone link is gone: back to what the tileset says.
  expect(tilesetLinkDefaults(grass, tiles, 'stone-overlay', { upper: 'color:gone', lower: null })).toEqual({ upper: undefined, lower: null })
  // A tileset with a drawn lower side never goes back to an empty lower side.
  expect(tilesetLinkDefaults(grass, tiles, 'mud', { upper: 'color:#40a040', lower: null })).toBeUndefined()
  expect(tilesetLinkDefaults(grass, tiles, 'mud', { upper: 'color:#40a040', lower: 'color:0' })).toEqual({ upper: 'color:#40a040', lower: 'color:0' })
})

it('finds the drawn cells of a link: either terrain, not a hidden one (W84 리뷰)', () => {
  const start = room()
  const [base] = start.terrains
  const two = { ...start, terrains: [...start.terrains, { id: 'b', name: 'b', color: '#ffffff', pass: 'walk' as const }] }
  expect(tilesetPaintsCells(two, { upper: 'b', lower: null })).toBe(false)
  expect(tilesetPaintsCells(two, { upper: 'b', lower: base.id })).toBe(true)
  const hidden = { ...two, terrains: [{ ...base, draw: false }, two.terrains[1]] }
  expect(tilesetPaintsCells(hidden, { upper: 'b', lower: base.id })).toBe(false)
  const painted = { ...hidden, terrain: hidden.terrain.map((row, y) => y === 0 ? ['b', ...row.slice(1)] : row) }
  expect(tilesetPaintsCells(painted, { upper: 'b', lower: base.id })).toBe(true)
})
