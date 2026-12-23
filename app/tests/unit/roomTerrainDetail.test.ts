import { describe, expect, it } from 'vitest'
import type { MapSettings } from '../../src/shared/maker/map'
import { roomImage } from '../../src/shared/maker/roomGround'
import { afterTerrainPaint, roomTerrainDetail, type DetailMaterial, type RoomDetailMap } from '../../src/shared/maker/roomTerrainDetail'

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
