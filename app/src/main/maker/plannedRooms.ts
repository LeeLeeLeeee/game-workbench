// 기획판의 「빈 방 만들기」: which of the asked rooms the game lacks, and making those with their doors at once.
import { rmSync } from 'node:fs'
import type { GameEntry } from '../../shared/contracts/shell'
import { DEFAULT_TILE_SIZE } from '../../shared/maker/kinds'
import { mapCanvas, screenRoomSize } from '../../shared/maker/map'
import type { Point } from '../../shared/maker/projection'
import type { NewRoomsRequest, PlannedDoor, PlannedRooms, PlannedRoomsResult } from '../../shared/openRequest'
import { readPlanned, writePlanned, type Planned } from '../planned'
import { getGameMake, productionAssetDir, productionSettings } from '../productionFiles'
import { addRoomsToMap, planAddedRooms, readGameMap } from './gameMap'
import { hasCondition, mergeDrafts, plannedChanges, readDrafts, samePair, writeDrafts, type PlannedDrafts } from './plannedDrafts'
import { gameScreen } from './projectScreen'
import { blankRoomLayout, createBlankRoom } from './roomEditor'
import { startSceneOf } from './roomMainScene'

const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** Cells of a room of `size` pixels, else of one screen. */
function roomFormat(entry: GameEntry, size?: Point) {
  const { view, tileSize = DEFAULT_TILE_SIZE } = getGameMake(productionSettings(entry.path))
  return { view, tileSize, size: screenRoomSize(view, tileSize, size ?? gameScreen(entry)) ?? [32, 24] as Point }
}

/** One line for all of them; a long list names the first few. */
function byHandNote(doors: PlannedRooms['byHand'], names: ReadonlyMap<string, string>): string {
  const shown = doors.slice(0, 5).map(({ a, b }) => `${names.get(a)} ↔ ${names.get(b)}`).join(', ')
  return `문 ${doors.length}개는 놓을 자리가 없어 만들지 않았습니다. 방을 열어 직접 놓으세요: ${shown}${doors.length > 5 ? ` 외 ${doors.length - 5}개` : ''}`
}

export function sortPlannedRooms(entry: GameEntry, request: NewRoomsRequest): PlannedRooms | { problem: string } {
  const game = entry.displayName ?? entry.name
  let planned: Planned | null
  try { planned = readPlanned(entry.path) } catch (error) {
    return { problem: `「${game}」의 .workbench/planned.json을 읽을 수 없어 방을 만들지 않았습니다. ${errorMessage(error)}` }
  }
  let drafts: PlannedDrafts | null
  try { drafts = readDrafts(entry.path) } catch (error) {
    return { problem: `「${game}」의 .workbench/planned-drafts.json을 읽을 수 없어 기획을 받지 않았습니다. ${errorMessage(error)}` }
  }
  if ([planned, drafts].some((kept) => kept && kept.plan !== request.plan.id)) return { problem: `「${game}」은(는) 다른 기획에서 만든 게임이라 이 기획의 방을 만들지 않았습니다.` }
  const map = readGameMap(entry.path, gameScreen(entry))
  const rooms = new Map(map.rooms.map((room) => [room.name, room]))
  const lost = request.rooms.find(({ room }) => room !== undefined && !rooms.has(room))
  if (lost) return { problem: `「${lost.name}」에 이은 방 ${lost.room}이(가) 「${game}」에 없어 아무것도 만들지 않았습니다.` }

  const startFree = map.start === null && startSceneOf(entry.path) === null
  const make: PlannedRooms['make'] = []
  const join: PlannedRooms['join'] = []
  for (const { piece, name, size, start, goal, sketch, room = planned?.rooms[piece] } of request.rooms) {
    const found = room === undefined ? undefined : rooms.get(room)
    if (found) join.push({ piece, name: found.title, room: found.name })
    else make.push({ piece, name, size: mapCanvas(roomFormat(entry, size)), ...(start && startFree && { start: true as const }), ...(goal && { goal }), ...(sketch && { sketch }) })
  }
  const folder = new Map(join.map(({ piece, room }) => [piece, room]))
  const leads = (from: string, to: string) => {
    const [a, b] = [folder.get(from), folder.get(to)]
    return a !== undefined && b !== undefined && (a === b || !!rooms.get(a)?.layout?.doors.some(({ links }) => links.some((link) => link.room === b)))
  }
  const asked = onePerPair(request.doors)
  const open = asked.filter(({ a, b }) => !leads(a, b) && !leads(b, a))
  const names = new Map([...make, ...join].map(({ piece, name }) => [piece, name]))
  const changes = plannedChanges(drafts, { ...request, doors: asked }, new Set(folder.keys()), open, names)
  if (!make.length && !open.length && !changes.length) return { problem: `요청한 방과 문이 「${game}」에 이미 모두 있습니다.${drafts ? ' 목표와 방 그림, 문 조건도 지난번에 받은 것과 같습니다.' : ''}` }

  // A name no room folder can have, until the room is made.
  const nameOf = (piece: string) => folder.get(piece) ?? `new:${piece}`
  const sent = new Map(request.rooms.map((room) => [room.piece, room]))
  const added = make.map(({ piece, size }) => {
    const { at, size: asked } = sent.get(piece)!
    return { name: nameOf(piece), size, at, layout: blankRoomLayout(entry.path, roomFormat(entry, asked), null) }
  })
  const pairs = open.map(({ a, b }) => [nameOf(a), nameOf(b)] as const)
  const { left } = planAddedRooms(entry.path, map, added, pairs)
  const byHand = open.filter((_, index) => left.includes(pairs[index]))
  const doors = open.filter((door) => !byHand.includes(door))
  if (!make.length && !doors.length && !changes.length) return { problem: `요청한 방은 「${game}」에 이미 모두 있습니다. ${byHandNote(byHand, names)}` }
  return { screen: 'new-rooms', gameId: entry.id, game, request, make, join, doors, byHand, joined: asked.length - open.length, changes }
}

/** One door for two rooms, the one with a condition if any has. */
const onePerPair = (doors: readonly PlannedDoor[]): PlannedDoor[] => doors.filter((door, index) => doors.findIndex((other) => samePair(other, door)) === index)
  .map((door) => hasCondition(door) ? door : doors.find((other) => samePair(other, door) && hasCondition(other)) ?? door)

/** A new door takes its rule at once. A switch has to be placed and picked first, so that door stays open until then. */
const opensAtOnce = ({ opens }: PlannedDoor) => opens === 'switch' ? undefined : opens

/** All the missing rooms or none; a door that finds no place is left out with a note. */
export function makePlannedRooms(entry: GameEntry, request: NewRoomsRequest): PlannedRoomsResult {
  const sorted = sortPlannedRooms(entry, request)
  if ('problem' in sorted) return sorted
  const folders = new Map(sorted.join.map(({ piece, room }) => [piece, room]))
  const made: string[] = []
  const drafts = readDrafts(entry.path)
  let received = false
  try {
    const asked = new Map(request.rooms.map((room) => [room.piece, room]))
    for (const { piece, name } of sorted.make) {
      const created = createBlankRoom(entry.path, roomFormat(entry, asked.get(piece)!.size), null, name)
      if (!created.ok) throw new Error(`「${name}」을(를) 만들지 못했습니다. ${created.message}`)
      made.push(created.room)
      folders.set(piece, created.room)
    }
    // First: a mark whose room is gone counts for nothing, while a room without its mark would be made twice.
    if (made.length) {
      const marks = Object.fromEntries(sorted.make.map(({ piece }) => [piece, folders.get(piece)!]))
      writePlanned(entry.path, { version: 1, plan: request.plan.id, rooms: { ...readPlanned(entry.path)?.rooms, ...marks } })
    }
    const merged = mergeDrafts(drafts, { ...request, doors: onePerPair(request.doors) }, folders)
    if (merged) {
      writeDrafts(entry.path, merged)
      received = true
    }
    const changed = [...new Set(sorted.changes.map(({ name }) => name))]
    const changeNote = changed.length ? [`바뀐 기획을 받았습니다. 방은 그대로입니다. 방을 열어 「기획에서 온 것」에서 견주고 적용하세요: ${changed.join(', ')}`] : []
    if (!sorted.make.length && !sorted.doors.length) return { made: 0, doors: 0, notes: changeNote }
    const start = sorted.make.find((room) => room.start)
    const doors = [...sorted.doors, ...sorted.byHand]
    const pairs = doors.map((door) => [folders.get(door.a)!, folders.get(door.b)!, opensAtOnce(door)] as const)
    const { left, problem } = addRoomsToMap(entry.path, gameScreen(entry), {
      made: sorted.make.map(({ piece }) => ({ name: folders.get(piece)!, at: asked.get(piece)!.at })),
      ...(start && { start: folders.get(start.piece) }), doors: pairs
    })
    const byHand = doors.filter((_, index) => left.includes(pairs[index]))
    const names = new Map([...sorted.make, ...sorted.join].map(({ piece, name }) => [piece, name]))
    return { made: made.length, doors: doors.length - left.length, notes: [...changeNote, ...byHand.length ? [byHandNote(byHand, names)] : [], ...problem ? [problem] : []] }
  } catch (error) {
    if (received) writeDrafts(entry.path, drafts)
    // Only the folders createBlankRoom made just now.
    for (const room of made) rmSync(productionAssetDir(entry.path, room), { recursive: true, force: true })
    return { problem: `${errorMessage(error)} 아무 방도 만들지 않았습니다.` }
  }
}
