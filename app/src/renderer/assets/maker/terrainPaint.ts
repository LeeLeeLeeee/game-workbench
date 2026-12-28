import { mapCellKey, type MapPass } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPlacement } from '../../../shared/maker/room'
import { initialTerrainOrder, moveTerrainInOrder } from '../../../shared/maker/terrainOrder'

export function withTerrainSlip(room: RoomPlacement, id: string, value: number, all: boolean): RoomPlacement {
  if (room.view === 'side') return room
  const slip = Math.max(0, Math.min(100, Math.round(value)))
  const terrains = room.terrains.map((item) => {
    if ((!all && item.id !== id) || (item.pass ?? 'walk') !== 'walk' || (item.slip ?? 0) === slip) return item
    const { slip: _old, ...rest } = item
    return slip ? { ...rest, slip } : rest
  })
  return terrains.every((item, i) => item === room.terrains[i]) ? room : { ...room, terrains }
}

/** Thicker pieces are blocks to climb around, not ledges. */
const LEDGE_ROWS = 2

/** A single row can meet the room's sides. A thicker piece against a side is a wall. */
function floatingPieces(room: Pick<RoomPlacement, 'terrain' | 'terrains' | 'size'>): Point[][] {
  const [width, height] = room.size
  const solid = new Set(room.terrains.filter(({ pass, draw }) => pass === 'block' && draw !== false).map(({ id }) => id))
  const seen = new Set<number>()
  const pieces: Point[][] = []
  for (let start = 0; start < width * height; start++) {
    if (seen.has(start) || !solid.has(room.terrain[Math.floor(start / width)][start % width])) continue
    seen.add(start)
    const piece: Point[] = [[start % width, Math.floor(start / width)]]
    let held = false, touchesSide = false
    for (const [x, y] of piece) {
      if (y === 0 || y === height - 1) held = true
      if (x === 0 || x === width - 1) touchesSide = true
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const next = ny * width + nx
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen.has(next) || !solid.has(room.terrain[ny][nx])) continue
        seen.add(next)
        piece.push([nx, ny])
      }
    }
    const rows = piece.map(([, y]) => y)
    if (!held && Math.max(...rows) - Math.min(...rows) < (touchesSide ? 1 : LEDGE_ROWS)) pieces.push(piece)
  }
  return pieces
}

/**
 * The passage to write after ground was painted in a side room. A new ledge in the air can be jumped onto from
 * below; one that grew into the ground blocks again. A piece whose passage was set by hand is left alone.
 */
export function ledgePasses(before: RoomPlacement, after: RoomPlacement): { platform: Point[]; block: Point[] } {
  const none = { platform: [], block: [] }
  if (after.view !== 'side' || before.terrain === after.terrain) return none
  const own = new Map(after.passEdits.map((edit) => [mapCellKey(edit), edit.pass]))
  const ledge = (room: RoomPlacement) => new Set(floatingPieces(room).flat().map((cell) => cell.join()))
  const was = ledge(before)
  const solid = new Set(after.terrains.filter(({ pass, draw }) => pass === 'block' && draw !== false).map(({ id }) => id))
  const painted = ([x, y]: Point) => before.terrain[y][x] !== after.terrain[y][x]
  const platform = floatingPieces(after).flatMap((piece) => {
    if (!piece.some(painted)) return []
    if (piece.some((cell) => own.has(cell.join()) ? own.get(cell.join()) !== 'platform' : !painted(cell) && was.has(cell.join()))) return []
    return piece.filter((cell) => !own.has(cell.join()))
  })
  const now = ledge(after)
  // What was a ledge and is not one now: grown into the ground, or no ground at all.
  const block = after.passEdits.filter((edit) => edit.pass === 'platform' && was.has(mapCellKey(edit)) &&
    (!now.has(mapCellKey(edit)) || !solid.has(after.terrain[edit.y][edit.x]))).map(({ x, y }): Point => [x, y])
  return { platform, block }
}

/** A terrain's passage. A pit is drawn under every other floor, so their edges close around it. */
export function withTerrainPass(room: RoomPlacement, id: string, pass: MapPass): RoomPlacement {
  const next = { ...room, terrains: room.terrains.map((entry) => entry.id === id ? { ...entry, pass } : entry) }
  if (pass !== 'hazard' || room.view === 'side' || room.terrains.length < 2) return next
  return { ...next, terrainOrder: moveTerrainInOrder(room.terrainOrder ?? initialTerrainOrder(room), next.terrains, id, 0) }
}
