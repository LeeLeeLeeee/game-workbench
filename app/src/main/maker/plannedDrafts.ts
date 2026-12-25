// 기획판에서 받은 방의 목표, 방 그림, 문 조건. Kept beside planned.json by the plan's own ids until the person applies
// them in the room; a plan sent again changes only this file, never a room.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { isPlannedDoor, isPlannedGoal, isPlannedSketch, type NewRoomsRequest, type PlannedChange, type PlannedDoor, type PlannedGoal, type PlannedSketch } from '../../shared/openRequest'
import { SKETCH_USES, sketchKey, type RoomPlan, type RoomPlanEdit, type SketchApplied, type SketchUse } from '../../shared/maker/roomPlan'
import { ASSET_NAME } from '../../shared/validators'
import { readAixelManagement } from '../aixel/library'
import { registeredAsset, registeredAssets } from '../assets/scan'
import { readJsonOptional } from '../infra/jsonStore'
import { ensureWorkbenchDir, isRecord, workbenchDir, writeJsonAtomic } from '../workbench'
import { mapRooms } from './roomEditor'

interface DraftRoom { room: string; goal?: PlannedGoal; sketch?: PlannedSketch; uses?: Record<string, SketchUse>; applied?: SketchApplied }
export interface PlannedDrafts { version: 1; plan: string; rooms: Record<string, DraftRoom>; doors: PlannedDoor[]; items: Record<string, string> }

const draftsPath = (game: string): string => join(workbenchDir(game), 'planned-drafts.json')

const isUses = (value: unknown): value is Record<string, SketchUse> => isRecord(value) && Object.values(value).every((use) => typeof use === 'string' && Object.hasOwn(SKETCH_USES, use))
const isPoint = (value: unknown): boolean => Array.isArray(value) && value.length === 2 && value.every(Number.isInteger)
const isApplied = (value: unknown): value is SketchApplied => isRecord(value) && isPoint(value.size) && Array.isArray(value.cells) &&
  value.cells.length <= 128 * 128 && value.cells.every((cell) => isRecord(cell) && isPoint([cell.x, cell.y]) && ['block', 'platform', 'open'].includes(cell.as as string))
const isDraftRoom = (value: unknown): value is DraftRoom => isRecord(value) && typeof value.room === 'string' &&
  (value.goal === undefined || isPlannedGoal(value.goal)) && (value.sketch === undefined || isPlannedSketch(value.sketch)) &&
  (value.uses === undefined || isUses(value.uses)) && (value.applied === undefined || isApplied(value.applied))

/** null: nothing received yet. A file that cannot be read throws, so it is never written over. */
export function readDrafts(game: string): PlannedDrafts | null {
  const raw = readJsonOptional(draftsPath(game))
  if (raw === undefined) return null
  if (!isRecord(raw) || raw.version !== 1 || typeof raw.plan !== 'string' || !isRecord(raw.rooms) || !Object.values(raw.rooms).every(isDraftRoom) ||
    !Array.isArray(raw.doors) || !raw.doors.every(isPlannedDoor) || !isRecord(raw.items) || !Object.values(raw.items).every((name) => typeof name === 'string')) {
    throw new Error('형식이 다릅니다.')
  }
  return raw as unknown as PlannedDrafts // Checked above.
}

export function writeDrafts(game: string, drafts: PlannedDrafts | null): void {
  if (!drafts) return rmSync(draftsPath(game), { force: true })
  ensureWorkbenchDir(game)
  writeJsonAtomic(draftsPath(game), drafts)
}

export const samePair = (a: PlannedDoor, b: PlannedDoor): boolean => (a.a === b.a && a.b === b.b) || (a.a === b.b && a.b === b.a)
export const hasCondition = ({ need, opens }: PlannedDoor): boolean => !!need || !!opens

const goalWords = (goal?: PlannedGoal) => goal && JSON.stringify([goal.item, goal.name, goal.count, goal.destination, goal.action, goal.asset])
const sketchWords = (sketch?: PlannedSketch) => sketch && JSON.stringify([sketch.size, sketch.blocks])
const doorWords = (door?: PlannedDoor) => door && hasCondition(door) ? JSON.stringify([door.a, door.b, door.need?.id, door.need?.name, door.opens]) : undefined

/** What the plan says differently of the rooms and doors the game has. `names` by piece; `fresh` are the doors about to be made. */
export function plannedChanges(drafts: PlannedDrafts | null, { rooms, doors }: NewRoomsRequest, joined: ReadonlySet<string>, fresh: readonly PlannedDoor[], names: ReadonlyMap<string, string>): PlannedChange[] {
  const ofRooms = rooms.filter(({ piece }) => joined.has(piece)).flatMap(({ piece, goal, sketch }): PlannedChange[] => {
    const was = drafts?.rooms[piece]
    const name = names.get(piece)!
    return [
      ...goalWords(was?.goal) === goalWords(goal) ? [] : [{ kind: 'goal' as const, name, before: was?.goal, after: goal }],
      ...sketchWords(was?.sketch) === sketchWords(sketch) ? [] : [{ kind: 'sketch' as const, name, before: was?.sketch, after: sketch }]
    ]
  })
  const known = (drafts?.doors ?? []).filter(({ a, b }) => names.has(a) && names.has(b))
  const pairs = [...doors.filter(({ a, b }) => joined.has(a) && joined.has(b)), ...known.filter((door) => !doors.some((sent) => samePair(sent, door)))]
    .filter((door) => !fresh.some((made) => samePair(made, door)))
  const ofDoors = pairs.flatMap((pair): PlannedChange[] => {
    const before = known.find((door) => samePair(door, pair))
    const after = doors.find((door) => samePair(door, pair))
    if (doorWords(before) === doorWords(after)) return []
    const door = after ?? pair
    return [{ kind: 'door', name: names.get(door.a)!, to: names.get(door.b)!, before, after }]
  })
  return [...ofRooms, ...ofDoors]
}

/** The drafts after this request. `folders` by piece. Rooms the request leaves out stay as received before. */
export function mergeDrafts(drafts: PlannedDrafts | null, { plan, rooms, doors }: NewRoomsRequest, folders: ReadonlyMap<string, string>): PlannedDrafts | null {
  if (!drafts && !doors.some(hasCondition) && !rooms.some(({ goal, sketch }) => goal || sketch)) return null
  const sent = new Set(rooms.map(({ piece }) => piece))
  const next = rooms.map(({ piece, goal, sketch }): [string, DraftRoom] => {
    const room = folders.get(piece)!
    const was = drafts?.rooms[piece]
    const keys = new Set(sketch?.blocks.map(sketchKey))
    const uses = Object.entries(was?.uses ?? {}).filter(([key]) => keys.has(key))
    return [piece, { room, ...(goal && { goal }), ...(sketch && { sketch }), ...(uses.length && { uses: Object.fromEntries(uses) }),
      ...(was?.applied && was.room === room && { applied: was.applied }) }]
  })
  return {
    version: 1, plan: plan.id, rooms: { ...drafts?.rooms, ...Object.fromEntries(next) }, items: drafts?.items ?? {},
    doors: [...(drafts?.doors ?? []).filter(({ a, b }) => !sent.has(a) || !sent.has(b)), ...doors.filter(hasCondition)]
  }
}

function suggestedItems(game: string, drafts: PlannedDrafts, goal: PlannedGoal | undefined): Record<string, string> {
  if (!goal?.asset || drafts.items[goal.item]) return {}
  const found = registeredAssets(game).assets.find(({ kind, name }) => {
    const dir = kind === 'item' ? registeredAsset(game, name)?.dir : undefined
    return dir !== undefined && readAixelManagement(game, dir)?.assetId === goal.asset
  })
  return found ? { [goal.item]: found.name } : {}
}

/** What the plan says of this room, or null when nothing. */
export function readRoomPlan(game: string, room: string): RoomPlan | null {
  const drafts = readDrafts(game)
  const found = drafts && Object.entries(drafts.rooms).find(([, draft]) => draft.room === room)
  if (!found) return null
  const [piece, { goal, sketch, uses = {}, applied }] = found
  const conditions = drafts.doors.filter((door) => door.a === piece && hasCondition(door) && drafts.rooms[door.b])
  // Taken back by the plan: what it put in the room can still be taken out.
  if (!goal && !sketch && !conditions.length && !applied?.cells.length) return null
  const titles = conditions.length ? new Map(mapRooms(game).map(({ name, title }) => [name, title])) : new Map<string, string>()
  const doors = conditions.map(({ b, need, opens }) => {
    const to = drafts.rooms[b].room
    return { room: to, title: titles.get(to) ?? to, ...(need && { need }), ...(opens && { opens }) }
  })
  return { piece, ...(goal && { goal }), ...(sketch && { sketch }), uses, ...(applied && { applied }), doors, items: drafts.items, suggested: suggestedItems(game, drafts, goal) }
}

export function editRoomPlan(game: string, room: string, { item, uses, applied }: RoomPlanEdit): RoomPlan | null {
  const drafts = readDrafts(game)
  const piece = drafts && Object.keys(drafts.rooms).find((key) => drafts.rooms[key].room === room)
  if (!piece) throw new Error('이 방에 받은 기획이 없습니다.')
  if (item && item.asset !== null && !ASSET_NAME.test(item.asset)) throw new Error('이을 아이템을 읽을 수 없습니다.')
  if ((uses && !isUses(uses)) || (applied && !isApplied(applied))) throw new Error('방 그림의 쓰임을 읽을 수 없습니다.')
  const { [item?.id ?? '']: _, ...others } = drafts.items
  writeDrafts(game, { ...drafts,
    items: item ? { ...others, ...(item.asset !== null && { [item.id]: item.asset }) } : drafts.items,
    rooms: { ...drafts.rooms, [piece]: { ...drafts.rooms[piece], ...(uses && { uses: { ...drafts.rooms[piece].uses, ...uses } }), ...(applied && { applied }) } } })
  return readRoomPlan(game, room)
}
