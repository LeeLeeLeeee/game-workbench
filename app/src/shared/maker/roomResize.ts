import { placedFootprint } from './propFootprint'
import { baseWalkTerrain, mapCanvas, mapCellKey, writeMapOutput, type MapPass, type RoomGoal } from './map'
import { stairDelta } from './roomHeight'
import type { Point } from './projection'
import type { RoomPlacement } from './room'
import { refreshRoomWalls, roomWallOverrides, type RoomWallSets } from './roomWalls'

export type RoomSide = 'left' | 'right' | 'top' | 'bottom'
/** `side`: one edge is pulled. Only the walls and doors on its outermost line go along; the rest stays in place, and the ground runs on to the edge. */
export type RoomResizeMode = { mode: 'middle' } | { mode: 'edge'; anchor: Point; terrain: string } | { mode: 'side'; side: RoomSide }
/** `edge`: the pulled side. Records from before W194 have none: there the two outermost lines went along. */
export type RoomResizeChange = { split: Point; added: Point; edge?: RoomSide } | { anchor: Point; added: Point }
export interface RoomResizeReceipt {
  id: string
  size: Point
  changes: RoomResizeChange[]
  acknowledged?: true
}
export type RoomRemovedKind = '벽' | '높이' | '출입구' | '소품' | '캐릭터' | '아이템' | '이펙트' | '방 그림' | '모닥불' | '목표' | '계단' | '지형 고침' | '통행 고침' | '벽 조각 고정'

export function roomResizeSteps(size: Point, changes: readonly RoomResizeChange[]) {
  let before = changes.reduce<Point>(([w, h], { added: [x, y] }) => [w - x, h - y], size)
  return changes.map((change) => {
    const after: Point = [before[0] + change.added[0], before[1] + change.added[1]]
    const step = { change, before }
    before = after
    return step
  })
}

/** `along`: what the outermost line of a pulled edge took along, not the ground that stayed. */
export function roomResizeSource(after: Point, before: Point, change: RoomResizeChange, along = false): Point | null {
  const source = (value: number, axis: 0 | 1) => {
    const added = change.added[axis]
    if ('anchor' in change) return value - Math.trunc(added * change.anchor[axis] / 2)
    if (change.edge && added) {
      const last = change.edge === 'right' || change.edge === 'bottom'
      if (along && value === (last ? before[axis] + added - 1 : 0)) return last ? before[axis] - 1 : 0
      return last ? Math.min(value, before[axis] - 1) : Math.max(0, value - added)
    }
    const split = change.split[axis]
    return value < split ? value : Math.max(split, value - added)
  }
  const x = source(after[0], 0), y = source(after[1], 1)
  return x >= 0 && x < before[0] && y >= 0 && y < before[1] ? [x, y] : null
}

function resizeAxis(length: number, size: number, anchor: number | undefined, end?: 'first' | 'last') {
  const added = size - length
  // A cut keeps the last line only; a stretch repeats the line inside it, so that one goes along too.
  const split = end === 'first' ? 1 : end === 'last' ? Math.min(length, size) - (added > 0 ? 2 : 1) : Math.floor(Math.min(length, size) / 2)
  const offset = Math.trunc(added * (anchor ?? 0) / 2)
  function move(value: number): number {
    if (end) return end === 'last' ? value : value + added
    if (anchor !== undefined) return value + offset
    if (value < split) return value
    if (added < 0 && value < split - added) return split
    return value + added
  }
  function keeps(value: number): boolean {
    if (added >= 0) return true
    if (end) return end === 'last' ? value < size : value >= -added
    if (anchor === undefined) return value < split || value >= split - added
    const next = move(value)
    return next >= 0 && next < size
  }
  function cuts(start: number, extent: number): boolean {
    if (added >= 0) return false
    const last = Math.min(length, start + extent)
    if (end) return end === 'last' ? last > size : start < -added
    if (anchor !== undefined) return move(last) > size
    return (start < split - added && last > split) || move(start) + last - start > size
  }
  function source(value: number): number {
    if (anchor !== undefined) return value - offset
    if (value < split) return value
    return Math.max(split, value - added)
  }
  return { added, split, move, keeps, cuts, source }
}

/** Where the ground of a pulled side comes from. A cell blocked only at the very edge is a wall there and goes along with it. */
function pulledGround(room: RoomPlacement, side: RoomSide, added: number) {
  const axis = side === 'left' || side === 'right' ? 0 : 1
  const last = side === 'right' || side === 'bottom'
  const length = room.size[axis]
  const edge = last ? length - 1 : 0, inner = last ? length - 2 : 1, newEdge = last ? length + added - 1 : 0
  const at = (cell: Point, line: number): Point => axis ? [cell[0], line] : [line, cell[1]]
  const edits = new Map(room.passEdits.map((edit) => [mapCellKey(edit), edit.pass]))
  const terrainPass = new Map(room.terrains.map(({ id, pass }) => [id, pass]))
  const pass = ([x, y]: Point) => edits.get(mapCellKey({ x, y })) ?? terrainPass.get(room.terrain[y][x]) ?? 'walk'
  // The lowest row of a side view is the floor the room stands on, not a wall.
  const wallAt = (cell: Point) => !(room.view === 'side' && side === 'bottom') &&
    pass(at(cell, edge)) === 'block' && pass(at(cell, inner)) !== 'block'
  const onEdge = (cell: Point) => cell[axis] === edge
  /** Platforms keep their length, except the one a door on this edge stands on. */
  const runsOn = (cell: Point) => pass(cell) !== 'platform' ||
    !axis && room.exits.some((exit) => onEdge(exit.cell) && exit.cell[1] === cell[1] - 1)
  function source(cell: Point): Point | null {
    const old = last ? cell[axis] : cell[axis] - added
    if (old !== edge && old >= 0 && old < length && cell[axis] !== newEdge) return at(cell, old)
    const wall = wallAt(cell)
    if (wall && cell[axis] === newEdge) return at(cell, edge)
    if (!wall && old >= 0 && old < length) return at(cell, old)
    const from = at(cell, wall ? inner : edge)
    return runsOn(from) ? from : null
  }
  return { edits, onEdge, source, goesAlong: (cell: Point) => onEdge(cell) && wallAt(cell), toEdge: (cell: Point) => at(cell, newEdge) }
}

/** One edge moved several times the same way is one move of the coordinates. */
function withChange(changes: readonly RoomResizeChange[], change: RoomResizeChange): RoomResizeChange[] {
  const before = changes.at(-1)
  const sum = ({ added }: RoomResizeChange) => added[0] + added[1]
  if (!before || 'anchor' in before || 'anchor' in change || !change.edge || before.edge !== change.edge || sum(before) * sum(change) <= 0) return [...changes, change]
  const added: Point = [before.added[0] + change.added[0], before.added[1] + change.added[1]]
  return [...changes.slice(0, -1), { ...change, split: sum(change) > 0 ? before.split : change.split, added }]
}

export function resizeRoom(room: RoomPlacement, size: Point, mode: RoomResizeMode,
  wallSets: RoomWallSets, footprints: Readonly<Record<string, Point>>, propName = (name: string) => name): {
    placement: RoomPlacement; removed: Map<RoomRemovedKind, string[]>; change: RoomResizeChange
    /** What `removed` lists, by where it stands and the name it is kept under. */
    cut: { kind: RoomRemovedKind; cell: Point; name?: string }[]
    terrainCut: { count: number; columns: number[]; rows: number[] }; propsToMove: { name: string; cell: Point }[]; propsKept: string[]
    pulled?: ReturnType<typeof pulledGround>
  } {
  const anchor = mode.mode === 'edge' ? mode.anchor : undefined
  const side = mode.mode === 'side' ? mode.side : undefined
  const horizontal = resizeAxis(room.size[0], size[0], anchor?.[0], side === 'left' ? 'first' : side === 'right' ? 'last' : undefined)
  const vertical = resizeAxis(room.size[1], size[1], anchor?.[1], side === 'top' ? 'first' : side === 'bottom' ? 'last' : undefined)
  const added: Point = [horizontal.added, vertical.added]
  const change: RoomResizeChange = anchor ? { added, anchor } : { split: [horizontal.split, vertical.split], added, ...(side && { edge: side }) }
  const removed = new Map<RoomRemovedKind, string[]>()
  const cut: { kind: RoomRemovedKind; cell: Point; name?: string }[] = []
  const remove = (kind: RoomRemovedKind, cell: Point, name?: string, id = name) => {
    cut.push({ kind, cell, name: id })
    const entries = removed.get(kind) ?? []
    entries.push(name ? `${name} (${cell.join(', ')})` : cell.join(', '))
    removed.set(kind, entries)
  }
  const keeps = ([x, y]: Point) => horizontal.keeps(x) && vertical.keeps(y)
  const move = ([x, y]: Point): Point => [horizontal.move(x), vertical.move(y)]
  const pulled = side && pulledGround(room, side, side === 'left' || side === 'right' ? horizontal.added : vertical.added)
  const edgeMove = (cell: Point): Point => pulled?.onEdge(cell) ? pulled.toEdge(cell) : move(cell)
  const inside = ([x, y]: Point) => x >= 0 && y >= 0 && x < room.size[0] && y < room.size[1]
  function pixels([x, y]: Point, kind: '캐릭터' | '아이템' | '이펙트' | '방 그림' | '모닥불', name?: string, id = name): Point | null {
    const t = room.tileSize
    const quarter = room.view === 'quarter'
    const u = quarter ? (x + 2 * y - room.size[1] * t / 2) / t : x / t
    // A side-view character's foot on a tile edge belongs to the tile above it.
    const footY = room.view === 'side' && kind !== '방 그림' ? y - 1 : y
    const v = quarter ? (2 * y - x + room.size[1] * t / 2) / t : footY / t
    const cell: Point = [Math.floor(u), Math.floor(v)]
    const picture = side && kind === '방 그림'
    if (!picture && inside(cell) && !keeps(cell)) {
      remove(kind, cell, name, id)
      return null
    }
    // Pictures lie behind the whole room: they keep to what stays in place, not to the line at the pulled edge.
    const dx = picture ? side === 'left' ? horizontal.added : 0 : horizontal.move(u) - u
    const dy = picture ? side === 'top' ? vertical.added : 0 : vertical.move(v) - v
    return quarter
      ? [Math.round(x + (dx - dy + vertical.added) * t / 2), Math.round(y + (dx + dy) * t / 4)]
      : [Math.round(x + dx * t), Math.round(y + dy * t)]
  }
  function atCell<T, U>(entries: readonly T[], getCell: (entry: T) => Point, kind: RoomRemovedKind,
    moved: (entry: T, cell: Point) => U, label?: (entry: T) => string, goesAlong = pulled?.goesAlong): U[] {
    return entries.flatMap((entry) => {
      const cell = getCell(entry)
      if (goesAlong?.(cell)) return [moved(entry, edgeMove(cell))]
      if (keeps(cell)) return [moved(entry, move(cell))]
      remove(kind, cell, label?.(entry))
      return []
    })
  }
  const grid = <T>(at: (x: number, y: number, column: number, row: number) => T) =>
    Array.from({ length: size[1] }, (_, y) => Array.from({ length: size[0] }, (_, x) => at(horizontal.source(x), vertical.source(y), x, y)))
  const groundGrid = <T>(at: (x: number, y: number) => T, open: T) => pulled
    ? Array.from({ length: size[1] }, (_, y) => Array.from({ length: size[0] }, (_, x) => {
      const from = pulled.source([x, y])
      return from ? at(...from) : open
    })) : grid(at)
  const exitCells = new Set(room.exits.map(({ cell }) => cell.join()))
  function wallAt(x: number, y: number, column: number, row: number): string | null {
    const wall = room.walls[y]?.[x] ?? null
    if (anchor || wall || !exitCells.has([x, y].join())) return wall
    const alongY = (x === 0 || x === room.size[0] - 1) && row !== edgeMove([x, y])[1]
    const alongX = (y === 0 || y === room.size[1] - 1) && column !== edgeMove([x, y])[0]
    if (!alongY && !alongX) return null
    // Only copies of an exit opening need a wall. Leave the moved exit and other gaps alone.
    const length = room.size[alongY ? 1 : 0]
    for (let distance = 1; distance < length; distance++) {
      for (const delta of [-distance, distance]) {
        const neighbor = alongY ? room.walls[y + delta]?.[x] : room.walls[y][x + delta]
        if (neighbor) return neighbor
      }
    }
    return null
  }
  const columns = Array.from({ length: room.size[0] }, (_, x) => x).filter((x) => !horizontal.keeps(x))
  const rows = Array.from({ length: room.size[1] }, (_, y) => y).filter((y) => !vertical.keeps(y))
  const count = room.size[0] * rows.length + (room.size[1] - rows.length) * columns.length
  room.terrain.forEach((row, y) => row.forEach((_, x) => {
    const cell: Point = [x, y]
    if (keeps(cell)) return
    const wall = room.walls[y][x]
    if (wall) {
      const [name, kind] = wall.split(':')
      const label = wallSets[name]?.displayName || name
      remove('벽', cell, `${label} · ${kind === 'low' ? '낮은 벽' : '높은 벽'}`)
    }
    if (room.version === 3 && room.heights[y][x] !== '0') remove('높이', cell, room.heights[y][x])
  }))
  const fill = mode.mode === 'edge' ? mode.terrain : room.terrain[0][0]
  const ground = mapCanvas({ ...room, size })
  const cellOf = ({ x, y }: { x: number; y: number }): Point => [x, y]
  const propsToMove: { name: string; cell: Point }[] = []
  const propsKept: string[] = []
  const survives = (start: number, extent: number, length: number, axis: typeof horizontal) =>
    Array.from({ length: Math.max(0, Math.min(length, start + extent) - Math.max(0, start)) },
      (_, i) => i + Math.max(0, start)).some(axis.keeps)
  const overlap = (start: number, extent: number, length: number) =>
    Math.max(0, Math.min(start + extent, length) - Math.max(0, start))
  const props = room.props.flatMap((entry) => {
    const cell = cellOf(entry)
    const [width, height] = placedFootprint(entry, Object.hasOwn(footprints, entry.name) ? footprints[entry.name] : undefined)
    const [x, y] = move(cell)
    const anchorStays = keeps(cell)
    if (!anchorStays && !(survives(entry.x, width, room.size[0], horizontal) &&
        survives(entry.y, height, room.size[1], vertical))) {
      remove('소품', cell, propName(entry.name), entry.name)
      return []
    }
    const before = overlap(entry.x, width, room.size[0]) * overlap(entry.y, height, room.size[1])
    const after = overlap(x, width, size[0]) * overlap(y, height, size[1])
    // A fixed footprint has more cells outside exactly when it has fewer inside.
    if (!anchorStays || after < before) propsToMove.push({ name: entry.name, cell })
    else if (horizontal.cuts(entry.x, width) || vertical.cuts(entry.y, height)) propsKept.push(`${propName(entry.name)} (${x}, ${y})`)
    return anchorStays ? [{ ...entry, x, y }] : []
  })
  const { rest: savedRest, goal: savedGoal, terrainDetailEdits, ...kept } = room
  const moveDetail = <T extends { at: Point }>(entries: readonly T[] = []) =>
    entries.filter(({ at }) => keeps(at)).map(entry => ({ ...entry, at: move(entry.at) }))
  const hidden = moveDetail(terrainDetailEdits?.hidden)
  const pinned = moveDetail(terrainDetailEdits?.pinned)
  const rest = savedRest && pixels(savedRest, '모닥불')
  // What is left of the place to reach: cells put in the middle of it widen it.
  function movedGoal(goal: RoomGoal): RoomGoal | undefined {
    const [x, y, width, height] = goal.area
    const along = (start: number, length: number, axis: typeof horizontal) =>
      Array.from({ length }, (_, i) => start + i).filter(axis.keeps).map(axis.move)
    const columns = along(x, width, horizontal), rows = along(y, height, vertical)
    if (!columns.length || !rows.length) {
      remove('목표', [x, y], '도착 범위')
      return undefined
    }
    return { ...goal, area: [columns[0], rows[0], columns[columns.length - 1] - columns[0] + 1, rows[rows.length - 1] - rows[0] + 1] }
  }
  const goal = savedGoal && movedGoal(savedGoal)
  const next = {
    ...kept, ...(rest && { rest }), ...(goal && { goal }),
    ...((hidden.length || pinned.length) && { terrainDetailEdits: { hidden, pinned } }), size, passCheck: 'needed' as const,
    resizeChanges: withChange(room.resizeChanges ?? [], change),
    ...(room.doodleApplied && { doodleApplied: { ...room.doodleApplied, pass: [], exits: [] } }),
    terrain: groundGrid((x, y) => room.terrain[y]?.[x] ?? fill, baseWalkTerrain(room.terrain, room.terrains)?.id ?? fill),
    walls: grid(wallAt),
    wallPieces: grid((x, y) => room.wallPieces[y]?.[x] ?? -1),
    wallPieceOverrides: atCell(roomWallOverrides(room, wallSets), (cell) => cell, '벽 조각 고정', (_, cell) => cell, undefined, pulled?.onEdge),
    terrainEdits: atCell(room.terrainEdits ?? [], cellOf, '지형 고침', (entry, [x, y]) => ({ ...entry, x, y })),
    passEdits: pulled ? groundGrid<MapPass | undefined>((x, y) => pulled.edits.get(mapCellKey({ x, y })), undefined)
      .flatMap((row, y) => row.flatMap((pass, x) => pass ? [{ x, y, pass }] : []))
      : atCell(room.passEdits, cellOf, '통행 고침', (entry, [x, y]) => ({ ...entry, x, y })),
    props,
    exits: atCell(room.exits, ({ cell }) => cell, '출입구', (entry, cell) => ({ ...entry, cell }), ({ id }) => id, pulled?.onEdge),
    actors: room.actors.flatMap((actor) => {
      const at = pixels(actor.at, '캐릭터', actor.tag || actor.asset, actor.asset)
      return at ? [{ ...actor, at }] : []
    }),
    effects: room.effects?.flatMap((effect) => {
      const at = pixels(effect.at, '이펙트', effect.asset)
      return at ? [{ ...effect, at }] : []
    }),
    items: room.items?.flatMap((item) => {
      const at = pixels(item.at, '아이템', item.asset)
      return at ? [{ ...item, at }] : []
    }),
    pictures: room.pictures?.flatMap((picture) => {
      const at = pixels(picture.at, '방 그림', picture.id)
      return at ? [{ ...picture, at }] : []
    }),
    preview: { size: ground, origin: [0, 0] as Point }
  }
  const heights = room.version === 3
    ? groundGrid((x, y) => room.heights[y]?.[x] ?? '0', '0').map((row) => row.join('')) : []
  const height = room.version === 3 ? {
    version: 3 as const,
    heightStep: room.heightStep, heightFaces: room.heightFaces,
    ...(room.heightFaceColors && { heightFaceColors: room.heightFaceColors }),
    ...(room.autoHeightColors && { autoHeightColors: room.autoHeightColors }),
    heights,
    stairs: room.stairs.flatMap((stair) => {
      const [x, y] = stair.cell
      const up = stairDelta(stair.up)
      const upper: Point = [x + up[0], y + up[1]]
      const lower: Point = [x - up[0], y - up[1]]
      if (keeps(stair.cell) && keeps(upper) && keeps(lower)) {
        const cell = move(stair.cell), end = move(upper)
        const level = room.heights[y][x]
        const distance = (end[0] - cell[0]) * up[0] + (end[1] - cell[1]) * up[1]
        // A middle insertion can copy either the low side or the high side of the step.
        const run = !anchor && (up[0] ? horizontal : vertical).added > 0 ? distance : Math.min(1, distance)
        for (let step = 0; step < run; step++) {
          const candidate: Point = [cell[0] + step * up[0], cell[1] + step * up[1]]
          const [a, b] = candidate
          if (heights[b]?.[a] === level && heights[b - up[1]]?.[a - up[0]] === level &&
              Number(heights[b + up[1]]?.[a + up[0]]) === Number(level) + 1 && !next.walls[b][a]) {
            return [{ ...stair, cell: candidate }]
          }
        }
      }
      remove('계단', stair.cell)
      return []
    })
  } : { version: 2 as const }
  return { placement: writeMapOutput(refreshRoomWalls({ ...next, ...height }, wallSets), footprints),
    removed, cut, change, terrainCut: { count, columns, rows }, propsToMove, propsKept, pulled }
}
