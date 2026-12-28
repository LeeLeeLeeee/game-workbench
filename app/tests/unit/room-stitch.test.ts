import { expect, it } from 'vitest'
import type { MapV2, MapV3 } from '../../src/shared/maker/map'
import { roomImage } from '../../src/shared/maker/roomGround'
import { doorSpans, stitchGround, stitchRuns } from '../../src/shared/maker/roomStitch'

function room(pass: string[], view: MapV2['view'] = 'top-down'): MapV2 {
  return {
    version: 2, size: [pass[0].length, pass.length], tileSize: 16, view, pass, exits: [], passEdits: [], seed: 0,
    terrain: [], terrains: [], actors: [], props: [], tilesets: [], wallSets: [], walls: [], wallPieces: [],
    missingTilesets: [], junctions: 0, preview: { size: [0, 0], origin: [0, 0] }, feet: {},
    ground: { file: 'map-ground.png', size: [pass[0].length * 16, pass.length * 16] }
  }
}

it('widens doors along the opening without crossing a wall, hazard or another door', () => {
  const map = room(['..#', '...', '...', '...', '..!', '...'])
  map.exits = [{ id: 'gate', cell: [2, 2], opens: 'key' }]
  expect(doorSpans(map)[0].cells).toEqual([[2, 2]])
  expect(doorSpans(map, 'gate')[0].cells).toHaveLength(3)
  map.exits[0].width = 5
  expect(doorSpans(map)[0].cells).toEqual([[2, 2], [2, 1], [2, 3]])
  map.exits.push({ id: 'other', cell: [2, 1] })
  expect(doorSpans(map)[0].cells).toEqual([[2, 2], [2, 3]])
})

it('only dots the corridor, in 4px strokes with 4px gaps, leaving the saved floor alone', () => {
  const map = room(['.....'])
  map.exits = [{ id: 'door', cell: [2, 0], opens: 'key' }]
  expect(stitchRuns(map)).toEqual([[[0, 0], [1, 0]], [[3, 0], [4, 0]]])
  expect(stitchRuns(map, 'door')).toEqual([[[0, 0], [4, 0]]])
  const base = roomImage(80, 16)
  expect(stitchGround(base, map)).toBe(base)
  const frame = stitchGround(base, map, { enabled: true, width: 2, color: '#8192b7' })
  expect(base.data.some(Boolean)).toBe(false)
  const dots = (y: number) => Array.from({ length: 16 }, (_, x) => frame.data[(80 * y + 8 + x) * 4] === 129 ? '.' : '-').join('')
  expect([6, 7, 8, 9].map(dots)).toEqual(['----------------', '--....----....--', '--....----....--', '----------------'])
})

it('draws one diagonal through a stepped band, no grid on a plaza or shortcut round an elbow', () => {
  expect(stitchRuns(room(['.....', '.....', '.....']))).toEqual([])
  expect(stitchRuns(room(['.....', '.....']))).toEqual([])
  expect(stitchRuns(room(['..###', '#..##', '##..#', '###..', '####.']))).toEqual([[[0, 0], [4, 4]]])
  expect(stitchRuns(room(['...#', '##.#', '##.#']))).toEqual([[[0, 0], [2, 0]], [[2, 0], [2, 2]]])
  expect(stitchRuns(room(['..!..']))).toEqual([[[0, 0], [1, 0]], [[3, 0], [4, 0]]])
})

it('joins diagonal paths at the fork, without cutting across the next straight cell', () => {
  const map = room(['....###....', '###..#..###', '####...####', '#####.#####', '#####.#####'])
  expect(stitchRuns(map)).toEqual([[[3, 0], [5, 2]], [[7, 0], [5, 2]], [[0, 0], [3, 0]], [[7, 0], [10, 0]], [[5, 2], [5, 4]]])
})

it('requires standing space from the side and takes the stair but never a cliff', () => {
  expect(stitchRuns(room(['......', '......', '##..=='], 'side'))).toEqual([[[0, 1], [1, 1]], [[4, 1], [5, 1]]])
  const map: MapV3 = { ...room(['#.#', '#.#', '#.#'], 'quarter'), version: 3, heights: ['010', '000', '000'],
    stairs: [], heightFaces: 'cliff', heightStep: 8 }
  expect(stitchRuns(map)).toEqual([[[1, 1], [1, 2]]])
  map.stairs.push({ cell: [1, 1], up: 'N' })
  expect(stitchRuns(map)).toEqual([[[1, 0], [1, 2]]])
})

it('never joins cells that only touch at a corner, and keeps the step of a lane that shifts aside', () => {
  expect(stitchRuns(room(['.###', '#.##', '##.#', '###.']))).toEqual([])
  expect(stitchRuns(room(['...##', '##...']))).toEqual([[[0, 0], [2, 0]], [[2, 1], [4, 1]], [[2, 0], [2, 1]]])
})

it('shuts the cells over a tall door and stands on a closed one, as the game does', () => {
  const map = room(['.....', '==.==', '.....', '#####'], 'side')
  map.exits = [{ id: 'door', cell: [2, 2], opens: 'key', tall: true }]
  expect(stitchRuns(map)).toEqual([[[0, 0], [1, 0]], [[3, 0], [4, 0]], [[0, 2], [1, 2]], [[3, 2], [4, 2]]])
  const low = room(['.....', '##.##', '#####'], 'side')
  low.exits = [{ id: 'hatch', cell: [2, 1], opens: 'key' }]
  expect(stitchRuns(low)).toEqual([[[0, 0], [4, 0]]])
  expect(stitchRuns(low, 'hatch')).toEqual([[[0, 0], [1, 0]], [[3, 0], [4, 0]]])
})
