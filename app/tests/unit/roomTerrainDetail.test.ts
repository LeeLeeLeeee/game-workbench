import { describe, expect, it } from 'vitest'
import type { MapSettings } from '../../src/shared/maker/map'
import { roomImage } from '../../src/shared/maker/roomGround'
import { roomTerrainDetail, type DetailMaterial } from '../../src/shared/maker/roomTerrainDetail'

describe('automatic terrain detail', () => {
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
