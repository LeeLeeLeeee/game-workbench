import { standSurface } from './standLine'
import { placedFootprint } from '../../../shared/maker/propFootprint'
import { gapHint } from './RoomPropBlocks'
import { goalPropIndex } from '../../../shared/maker/roomGoal'
import { mapCellAt, mapTerrainName, writeMapOutput } from '../../../shared/maker/map'
import { heightGrid, roomCellReach, type roomExitHeightBlocks } from '../../../shared/maker/heightGeometry'
import type { Point } from '../../../shared/maker/projection'
import { roomActorFoot, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { JUMP_DEFAULTS, jumpRule } from '../../../shared/jump'
import { FIGHTER_DEFAULTS } from '../../../shared/characterSettings'
import { doorSpans } from '../../../shared/maker/roomStitch'
import { cellLabel } from './roomEdits'

/** Where a room can and cannot be walked, read from its placement. `passage`: its height grid, null without heights. */

type Passage = ReturnType<typeof heightGrid> | null

export const passLabels = { walk: '다닐 수 있음', block: '막힘', platform: '발판', hazard: '위험' } as const

/** The cells nobody can reach from the hero's start, or from the exits without one. Null in a side room. */
export function roomReach(map: RoomPlacement, passage: Passage) {
  const reach = roomCellReach(map, passage)
  if (!reach) return null
  const { cells, start, sources } = reach
  const warning = cells.length && map.props.some(p => p.blockBy) ? gapHint : cells.length ? `${start}에서 갈 수 없는 칸 ${cells.length}칸 · ${cells.slice(0, 8).map(cellLabel).join(', ')}${cells.length > 8 ? ' 외' : ''}` : ''
  const message = !sources.length ? '주인공 시작과 출입구 없음'
    : warning || `${start}에서 모든 칸에 갈 수 있음`
  return { cells, warning, message, start }
}

/** A fire can be painted over after it was placed. Side rooms measure at the soles, above the floor. */
export function blockedCampfire(map: RoomPlacement, reach: ReturnType<typeof roomReach>) {
  if (!map.rest) return null
  const [px, py] = map.rest
  const side = map.view === 'side'
  const cell = mapCellAt(map, px, py - (side ? 0.001 : 0))
  if (!cell) return null
  const [x, y] = cell
  const spans = doorSpans(map)
  const shut = (u: number, v: number) => map.exits.some((exit, i) => exit.opens && spans[i].cells.some(([a, b]) => a === u && b === v))
  const open = (u: number, v: number) => map.pass[v]?.[u] === '.' && !shut(u, v) &&
    (!side || ['#', '='].includes(map.pass[v + 1]?.[u] ?? ''))
  // A side character spans half a cell. An off-centre fire can put a shoulder in a wall or a closed door.
  const clear = !side || [px / map.tileSize - 0.25, px / map.tileSize + 0.25 - 0.0001]
    .every(u => ['.', '='].includes(map.pass[y]?.[Math.floor(u)] ?? '') && !shut(Math.floor(u), y))
  if (clear && open(x, y)) return null
  const near = [[0, 0], [0, 1], [-1, 0], [1, 0], [0, -1], [-1, 1], [1, 1], [-1, -1], [1, -1]]
    .map(([dx, dy]): Point => [x + dx, y + dy])
    .find(([u, v]) => open(u, v) && !reach?.cells.some(([a, b]) => a === u && b === v))
  const gap = side && !['#', '='].includes(map.pass[y + 1]?.[x] ?? '')
  const reason = map.pass[y][x] === '!' ? '위험' : gap && map.pass[y][x] === '.' ? '발밑 확인' : '막힘'
  return { cell, near, reason }
}

export function blockedGoal(map: RoomPlacement, reach: ReturnType<typeof roomReach>, footprints: Readonly<Record<string, Point>>) {
  if (!map.goal) return null
  const [x, y, width, height] = map.goal.area
  const canArrive = (room: RoomPlacement, result: ReturnType<typeof roomReach>) => {
    const unreachable = new Set(result?.cells.map(cell => cell.join()))
    for (let j = y; j < y + height; j++) for (let i = x; i < x + width; i++) {
      const mark = room.pass[j]?.[i]
      if ((mark === '.' || mark === '!' || mark === '=') && !unreachable.has([i, j].join())) return true
    }
    return false
  }
  if (canArrive(map, reach)) return null
  const named = goalPropIndex(map.props, map.goal.prop)
  const index = named >= 0 ? named : map.props.findIndex(prop => {
    const [w, h] = placedFootprint(prop, footprints[prop.name])
    return prop.x < x + width && prop.x + w > x && prop.y < y + height && prop.y + h > y
  })
  const prop = map.props[index]
  if (!prop || (prop.pass ?? (map.view === 'side' ? 'walk' : 'block')) !== 'block') return { index: -1 }
  // A painted block, wall or cliff can still close the route after opening the prop.
  const props = map.props.map((p, i) => i === index ? { ...p, pass: 'walk' as const, blockBy: undefined } : p)
  const next = writeMapOutput({ ...map, props }, footprints)
  const after = roomReach(next, next.version === 3 ? heightGrid(next) : null)
  return canArrive(next, after) ? { index, props } : { index: -1 }
}

/** Follow room_links._inside. A side drop is fine until it hits danger or leaves the room. */
export function unsafeEntries(map: RoomPlacement) {
  const [width, height] = map.size
  const side = map.view === 'side'
  const enemies = map.actors.some(actor => ['enemy', 'boss', 'spawn'].includes(actor.tag))
  const spans = doorSpans(map)
  const doors = new Set(spans.flatMap(span => span.cells.map(cell => cell.join())))
  // _inside sees every lock. By the time the player lands, an empty room has opened its enemy doors.
  const closed = new Map<string, boolean>()
  for (const [index, { opens, tall }] of map.exits.entries()) {
    if (!opens) continue
    const staysClosed = opens !== 'enemy-clear' || enemies
    for (const [x, y] of spans[index].cells) {
      closed.set([x, y].join(), staysClosed)
      if (!side || !tall) continue
      for (let v = y - 1; v >= 0 && map.pass[v][x] !== '#' && !doors.has([x, v].join()); v--) closed.set([x, v].join(), staysClosed)
    }
  }
  const walk = ([x, y]: Point) => map.pass[y]?.[x] === '.' && !closed.has([x, y].join())
  const warnings: { id: string; index: number; cell: Point; reason: string }[] = []
  for (const [index, { id, cell }] of map.exits.entries()) {
    const [x, y] = cell
    const dx = x < width / 2 ? 1 : -1
    const neighbors: Point[] = [[x + dx, y], [x - dx, y]]
    if (!side) neighbors.push([x, y - 1], [x, y + 1])
    const inner = neighbors.find(walk)
    if (!inner && closed.get(cell.join())) {
      warnings.push({ id, index, cell, reason: '문이 닫히면 설 곳이 없습니다. 문 옆 한 칸을 비우세요.' })
      continue
    }
    if (!side) continue
    const u = inner?.[0] ?? x
    let v = y + 1
    while (v < height && map.pass[v][u] === '.' && !closed.get([u, v].join())) v++
    if (v < height && map.pass[v][u] !== '!') continue
    const reason = v === height ? '문 안쪽에 바닥이 없습니다.' : '문 안쪽 아래에 위험 칸이 있습니다.'
    warnings.push({ id, index, cell: [u, Math.min(v, height - 1)], reason: `${reason} 발판을 놓으세요.` })
  }
  return warnings
}

/** Exits whose inner cell cannot be walked onto. `canOpen`: opening that one cell is enough. */
export function blockedExits(map: RoomPlacement, passage: Passage, heightBlockedEntrances: ReturnType<typeof roomExitHeightBlocks>) {
  if (map.view !== 'quarter') return []
  const [width, height] = map.size
  const walk = ([x, y]: Point) => map.pass[y]?.[x] === '.' || map.pass[y]?.[x] === '!'
  const heightBlocks = new Map(heightBlockedEntrances.map(blocked => [blocked.index, blocked]))
  return map.exits.flatMap(({ id, cell }, index) => {
    const heightBlock = heightBlocks.get(index)
    if (heightBlock) return [{ ...heightBlock, canOpen: false, heightBlocked: true }]
    const [x, y] = cell
    const dx = x === 0 ? 1 : x === width - 1 ? -1 : 0
    const dy = y === 0 ? 1 : y === height - 1 ? -1 : 0
    if (Math.abs(dx) + Math.abs(dy) !== 1) return []
    const inner: Point = [x + dx, y + dy]
    const neighbors: Point[] = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
    if (!passage) neighbors.push([x - 1, y - 1], [x + 1, y - 1], [x - 1, y + 1], [x + 1, y + 1])
    if (neighbors.some(neighbor => walk(neighbor) && (!passage || passage.edge(cell, neighbor)))) return []
    let canOpen = map.pass[inner[1]]?.[inner[0]] === '#' && !map.walls[inner[1]]?.[inner[0]]
    if (canOpen && map.version === 3) {
      const pass = map.pass.map((row, rowIndex) => rowIndex === inner[1]
        ? row.slice(0, inner[0]) + '.' + row.slice(inner[0] + 1) : row)
      canOpen = heightGrid({ ...map, pass }).edge(cell, inner)
    }
    return [{ id, cell, inner, index, canOpen, heightBlocked: false }]
  })
}

/** The bottom terrain of a side room without footing, when it is one terrain. `useDefault`: changing its own passage is enough. */
export function sideFooting(map: RoomPlacement, footprints: Readonly<Record<string, Point>>) {
  const visible = new Set(map.terrains.filter(({ draw }) => draw !== false).map(({ id }) => id))
  const y = map.terrain.findLastIndex((row) => row.some((id) => visible.has(id)))
  if (y < 0) return null
  const row = map.terrain[y]
  const candidates = new Set(row.filter((id) => visible.has(id)))
  if (candidates.size !== 1) return null
  const index = map.terrains.findIndex(({ id }) => candidates.has(id))
  const entry = map.terrains[index]
  const overridden = new Set(map.passEdits.filter((cell) => cell.y === y).map(({ x }) => x))
  for (const { cell: [x, row] } of map.exits) if (row === y) overridden.add(x)
  for (const prop of map.props) {
    if (prop.pass !== 'walk') continue
    const [width, height] = placedFootprint(prop, Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : undefined)
    if (prop.y > y || prop.y + height <= y) continue
    for (let x = prop.x; x < prop.x + width; x++) overridden.add(x)
  }
  const pass = entry.pass ?? 'walk'
  const useDefault = pass === 'walk' && row.some((id, x) => id === entry.id && !overridden.has(x))
  return { id: entry.id, name: mapTerrainName(entry, index), pass: passLabels[pass], useDefault }
}

/** Warn only outside the jump envelope. Allow a running jump from either side of a gap. */
export function highPickups(map: RoomPlacement, actors: RoomSnapshot['actors'], footprints: Readonly<Record<string, Point>> = {}, art: RoomSnapshot['props'] = {}) {
  const high = new Set<number>()
  if (map.view !== 'side' || !map.items?.length) return high
  const player = map.actors.find(actor => actor.tag === 'player')
  const hero = player && actors[player.asset]
  if (!player || !hero) return high
  const tile = map.tileSize
  const { cells, riseMs, lateMs } = jumpRule(hero.jump)
  const speed = hero.speed ?? FIGHTER_DEFAULTS.speed.player
  const foot = roomActorFoot(map, player.asset, hero.anchor)
  const height = (foot[1] - (hero.visibleBounds?.top ?? 0)) * player.scale
  const above = map.touchPickup ? Math.max(tile / 2, height) : tile / 2
  const side = map.touchPickup ? hero.image.width * player.scale : tile / 2
  // The jump's gravity, up to the fastest fall. A drop from a high ledge lasts longer than a jump and carries further.
  const gravity = 2 * cells * tile / riseMs ** 2, fastest = JUMP_DEFAULTS.fallCells * tile / 1000
  const fallMs = (height: number) => height <= fastest ** 2 / (2 * gravity) ? Math.sqrt(2 * height / gravity)
    : height / fastest + fastest / (2 * gravity)
  // A prop that changes in play can become a floor, or open the way onto one.
  const later = map.pass.map(row => [...row])
  for (const prop of map.props) {
    const change = prop.change ?? prop.timedChange
    const pass = change?.pass ?? (change?.to === 'broken' ? 'walk' : undefined)
    if (!pass) continue
    const [cols, rows] = placedFootprint(prop, footprints[prop.name] ?? [1, 1])
    for (let y = Math.max(0, prop.y); y < Math.min(map.size[1], prop.y + rows); y++) for (let x = Math.max(0, prop.x); x < Math.min(map.size[0], prop.x + cols); x++) {
      later[y][x] = { walk: '.', block: '#', platform: '=', hazard: '!' }[pass]
    }
  }
  const holds = (row: number, col: number) => [map.pass[row][col], later[row][col]].some(pass => pass === '#' || pass === '=')
  const open = (row: number, col: number) => map.pass[row][col] !== '#' || later[row][col] !== '#'
  const lines = map.props.flatMap(p => p.standLine && art[p.name] ? [standSurface(map, p, art[p.name])] : [])
  map.items.forEach(({ at: [x, y], pickup }, index) => {
    if (pickup === false) return
    for (const [left, right, top] of lines) {
      const drop = cells * tile + y + above - top
      if (drop < 0) continue
      const dx = side + speed * (riseMs + fallMs(drop) + lateMs) / 1000
      if (left <= x + dx && right >= x - dx) return
    }
    const last = Math.min(map.size[1] - 1, Math.floor((y + above) / tile + cells))
    for (let row = last; row > 0; row--) {
      const flight = riseMs + fallMs(Math.max(0, cells * tile + y + above - row * tile))
      const dx = side + speed * (flight + lateMs) / 1000
      const first = Math.max(0, Math.ceil((x - dx) / tile) - 1)
      const end = Math.min(map.size[0] - 1, Math.floor((x + dx) / tile))
      for (let col = first; col <= end; col++) {
        if (holds(row, col) && open(row - 1, col)) return
      }
    }
    high.add(index)
  })
  return high
}
