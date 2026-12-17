import type { MapV2 } from './map'
import type { Point } from './projection'
import type { RoomPlacement } from './room'
import type { RoomImage } from './roomGround'
import wallRules from './wallRules.json'

export interface RoomWallSet {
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

export function roomWallFallbacks(room: Pick<MapV2, 'walls' | 'wallPieces' | 'exits'>, sets: RoomWallSets): Point[] {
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

export function paintRoomWalls(room: RoomPlacement, cells: Point[], wall: string | null, sets: RoomWallSets,
  isOccupied?: (cell: Point) => boolean): RoomPlacement {
  if (room.view !== 'quarter' || (wall !== null && !Object.hasOwn(sets, wallName(wall)))) return room
  const exits = new Set(room.exits.map(({ cell }) => cellKey(cell)))
  return updateWalls(room, cells.filter((cell) => room.walls[cell[1]][cell[0]] !== wall && !exits.has(cellKey(cell)) &&
    (wall === null || !isOccupied?.(cell)))
    .map((cell) => ({ cell, wall })), sets)
}

export function surroundRoom(room: RoomPlacement, name: string, sets: RoomWallSets,
  isOccupied?: (cell: Point) => boolean): RoomPlacement {
  if (room.view !== 'quarter' || !Object.hasOwn(sets, name)) return room
  const [cols, rows] = room.size
  const exits = new Set(room.exits.map(({ cell }) => cellKey(cell)))
  const cells: WallCell[] = []
  function add(x: number, y: number, wall: string) {
    const cell: Point = [x, y]
    if (room.walls[y][x] === null && !exits.has(cellKey(cell)) && !isOccupied?.(cell)) cells.push({ cell, wall })
  }
  for (let x = 0; x < cols; x++) add(x, 0, name)
  for (let y = 1; y < rows; y++) add(0, y, name)
  for (let x = 1; x < cols; x++) add(x, rows - 1, `${name}:low`)
  for (let y = 1; y < rows - 1; y++) add(cols - 1, y, `${name}:low`)
  return updateWalls(room, cells, sets)
}

export function copyRoomPerimeter(source: RoomPlacement, room: RoomPlacement, sets: RoomWallSets): RoomPlacement {
  if (source.view !== 'quarter') return room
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
  if (room.view !== 'quarter') return room
  const next = updateWalls(room, room.exits.filter(({ cell: [x, y] }) => room.walls[y][x] !== null)
    .map(({ cell }) => ({ cell, wall: null })), sets)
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
