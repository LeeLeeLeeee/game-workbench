import { expect, it } from 'vitest'
import { compareRoomDoodle } from '../../src/shared/maker/roomDoodleComparison'
import type { RoomDoodleCell } from '../../src/shared/maker/roomDoodle'

const rock = 'asset:rock'
const sand = 'asset:sand'
const water = 'words:고인 물'
const layout = { size: [8, 8] as [number, number], terrains: [{ id: rock }, { id: sand }], terrain: [
  [rock, sand, rock, null, 'unclassified'], [rock, sand]
] }
const cells: RoomDoodleCell[] = [
  { x: 0, y: 0, key: rock }, { x: 1, y: 0, key: rock }, { x: 2, y: 0, key: water },
  { x: 3, y: 0, key: rock }, { x: 4, y: 0, key: sand }, { x: 5, y: 0, key: rock },
  { x: 8, y: 0, key: water }, { x: 0, y: 1, key: 'structure:wall' }
]

it('counts only classifiable material cells, reports missing keys and suggests the existing terrain edit shape', () => {
  expect(compareRoomDoodle({ cells }, layout)).toEqual({
    compared: 2, different: 1, missing: 1, propOverlap: 0,
    paintCells: [{ x: 1, y: 0, terrain: rock }], missingCells: [cells[2]], overlappingStructureCells: []
  })
})

it('recounts against effective 02 or 05 edits, with the latest edit taking precedence', () => {
  const edits = [{ x: 1, y: 0, terrain: sand }, { x: 1, y: 0, terrain: rock }, { x: 0, y: 0, terrain: sand }]
  const report = compareRoomDoodle({ cells }, layout, edits)
  expect(report.compared).toBe(2)
  expect(report.paintCells).toEqual([{ x: 0, y: 0, terrain: rock }])
  expect(layout.terrain[0]).toEqual([rock, sand, rock, null, 'unclassified'])
  expect(edits).toHaveLength(3)
})

it('counts each drawn structure cell once using full prop footprints at their edited positions', () => {
  const structures: RoomDoodleCell[] = [
    { x: 1, y: 1, key: 'structure:wall' }, { x: 2, y: 2, key: 'structure:hole' },
    { x: 3, y: 2, key: 'structure:entrance' }, { x: 4, y: 3, key: 'structure:entrance' },
    { x: 2, y: 1, key: rock }
  ]
  const room = { ...layout, props: [
    { x: 1, y: 1, footprint: [2, 2] as [number, number] },
    { x: 2, y: 2, footprint: [2, 1] as [number, number] }
  ] }
  expect(compareRoomDoodle({ cells: structures }, room)).toMatchObject({
    propOverlap: 3, overlappingStructureCells: structures.slice(0, 3)
  })
  expect(compareRoomDoodle({ cells: structures }, { ...room, props: [{ x: 4, y: 3, footprint: [1, 1] }] })).toMatchObject({
    propOverlap: 1, overlappingStructureCells: [structures[3]]
  })
})
