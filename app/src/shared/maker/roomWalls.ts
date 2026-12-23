import type { MapV2 } from './map'
import { CAMERA_VIEWS, type CameraView } from './kinds'
import type { Point } from './projection'
import { QUARTER_BOX_WALL, quarterBoxFrame, quarterBoxWallPieces, type QuarterSide, type QuarterTurn } from './quarterBoxWalls'
import type { RoomPlacement, RoomPropImage } from './room'
import type { RoomImage } from './roomGround'
import { exitWallCompass, exitWallSide, exitWallSides, legacyQuarterFrame, TOP_WALL_ROLES, topWallPieces, topWallRoom, type ExitFrameChoice, type TopBoxWallSet, type TopWallGrid, type TopWallRoom, type TopWallSet } from './topWalls'
import wallRules from './wallRules.json'

export interface RoomWallSet {
  /** W93: a top-down set (wall.json v2). `high` holds its pieces by index, already mirrored where `flipX`; `masks` and `low`
   * are empty and `lowHeight` equals `height` (the piece height). Missing: a quarter set. */
  view?: 'top-down'
  /** A box set's piece rows. The first row is also in high. A quarter (W96) set has no `view`:
   * its rows are the high bank then the low bank (`quarterBoxAtlas`). */
  box?: { variants: Record<number, RoomImage>[] }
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

/** W96: a quarter box set (`wall.json` version 3, view quarter). */
export const isQuarterBoxSet = (set: RoomWallSet | undefined): boolean => !!set && set.view === undefined && !!set.box

/** The `map.json` `wallSets` entry of a loaded set; a W96 set names its shape. */
const wallSetEntry = (name: string, set: RoomWallSet): MapV2['wallSets'][number] =>
  ({ name, ...(isQuarterBoxSet(set) && { shape: 'box' as const }), height: set.height, lowHeight: set.lowHeight })

/** The W96 sets of a quarter room: loaded ones and those the room lists with `shape: "box"` (drawn by the same rule). */
export function quarterBoxNames(room: Pick<MapV2, 'view' | 'wallSets'>, sets: RoomWallSets): Set<string> {
  if (room.view !== 'quarter') return new Set()
  return new Set([...Object.keys(sets).filter((name) => isQuarterBoxSet(sets[name])),
    ...room.wallSets.flatMap(({ name, shape }) => shape === 'box' ? [name] : [])])
}

/**
 * W96: the box walls of a quarter room seen after `r` clockwise turns (view coordinates): pieces of the W96 cells (−1
 * elsewhere), unfit and unclosed cells. Every wall and exit closes the room.
 */
export function quarterRoomWallPieces(room: Pick<MapV2, 'view' | 'size' | 'walls' | 'exits' | 'wallSets'>, sets: RoomWallSets, r: QuarterTurn = 0) {
  const boxes: Record<string, TopBoxWallSet> = Object.fromEntries([...quarterBoxNames(room, sets)].map((name) => [name, { shape: 'box' }]))
  return quarterBoxWallPieces(topWallGrid(room), boxes, r)
}

/** Saves the r=0 pieces of the W96 cells; other cells keep theirs. Unchanged rows stay the same objects. */
function withQuarterBoxPieces(room: RoomPlacement, sets: RoomWallSets): RoomPlacement {
  const names = quarterBoxNames(room, sets)
  if (!names.size) return room
  const { pieces } = quarterRoomWallPieces(room, sets)
  let changed = false
  const wallPieces = room.wallPieces.map((row, y) => {
    const next = row.map((piece, x) => {
      const key = room.walls[y][x]
      return key !== null && names.has(key) ? pieces[y][x] : piece
    })
    if (next.every((piece, x) => piece === row[x])) return row
    changed = true
    return next
  })
  return changed ? { ...room, wallPieces } : room
}

const BACK_ROLES: ReadonlySet<number> = new Set(['top', 'left', 'outer-top-left', 'inner-top-left'].map((role) => TOP_WALL_ROLES.indexOf(role as typeof TOP_WALL_ROLES[number])))

/**
 * W96: the door frame an exit in a W96 wall wants, read on the grid as given (a turned view passes its own grid), or
 * null for an exit beside no W96 wall, beside an older wall, or one whose wall the person decides. `mixed`: with the
 * front walls low, a front door touching a back wall along its line (「높이 이음 없는 문」), which takes the high frame.
 */
export function quarterExitChoice(room: Pick<MapV2, 'walls'> & Partial<Pick<MapV2, 'wallPieces' | 'lowFrontWalls'>>, at: TopWallRoom, [x, y]: Point,
  names: ReadonlySet<string>) {
  const near = neighbors.flatMap(([dx, dy]) => {
    const key = room.walls[y + dy]?.[x + dx]
    return key ? [key] : []
  })
  if (!near.length || !near.every((key) => names.has(key))) return null
  const side: QuarterSide | null = exitWallCompass(at.exitCell(x, y))
  if (!side) return null
  const along = side === 'top' || side === 'bottom' ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]]
  const mixed = !!room.lowFrontWalls && QUARTER_BOX_WALL.front.includes(side) && along.some(([dx, dy]) => {
    const key = room.walls[y + dy]?.[x + dx]
    return !!key && names.has(key) && BACK_ROLES.has(room.wallPieces?.[y + dy][x + dx] ?? -1)
  })
  return { choice: quarterBoxFrame(side, 0, room.lowFrontWalls, mixed), mixed }
}

export function usedWallNames(walls: MapV2['walls'] = [], heightFaces?: string): Set<string> {
  const names = new Set<string>()
  if (heightFaces) names.add(heightFaces)
  for (const row of walls) {
    for (const key of row) if (key !== null) names.add(wallName(key))
  }
  return names
}

/** The wall sets of the room's materials, with the cells each stands in and whether it is the side of raised floor. */
export function roomWallMaterials(chosen: readonly string[], room: RoomPlacement): { name: string; cells: number; faces: boolean }[] {
  const heightFaces = room.version === 3 ? room.heightFaces : undefined
  const names = new Set([...chosen.filter((name) => !room.unusedWallSets?.includes(name)), ...room.wallSets.map(({ name }) => name), ...usedWallNames(room.walls, heightFaces)])
  return [...names].sort().map((name) => ({ name, faces: name === heightFaces,
    cells: room.walls.flat().filter((key) => key !== null && wallName(key) === name).length }))
}

/** The room without a wall set nothing in it uses. */
export function withoutWallSet(room: RoomPlacement, name: string): RoomPlacement {
  return { ...room, wallSets: room.wallSets.filter((set) => set.name !== name), unusedWallSets: [...new Set([...(room.unusedWallSets ?? []), name])] }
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
  .map(([name, set]) => [name, set.box ? { shape: 'box' as const }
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
  const { pieces } = topRoomWallPieces(room, sets)
  let changed = false
  const wallPieces = room.wallPieces.map((row, y) => {
    if (row.every((piece, x) => piece === pieces[y][x])) return row
    changed = true
    return pieces[y]
  })
  return changed ? { ...room, wallPieces } : room
}

/** `unfit` and `unclosed` of a quarter room are view cells of turn `r` (W96: the pieces follow the screen). */
export function roomWallStatus(room: Pick<MapV2, 'view' | 'size' | 'walls' | 'wallPieces' | 'exits'> & Partial<Pick<MapV2, 'wallSets'>>,
  sets: RoomWallSets, r: QuarterTurn = 0) {
  if (room.view === 'top-down') {
    const { pieces, fallbacks, unfit, unclosed } = topRoomWallPieces(room, sets)
    return { fallbacks: fallbacks.filter(([x, y]) => pieces[y][x] === room.wallPieces[y][x]), unfit, unclosed, mixed: [] as Point[] }
  }
  const frames = new Set(framedCells(room.exits).map(cellKey))
  const boxes = quarterBoxNames({ view: room.view, wallSets: room.wallSets ?? [] }, sets)
  const cells: Point[] = []
  room.walls.forEach((row, y) => row.forEach((wall, x) => {
    if (wall === null || boxes.has(wall)) return
    const piece = pieceAt(room.walls, sets, frames, x, y)
    if (piece?.fallback && piece.index === room.wallPieces[y][x]) cells.push([x, y])
  }))
  if (!boxes.size) return { fallbacks: cells, unfit: [], unclosed: [], mixed: [] }
  const { unfit, unclosed } = quarterRoomWallPieces({ ...room, wallSets: room.wallSets ?? [] }, sets, r)
  return { fallbacks: cells, unfit, unclosed, mixed: quarterMixedWalls(room.walls, boxes) }
}

/**
 * Review 10: W96 wall cells next to a wall of another set or height (an old quarter set, its `:low`, another W96 set).
 * Each set draws by its own rule, so the pixels need not join there (export-bundle-spec.md 「섞인 방」).
 */
export function quarterMixedWalls(walls: MapV2['walls'], boxes: ReadonlySet<string>): Point[] {
  const cells: Point[] = []
  walls.forEach((row, y) => row.forEach((key, x) => {
    if (key === null || !boxes.has(key)) return
    const near = [walls[y - 1]?.[x], walls[y + 1]?.[x], row[x - 1], row[x + 1]]
    if (near.some((other) => other != null && other !== key)) cells.push([x, y])
  }))
  return cells
}

export function roomWallFallbacks(room: Parameters<typeof roomWallStatus>[0], sets: RoomWallSets): Point[] {
  return roomWallStatus(room, sets).fallbacks
}

/** Refreshes derived box wall output without changing a room that only uses legacy sets. */
export function refreshBoxWalls(room: RoomPlacement, sets: RoomWallSets): RoomPlacement {
  if (room.view === 'quarter') return withQuarterBoxPieces(room, sets)
  if (room.view !== 'top-down') return room
  if (![...usedWallNames(room.walls)].some((name) => sets[name]?.box)) return room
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
  const boxes = quarterBoxNames(room, sets)
  const cells: Point[] = []
  room.walls.forEach((row, y) => row.forEach((wall, x) => {
    // W96 pieces are always the automatic ones.
    if (wall === null || boxes.has(wall)) return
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
      return set ? wallSetEntry(wall.name, set) : wall
    })
    return { ...withTopWallPieces({ ...room, wallSets }, sets), wallPieceOverrides: [] }
  }
  if (room.view !== 'quarter' || !room.wallSets.length) return room
  const frames = new Set(framedCells(room.exits).map(cellKey))
  const wallSets = room.wallSets.map((wall) => {
    const set = sets[wall.name]
    return set ? wallSetEntry(wall.name, set) : wall
  })
  const chosen = new Set(roomWallOverrides(room, sets).map(cellKey))
  const boxes = quarterBoxNames({ view: room.view, wallSets }, sets)
  const wallPieceOverrides: Point[] = []
  const wallPieces = room.walls.map((row, y) => row.map((wall, x) => {
    if (wall === null) return -1
    const index = room.wallPieces[y][x]
    if (boxes.has(wall)) return index
    const name = wallName(wall)
    const set = Object.hasOwn(sets, name) ? sets[name] : undefined
    const sprites = wall.endsWith(':low') ? set?.low : set?.high
    if (chosen.has(cellKey([x, y])) && (!sprites || Object.hasOwn(sprites, index))) {
      wallPieceOverrides.push([x, y])
      return index
    }
    return pieceAt(room.walls, sets, frames, x, y)?.index ?? index
  }))
  return withQuarterBoxPieces({ ...room, wallSets, wallPieces, wallPieceOverrides }, sets)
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
    if (set) wallSets.set(name, wallSetEntry(name, set))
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
  return room.view === 'top-down' ? sets[name].view === 'top-down' && wall === name
    : sets[name].view === undefined && (wall === name || !sets[name].box)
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
  // Older quarter sets keep the two front sides low; W96 sets join all four high (the room's 「앞벽 낮게」 lowers them);
  // top-down pieces show their own faces (W93).
  const low = room.view === 'quarter' && !sets[name].box ? `${name}:low` : name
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
  const boxes = quarterBoxNames(next, sets)
  for (const [x, y] of affected.values()) {
    if (boxes.has(next.walls[y][x] ?? '')) continue
    const piece = pieceAt(next.walls, sets, frames, x, y)
    if (!piece || pieces[y][x] === piece.index) continue
    if (!rows.has(y)) {
      pieces[y] = pieces[y].slice()
      rows.add(y)
    }
    pieces[y][x] = piece.index
  }
  return withQuarterBoxPieces(rows.size ? { ...next, wallPieces: pieces } : next, sets)
}

type QuarterFrame = ReturnType<typeof quarterBoxFrame>
type FrameProps = Readonly<Record<string, Pick<RoomPropImage, 'exitSide' | 'exitState' | 'exitSet' | 'exitLayer' | 'doorSetLockRemoved'> & {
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
    props[name].exitWallHeight === height && props[name].exitState === state &&
    (state !== 'locked' || !props[name].doorSetLockRemoved))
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

/** The one frame set the room's other exits use, if they agree. */
function roomFrameSet(room: RoomPlacement, exit: WallExit, props: FrameProps): string | undefined {
  const used = new Set(room.exits.flatMap((other) => {
    const set = other !== exit && other.frame ? exitFrameSet(props, other.frame) : undefined
    return set ? [set] : []
  }))
  return used.size === 1 ? [...used][0] : exitFrameSet(props)
}

/**
 * W96: what the editor says about the frames of an exit in a W96 wall, or null for any other exit. Empty when nothing
 * is missing; otherwise short notes joined by 「 · 」.
 */
export function quarterExitFrameNote(room: RoomPlacement, exit: WallExit, props: FrameProps, sets: RoomWallSets): string | null {
  const names = quarterBoxNames(room, sets)
  if (!names.size) return null
  const box = quarterExitChoice(room, topWallRoom(topWallGrid(room)), exit.cell, names)
  if (!box) return null
  // Review 9: every note that applies, also when the set or a fitting frame is missing.
  const set = exitFrameSet(props, exit.frame)
  const notes = [set && !quarterBoxExitFrames(props, set, box.choice) && '맞는 문틀 없음 · 직접 고르기',
    box.mixed && '높이 이음 없는 문', set && !exit.openFrame && '열린 그림 없음',
    exit.opens === 'key' && (!exit.lockedFrame || exit.lockedFrame === exit.frame) && '잠김 그림 없음']
  return notes.filter(Boolean).join(' · ')
}

type DoorPicture = 'frame' | 'openFrame' | 'lockedFrame'
const DOOR_PICTURE_STATE: Record<DoorPicture, NonNullable<RoomPropImage['exitState']>> = { frame: 'closed', openFrame: 'open', lockedFrame: 'locked' }
const DOOR_STATE_LABEL: Record<NonNullable<RoomPropImage['exitState']>, string> = { closed: '닫힘', open: '열림', locked: '잠김' }

/**
 * B21 (W99): whether a door frame fits the picture of one state of an exit in a room of `view`: drawn for that state (a
 * locked picture may be the closed frame, 「잠김 그림 없음」), and drawn for the room's view (`frameView`). An older frame
 * without these fields fits any.
 */
export function exitPictureFits(view: CameraView, picture: DoorPicture, prop: FrameViewFields): boolean {
  if (!exitStateFits(picture, prop)) return false
  const drawnFor = frameView(prop)
  return !drawnFor || drawnFor === view
}

function exitStateFits(picture: DoorPicture, prop: FrameViewFields): boolean {
  const state = DOOR_PICTURE_STATE[picture]
  return !prop.exitState || prop.exitState === state || (picture === 'lockedFrame' && prop.exitState === 'closed')
}

type FrameViewFields = Pick<RoomPropImage, 'exitState' | 'exitWallHeight' | 'exitLayer'>
/** The view a frame is drawn for: a quarter box wall frame has `exitWallHeight`, a top-down floor frame `exitLayer: floor` (review 11). */
const frameView = (prop: FrameViewFields): CameraView | null => prop.exitWallHeight ? 'quarter' : prop.exitLayer === 'floor' ? 'top-down' : null

/** B21 (W99): what does not fit in the pictures picked for an exit (`exitPictureFits`), short notes joined by 「 · 」. */
export function exitPicturesNote(view: CameraView, exit: Pick<WallExit, DoorPicture | 'opens'>,
  props: Readonly<Record<string, FrameViewFields & Pick<RoomPropImage, 'doorSetLockRemoved'>>>): string {
  const pictures = (['frame', 'openFrame', ...(exit.opens === 'key' ? ['lockedFrame' as const] : [])] as DoorPicture[])
    .flatMap((picture) => { const name = exit[picture]; return name && Object.hasOwn(props, name) ? [{ picture, prop: props[name] }] : [] })
  const notes = pictures.flatMap(({ picture, prop }) => prop.exitState && !exitStateFits(picture, prop)
    ? [`${DOOR_STATE_LABEL[DOOR_PICTURE_STATE[picture]]}에 ${DOOR_STATE_LABEL[prop.exitState]} 그림`] : [])
  if (exit.opens === 'key' && exit.frame && (!exit.lockedFrame || exit.lockedFrame === exit.frame) &&
      props[exit.frame]?.doorSetLockRemoved) notes.push('이 벌에 잠김 그림 없음 · 직접 고르기')
  if (exit.frame && exit.frame === exit.openFrame) notes.push('닫힘·열림 같은 그림')
  const label = (id: CameraView) => CAMERA_VIEWS.find((entry) => entry.id === id)?.label ?? id
  const other = pictures.map(({ prop }) => frameView(prop)).find((drawnFor) => drawnFor && drawnFor !== view)
  if (other) notes.push(`${label(other)} 문틀 · 이 방은 ${label(view)}`)
  return notes.join(' · ')
}

const sameChoice = (a: ExitFrameChoice | null, b: ExitFrameChoice | null) => a === b || (!!a && !!b && a.side === b.side && a.flip === b.flip)

/**
 * W93 review 1, 2: after any edit (walls painted or erased, an exit placed or moved), the exits whose wall side changed
 * from `before` take the frames of their set (`exitFrameSet`) for the new side, with nothing of the old pictures left.
 * An exit whose side stays keeps its pictures, the person's choice included. A cell match is for a renamed exit;
 * a new top-down one can also take the room's choice or a set matching the wall's layer.
 */
export function reframeExits(room: RoomPlacement, before: Pick<MapV2, 'view' | 'size' | 'walls' | 'exits'> &
  Partial<Pick<MapV2, 'wallPieces' | 'lowFrontWalls' | 'wallSets'>>, props: FrameProps, wallSets: RoomWallSets): RoomPlacement {
  if (room.view !== 'quarter' && room.view !== 'top-down') return room
  const now = topWallRoom(topWallGrid(room))
  const then = topWallRoom(topWallGrid(before))
  const currentIds = new Set(room.exits.map(({ id }) => id))
  const boxes = quarterBoxNames(room, wallSets)
  const boxesBefore = quarterBoxNames({ view: before.view, wallSets: before.wallSets ?? [] }, wallSets)
  let changed = false
  const exits = room.exits.map((exit) => {
    const previous = before.exits.find(({ id }) => id === exit.id) ??
      before.exits.find(({ id, cell: [x, y] }) => !currentIds.has(id) && x === exit.cell[0] && y === exit.cell[1])
    const box = boxes.size ? quarterExitChoice(room, now, exit.cell, boxes) : null
    if (box) {
      // W96: the frame follows the wall's side and height (「앞벽 낮게」); no frame of them keeps the person's pictures.
      const old = previous && boxesBefore.size ? quarterExitChoice(before, then, previous.cell, boxesBefore) : null
      if (old && old.choice.side === box.choice.side && old.choice.height === box.choice.height) return exit
      const set = exitFrameSet(props, exit.frame) ?? (!previous && !exit.frame ? roomFrameSet(room, exit, props) : undefined)
      const frames = set ? quarterBoxExitFrames(props, set, box.choice) : null
      if (!frames) return exit
      changed = true
      const { frame: _frame, openFrame: _open, lockedFrame: _locked, frameFlip: _flip, ...rest } = exit
      return { ...rest, ...frames }
    }
    const cell = now.exitCell(...exit.cell)
    const choices = exitWallSides(room.view, cell)
    const choice = choices.at(-1)
    if (!choice) return exit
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
  const own = wanted ?? exitSideFrames(props, set, props[exit.frame].exitSide, props[exit.frame].exitWallHeight)
  if (!own) return next
  delete next.openFrame
  Object.assign(next, own, { frame: exit.frame })
  // Review 5: a W96 frame (with a wall height) has its own picture for each side and never flips.
  if ((wanted && !wanted.frameFlip) || props[exit.frame].exitWallHeight) delete next.frameFlip
  return next
}

/** Check the working placement, including strokes that have not reached disk yet. */
export function wallReloadProblem(room: RoomPlacement, old: RoomWallSets, next: RoomWallSets): string | null {
  function mismatch(name: string, at: string) {
    const before = old[name]
    const after = next[name]
    const saved = room.wallSets.find(set => set.name === name)
    if (!after) return `${name} · ${at} · 이 방에 맞는 벽 세트 없음`
    if (before && (!!before.box !== !!after.box || before.view !== after.view) ||
        saved && room.view === 'quarter' && (saved.shape === 'box') !== !!after.box) {
      return `${name} · ${at} · 벽 모양이 달라짐`
    }
    if (before && room.view === 'quarter' && !before.box) {
      const masks = new Set([...Object.keys(before.masks), ...Object.keys(after.masks)])
      if (before.fallback !== after.fallback || [...masks].some(mask => before.masks[Number(mask)] !== after.masks[Number(mask)])) {
        return `${name} · ${at} · 벽 조각 배정이 달라짐`
      }
    }
    const size = saved ?? before
    if (size && (size.height !== after.height || size.lowHeight !== after.lowHeight)) return `${name} · ${at} · 벽 높이가 달라짐`
    const count = (set?: RoomWallSet) => (set?.box?.variants.length ?? 0) / (isQuarterBoxSet(set) ? 2 : 1)
    if (count(before) > count(after)) return `${name} · ${at} · 변형 ${count(before)}개에서 ${count(after)}개로 줄어듦`
    return null
  }

  const checked = new Set<string>()
  for (const [y, row] of room.walls.entries()) for (const [x, key] of row.entries()) {
    if (!key) continue
    const name = wallName(key)
    if (!checked.has(name)) {
      const problem = mismatch(name, `칸 (${x},${y})`)
      if (problem) return problem
      checked.add(name)
    }
    const index = room.wallPieces[y][x]
    const bank = key.endsWith(':low') ? 'low' : 'high'
    if (index >= 0 && !next[name].box && !Object.hasOwn(next[name][bank], index)) {
      return `${name} · 칸 (${x},${y}) · 벽 조각 ${index} 없음`
    }
  }
  return room.version === 3 && room.heightFaces ? mismatch(room.heightFaces, '높이 옆면') : null
}
