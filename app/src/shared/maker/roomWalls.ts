import type { MapV2 } from './map'
import type { Point } from './projection'
import type { quarterBoxFrame } from './quarterBoxWalls'
import type { RoomPlacement, RoomPropImage } from './room'
import type { RoomImage } from './roomGround'
import { exitWallSide, exitWallSides, legacyQuarterFrame, TOP_WALL_ROLES, topWallPieces, topWallRoom, type ExitFrameChoice, type TopWallGrid, type TopWallSet } from './topWalls'
import wallRules from './wallRules.json'

export interface RoomWallSet {
  /** W93: a top-down set (wall.json v2). `high` holds its pieces by index, already mirrored where `flipX`; `masks` and `low`
   * are empty and `lowHeight` equals `height` (the piece height). Missing: a quarter set. */
  view?: 'top-down'
  /** A box set's piece rows and optional shade strip. The first row is also in high. */
  box?: { variants: Record<number, RoomImage>[]; shades?: Record<number, RoomImage> }
  displayName?: string
  height: number
  lowHeight: number
  masks: Record<number, number>
  fallback: number
  high: Record<number, RoomImage>
  low: Record<number, RoomImage>
}

export type RoomWallSets = Record<string, RoomWallSet>
type WallExit = MapV2['exits'][number]
type WallCell = { cell: Point; wall: string | null }

const neighbors = [[0, -1, 1], [1, 0, 4], [0, 1, 16], [-1, 0, 64]]
const cellKey = ([x, y]: Point) => `${x},${y}`
const wallName = (key: string) => key.split(':')[0]

export function usedWallNames(walls: MapV2['walls'] = [], heightFaces?: string): Set<string> {
  const names = new Set<string>()
  if (heightFaces) names.add(heightFaces)
  for (const row of walls) {
    for (const key of row) if (key !== null) names.add(wallName(key))
  }
  return names
}

export function roomWallPiece(mask: number, set: Pick<RoomWallSet, 'masks' | 'fallback'>) {
  const straight = mask === 4 ? 68 : mask === 16 ? 17 : mask
  const piece = set.masks[mask] ?? set.masks[straight]
  return { index: piece ?? set.fallback, fallback: piece === undefined }
}

const framedCells = (exits: WallExit[]) => exits.filter((exit) => exit.frame || exit.openFrame || (exit.opens === 'key' && exit.lockedFrame)).map(({ cell }) => cell)

function wallMask(walls: MapV2['walls'], frames: Set<string>, x: number, y: number) {
  let mask = 0
  for (const [dx, dy, bit] of neighbors) {
    const nx = x + dx, ny = y + dy
    if (walls[ny]?.[nx] === walls[y][x] || frames.has(cellKey([nx, ny]))) mask |= bit
  }
  return mask
}

function pieceAt(walls: MapV2['walls'], sets: RoomWallSets, frames: Set<string>, x: number, y: number) {
  const key = walls[y][x]
  if (key === null) return { index: -1, fallback: false }
  const name = wallName(key)
  if (!Object.hasOwn(sets, name)) return
  return roomWallPiece(wallMask(walls, frames, x, y), sets[name])
}

/** The room as walls and exits for `topWalls.ts`; exits with any frame picture are 「framed」. */
export function topWallGrid(room: Pick<MapV2, 'size' | 'walls' | 'exits'>): TopWallGrid {
  const exits = new Map(room.exits.map(({ cell }) => [cellKey(cell), 'open' as 'framed' | 'open']))
  for (const cell of framedCells(room.exits)) exits.set(cellKey(cell), 'framed')
  return {
    size: room.size,
    wall: (x, y) => {
      const key = room.walls[y]?.[x] ?? null
      return key === null ? null : wallName(key)
    },
    exit: (x, y) => exits.get(cellKey([x, y])) ?? null
  }
}

const topWallSets = (sets: RoomWallSets): Record<string, TopWallSet> => Object.fromEntries(Object.entries(sets)
  .filter(([, set]) => set.view === 'top-down')
  .map(([name, set]) => [name, set.box ? { shape: 'box' as const, shade: !!set.box.shades }
    : { present: new Set(Object.keys(set.high).map(Number)), fallback: set.fallback }]))

const ALL_TOP_PIECES: ReadonlySet<number> = new Set(TOP_WALL_ROLES.keys())
/** Stands for a cell `topWallPieces` drew with no piece of its own: never a real index. */
const NO_PIECE = -2

/**
 * W93: every piece of a top-down room, as `topWallPieces` picks them (the room's inside decides each cell, so any change
 * may change any piece), with the cells drawn by another piece (「대신 그린 벽 조각」): those whose piece differs from what a
 * set with every piece would draw. A cell whose set is not loaded keeps its saved piece unless the contract hides it (−1).
 */
export function topRoomWallPieces(room: Pick<MapV2, 'size' | 'walls' | 'wallPieces' | 'exits'>, sets: RoomWallSets) {
  const grid = topWallGrid(room)
  const loaded = topWallSets(sets)
  const missing = Object.fromEntries([...usedWallNames(room.walls)].filter((name) => !Object.hasOwn(loaded, name))
    .map((name) => [name, { present: new Set<number>(), fallback: NO_PIECE }]))
  const drawn = topWallPieces(grid, { ...loaded, ...missing })
  const full = topWallPieces(grid, Object.fromEntries(Object.entries(loaded)
    .map(([name, set]) => [name, 'shape' in set ? set : { present: ALL_TOP_PIECES, fallback: NO_PIECE }]))).pieces
  const fallbacks: Point[] = []
  const pieces = drawn.pieces.map((row, y) => row.map((piece, x) => {
    if (piece === NO_PIECE) return room.wallPieces[y]?.[x] ?? -1
    if (piece >= 0 && (full[y][x] === NO_PIECE || full[y][x] !== piece)) fallbacks.push([x, y])
    return piece
  }))
  return { ...drawn, pieces, fallbacks }
}

/** Replaces only the changed rows, so an unchanged room stays the same object. */
function withTopWallPieces(room: RoomPlacement, sets: RoomWallSets): RoomPlacement {
  const { pieces, shades: drawnShades } = topRoomWallPieces(room, sets)
  let changed = false
  const wallPieces = room.wallPieces.map((row, y) => {
    if (row.every((piece, x) => piece === pieces[y][x])) return row
    changed = true
    return pieces[y]
  })
  const saved = room.wallShades
  let shades = drawnShades
  if (saved?.length) {
    const names = usedWallNames(room.walls)
    const exits = new Set(room.exits.map(({ cell }) => cellKey(cell)))
    const unavailable = saved.filter(({ at: [x, y], set }) =>
      !Object.hasOwn(sets, set) && names.has(set) && room.walls[y]?.[x] === null && !exits.has(cellKey([x, y])))
    if (unavailable.length) {
      const byCell = new Map(drawnShades.map((shade) => [cellKey(shade.at), shade]))
      for (const shade of unavailable) byCell.set(cellKey(shade.at), shade)
      shades = [...byCell.values()].sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0])
    }
  }
  const sameShades = shades.length === 0 ? saved === undefined : saved?.length === shades.length && shades.every(({ at, set, piece }, i) =>
    saved?.[i].at[0] === at[0] && saved[i].at[1] === at[1] && saved[i].set === set && saved[i].piece === piece)
  if (!changed && sameShades) return room
  const { wallShades: _old, ...rest } = room
  return { ...rest, wallPieces, ...(shades.length && { wallShades: shades }) }
}

export function roomWallStatus(room: Pick<MapV2, 'view' | 'size' | 'walls' | 'wallPieces' | 'exits'>, sets: RoomWallSets) {
  if (room.view === 'top-down') {
    const { pieces, fallbacks, unfit, unclosed } = topRoomWallPieces(room, sets)
    return { fallbacks: fallbacks.filter(([x, y]) => pieces[y][x] === room.wallPieces[y][x]), unfit, unclosed }
  }
  const frames = new Set(framedCells(room.exits).map(cellKey))
  const cells: Point[] = []
  room.walls.forEach((row, y) => row.forEach((wall, x) => {
    if (wall === null) return
    const piece = pieceAt(room.walls, sets, frames, x, y)
    if (piece?.fallback && piece.index === room.wallPieces[y][x]) cells.push([x, y])
  }))
  return { fallbacks: cells, unfit: [], unclosed: [] }
}

export function roomWallFallbacks(room: Parameters<typeof roomWallStatus>[0], sets: RoomWallSets): Point[] {
  return roomWallStatus(room, sets).fallbacks
}

/** Refreshes derived box wall output without changing a room that only uses legacy sets. */
export function refreshBoxWalls(room: RoomPlacement, sets: RoomWallSets): RoomPlacement {
  if (room.view !== 'top-down') return room
  if (!room.wallShades && ![...usedWallNames(room.walls)].some((name) => sets[name]?.box)) return room
  return withTopWallPieces(room, sets)
}

const sixPieceRules = {
  masks: Object.fromEntries(wallRules.pieces.slice(0, 6).map(([, mask], index) => [mask, index])),
  fallback: wallRules.fallback
}

export function roomWallOverrides(room: RoomPlacement, sets: RoomWallSets, before = room): Point[] {
  // A top-down room's pieces are always the automatic ones.
  if (room.view === 'top-down') return []
  const saved = new Set(before.wallPieceOverrides?.map(cellKey))
  const frames = new Set(framedCells(room.exits).map(cellKey))
  const expanded = new Set(Object.entries(sets).filter(([, set]) =>
    set.fallback === wallRules.fallback && wallRules.pieces.every(([, mask], index) => set.masks[Number(mask)] === index)
  ).map(([name]) => name))
  const cells: Point[] = []
  room.walls.forEach((row, y) => row.forEach((wall, x) => {
    if (wall === null) return
    const cell: Point = [x, y]
    const index = room.wallPieces[y][x]
    const unchanged = wall === before.walls[y][x] && index === before.wallPieces[y][x]
    const chosen = saved.has(cellKey(cell)) && unchanged
    const name = wallName(wall)
    const set = Object.hasOwn(sets, name) ? sets[name] : undefined
    if (!set || (unchanged && before.wallPieceOverrides !== undefined)) {
      if (chosen) cells.push(cell)
      return
    }
    const mask = wallMask(room.walls, frames, x, y)
    if (index === roomWallPiece(mask, set).index) return
    // Old work has no choice record. Recognize the original six-piece defaults in their expanded set.
    if (unchanged && expanded.has(name) && index === roomWallPiece(mask, sixPieceRules).index) return
    cells.push(cell)
  }))
  return cells
}

/** Refresh set heights and automatic pieces, preserving valid manual choices. */
export function refreshRoomWalls(room: RoomPlacement, sets: RoomWallSets): RoomPlacement {
  if (room.view === 'top-down' && room.wallSets.length) {
    const wallSets = room.wallSets.map((wall) => {
      const set = sets[wall.name]
      return set ? { name: wall.name, height: set.height, lowHeight: set.lowHeight } : wall
    })
    return { ...withTopWallPieces({ ...room, wallSets }, sets), wallPieceOverrides: [] }
  }
  if (room.view !== 'quarter' || !room.wallSets.length) return room
  const frames = new Set(framedCells(room.exits).map(cellKey))
  const wallSets = room.wallSets.map((wall) => {
    const set = sets[wall.name]
    return set ? { name: wall.name, height: set.height, lowHeight: set.lowHeight } : wall
  })
  const chosen = new Set(roomWallOverrides(room, sets).map(cellKey))
  const wallPieceOverrides: Point[] = []
  const wallPieces = room.walls.map((row, y) => row.map((wall, x) => {
    if (wall === null) return -1
    const index = room.wallPieces[y][x]
    const name = wallName(wall)
    const set = Object.hasOwn(sets, name) ? sets[name] : undefined
    const sprites = wall.endsWith(':low') ? set?.low : set?.high
    if (chosen.has(cellKey([x, y])) && (!sprites || Object.hasOwn(sprites, index))) {
      wallPieceOverrides.push([x, y])
      return index
    }
    return pieceAt(room.walls, sets, frames, x, y)?.index ?? index
  }))
  return { ...room, wallSets, wallPieces, wallPieceOverrides }
}

function updateWalls(room: RoomPlacement, changes: WallCell[], sets: RoomWallSets): RoomPlacement {
  const walls = room.walls.slice()
  const rows = new Set<number>()
  const wallSets = new Map(room.wallSets.map((set) => [set.name, set]))
  for (const { cell: [x, y], wall } of changes) {
    if (!rows.has(y)) {
      walls[y] = walls[y].slice()
      rows.add(y)
    }
    walls[y][x] = wall
    if (wall === null) continue
    const name = wallName(wall)
    const set = sets[name]
    if (set) wallSets.set(name, { name, height: set.height, lowHeight: set.lowHeight })
  }
  if (!rows.size) return room
  return { ...room, walls, wallSets: [...wallSets.values()] }
}

/** Whether `wall` (a set key, or null to erase) may be painted in this room: a set of the room's view, no `:low` top-down. */
function wallRoom(room: RoomPlacement, wall: string | null, sets: RoomWallSets): boolean {
  if (room.view !== 'quarter' && room.view !== 'top-down') return false
  if (wall === null) return true
  const name = wallName(wall)
  if (!Object.hasOwn(sets, name)) return false
  return room.view === 'top-down' ? sets[name].view === 'top-down' && wall === name : sets[name].view === undefined
}

export function paintRoomWalls(room: RoomPlacement, cells: Point[], wall: string | null, sets: RoomWallSets,
  isOccupied?: (cell: Point) => boolean): RoomPlacement {
  if (!wallRoom(room, wall, sets)) return room
  const exits = new Set(room.exits.map(({ cell }) => cellKey(cell)))
  return updateWalls(room, cells.filter((cell) => room.walls[cell[1]][cell[0]] !== wall && !exits.has(cellKey(cell)) &&
    (wall === null || !isOccupied?.(cell)))
    .map((cell) => ({ cell, wall })), sets)
}

export function surroundRoom(room: RoomPlacement, name: string, sets: RoomWallSets,
  isOccupied?: (cell: Point) => boolean): RoomPlacement {
  if (!wallRoom(room, name, sets)) return room
  // Quarter rooms keep the two front sides low; top-down pieces show their own faces (W93).
  const low = room.view === 'quarter' ? `${name}:low` : name
  const [cols, rows] = room.size
  const exits = new Set(room.exits.map(({ cell }) => cellKey(cell)))
  const cells: WallCell[] = []
  function add(x: number, y: number, wall: string) {
    const cell: Point = [x, y]
    if (room.walls[y][x] === null && !exits.has(cellKey(cell)) && !isOccupied?.(cell)) cells.push({ cell, wall })
  }
  for (let x = 0; x < cols; x++) add(x, 0, name)
  for (let y = 1; y < rows; y++) add(0, y, name)
  for (let x = 1; x < cols; x++) add(x, rows - 1, low)
  for (let y = 1; y < rows - 1; y++) add(cols - 1, y, low)
  return updateWalls(room, cells, sets)
}

export function copyRoomPerimeter(source: RoomPlacement, room: RoomPlacement, sets: RoomWallSets): RoomPlacement {
  if (source.view !== 'quarter' && source.view !== 'top-down') return room
  const [width, height] = room.size
  const [sourceWidth, sourceHeight] = source.size
  const perimeter: Point[] = []
  for (let x = 0; x < sourceWidth; x++) perimeter.push([x, 0])
  for (let y = 1; y < sourceHeight; y++) perimeter.push([sourceWidth - 1, y])
  for (let x = sourceWidth - 2; x >= 0; x--) perimeter.push([x, sourceHeight - 1])
  for (let y = sourceHeight - 2; y > 0; y--) perimeter.push([0, y])

  const exits = new Set(source.exits.map(({ cell }) => cellKey(cell)))
  const inherited = new Map<string, string>()
  const walls = perimeter.map(([x, y]) => source.walls[y][x])
  for (const [index, cell] of perimeter.entries()) {
    const key = cellKey(cell)
    if (walls[index] !== null || !exits.has(key)) continue
    // Look across consecutive doors only, preserving deliberate gaps.
    for (let distance = 1, before = true, after = true; distance < perimeter.length && (before || after); distance++) {
      const left = (index - distance + perimeter.length) % perimeter.length
      const right = (index + distance) % perimeter.length
      const wall = (before ? walls[left] : null) ?? (after ? walls[right] : null)
      if (wall !== null) {
        inherited.set(key, wall)
        break
      }
      before = before && exits.has(cellKey(perimeter[left]))
      after = after && exits.has(cellKey(perimeter[right]))
    }
  }

  const changes: WallCell[] = []
  function copy(x: number, y: number) {
    const sx = Math.round(x * (sourceWidth - 1) / (width - 1))
    const sy = Math.round(y * (sourceHeight - 1) / (height - 1))
    const wall = source.walls[sy][sx] ?? inherited.get(cellKey([sx, sy])) ?? null
    if (wall === null) return
    const name = wallName(wall)
    if (!Object.hasOwn(sets, name)) throw new Error(`벽 세트 ${name}을 읽을 수 없습니다. 이 벽을 게임에 등록하거나 둘레 벽 없이 새 방을 만드세요.`)
    changes.push({ cell: [x, y], wall })
  }
  for (let x = 0; x < width; x++) {
    copy(x, 0)
    copy(x, height - 1)
  }
  for (let y = 1; y < height - 1; y++) {
    copy(0, y)
    copy(width - 1, y)
  }
  return resolveRoomWalls(updateWalls(room, changes, sets), sets, room)
}

export function resolveRoomWalls(room: RoomPlacement, sets: RoomWallSets, previous: RoomPlacement): RoomPlacement {
  if (room.view !== 'quarter' && room.view !== 'top-down') return room
  const next = updateWalls(room, room.exits.filter(({ cell: [x, y] }) => room.walls[y][x] !== null)
    .map(({ cell }) => ({ cell, wall: null })), sets)
  if (room.view === 'top-down') return withTopWallPieces(next, sets)
  const affected = new Map<string, Point>()
  const add = (x: number, y: number) => {
    if (next.walls[y]?.[x] !== undefined) affected.set(cellKey([x, y]), [x, y])
  }
  const touch = (x: number, y: number) => {
    add(x, y)
    for (const [dx, dy] of neighbors) add(x + dx, y + dy)
  }
  for (const [y, row] of next.walls.entries()) {
    if (row === previous.walls[y]) continue
    row.forEach((wall, x) => { if (wall !== previous.walls[y][x]) touch(x, y) })
  }
  const framed = framedCells(next.exits)
  const before = framedCells(previous.exits)
  const frames = new Set(framed.map(cellKey))
  const oldFrames = new Set(before.map(cellKey))
  for (const cell of framed) { if (!oldFrames.has(cellKey(cell))) touch(...cell) }
  for (const cell of before) { if (!frames.has(cellKey(cell))) touch(...cell) }

  const pieces = next.wallPieces.slice()
  const rows = new Set<number>()
  for (const [x, y] of affected.values()) {
    const piece = pieceAt(next.walls, sets, frames, x, y)
    if (!piece || pieces[y][x] === piece.index) continue
    if (!rows.has(y)) {
      pieces[y] = pieces[y].slice()
      rows.add(y)
    }
    pieces[y][x] = piece.index
  }
  return rows.size ? { ...next, wallPieces: pieces } : next
}

type QuarterFrame = ReturnType<typeof quarterBoxFrame>
type FrameProps = Readonly<Record<string, Pick<RoomPropImage, 'exitSide' | 'exitState' | 'exitSet' | 'exitLayer'> & {
  exitWallHeight?: QuarterFrame['height']
}>>
const frameSets = (props: FrameProps) => new Set(Object.values(props).flatMap(({ exitSet }) => exitSet ? [exitSet] : []))

/** Draft props stay available to draw existing doors. Only registered frames can be picked automatically. */
export function registeredExitFrameProps(props: Readonly<Record<string, FrameProps[string] & Pick<RoomPropImage, 'folder'>>>): FrameProps {
  return Object.fromEntries(Object.entries(props).filter(([, prop]) => prop.folder && prop.exitSet))
}

/** W93: the set a door frame prop belongs to, or the room's only set when `frame` is empty. */
export function exitFrameSet(props: FrameProps, frame?: string): string | undefined {
  if (frame) return Object.hasOwn(props, frame) ? props[frame].exitSet : undefined
  const sets = frameSets(props)
  return sets.size === 1 ? [...sets][0] : undefined
}

type ExitFrames = { frame: string } & Pick<WallExit, 'openFrame' | 'lockedFrame' | 'frameFlip'>

/**
 * W93: the frames of `set` for one side of a wall, or null without a closed frame of that side. A missing locked frame
 * uses the closed one; a missing open frame leaves `openFrame` out (the editor says 「열린 그림 없음」).
 */
export function exitSideFrames(props: FrameProps, set: string, side: string | undefined, height?: QuarterFrame['height']): Omit<ExitFrames, 'frameFlip'> | null {
  const named = (state: string) => Object.keys(props).sort().find((name) =>
    props[name].exitSet === set && props[name].exitSide === side &&
    props[name].exitWallHeight === height && props[name].exitState === state)
  const frame = named('closed')
  if (!frame) return null
  const openFrame = named('open')
  return { frame, lockedFrame: named('locked') ?? frame, ...(openFrame ? { openFrame } : {}) }
}

/** W96: a closed frame selects the whole height group. Only a missing group permits the W93 fallback. */
export function quarterBoxExitFrames(props: FrameProps, set: string, choice: QuarterFrame): ExitFrames | null {
  return exitSideFrames(props, set, choice.side, choice.height) ?? choiceFrames(props, set, legacyQuarterFrame(choice.side))
}

function choiceFrames(props: FrameProps, set: string, choice: ExitFrameChoice): ExitFrames | null {
  const frames = exitSideFrames(props, set, choice.side)
  return frames && { ...frames, ...(choice.flip ? { frameFlip: true } : {}) }
}

/**
 * W93 #9: the door frames of `set` for the exit at `cell` (already in `room`), by the wall it stands in (`exitWallSides`).
 * null leaves the choice to the person: a corner or unclear wall, or no closed frame of that side.
 */
export function exitFramePick(room: Pick<MapV2, 'view' | 'size' | 'walls' | 'exits'>, cell: Point, props: FrameProps, set: string): ExitFrames | null {
  const at = topWallRoom(topWallGrid(room)).exitCell(...cell)
  return firstSideFrames(props, set, exitWallSides(room.view, at))
}

function firstSideFrames(props: FrameProps, set: string, choices: ExitFrameChoice[]): ExitFrames | null {
  for (const choice of choices) {
    const frames = choiceFrames(props, set, choice)
    if (frames) return frames
  }
  return null
}

/** When the room has several sets, prefer its existing doors, then the layer of the wall at the new door. */
function newExitFrames(room: RoomPlacement, exit: WallExit, props: FrameProps, choices: ExitFrameChoice[], wallSets: RoomWallSets) {
  const used = new Set(room.exits.flatMap((other) => {
    const set = other !== exit && other.frame ? exitFrameSet(props, other.frame) : undefined
    return set ? [set] : []
  }))
  const inherited = used.size === 1 ? firstSideFrames(props, [...used][0], choices) : null
  if (inherited) return inherited

  const [x, y] = exit.cell
  const adjacent = choices[0].side === 'up' || choices[0].side === 'down'
    ? [room.walls[y][x - 1], room.walls[y][x + 1]]
    : [room.walls[y - 1]?.[x], room.walls[y + 1]?.[x]]
  const nearby = adjacent.flatMap((wall) => wall ? [wallName(wall)] : [])
  const wallNames = nearby.length ? nearby : [...usedWallNames(room.walls)]
  const layers = new Set(wallNames.map((name) => Object.hasOwn(wallSets, name) ? !!wallSets[name].box : undefined))
  const [floor] = layers
  if (layers.size !== 1 || floor === undefined) return null

  const matching = [...frameSets(props)].map((set) => firstSideFrames(props, set, choices))
    .filter((frames) => frames && (props[frames.frame].exitLayer === 'floor') === floor)
  return matching.length === 1 ? matching[0] : null
}

const sameChoice = (a: ExitFrameChoice | null, b: ExitFrameChoice | null) => a === b || (!!a && !!b && a.side === b.side && a.flip === b.flip)

/**
 * W93 review 1, 2: after any edit (walls painted or erased, an exit placed or moved), the exits whose wall side changed
 * from `before` take the frames of their set (`exitFrameSet`) for the new side, with nothing of the old pictures left.
 * An exit whose side stays keeps its pictures, the person's choice included. A cell match is for a renamed exit;
 * a new top-down one can also take the room's choice or a set matching the wall's layer.
 */
export function reframeExits(room: RoomPlacement, before: Pick<MapV2, 'view' | 'size' | 'walls' | 'exits'>, props: FrameProps,
  wallSets: RoomWallSets): RoomPlacement {
  if (room.view !== 'quarter' && room.view !== 'top-down') return room
  const now = topWallRoom(topWallGrid(room))
  const then = topWallRoom(topWallGrid(before))
  const currentIds = new Set(room.exits.map(({ id }) => id))
  let changed = false
  const exits = room.exits.map((exit) => {
    const cell = now.exitCell(...exit.cell)
    const choices = exitWallSides(room.view, cell)
    const choice = choices.at(-1)
    if (!choice) return exit
    const previous = before.exits.find(({ id }) => id === exit.id) ??
      before.exits.find(({ id, cell: [x, y] }) => !currentIds.has(id) && x === exit.cell[0] && y === exit.cell[1])
    if (previous && sameChoice(choice, exitWallSide(before.view, then.exitCell(...previous.cell)))) return exit
    const set = exitFrameSet(props, exit.frame)
    const frames = set ? firstSideFrames(props, set, choices)
      : !previous && room.view === 'top-down' && !exit.frame && !exit.openFrame && !exit.lockedFrame
        ? newExitFrames(room, exit, props, choices, wallSets) : null
    if (!frames) return exit
    changed = true
    const { frame: _frame, openFrame: _open, lockedFrame: _locked, frameFlip: _flip, ...rest } = exit
    return { ...rest, ...frames }
  })
  return changed ? { ...room, exits } : room
}

/**
 * W93 review 3, 4: the exit after the person picks its closed frame. A frame of a set brings that set's open and locked
 * frames of the same side and drops pictures of any other set (a missing open frame stays empty). The mirroring follows
 * the wall when the frame is one the wall asks for (`exitWallSides`: a right wall takes `side-right` as it is and
 * `side` mirrored, so a `side-right` frame picked over a mirrored `side` one loses the mirroring); otherwise it stays
 * the person's (the 「좌우」 buttons).
 */
export function pickClosedFrame<T extends WallExit>(room: Pick<MapV2, 'view' | 'size' | 'walls' | 'exits'>, exit: T, props: FrameProps): T {
  if (!exit.frame) return exit
  const set = exitFrameSet(props, exit.frame)
  const next = { ...exit }
  for (const key of ['openFrame', 'lockedFrame'] as const) {
    const name = next[key]
    if (name && (!Object.hasOwn(props, name) ? set !== undefined : props[name].exitSet !== set)) delete next[key]
  }
  if (!set) return next
  const [x, y] = exit.cell
  const wanted = exitWallSides(room.view, topWallRoom(topWallGrid(room)).exitCell(x, y))
    .map((choice) => choiceFrames(props, set, choice)).find((frames) => frames?.frame === exit.frame)
  const own = wanted ?? exitSideFrames(props, set, props[exit.frame].exitSide)
  if (!own) return next
  delete next.openFrame
  Object.assign(next, own, { frame: exit.frame })
  if (wanted && !wanted.frameFlip) delete next.frameFlip
  return next
}
