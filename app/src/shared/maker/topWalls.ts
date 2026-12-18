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

/** Asks about the cell `dx`, `dy` away from the cell being drawn. */
export type CellTest = (dx: number, dy: number) => boolean

/**
 * What a wall or exit cell sees around it, as `topWallRoom` builds it. `wall`: a wall the piece joins (for a wall cell,
 * a drawn cell of the same set; for an exit, a wall of any set) or an exit with a door frame. `floor`: room floor, from
 * the walls alone (`topWallRoom`), never from terrain.
 */
export interface TopWallCell { wall: CellTest; floor: CellTest }

/** `role` is what this cell wants; `substitute` is drawn when the set has no `role` (T and cross only). */
export interface TopWallChoice { role: TopWallRole | null; substitute: TopWallRole | null }

/** The map as walls and exits only. `wall` is the set name or null; `exit` says whether an exit there has a frame. */
export interface TopWallGrid {
  size: readonly [number, number]
  wall(x: number, y: number): string | null
  exit(x: number, y: number): 'framed' | 'open' | null
}

/**
 * Inside and outside of a top-down room, decided by walls and exits only (W93 review). Walls of every set and every
 * exit close the room. Open cells reached from the map edge without crossing them are outside; the other open cells
 * are inside. A frameless exit is floor for the walls beside it.
 *
 * Walls whose group (walls and exits touching side by side) touches the inside face it: their floor is the inside. A
 * group that touches no inside (a wall line still being painted, a wall standing in the open) uses every open cell as
 * floor, so it is drawn as a partition until the room is closed. `hidden` wall cells touch no floor in their eight
 * neighbours (the outer cells of a wall two cells thick): they are not drawn (`wallPieces` −1) and still block.
 */
export interface TopWallRoom {
  inside(x: number, y: number): boolean
  hidden(x: number, y: number): boolean
  /** For a wall cell. */
  cell(x: number, y: number): TopWallCell
  /** For an exit cell. */
  exitCell(x: number, y: number): TopWallCell
}

const N = 1, E = 4, S = 16, W = 64
const sides = [[0, -1, N], [1, 0, E], [0, 1, S], [-1, 0, W]] as const
const around = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const
const diagonals: Record<string, [number, number]> = { 20: [1, 1], 80: [-1, 1], 65: [-1, -1], 5: [1, -1] }
const corners: Record<string, readonly string[]> = rules.corners
const tees: Record<string, string> = rules.tees
const role = (name: string): TopWallRole => {
  const found = TOP_WALL_ROLES.find((known) => known === name)
  if (!found) throw new Error(`topWallRules.json의 조각 이름을 읽을 수 없습니다: ${name}`)
  return found
}
/** Roles that may draw in the part of a `frontHeight` 2 piece above its cell; the others leave it clear. */
export const TOP_WALL_RAISED: readonly TopWallRole[] = rules.raised.map(role)

export function topWallRoom(grid: TopWallGrid): TopWallRoom {
  const [width, height] = grid.size
  const onMap = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height
  const blocked = (x: number, y: number) => grid.wall(x, y) !== null || grid.exit(x, y) !== null
  const at = (x: number, y: number) => y * width + x
  const outside = new Uint8Array(width * height)
  const queue: number[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((x === 0 || y === 0 || x === width - 1 || y === height - 1) && !blocked(x, y)) {
        outside[at(x, y)] = 1
        queue.push(at(x, y))
      }
    }
  }
  while (queue.length) {
    const i = queue.pop() ?? 0
    const x = i % width, y = Math.floor(i / width)
    for (const [dx, dy] of sides) {
      const nx = x + dx, ny = y + dy
      if (!onMap(nx, ny) || blocked(nx, ny) || outside[at(nx, ny)]) continue
      outside[at(nx, ny)] = 1
      queue.push(at(nx, ny))
    }
  }
  const open = (x: number, y: number) => onMap(x, y) && !blocked(x, y)
  const inside = (x: number, y: number) => open(x, y) && !outside[at(x, y)]

  // Groups of walls and exits touching side by side; each knows whether it touches the inside.
  const group = new Int32Array(width * height).fill(-1)
  const facesInside: boolean[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!blocked(x, y) || group[at(x, y)] >= 0) continue
      const id = facesInside.length
      let touches = false
      const stack = [at(x, y)]
      group[at(x, y)] = id
      while (stack.length) {
        const i = stack.pop() ?? 0
        const cx = i % width, cy = Math.floor(i / width)
        touches ||= around.some(([dx, dy]) => inside(cx + dx, cy + dy))
        for (const [dx, dy] of sides) {
          const nx = cx + dx, ny = cy + dy
          if (!onMap(nx, ny) || !blocked(nx, ny) || group[at(nx, ny)] >= 0) continue
          group[at(nx, ny)] = id
          stack.push(at(nx, ny))
        }
      }
      facesInside.push(touches)
    }
  }
  const floorFor = (x: number, y: number) => {
    const roomSide = facesInside[group[at(x, y)]] ? inside : open
    return (nx: number, ny: number) => onMap(nx, ny) && (grid.exit(nx, ny) === 'open' || roomSide(nx, ny))
  }
  const hidden = (x: number, y: number) => {
    if (!onMap(x, y) || grid.wall(x, y) === null) return false
    const floor = floorFor(x, y)
    return !around.some(([dx, dy]) => floor(x + dx, y + dy))
  }
  const framed = (x: number, y: number) => onMap(x, y) && grid.exit(x, y) === 'framed'
  return {
    inside,
    hidden,
    cell: (x, y) => {
      const floor = floorFor(x, y), set = grid.wall(x, y)
      return {
        wall: (dx, dy) => framed(x + dx, y + dy) || (onMap(x + dx, y + dy) && grid.wall(x + dx, y + dy) === set && !hidden(x + dx, y + dy)),
        floor: (dx, dy) => floor(x + dx, y + dy)
      }
    },
    exitCell: (x, y) => {
      const floor = floorFor(x, y)
      return {
        wall: (dx, dy) => framed(x + dx, y + dy) || (onMap(x + dx, y + dy) && grid.wall(x + dx, y + dy) !== null),
        floor: (dx, dy) => floor(x + dx, y + dy)
      }
    }
  }
}

/** The four-side mask of wall neighbours, with quarter's numbers (N=1, E=4, S=16, W=64). */
export function topWallMask({ wall }: Pick<TopWallCell, 'wall'>): number {
  return sides.reduce((mask, [dx, dy, bit]) => wall(dx, dy) ? mask | bit : mask, 0)
}

/** Neither floor nor wall: outside the room or off the map. */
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
 * Picks the role of a top-down wall cell from `TopWallRoom.cell`. Corners tell outer from inner by the diagonal between
 * their two walls: floor there is the room's own corner (outer), otherwise the room bends around it (inner, named
 * after the side the room is cut away). A lone cell has no role (`fallback`). Hidden cells are not asked.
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

export interface TopWallSet { present: ReadonlySet<number>; fallback: number }

/**
 * `wallPieces` for a top-down map: −1 for no wall and for hidden cells, else the chosen index of the cell's set.
 * `substituted` counts the cells drawn with another piece. A set missing from `sets` draws nothing.
 */
export function topWallPieces(grid: TopWallGrid, sets: Readonly<Record<string, TopWallSet>>) {
  const room = topWallRoom(grid)
  let substituted = 0
  const pieces = Array.from({ length: grid.size[1] }, (_, y) => Array.from({ length: grid.size[0] }, (_, x) => {
    const name = grid.wall(x, y)
    const set = name === null || !Object.hasOwn(sets, name) ? undefined : sets[name]
    if (!set || room.hidden(x, y)) return -1
    const piece = topWallPiece(topWallRole(room.cell(x, y)), set.present, set.fallback)
    if (piece.fallback) substituted++
    return piece.index
  }))
  return { pieces, substituted }
}

export type ExitSide = 'up' | 'down' | 'side'
export interface ExitFrameChoice { side: ExitSide; flip: boolean }

/**
 * Which door frame picture an exit in a wall wants (prop `exitSide`) and whether it is mirrored (exit `frameFlip`),
 * from `TopWallRoom.exitCell`. The exit faces away from its one floor side. With floor on two opposite sides it is a
 * partition door: between walls east and west it counts as north, between walls north and south as west. Any other
 * case (a corner, no floor, floor on three sides) is left to the person: null.
 *
 * Top-down: north `up`, south `down`, west `side`, east `side` mirrored. Quarter has two picture pairs mirrored across
 * the screen: north (upper right edge) `up` and west (upper left) `up` mirrored, south (lower left) `down` and east
 * (lower right) `down` mirrored. Side view is not covered (W93).
 */
export function exitWallSide(view: CameraView, cell: TopWallCell): ExitFrameChoice | null {
  const floors = sides.filter(([dx, dy]) => cell.floor(dx, dy)).map(([, , bit]) => bit)
  const mask = floors.reduce((sum, bit) => sum | bit, 0)
  const opposite: Record<number, number> = { [N]: S, [S]: N, [E]: W, [W]: E }
  let compass: number
  if (floors.length === 1) compass = opposite[floors[0]]
  else if (mask === (N | S) && cell.wall(1, 0) && cell.wall(-1, 0)) compass = N
  else if (mask === (E | W) && cell.wall(0, 1) && cell.wall(0, -1)) compass = W
  else return null
  if (view === 'top-down') {
    if (compass === N) return { side: 'up', flip: false }
    if (compass === S) return { side: 'down', flip: false }
    return { side: 'side', flip: compass === E }
  }
  if (view === 'quarter') return { side: compass === N || compass === W ? 'up' : 'down', flip: compass === W || compass === E }
  return null
}
