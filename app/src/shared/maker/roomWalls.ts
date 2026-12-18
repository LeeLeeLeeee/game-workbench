import type { MapV2 } from './map'
import type { Point } from './projection'
import type { RoomPlacement, RoomPropImage } from './room'
import type { RoomImage } from './roomGround'
import { exitWallSide, topWallPiece, topWallRole, topWallRoom, type TopWallGrid, type TopWallSet } from './topWalls'
import wallRules from './wallRules.json'

export interface RoomWallSet {
  /** W93: a top-down set (wall.json v2). `high` holds its pieces by index, already mirrored where `flipX`; `masks` and `low`
   * are empty and `lowHeight` equals `height` (the piece height). Missing: a quarter set. */
  view?: 'top-down'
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
  .map(([name, set]) => [name, { present: new Set(Object.keys(set.high).map(Number)), fallback: set.fallback }]))

/**
 * W93: every piece of a top-down room, as `topWallPieces` picks them (the room's inside decides each cell, so any change
 * may change any piece), with the cells drawn by another piece (「대신 그린 벽 조각」). A cell whose set is not loaded
 * keeps its saved piece.
 */
export function topRoomWallPieces(room: Pick<MapV2, 'size' | 'walls' | 'wallPieces' | 'exits'>, sets: RoomWallSets) {
  const grid = topWallGrid(room)
  const top = topWallSets(sets)
  const plan = topWallRoom(grid)
  const fallbacks: Point[] = []
  const pieces = room.walls.map((row, y) => row.map((key, x) => {
    if (key === null) return -1
    const name = wallName(key)
    if (!Object.hasOwn(top, name)) return room.wallPieces[y]?.[x] ?? -1
    if (plan.hidden(x, y)) return -1
    const piece = topWallPiece(topWallRole(plan.cell(x, y)), top[name].present, top[name].fallback)
    if (piece.fallback) fallbacks.push([x, y])
    return piece.index
  }))
  return { pieces, fallbacks }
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

export function roomWallFallbacks(room: Pick<MapV2, 'view' | 'size' | 'walls' | 'wallPieces' | 'exits'>, sets: RoomWallSets): Point[] {
  if (room.view === 'top-down') {
    const { pieces, fallbacks } = topRoomWallPieces(room, sets)
    return fallbacks.filter(([x, y]) => pieces[y][x] === room.wallPieces[y][x])
  }
  const frames = new Set(framedCells(room.exits).map(cellKey))
  const cells: Point[] = []
  room.walls.forEach((row, y) => row.forEach((wall, x) => {
    if (wall === null) return
    const piece = pieceAt(room.walls, sets, frames, x, y)
    if (piece?.fallback && piece.index === room.wallPieces[y][x]) cells.push([x, y])
  }))
  return cells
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

type FrameProps = Readonly<Record<string, Pick<RoomPropImage, 'exitSide' | 'exitState' | 'exitSet'>>>

/** W93: the set a door frame prop belongs to, or the room's only set when `frame` is empty. */
export function exitFrameSet(props: FrameProps, frame?: string): string | undefined {
  if (frame) return Object.hasOwn(props, frame) ? props[frame].exitSet : undefined
  const sets = new Set(Object.values(props).flatMap(({ exitSet }) => exitSet ? [exitSet] : []))
  return sets.size === 1 ? [...sets][0] : undefined
}

/**
 * W93 #9: the door frames of `set` for the exit at `cell` (already in `room`), by the wall it stands in (`exitWallSide`).
 * null leaves the choice to the person: a corner or unclear wall, or no closed frame of that side. A missing locked
 * frame uses the closed one; a missing open frame leaves `openFrame` out (the editor says 「열린 그림 없음」).
 */
export function exitFramePick(room: Pick<MapV2, 'view' | 'size' | 'walls' | 'exits'>, [x, y]: Point, props: FrameProps, set: string) {
  const choice = exitWallSide(room.view, topWallRoom(topWallGrid(room)).exitCell(x, y))
  if (!choice) return null
  const named = (state: string) => Object.keys(props).sort().find((name) =>
    props[name].exitSet === set && props[name].exitSide === choice.side && props[name].exitState === state)
  const frame = named('closed')
  if (!frame) return null
  const openFrame = named('open')
  return { frame, lockedFrame: named('locked') ?? frame, ...(openFrame ? { openFrame } : {}), ...(choice.flip ? { frameFlip: true as const } : {}) }
}
