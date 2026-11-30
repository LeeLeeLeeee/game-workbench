import { describe, expect, it } from 'vitest'
import { heightGrid, heightSortY, heightTileSurfaces, hitRoomHeight, projectHeight } from '../../src/shared/maker/heightGeometry'
import { readMapOutput, type MapV3 } from '../../src/shared/maker/map'
import type { Point } from '../../src/shared/maker/projection'
import { shadowStamp } from '../../src/shared/maker/shadow'
import map32 from '../fixtures/height-room/map.json'
import map18 from '../fixtures/height-room/map-18.json'
import expected from '../fixtures/height-room/expected.json'

function layout(source: typeof map32): MapV3 {
  const map = readMapOutput(source, {
    size: source.size as Point, view: 'quarter', tileSize: source.tileSize, props: [], tilesets: [], description: ''
  })
  if (map?.version !== 3) throw new Error('Shared height fixture must open as map version 3')
  return map
}

const map = layout(map32)
const grid = heightGrid(map)
const tiles = heightTileSurfaces(map)

describe('shared height fixtures', () => {
  it('projects fractional 18px treads and hits them with the original ground coordinate', () => {
    const stair = heightTileSurfaces(layout(map18)).find(({ cell }) => cell.join() === '7,7')!
    const tops = stair.surfaces.flatMap((surface) => surface.kind === 'top' ? [{ height: surface.height, points: surface.points }] : [])
    expect(tops).toEqual(expected.treads18)
    expect(projectHeight(map, [6.5, 4.5], 16)).toEqual([224, 72])
    expect(hitRoomHeight(tiles, [224, 72])).toEqual({ cell: [6, 4], ground: [224, 88] })
  })

  it('tests exact vertex crossings in both directions, stairs, and the blocked landing', () => {
    expect(grid.closedEdges()).toEqual(expected.closedEdges)
    for (const { at, height } of expected.heightSamples) expect(grid.at(projectHeight(map, at as Point))).toBe(height)
    for (const { from, to, open } of expected.movements) {
      const a = projectHeight(map, from as Point), b = projectHeight(map, to as Point)
      expect(grid.canMove(a, b), from.join()).toBe(open)
      expect(grid.canMove(b, a), to.join()).toBe(open)
    }
  })

  it('keeps actors at ground coordinates while ordering and casting shadows on their surfaces', () => {
    const { offset } = shadowStamp(map.tileSize, [1, 1])
    const actors = map.actors.map(({ asset, at, order }) => {
      const height = grid.at(at)
      const foot = [at[0], at[1] - height]
      const sortY = heightSortY(at[1], height)
      expect({ height, foot, sortY, shadowOrigin: [foot[0] + offset[0], foot[1] + offset[1]] })
        .toEqual(expected.actors32[asset as keyof typeof expected.actors32])
      return { name: asset, sortY, order }
    })
    const sorted = [
      ...actors,
      { name: 'wall_3_8', sortY: projectHeight(map, [3.5, 8.5])[1], order: -1 },
      { name: 'stairs_7_7', sortY: tiles.find(({ cell }) => cell.join() === '7,7')!.sortY, order: -1 },
      { name: 'plateau_7_5', sortY: tiles.find(({ cell }) => cell.join() === '7,5')!.sortY, order: -1 }
    ].sort((a, b) => a.sortY - b.sortY || a.order - b.order)
    expect(sorted.map(({ name }) => name)).toEqual(expected.drawingOrder32)
  })
})
