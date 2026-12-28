import { readdirSync, realpathSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { ASSET_EFFECTS_FILE } from '../../shared/assetEffects'
import { ASSET_NAME } from '../../shared/validators'
import { isRecord } from '../workbench'
import { registrationPath } from './registrationOutput'

const drafts = '.workbench/room-drafts'
const draftName = /^([a-z][a-z0-9_]{1,31})--[a-f0-9-]{36}\.json$/
const placement = (name: string) => `art/make/${name}/05-map/placement.json`

export function motionReferenceFolder(path: string) {
  const name = path.split('/')[2]
  return path === drafts || (ASSET_NAME.test(name) && path === 'art/make/' + name + '/05-map')
}

export function motionReferenceFile(path: string, dir: string) {
  const parts = path.split('/')
  return path === dir + '/' + ASSET_EFFECTS_FILE ||
    (ASSET_NAME.test(parts[2]) && path === placement(parts[2])) ||
    (parts.length === 3 && path.startsWith(drafts + '/') && draftName.test(parts[2]))
}

// Read each field once, including in cycles such as A → B → A.
function renameRoom(room: unknown, asset: string, names: Map<string, string>) {
  let changes = 0, lines = 0
  function rename(owner: unknown, record: Record<string, unknown>, key: string) {
    const old = record[key]
    if (asset !== owner || typeof old !== 'string' || !names.has(old)) return
    record[key] = names.get(old)
    changes++
  }
  if (!isRecord(room) || !Array.isArray(room.actors)) return { changes, lines }
  const hero = room.actors.find(actor => isRecord(actor) && actor.tag === 'player')
  for (const actor of room.actors) {
    if (!isRecord(actor)) continue
    rename(actor.asset, actor, 'idleMotion')
    const talk = actor.talk
    if (!isRecord(talk) || !Array.isArray(talk.lineMotions)) continue
    for (const row of talk.lineMotions) {
      if (!isRecord(row)) continue
      const before = changes
      rename(talk.face, row, 'motion')
      rename(hero?.asset, row, 'heroMotion')
      rename(actor.asset, row, 'speakerMotion')
      const after = row.after
      if (isRecord(after)) rename(actor.asset, after, 'speakerIdle')
      if (isRecord(after) && isRecord(after.hero)) {
        rename(after.hero.asset, after.hero, 'idle')
        rename(after.hero.asset, after.hero, 'move')
      }
      if (changes > before) lines++
    }
  }
  return { changes, lines }
}

// Only allow the explicit "다시 넣기" shortcut for the exact actor change made by this import.
// All other room edits still need review in the room editor.
type RoomChange = { before: unknown; after: unknown; assets: Set<string> }
const pending = new Map<string, RoomChange>()
const key = (game: string, name: string) => realpathSync(game) + '/' + name
export function pendingRoomMotions(game: string, name: string, installed: unknown) {
  const entry = pending.get(key(game, name))
  return entry && isRecord(installed) && isDeepStrictEqual(entry.before, installed.actors) ? entry : undefined
}
export function clearRoomMotions(game: string, name: string) {
  pending.delete(key(game, name))
}

export function motionReferences(game: string, dir: string, asset: string, names: Map<string, string>,
  read: (path: string) => Buffer | null, installed: Map<string, Record<string, unknown>>) {
  const writes = new Map<string, unknown>()
  let rooms = 0
  const changes = new Map<string, RoomChange>()
  const summary: string[] = []
  let lines = 0, draftCount = 0
  function entries(folder: string) {
    const root = registrationPath(game, folder)
    return root.stat?.isDirectory() ? readdirSync(root.path, { withFileTypes: true }) : []
  }
  function json(path: string) {
    const raw = read(path)
    if (!raw) return null
    try { return JSON.parse(raw.toString('utf8')) as unknown }
    catch { throw new Error('동작 이름을 바꿀 파일을 읽을 수 없습니다. ' + path) }
  }
  for (const entry of entries('art/make')) {
    if (!entry.isDirectory() || !ASSET_NAME.test(entry.name)) continue
    const path = placement(entry.name)
    const work = json(path)
    const result = renameRoom(work, asset, names)
    if (!result.changes) continue
    writes.set(path, work)
    rooms++
    lines += result.lines
  }
  for (const entry of entries(drafts)) {
    if (!entry.isFile() || !draftName.test(entry.name)) continue
    const path = drafts + '/' + entry.name
    const draft = json(path)
    if (!isRecord(draft)) continue
    const base = renameRoom(draft.base, asset, names)
    const result = renameRoom(draft.placement ?? draft, asset, names)
    if (!base.changes && !result.changes) continue
    // A live editor can still send its next queued edit with the old names.
    draft.motionNamesChanged = true
    writes.set(path, draft)
    draftCount++
  }
  for (const [name, room] of installed) {
    const prior = pendingRoomMotions(game, name, room)
    const actors = structuredClone(prior ? prior.after : room.actors)
    if (!renameRoom({ actors }, asset, names).changes) continue
    changes.set(key(game, name), { before: room.actors, after: actors, assets: new Set([...(prior?.assets ?? []), asset]) })
  }
  if (lines) summary.push(`대사 ${lines}곳`)
  if (rooms) summary.push(`방 ${rooms}곳`)
  if (draftCount) summary.push(`방 초안 ${draftCount}개`)
  const path = dir + '/' + ASSET_EFFECTS_FILE
  const effects = json(path)
  if (isRecord(effects) && isRecord(effects.targets)) {
    const entries = Object.entries(effects.targets)
    const count = entries.filter(([name]) => names.has(name)).length
    const targets = Object.fromEntries(entries.map(([name, value]) => [names.get(name) ?? name, value]))
    if (Object.keys(targets).length !== entries.length) throw new Error('새 동작 이름과 게임에서 정한 효과가 겹칩니다. ' + path)
    if (count) {
      writes.set(path, { ...effects, targets })
      summary.push(`동작 효과 ${count}곳`)
    }
  }
  return { writes, summary: summary.join(', '), committed() {
    for (const [path, change] of changes) {
      if (isDeepStrictEqual(change.before, change.after)) pending.delete(path)
      else pending.set(path, change)
    }
  } }
}
