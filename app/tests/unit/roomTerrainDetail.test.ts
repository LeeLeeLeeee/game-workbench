import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'
import { editDetail } from '../../src/renderer/assets/maker/RoomTileDetail'
import type { MapSettings } from '../../src/shared/maker/map'
import { renderRoomGround, roomImage } from '../../src/shared/maker/roomGround'
import { afterTerrainPaint, roomTerrainDetail, type DetailMaterial, type RoomDetailMap } from '../../src/shared/maker/roomTerrainDetail'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { readTerrainDetail, readTerrainDetailEdits } from '../../src/shared/maker/terrainDetail'


describe('automatic terrain detail', () => {
  it('clears manual details only where brush strokes change the anchor terrain', () => {
    const hidden = { tileset: 'wall', terrain: 'ground', place: 'top' as const, at: [0, 0] as [number, number] }
    const rock = { tileset: 'wall', terrain: 'ground', piece: 'rock', at: [2, 0] as [number, number] }
    const before: RoomDetailMap = {
      terrain: [['ground', 'ground', 'ground']], terrains: [],
      terrainDetailEdits: { hidden: [hidden], pinned: [rock] }
    }
    expect(afterTerrainPaint(before, before)).toBe(before)
    const after = afterTerrainPaint(before, { ...before, terrain: [['air', 'ground', 'ground']] })
    expect(after.terrainDetailEdits).toEqual({ pinned: [rock] })
    expect(afterTerrainPaint(after, { ...after, terrain: [['air', 'ground', 'air']] }).terrainDetailEdits).toBeUndefined()
    expect(before.terrainDetailEdits).toEqual({ hidden: [hidden], pinned: [rock] })
  })

  it('treats room borders as continuing terrain, without hiding real ledges', () => {
    const settings = { size: [8, 6], tileSize: 32, view: 'side' } as MapSettings
    const terrain = Array.from({ length: 6 }, (_, y) =>
      Array.from({ length: 8 }, (_, x) => y >= 3 || (x >= 2 && x <= 4 && y === 1) ? 'ground' : 'air'))
    const near = { rect: [0, 0, 32, 32] as [number, number, number, number], weight: 1 }
    const deep = { rect: [32, 0, 32, 32] as [number, number, number, number], weight: 1 }
    const materials = new Map<string, DetailMaterial>([['ground', {
      tileset: 'keep_wall', atlas: roomImage(64, 64),
      rule: { depth: { near: [near], deep: [deep] },
        pieces: [{ id: 'vine', place: 'bottom', cells: [1, 1], rect: [0, 32, 32, 32], offset: [0, 25], chance: 100 }] }
    }]])
    const layout = roomTerrainDetail(settings, { terrain, terrains: [] }, materials)
    expect(layout.depthAt(0, 3)).toBeUndefined()
    expect(layout.depthAt(0, 4)).toBe(near)
    expect(layout.depthAt(0, 5)).toBe(deep)
    expect(layout.depthAt(7, 5)).toBe(deep)
    expect(layout.pieces.map(piece => piece.at)).toEqual([[2, 1], [3, 1], [4, 1]])
  })

  it('spans exposed columns without crossing a covered edge and spaces small top ornaments', () => {
    const settings = { size: [64, 5], tileSize: 32, view: 'side' } as MapSettings
    const blocked = new Set([4, 7, 16, 20])
    const terrain = Array.from({ length: 5 }, (_, y) =>
      Array.from({ length: 64 }, (_, x) => y === 2 || (y === 1 || y === 3) && blocked.has(x) ? 'ground' : 'air'))
    const materials = new Map<string, DetailMaterial>([['ground', {
      tileset: 'keep_wall', atlas: roomImage(96, 64),
      rule: { pieces: [
        { id: 'two', place: 'top', cells: [2, 1], rect: [0, 0, 64, 18], offset: [0, 0], chance: 100 },
        { id: 'three', place: 'top', cells: [3, 1], rect: [0, 0, 96, 18], offset: [0, 0], chance: 100 },
        { id: 'underside', place: 'bottom', cells: [2, 1], rect: [0, 0, 64, 12], offset: [0, 20], chance: 100 },
        { id: 'grass', place: 'top', cells: [1, 1], rect: [0, 0, 26, 10], offset: [2, -10], chance: 100 }
      ] }
    }]])
    const layout = () => roomTerrainDetail(settings, { terrain, terrains: [] }, materials).pieces
    const before = layout()
    const strips = before.filter(piece => piece.surface)
    expect(strips.filter(piece => piece.place === 'top').reduce((n, piece) => n + piece.bounds[2] / 32, 0)).toBeGreaterThan(30)
    expect(strips.filter(piece => piece.place === 'bottom').length).toBeGreaterThan(10)
    for (const { at: [x, y], bounds: [, , w] } of strips) {
      expect(y).toBe(2)
      for (let col = x; col < x + w / 32; col++) expect(blocked.has(col)).toBe(false)
    }
    const grass = before.filter(piece => piece.id === 'grass' && piece.at[1] === 2)
    expect(grass.length).toBeGreaterThan(5)
    expect(grass.slice(1).every((piece, i) => piece.at[0] - grass[i].at[0] >= 3)).toBe(true)
    const distant = (pieces: ReturnType<typeof layout>) => pieces.filter(({ at: [x] }) => x > 18)
    terrain[2][8] = 'air'
    expect(distant(layout())).toEqual(distant(before))
    terrain[2][8] = 'ground'
    expect(layout()).toEqual(before)
  })

  it('staggers the solid lower course and leaves space for underside stones on ledges', () => {
    const settings = { size: [40, 6], tileSize: 32, view: 'side' } as MapSettings
    const terrain = Array.from({ length: 6 }, (_, y) => Array.from({ length: 40 }, () =>
      y === 1 || y >= 3 ? 'ground' : 'air'))
    const materials = new Map<string, DetailMaterial>([['ground', {
      tileset: 'keep_wall', atlas: roomImage(96, 64),
      rule: { pieces: [
        { id: 'cap-two', place: 'top', cells: [2, 1], rect: [0, 0, 64, 32], offset: [0, 0], chance: 100 },
        { id: 'cap-three', place: 'top', cells: [3, 1], rect: [0, 0, 96, 32], offset: [0, 0], chance: 100 },
        { id: 'row-two', place: 'inside', cells: [2, 1], rect: [0, 0, 64, 32], offset: [0, 0], chance: 100 },
        { id: 'row-three', place: 'inside', cells: [3, 1], rect: [0, 0, 96, 32], offset: [0, 0], chance: 100 },
        { id: 'underside', place: 'bottom', cells: [2, 1], rect: [0, 0, 64, 13], offset: [0, 19], chance: 100 }
      ] }
    }]])
    const { pieces } = roomTerrainDetail(settings, { terrain, terrains: [] }, materials)
    const material = materials.get('ground')!
    material.rule.pieces!.push({
      id: 'row-end', place: 'inside', cells: [1, 1], rect: [0, 0, 32, 32], offset: [0, 0], chance: 100
    })
    const completed = roomTerrainDetail(settings, { terrain, terrains: [] }, materials).pieces
    expect(completed.filter(piece => piece.id !== 'row-end')).toEqual(pieces)
    expect(completed.filter(piece => piece.place === 'inside').reduce((n, piece) => n + piece.bounds[2] / 32, 0)).toBe(40)
    const starts = (place: string, row: number) => pieces
      .filter(piece => piece.place === place && piece.at[1] === row && piece.at[0] >= 4 && piece.at[0] < 36)
      .map(piece => piece.at[0])
    expect(starts('inside', 4).length).toBeGreaterThan(10)
    expect(starts('inside', 4).filter(x => starts('top', 3).includes(x))).toEqual([])
    expect(starts('inside', 2)).toEqual([])
    expect(starts('inside', 5)).toEqual([])
    expect(starts('bottom', 1).length).toBeGreaterThan(8)
    expect(pieces.filter(piece => piece.place === 'top' && piece.at[1] === 1).every(piece => piece.source[3] === 19)).toBe(true)
    expect(pieces.filter(piece => piece.place === 'top' && piece.at[1] === 3).every(piece => piece.source[3] === 32)).toBe(true)
  })

  it('keeps distant placements in place as a cell is painted and erased', () => {
    const settings = { size: [54, 10], tileSize: 32, view: 'side' } as MapSettings
    const terrain = Array.from({ length: 10 }, (_, y) =>
      Array.from({ length: 54 }, (_, x) => x === 0 || y === 0 ? 'air' : 'ground'))
    const materials = new Map<string, DetailMaterial>([['ground', {
      tileset: 'keep_wall', atlas: roomImage(64, 64),
      rule: { pieces: [{ id: 'large-stone', place: 'inside', cells: [2, 2], rect: [0, 0, 64, 64], offset: [0, 0], chance: 100 }] }
    }]])
    const layout = () => roomTerrainDetail(settings, { terrain, terrains: [] }, materials).pieces.map(piece => piece.at)
    const before = layout()
    expect(before.every(([x, y], i) => before.slice(i + 1)
      .every(([nx, ny]) => Math.abs(x - nx) > 3 || Math.abs(y - ny) > 3))).toBe(true)
    const [x, y] = before.find(([x]) => x < 16)!
    terrain[y][x] = 'air'
    const erased = layout()
    const distant = (cells: number[][]) => cells.filter(([cx]) => cx > 22)
    expect(distant(before).length).toBeGreaterThan(5)
    expect(erased).not.toEqual(before)
    expect(distant(erased)).toEqual(distant(before))
    terrain[y][x] = 'ground'
    const painted = layout()
    expect(painted).toEqual(before)
    expect(distant(painted)).toEqual(distant(erased))
  })
})

it('preserves the exact painted pixels of a pack without marked pieces', () => {
  const settings = { size: [12, 7], tileSize: 32, view: 'side' } as MapSettings
  const terrain = Array.from({ length: 7 }, (_, y) => Array.from({ length: 12 }, (_, x) =>
    y >= 3 || y === 1 && x > 1 && x < 7 ? 'ground' : 'air'))
  const atlas = roomImage(96, 96)
  for (let y = 0; y < atlas.height; y++) for (let x = 0; x < atlas.width; x++) {
    atlas.data.set([x, y, (x + y) % 256, (x + y) % 11 === 0 ? 0 : 255], (y * atlas.width + x) * 4)
  }
  const tile = roomImage(32, 32)
  tile.data.fill(255)
  const { image, detailPieces } = renderRoomGround(settings, {
    terrain, terrainOrder: ['ground', 'air'], terrains: [{ id: 'ground', name: 'Ground', color: '#808080' }]
  }, [{
    name: 'keep_wall', upper: 'ground', lower: null, lowerEmpty: true, layout: 16,
    tiles: { 0: tile, 15: tile }, lowerImage: tile, detailAtlas: atlas,
    detail: { version: 1, upper: {
      depth: { near: [{ rect: [0, 64, 32, 32], weight: 1 }], deep: [{ rect: [32, 64, 32, 32], weight: 1 }] },
      pieces: [
        { id: 'cap', place: 'top', cells: [3, 1], rect: [0, 0, 96, 32], offset: [0, 0], chance: 100 },
        { id: 'row', place: 'inside', cells: [2, 1], rect: [0, 32, 64, 32], offset: [0, 0], chance: 100 }
      ]
    } }
  }])
  expect(detailPieces?.length).toBeGreaterThan(0)
  expect(createHash('sha256').update(image.data).digest('hex')).toBe('21601e923d4e15d66d2aae057360e8e85254fbd569aeb1307567d78f9e89861a')
})

it('fills and staggers fitted courses, with the same placement as the aixel room sample', () => {
  const map: RoomDetailMap = {
    terrains: [], terrain: Array.from({ length: 9 }, (_, y) => Array.from({ length: 12 }, (_, x) => y >= 5 || y === 2 && x >= 1 && x < 6 || y === 3 && x >= 8 && x < 11 || y === 1 && x >= 7 && x < 11 ? 'stone' : 'air'))
  }
  const settings = { size: [12, 9], tileSize: 32, view: 'side' } as MapSettings
  const pieces = (['surface', 'inside', 'deep'] as const).flatMap(role => [1, 2, 3].map(width => ({
    id: `${role}-${width}`, place: role === 'surface' ? 'top' as const : 'inside' as const,
    cells: [width, 1] as [number, number], rect: [0, 0, width * 32, 32] as [number, number, number, number],
    offset: [0, 0] as [number, number], chance: 100, ...(role === 'deep' && { depth: 'deep' as const })
  })))
  for (const width of [2, 3]) {
    const surface = pieces.find(piece => piece.id === `surface-${width}`)!
    pieces.push({ ...surface, id: `trim-${width}` })
  }
  const materials = new Map([['stone', { tileset: 'wall', atlas: roomImage(96, 32), rule: { pieces } }]])
  const place = (edits?: RoomDetailMap['terrainDetailEdits']) =>
    roomTerrainDetail(settings, { ...map, terrainDetailEdits: edits }, materials).pieces
  const layout = place()
  const row = (y: number) => layout.filter(piece => piece.at[1] === y).sort((a, b) => a.at[0] - b.at[0])
  expect(row(5).map(piece => piece.id.replace('trim', 'surface'))).toEqual(['surface-2', 'surface-3', 'surface-2', 'surface-3', 'surface-2'])
  expect(row(3).map(({ id, at }) => [id.replace('trim', 'surface'), at])).toEqual([['surface-3', [8, 3]]])
  expect(row(1).map(({ id }) => id).sort()).toEqual(['surface-2', 'trim-2'])
  expect(row(6).map(piece => piece.id)).toEqual(['inside-1', 'inside-3', 'inside-2', 'inside-3', 'inside-2', 'inside-1'])
  expect(row(7).map(piece => piece.id)).toEqual(['deep-3', 'deep-2', 'deep-3', 'deep-2', 'deep-1', 'deep-1'])
  expect(row(8).map(piece => piece.id)).toEqual(['deep-1', 'deep-1', 'deep-2', 'deep-3', 'deep-2', 'deep-3'])
  for (const y of [5, 6, 7, 8]) {
    expect(row(y).flatMap(({ at: [x], bounds: [, , width] }) =>
      Array.from({ length: width / 32 }, (_, i) => x + i))).toEqual(Array.from({ length: 12 }, (_, i) => i))
  }
  const { at, place: role, terrain, tileset, id } = row(7)[0]
  const hidden = [{ at, place: role, terrain, tileset }]
  expect(place({ hidden }).some(piece => piece.at[0] === at[0] && piece.at[1] === at[1])).toBe(false)
  const target: [number, number] = [1, 8]
  const moved = place({ hidden, pinned: [{ at: target, terrain, tileset, piece: id }] })
  expect(moved.filter(piece => piece.pinned)).toMatchObject([{ id, at: target }])
  expect(moved.filter(piece => piece.at[1] === 8 && piece.at[0] < 4).map(piece => piece.at)).toEqual([[1, 8], [0, 8]])
})

it('clears fitted bedding against air while preserving the stone and interior joints', () => {
  const settings = { size: [6, 4], tileSize: 32, view: 'side' } as MapSettings
  const terrain = [
    ['air', 'air', 'air', 'air', 'air', 'air'],
    ['air', 'stone', 'stone', 'stone', 'stone', 'air'],
    ['air', 'air', 'air', 'air', 'air', 'air'],
    Array<string>(6).fill('stone')
  ]
  const tile = roomImage(32, 32)
  tile.data.fill(255)
  const atlas = roomImage(64, 32)
  for (let y = 3; y < 29; y++) for (let x = 3; x < 61; x++) {
    atlas.data.set([96, 96, 96, 255], (y * 64 + x) * 4)
  }
  const { image } = renderRoomGround(settings, {
    terrain, terrainOrder: ['stone', 'air'], terrains: [
      { id: 'stone', name: 'Stone', color: '#808080' }, { id: 'air', name: 'Air', color: '#000000', draw: false }
    ]
  }, [{
    name: 'wall', upper: 'stone', lower: null, lowerEmpty: true, layout: 16,
    tiles: { 0: tile, 15: tile }, lowerImage: tile, detailAtlas: atlas,
    detail: { version: 1, upper: { pieces: [
      { id: 'surface', place: 'top', cells: [2, 1], rect: [0, 0, 64, 32], offset: [0, 0], chance: 100 },
      { id: 'deep', place: 'inside', cells: [2, 1], rect: [0, 0, 64, 32], offset: [0, 0], chance: 100, depth: 'deep' }
    ] } }
  }])
  const pixel = (x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]
  expect(pixel(33, 48)[3]).toBe(0)
  expect(pixel(44, 62)[3]).toBe(0)
  expect(pixel(44, 48)).toEqual([96, 96, 96, 255])
  expect(pixel(95, 48)).toEqual([255, 255, 255, 255])
  expect(pixel(44, 126)).toEqual([255, 255, 255, 255])
})

it('covers every top cell of continuous ground and carries its top color up to the cell edge', () => {
  const settings = { size: [12, 5], tileSize: 32, view: 'side' } as MapSettings
  const terrain = ['............', '.#.##.####..', '............', '..######....', '############']
    .map(row => [...row].map(cell => cell === '#' ? 'salt' : 'air'))
  const tile = roomImage(32, 32)
  tile.data.fill(255)
  const atlas = roomImage(96, 96)
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    // Each drawing starts two pixels down. Column 5 is a deep notch that stays open.
    if (y % 32 >= (x % 32 === 5 ? 10 : 2)) atlas.data.set([y % 32 === 2 ? 200 : 90, 96, 96, 255], (y * 96 + x) * 4)
  }
  const pieces = [1, 2, 3].map(width => ({
    id: `surface-${width}`, place: 'top' as const, cells: [width, 1] as [number, number],
    rect: [0, (width - 1) * 32, width * 32, 32] as [number, number, number, number], offset: [0, 0] as [number, number], chance: 100
  }))
  for (let seed = 1; seed <= 20; seed++) {
    const { image, detailPieces = [] } = renderRoomGround(settings, {
      terrain, seed, terrainOrder: ['salt', 'air'], terrains: [
        { id: 'salt', name: 'Salt', color: '#808080' }, { id: 'air', name: 'Air', color: '#000000', draw: false }
      ]
    }, [{
      name: 'salt', upper: 'salt', lower: null, lowerEmpty: true, layout: 16,
      tiles: { 0: tile, 15: tile }, lowerImage: tile, detailAtlas: atlas, detail: { version: 1, upper: { pieces } }
    }])
    const covered = detailPieces.flatMap(({ at: [x, y], source }) =>
      Array.from({ length: source[2] / 32 }, (_, i) => `${x + i},${y}`)).sort()
    const open = terrain.flatMap((row, y) => row.flatMap((id, x) => id === 'salt' && terrain[y - 1][x] === 'air' ? [`${x},${y}`] : [])).sort()
    expect(covered).toEqual(open)
    const pixel = (x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]
    expect(pixel(48, 32)).toEqual([200, 96, 96, 255])
    expect(pixel(37, 32)).toEqual([255, 255, 255, 255])
  }
})

it('keeps a lone ledge flat and closes or clears the ground where a top drawing was edited', () => {
  const settings = { size: [12, 4], tileSize: 32, view: 'side' } as MapSettings
  const terrain = ['............', '.#..........', '............', '############'].map(row => [...row].map(cell => cell === '#' ? 'salt' : 'air'))
  // The 16-corner tiles of the ledge leave its corners open.
  const round = Object.fromEntries(Array.from({ length: 16 }, (_, mask) => {
    const image = roomImage(32, 32)
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const u = (x + .5) / 32, v = (y + .5) / 32
      const weight = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v].reduce((sum, n, i) => sum + (mask >> i & 1 ? n : 0), 0)
      if (weight >= .5) image.data.fill(255, (y * 32 + x) * 4, (y * 32 + x) * 4 + 4)
    }
    return [mask, image]
  }))
  const atlas = roomImage(96, 96)
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) if (y % 32 >= 2) atlas.data.set([90, 96, 96, 255], (y * 96 + x) * 4)
  const pieces = [1, 2, 3].map(width => ({
    id: `surface-${width}`, place: 'top' as const, cells: [width, 1] as [number, number],
    rect: [0, (width - 1) * 32, width * 32, 32] as [number, number, number, number], offset: [0, 0] as [number, number], chance: 100
  }))
  const draw = (map: Pick<RoomDetailMap, 'terrainDetailEdits'>) => {
    const { image, detailPieces = [] } = renderRoomGround(settings, { ...map,
      terrain, seed: 3, terrainOrder: ['air', 'salt'], terrains: [
        { id: 'salt', name: 'Salt', color: '#808080' }, { id: 'air', name: 'Air', color: '#000000', draw: false }
      ]
    }, [{ name: 'salt', upper: 'salt', lower: 'air', lowerEmpty: true, layout: 16,
      tiles: round, lowerImage: round[0], detailAtlas: atlas, detail: { version: 1, upper: { pieces } } }])
    const color = (x: number, y: number) => image.data[(y * image.width + x) * 4 + 3] ? image.data[(y * image.width + x) * 4] : null
    const covered = detailPieces.filter(({ at }) => at[1] === 3).flatMap(({ at, cover = 0 }) => Array.from({ length: cover }, (_, i) => at[0] + i))
    return { color, covered: covered.sort((a, b) => a - b), detailPieces }
  }
  const all = Array.from({ length: 12 }, (_, x) => x)
  const before = draw({})
  expect(before.covered).toEqual(all)
  expect(new Set(Array.from({ length: 32 }, (_, x) => before.color(32 + x, 32)))).toEqual(new Set([90]))

  const wide = before.detailPieces.find(({ at, cover }) => at[1] === 3 && cover === 3 && at[0] + 3 < 12)!
  const site = { tileset: 'salt', terrain: 'salt', place: 'top' as const }
  const left = wide.at[0], cells = [left, left + 1, left + 2]
  const moved = draw({ terrainDetailEdits: { hidden: [{ ...site, at: wide.at, moved: true }] } })
  expect(moved.covered).toEqual(all)
  const removed = draw({ terrainDetailEdits: { hidden: cells.map(x => ({ ...site, at: [x, 3] as [number, number] })) } })
  expect(removed.covered).toEqual(all.filter(x => !cells.includes(x)))
  for (const x of cells) {
    expect([0, 3].map(y => removed.color(x * 32 + 9, 96 + y))).toEqual([90, 90])
    expect(removed.color(x * 32 + 9, 96 + 4)).toBe(255)
  }
  // Clearing the lone ledge leaves its rounded outline.
  expect(draw({ terrainDetailEdits: { hidden: [{ ...site, at: [1, 1] }] } }).color(32, 32)).toBeNull()
})

it('records a moved top drawing at its first cell and a cleared one at every cell', () => {
  const site = { tileset: 'salt', terrain: 'salt', place: 'top' as const }
  const piece = { ...site, id: 'surface-3', at: [5, 3] as [number, number], cover: 3, pinned: false, surface: true,
    bounds: [0, 0, 96, 32] as [number, number, number, number], source: [0, 0, 96, 32] as [number, number, number, number], atlas: roomImage(1, 1) }
  const map = {} as RoomPlacement
  const moved = editDetail(map, piece, [8, 3]).terrainDetailEdits
  expect(moved).toEqual({ hidden: [{ ...site, at: [5, 3], moved: true }], pinned: [{ tileset: 'salt', terrain: 'salt', piece: 'surface-3', at: [8, 3] }] })
  // A saved room keeps the mark.
  expect(readTerrainDetailEdits(JSON.parse(JSON.stringify(moved)), [12, 5])).toEqual(moved)
  expect(editDetail(map, piece).terrainDetailEdits?.hidden?.map(({ at }) => at)).toEqual([[5, 3], [6, 3], [7, 3]])
  // The single drawing that closed the cell can be cleared in turn.
  expect(editDetail({ ...map, terrainDetailEdits: moved }, { ...piece, id: 'surface-1', cover: 1 }).terrainDetailEdits?.hidden).toEqual([{ ...site, at: [5, 3] }])
  expect(editDetail(map, { ...piece, cover: undefined }, [8, 3]).terrainDetailEdits?.hidden).toEqual([{ ...site, at: [5, 3] }])
})

it('accepts only the deep flag on a full inside course piece', () => {
  const piece = { id: 'stone', place: 'inside', cells: [2, 1], rect: [0, 0, 64, 32], offset: [0, 0], chance: 100, depth: 'deep' }
  const read = (selected: Record<string, unknown>) => readTerrainDetail(
    { terrainDetail: { version: 1, upper: { pieces: [selected] } } }, [32, 32], { upper: 0, lower: 0 }, true)
  expect(read(piece)?.upper?.pieces).toEqual([piece])
  for (const change of [{ depth: 'near' }, { depth: null }, { place: 'top' }, { rect: [0, 0, 63, 32] }]) {
    expect(read({ ...piece, ...change })).toBeNull()
  }
})
