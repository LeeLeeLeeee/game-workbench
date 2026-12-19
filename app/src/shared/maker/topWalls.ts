import { BOX_NEIGHBOURS, boxShadeChoice, boxWallChoice } from './boxWalls'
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
  /**
   * W95, for a box wall cell: the room floor around it, where no exit is floor (an exit stands in the wall line, with a
   * frame or without, so the walls beside it stay straight). `closed` is false for a cell that touches no inside (a
   * wall still being painted, also one drawn on from a closed room): every open cell is its floor then, so a wall that
   * blocks the way is never left undrawn. Each cell is judged alone, not with the walls it is joined to.
   */
  boxCell(x: number, y: number): { floor: CellTest; closed: boolean }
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
    boxCell: (x, y) => {
      const closed = around.some(([dx, dy]) => inside(x + dx, y + dy))
      const roomSide = closed ? inside : open
      return { floor: (dx, dy) => roomSide(x + dx, y + dy), closed }
    },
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

/** A W93 「앞면만」 set (`wall.json` version 2). */
export interface TopFrontWallSet { present: ReadonlySet<number>; fallback: number }
/** A W95 「상자 안」 set (`wall.json` version 3, shape box); `shade` says whether it has `shade.png`. */
export interface TopBoxWallSet { shape: 'box'; shade: boolean }
export type TopWallSet = TopFrontWallSet | TopBoxWallSet
const isBox = (set: TopWallSet | undefined): set is TopBoxWallSet => !!set && 'shape' in set

/** `map.json` `wallShades`: the shade piece `piece` of `set` (a column of its `shade.png`) over the floor cell `at`. */
export interface WallShade { at: [number, number]; set: string; piece: number }

/**
 * `wallPieces` for a top-down map: −1 for no wall and for hidden cells, else the chosen index of the cell's set.
 * A set missing from `sets` draws nothing. Each cell follows the rule of its own set, so one room may mix both shapes.
 * - 「앞면만」 cells (W93): `topWallRole`; `substituted` counts the cells drawn with another piece.
 * - 「상자 안」 cells (W95): `boxWallChoice` on `TopWallRoom.boxCell`. `unfit` lists the cells no piece fits in a closed
 *   room (「그릴 수 없는 벽 칸」) and `unclosed` the drawn cells that touch no room inside (「닫히지 않은 벽」); both
 *   are still drawn.
 * `shades` is `wallShades`: for each room floor cell (never an exit or a wall), the shade cast by the drawn box wall
 * cells north, west and north-west of it whose set has a shade, top row first. The open-cell fallback used for
 * drawing unclosed walls never extends the shaded area beyond the interior.
 */
export function topWallPieces(grid: TopWallGrid, sets: Readonly<Record<string, TopWallSet>>) {
  const room = topWallRoom(grid)
  const [width, height] = grid.size
  const setAt = (x: number, y: number) => {
    const name = grid.wall(x, y)
    return name === null || !Object.hasOwn(sets, name) ? undefined : sets[name]
  }
  let substituted = 0
  const unfit: [number, number][] = [], unclosed: [number, number][] = []
  const pieces = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => {
    const set = setAt(x, y)
    if (!set) return -1
    if (isBox(set)) {
      const { floor, closed } = room.boxCell(x, y)
      const { role, fit } = boxWallChoice(BOX_NEIGHBOURS.reduce((mask, [dx, dy, bit]) => floor(dx, dy) ? mask | bit : mask, 0))
      if (role === null) return -1
      if (!closed) unclosed.push([x, y])
      else if (!fit) unfit.push([x, y])
      return TOP_WALL_ROLES.indexOf(role)
    }
    if (room.hidden(x, y)) return -1
    const piece = topWallPiece(topWallRole(room.cell(x, y)), set.present, set.fallback)
    if (piece.fallback) substituted++
    return piece.index
  }))
  const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height
  const shades: WallShade[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!room.inside(x, y)) continue
      const casts = (dx: number, dy: number) => {
        const cx = x + dx, cy = y + dy
        const set = inMap(cx, cy) ? setAt(cx, cy) : undefined
        return isBox(set) && set.shade && pieces[cy][cx] >= 0
      }
      const shade = boxShadeChoice(BOX_NEIGHBOURS.reduce((mask, [dx, dy, bit]) => casts(dx, dy) ? mask | bit : mask, 0))
      if (!shade) continue
      const [dx, dy] = BOX_NEIGHBOURS.find(([, , bit]) => bit === shade.from) ?? [0, 0]
      shades.push({ at: [x, y], set: grid.wall(x + dx, y + dy) ?? '', piece: shade.index })
    }
  }
  return { pieces, substituted, unfit, unclosed, shades }
}

/**
 * The `*_API` markers of `map.gd` a room needs, as the lowest number of each (0: not needed), so the app asks for an
 * addon by what the room really uses (W95 review 12). `boxSets` are the room's box wall sets and `floorFrames` the door
 * frame props with `exitLayer: "floor"`.
 * - `TOP_WALL_API` 1: a top-down room with a 「앞면만」 wall cell, or an exit with `frameFlip` in any view (W93).
 * - `BOX_WALL_API` 1: a box wall cell, a `wallShades` entry, or an exit whose closed frame is drawn on the floor layer
 *   (an exit's open and locked pictures share the layer of its closed frame, so only that one decides).
 * - `BOX_WALL_API` 2: a quarter box cell or its shade.
 */
export function wallAddonNeeds(
  map: { view: CameraView; walls: readonly (readonly (string | null)[])[]; wallShades?: readonly unknown[]
    exits: readonly { frame?: string; frameFlip?: boolean }[] },
  boxSets: ReadonlySet<string>, floorFrames: ReadonlySet<string>
): { TOP_WALL_API: number; BOX_WALL_API: number } {
  const cells = map.view !== 'side' ? map.walls.flat().flatMap((key) => key === null ? [] : [key]) : []
  const front = (map.view === 'top-down' && cells.some((key) => !boxSets.has(key))) || map.exits.some((exit) => exit.frameFlip === true)
  const box = cells.some((key) => boxSets.has(key)) || !!map.wallShades?.length
  const floor = map.exits.some(({ frame }) => frame !== undefined && floorFrames.has(frame))
  return { TOP_WALL_API: front ? 1 : 0, BOX_WALL_API: box && map.view === 'quarter' ? 2 : box || floor ? 1 : 0 }
}

/**
 * Door frame `exitSide` values (prop.json). W95 adds `side-right`: the frame of a top-down room's right wall, drawn as
 * it is. A set without it mirrors `side`, as before.
 */
export const EXIT_SIDES = ['up', 'down', 'side', 'side-right'] as const
export type ExitSide = typeof EXIT_SIDES[number]
export interface ExitFrameChoice { side: ExitSide; flip: boolean }

/** W93 quarter sets have only two directions. */
export function legacyQuarterFrame(side: ExitSide): ExitFrameChoice {
  if (side === 'side-right') return { side: 'down', flip: true }
  if (side === 'side') return { side: 'up', flip: true }
  return { side, flip: false }
}

/**
 * W95 prop.json `exitLayer` of a door frame: `"floor"` draws it flat with the box walls, under every actor and prop.
 * Missing keeps the W93 order (sorted with actors at the cell centre). `undefined` when missing, null when wrong.
 */
export function readExitLayer(raw: Record<string, unknown>): 'floor' | undefined | null {
  if (raw.exitLayer === undefined) return undefined
  return raw.exitFrame === true && raw.exitLayer === 'floor' ? 'floor' : null
}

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
  return exitWallSides(view, cell).at(-1) ?? null
}

/**
 * The wall an exit stands in, by the rule of `exitWallSide`: `top` (north), `right` (east), `bottom` (south), `left`
 * (west), or null where the person decides.
 */
export function exitWallCompass(cell: TopWallCell): 'top' | 'right' | 'bottom' | 'left' | null {
  const floors = sides.filter(([dx, dy]) => cell.floor(dx, dy)).map(([, , bit]) => bit)
  const mask = floors.reduce((sum, bit) => sum | bit, 0)
  const opposite: Record<number, number> = { [N]: S, [S]: N, [E]: W, [W]: E }
  let compass: number
  if (floors.length === 1) compass = opposite[floors[0]]
  else if (mask === (N | S) && cell.wall(1, 0) && cell.wall(-1, 0)) compass = N
  else if (mask === (E | W) && cell.wall(0, 1) && cell.wall(0, -1)) compass = W
  else return null
  return compass === N ? 'top' : compass === S ? 'bottom' : compass === W ? 'left' : 'right'
}

/**
 * W95: every door frame picture that suits the exit, the best first; the app takes the first one whose set has a closed
 * frame. A top-down right wall wants `side-right` as drawn, then `side` mirrored (the W93 choice, always last, so sets
 * made before W95 are picked as before). Empty where `exitWallSide` is null.
 */
export function exitWallSides(view: CameraView, cell: TopWallCell): ExitFrameChoice[] {
  const compass = exitWallCompass(cell)
  if (!compass) return []
  const side: ExitSide = compass === 'top' ? 'up' : compass === 'bottom' ? 'down' : compass === 'left' ? 'side' : 'side-right'
  if (view === 'quarter') return [legacyQuarterFrame(side)]
  if (view !== 'top-down') return []
  if (side === 'side-right') return [{ side, flip: false }, { side: 'side', flip: true }]
  return [{ side, flip: false }]
}
