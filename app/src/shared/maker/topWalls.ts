import type { CameraView } from './kinds'
import rules from './topWallRules.json'

/**
 * W93 top-down wall rules (export-bundle-spec.md 「위에서 본 벽 세트」). A wall piece's role, and so its `wall.json`
 * `index`, is its position in `topWallRules.json` `pieces`. The first `required` roles are in every set; the rest
 * (T and cross junctions) may be missing and are drawn with a straight piece instead.
 */
export const TOP_WALL_ROLES = [
  'top', 'bottom', 'left', 'right',
  'outer-top-left', 'outer-top-right', 'outer-bottom-left', 'outer-bottom-right',
  'inner-top-left', 'inner-top-right', 'inner-bottom-left', 'inner-bottom-right',
  'tee-up', 'tee-down', 'tee-left', 'tee-right', 'cross'
] as const
export type TopWallRole = typeof TOP_WALL_ROLES[number]
export const TOP_WALL_REQUIRED = rules.required

/** Asks about the cell `dx`, `dy` away from the wall cell. */
export type CellTest = (dx: number, dy: number) => boolean

/**
 * `wall`: the cell is the same wall set, or an exit with a door frame (as quarter `roomWalls.ts` counts it).
 * `floor`: the cell is inside the room, holds no wall or framed exit, and its terrain is drawn. Cells outside the room
 * and hidden terrain are not floor. A frameless exit is floor (a gap in the wall).
 */
export interface TopWallCell { wall: CellTest; floor: CellTest }

/** `role` is what this cell wants; `substitute` is drawn when the set has no `role` (T and cross only). */
export interface TopWallChoice { role: TopWallRole | null; substitute: TopWallRole | null }

const N = 1, E = 4, S = 16, W = 64
const sides = [[0, -1, N], [1, 0, E], [0, 1, S], [-1, 0, W]] as const
const diagonals: Record<string, [number, number]> = { 20: [1, 1], 80: [-1, 1], 65: [-1, -1], 5: [1, -1] }
const corners: Record<string, readonly string[]> = rules.corners
const tees: Record<string, string> = rules.tees
const role = (name: string): TopWallRole => {
  const found = TOP_WALL_ROLES.find((known) => known === name)
  if (!found) throw new Error(`topWallRules.json의 조각 이름을 읽을 수 없습니다: ${name}`)
  return found
}

/** The four-side mask of wall neighbours, with quarter's numbers (N=1, E=4, S=16, W=64). */
export function topWallMask({ wall }: Pick<TopWallCell, 'wall'>): number {
  return sides.reduce((mask, [dx, dy, bit]) => wall(dx, dy) ? mask | bit : mask, 0)
}

/** Outside the room: neither floor nor wall (off the map, hidden terrain). */
const open = ({ wall, floor }: TopWallCell, dx: number, dy: number) => !floor(dx, dy) && !wall(dx, dy)

/**
 * A wall running east–west shows its front face when floor lies south of it (`top`, also a partition with floor on
 * both sides), and only its top edge when the floor is north (`bottom`). Without floor on either side (a junction),
 * the outside decides; `top` when nothing does.
 */
function horizontal(cell: TopWallCell): TopWallRole {
  if (cell.floor(0, 1)) return 'top'
  if (cell.floor(0, -1)) return 'bottom'
  return open(cell, 0, 1) && !open(cell, 0, -1) ? 'bottom' : 'top'
}

/** A wall running north–south is a one-cell top edge; `left` has the room on its east (and is the partition default). */
function vertical(cell: TopWallCell): TopWallRole {
  if (cell.floor(1, 0)) return 'left'
  if (cell.floor(-1, 0)) return 'right'
  return open(cell, 1, 0) && !open(cell, -1, 0) ? 'right' : 'left'
}

/**
 * Picks the role of a top-down wall cell from its four wall neighbours and the floor around it. Corners tell outer
 * from inner by the diagonal between their two walls: floor there is the room's own corner (outer), otherwise the room
 * bends around it (inner, named after the side the room is cut away). A lone cell has no role (`fallback`).
 */
export function topWallRole(cell: TopWallCell): TopWallChoice {
  const mask = topWallMask(cell)
  if (mask === 0) return { role: null, substitute: null }
  if ((mask & (N | S)) === 0) return { role: horizontal(cell), substitute: null }
  if ((mask & (E | W)) === 0) return { role: vertical(cell), substitute: null }
  const corner = corners[mask]
  if (corner) {
    const [dx, dy] = diagonals[mask]
    return { role: role(corner[cell.floor(dx, dy) ? 0 : 1]), substitute: null }
  }
  if (mask === rules.cross) return { role: 'cross', substitute: horizontal(cell) }
  const tee = role(tees[mask])
  return { role: tee, substitute: tee === 'tee-left' || tee === 'tee-right' ? vertical(cell) : horizontal(cell) }
}

/**
 * The `wall.json` index to draw. `present` holds the indices the set has (all required ones always). `fallback` is
 * true when the cell is drawn with another piece, which the editor counts as 「대신 그린 벽」.
 */
export function topWallPiece(choice: TopWallChoice, present: ReadonlySet<number>, fallbackIndex: number) {
  const index = (name: TopWallRole | null) => name === null ? -1 : TOP_WALL_ROLES.indexOf(name)
  if (present.has(index(choice.role))) return { index: index(choice.role), fallback: false }
  if (present.has(index(choice.substitute))) return { index: index(choice.substitute), fallback: true }
  return { index: fallbackIndex, fallback: true }
}

export type ExitSide = 'up' | 'down' | 'side'
export interface ExitFrameChoice { side: ExitSide; flip: boolean }

/**
 * Which door frame picture an exit in a wall wants (prop `exitSide`) and whether it is mirrored (exit `frameFlip`).
 * The compass side is the one side that is neither floor nor wall. Inside the room (no such side) an exit in an
 * east–west wall counts as north and one in a north–south wall as west. Two or more open sides (a corner) are left to
 * the person: null.
 *
 * Top-down: north `up`, south `down`, west `side`, east `side` mirrored. Quarter has two picture pairs mirrored across
 * the screen: north (upper right edge) `up` and west (upper left) `up` mirrored, south (lower left) `down` and east
 * (lower right) `down` mirrored. Side view is not covered (W93).
 */
export function exitWallSide(view: CameraView, cell: TopWallCell): ExitFrameChoice | null {
  const outside = sides.filter(([dx, dy]) => open(cell, dx, dy)).map(([, , bit]) => bit)
  let compass: number
  if (outside.length === 1) compass = outside[0]
  else if (outside.length > 1) return null
  else if (cell.wall(1, 0) || cell.wall(-1, 0)) compass = N
  else if (cell.wall(0, 1) || cell.wall(0, -1)) compass = W
  else return null
  if (view === 'top-down') {
    if (compass === N) return { side: 'up', flip: false }
    if (compass === S) return { side: 'down', flip: false }
    return { side: 'side', flip: compass === E }
  }
  if (view === 'quarter') return { side: compass === N || compass === W ? 'up' : 'down', flip: compass === W || compass === E }
  return null
}
