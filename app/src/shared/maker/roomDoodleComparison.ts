import { mapCellKey, type MapFix, type MapTerrain } from './map'
import type { Point } from './projection'
import { isRoomDoodleStructure, roomDoodleInBounds, type RoomDoodleCell, type RoomDoodleDraft } from './roomDoodle'

interface RoomDoodleComparisonLayout {
  size: Point
  terrains: readonly Pick<MapTerrain, 'id'>[]
  terrain: readonly (readonly (string | null | undefined)[])[]
  /** Actual prop placements including pending moves, with footprints from prop.json. */
  props?: readonly { x: number; y: number; footprint: Point }[]
}

export interface RoomDoodleComparison {
  compared: number
  different: number
  missing: number
  propOverlap: number
  paintCells: MapFix['terrain']
  missingCells: RoomDoodleCell[]
  overlappingStructureCells: RoomDoodleCell[]
}

/** Compare the classified or saved terrain with the current sparse edits laid over it. */
export function compareRoomDoodle(doodle: Pick<RoomDoodleDraft, 'cells'>, layout: RoomDoodleComparisonLayout,
  edits: readonly MapFix['terrain'][number][] = []): RoomDoodleComparison {
  const [width, height] = layout.size
  const occupied = new Set<number>()
  for (const { x, y, footprint: [cols, rows] } of layout.props ?? []) {
    for (let py = Math.max(0, y); py < Math.min(height, y + rows); py++) {
      for (let px = Math.max(0, x); px < Math.min(width, x + cols); px++) occupied.add(py * width + px)
    }
  }
  const ids = new Set(layout.terrains.map(({ id }) => id))
  const editsAt = new Map(edits.map((cell) => [mapCellKey(cell), cell.terrain]))
  const paintCells: MapFix['terrain'] = []
  const missingCells: RoomDoodleCell[] = []
  const overlappingStructureCells: RoomDoodleCell[] = []
  let compared = 0
  for (const cell of doodle.cells) {
    if (!roomDoodleInBounds(cell, layout.size)) continue
    const { x, y, key } = cell
    if (isRoomDoodleStructure(key)) {
      if (occupied.has(y * width + x)) overlappingStructureCells.push(cell)
      continue
    }
    if (!ids.has(key)) {
      missingCells.push(cell)
      continue
    }
    const actual = editsAt.get(mapCellKey(cell)) ?? layout.terrain[y]?.[x]
    if (actual == null || !ids.has(actual)) continue
    compared++
    if (actual !== key) paintCells.push({ x, y, terrain: key })
  }
  return {
    compared, different: paintCells.length, missing: missingCells.length, propOverlap: overlappingStructureCells.length,
    paintCells, missingCells, overlappingStructureCells
  }
}
