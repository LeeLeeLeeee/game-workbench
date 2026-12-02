import { mapCanvas, writeMapOutput } from './map'
import { stairDelta } from './roomHeight'
import type { Point } from './projection'
import type { RoomPlacement } from './room'
import { refreshRoomWalls, roomWallOverrides, type RoomWallSets } from './roomWalls'

export type RoomResizeMode = { mode: 'middle' } | { mode: 'edge'; anchor: Point; terrain: string }
export type RoomResizeChange = { split: Point; added: Point } | { anchor: Point; added: Point }
type RemovedKind = '지형' | '벽' | '높이' | '출구' | '프롭' | '캐릭터' | '방 그림' | '계단' | '지형 고침' | '통행 고침' | '벽 조각 고정'

function resizeAxis(length: number, size: number, anchor: number | undefined) {
  const added = size - length
  const split = Math.floor(Math.min(length, size) / 2)
  const offset = Math.trunc(added * (anchor ?? 0) / 2)
  function move(value: number): number {
    if (anchor !== undefined) return value + offset
    if (value < split) return value
    if (added < 0 && value < split - added) return split
    return value + added
  }
  function keeps(value: number): boolean {
    if (added >= 0) return true
    if (anchor === undefined) return value < split || value >= split - added
    const next = move(value)
    return next >= 0 && next < size
  }
  function source(value: number): number {
    if (anchor !== undefined) return value - offset
    if (value < split) return value
    return Math.max(split, value - added)
  }
  return { added, split, move, keeps, source }
}

export function resizeRoom(room: RoomPlacement, size: Point, mode: RoomResizeMode,
  wallSets: RoomWallSets, footprints: Readonly<Record<string, Point>>): {
    placement: RoomPlacement; removed: Map<RemovedKind, string[]>; change: RoomResizeChange
  } {
  const anchor = mode.mode === 'edge' ? mode.anchor : undefined
  const horizontal = resizeAxis(room.size[0], size[0], anchor?.[0])
  const vertical = resizeAxis(room.size[1], size[1], anchor?.[1])
  const added: Point = [horizontal.added, vertical.added]
  const change: RoomResizeChange = anchor ? { added, anchor } : { split: [horizontal.split, vertical.split], added }
  const removed = new Map<RemovedKind, string[]>()
  const remove = (kind: RemovedKind, cell: Point, name?: string) => {
    const entries = removed.get(kind) ?? []
    entries.push(name ? `${name} (${cell.join(', ')})` : cell.join(', '))
    removed.set(kind, entries)
  }
  const keeps = ([x, y]: Point) => horizontal.keeps(x) && vertical.keeps(y)
  const move = ([x, y]: Point): Point => [horizontal.move(x), vertical.move(y)]
  const inside = ([x, y]: Point) => x >= 0 && y >= 0 && x < room.size[0] && y < room.size[1]
  function pixels([x, y]: Point, kind: '캐릭터' | '방 그림', name: string): Point | null {
    const t = room.tileSize
    const quarter = room.view === 'quarter'
    const u = quarter ? (x + 2 * y - room.size[1] * t / 2) / t : x / t
    // A side-view character's foot on a tile edge belongs to the tile above it.
    const footY = room.view === 'side' && kind === '캐릭터' ? y - 1 : y
    const v = quarter ? (2 * y - x + room.size[1] * t / 2) / t : footY / t
    const cell: Point = [Math.floor(u), Math.floor(v)]
    if (inside(cell) && !keeps(cell)) {
      remove(kind, cell, name)
      return null
    }
    const dx = horizontal.move(u) - u, dy = vertical.move(v) - v
    return quarter
      ? [Math.round(x + (dx - dy + vertical.added) * t / 2), Math.round(y + (dx + dy) * t / 4)]
      : [Math.round(x + dx * t), Math.round(y + dy * t)]
  }
  function atCell<T, U>(entries: readonly T[], getCell: (entry: T) => Point, kind: RemovedKind,
    moved: (entry: T, cell: Point) => U, label?: (entry: T) => string): U[] {
    return entries.flatMap((entry) => {
      const cell = getCell(entry)
      if (keeps(cell)) return [moved(entry, move(cell))]
      remove(kind, cell, label?.(entry))
      return []
    })
  }
  const grid = <T>(at: (x: number, y: number) => T) =>
    Array.from({ length: size[1] }, (_, y) => Array.from({ length: size[0] }, (_, x) => at(horizontal.source(x), vertical.source(y))))
  room.terrain.forEach((row, y) => row.forEach((terrain, x) => {
    const cell: Point = [x, y]
    if (keeps(cell)) return
    remove('지형', cell, terrain)
    if (room.walls[y][x] !== null) remove('벽', cell, room.walls[y][x] ?? undefined)
    if (room.version === 3 && room.heights[y][x] !== '0') remove('높이', cell, room.heights[y][x])
  }))
  const fill = mode.mode === 'edge' ? mode.terrain : room.terrain[0][0]
  const ground = mapCanvas({ ...room, size })
  const cellOf = ({ x, y }: { x: number; y: number }): Point => [x, y]
  const next = {
    ...room, size, passCheck: 'needed' as const,
    resizeChanges: [...(room.resizeChanges ?? []), change],
    terrain: grid((x, y) => room.terrain[y]?.[x] ?? fill),
    walls: grid((x, y) => room.walls[y]?.[x] ?? null),
    wallPieces: grid((x, y) => room.wallPieces[y]?.[x] ?? -1),
    wallPieceOverrides: atCell(roomWallOverrides(room, wallSets), (cell) => cell, '벽 조각 고정', (_, cell) => cell),
    terrainEdits: atCell(room.terrainEdits ?? [], cellOf, '지형 고침', (entry, [x, y]) => ({ ...entry, x, y })),
    passEdits: atCell(room.passEdits, cellOf, '통행 고침', (entry, [x, y]) => ({ ...entry, x, y })),
    props: atCell(room.props, cellOf, '프롭', (entry, [x, y]) => ({ ...entry, x, y }), ({ name }) => name),
    exits: atCell(room.exits, ({ cell }) => cell, '출구', (entry, cell) => ({ ...entry, cell }), ({ id }) => id),
    actors: room.actors.flatMap((actor) => {
      const at = pixels(actor.at, '캐릭터', actor.tag || actor.asset)
      return at ? [{ ...actor, at }] : []
    }),
    pictures: room.pictures?.flatMap((picture) => {
      const at = pixels(picture.at, '방 그림', picture.id)
      return at ? [{ ...picture, at }] : []
    }),
    preview: { size: ground, origin: [0, 0] as Point }
  }
  const height = room.version === 3 ? {
    version: 3 as const,
    heightStep: room.heightStep, heightFaces: room.heightFaces,
    heights: grid((x, y) => room.heights[y]?.[x] ?? '0').map((row) => row.join('')),
    stairs: room.stairs.flatMap((stair) => {
      const [x, y] = stair.cell
      const up = stairDelta(stair.up)
      const upper: Point = [x + up[0], y + up[1]]
      const lower: Point = [x - up[0], y - up[1]]
      const cell = move(stair.cell), end = move(upper)
      const bottom: Point = [cell[0] - up[0], cell[1] - up[1]]
      const lowerLevel = room.heights[vertical.source(bottom[1])]?.[horizontal.source(bottom[0])] ?? '0'
      if (keeps(stair.cell) && keeps(upper) && keeps(lower) &&
          end[0] === cell[0] + up[0] && end[1] === cell[1] + up[1] && lowerLevel === room.heights[y][x]) {
        return [{ ...stair, cell }]
      }
      remove('계단', stair.cell)
      return []
    })
  } : { version: 2 as const }
  return { placement: writeMapOutput(refreshRoomWalls({ ...next, ...height }, wallSets), footprints),
    removed, change }
}
