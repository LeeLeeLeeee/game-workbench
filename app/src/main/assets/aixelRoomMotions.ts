import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { ASSET_EFFECTS_FILE } from '../../shared/assetEffects'
import { ASSET_NAME } from '../../shared/validators'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { hasMotionPicture } from './layout'
import { registeredDirectory } from './registeredDirectory'
import { REGISTRATION_MARKER, registrationPath } from './registrationOutput'

const judgments = '.workbench/judgments.json'
const drafts = '.workbench/room-drafts'
const draftName = /^[a-z][a-z0-9_]{1,31}--([a-f0-9-]{36})\.json$/
const placement = (name: string) => `art/make/${name}/05-map/placement.json`

export function motionReferenceFolder(path: string) {
  const name = path.split('/')[2]
  return path === '.workbench' || path === drafts || (ASSET_NAME.test(name) && path === 'art/make/' + name + '/05-map')
}

export function motionReferenceFile(path: string, dir: string) {
  const parts = path.split('/')
  return path === judgments || path === dir + '/' + ASSET_EFFECTS_FILE ||
    (ASSET_NAME.test(parts[2]) && path === placement(parts[2])) ||
    (parts.length === 3 && path.startsWith(drafts + '/') && draftName.test(parts[2]))
}

type Visit = (owner: unknown, record: Record<string, unknown>, key: string) => void
/** Every field of a room that names a character's motion, with the character it belongs to. */
function visitMotions(room: unknown, visit: Visit, line?: () => void) {
  if (!isRecord(room) || !Array.isArray(room.actors)) return
  const hero = room.actors.find(actor => isRecord(actor) && actor.tag === 'player')
  for (const actor of room.actors) {
    if (!isRecord(actor)) continue
    visit(actor.asset, actor, 'idleMotion')
    const talk = actor.talk
    if (!isRecord(talk) || !Array.isArray(talk.lineMotions)) continue
    for (const row of talk.lineMotions) {
      if (!isRecord(row)) continue
      visit(talk.face, row, 'motion')
      visit(hero?.asset, row, 'heroMotion')
      visit(actor.asset, row, 'speakerMotion')
      const after = row.after
      if (isRecord(after)) visit(actor.asset, after, 'speakerIdle')
      if (isRecord(after) && isRecord(after.hero)) {
        visit(after.hero.asset, after.hero, 'idle')
        visit(after.hero.asset, after.hero, 'move')
      }
      line?.()
    }
  }
}

// Read each field once, including in cycles such as A → B → A.
function renameRoom(room: unknown, asset: string, names: Map<string, string>) {
  let changes = 0, lines = 0, inLine = false
  visitMotions(room, (owner, record, key) => {
    const old = record[key]
    if (asset !== owner || typeof old !== 'string' || !names.has(old)) return
    record[key] = names.get(old)
    changes++
    inLine = key !== 'idleMotion'
  }, () => {
    lines += Number(inLine)
    inLine = false
  })
  return { changes, lines }
}

/** The names each imported motion has now, from the marker beside the pictures. */
function motionIds(game: string, asset: string): Map<string, string> {
  try {
    const marker: unknown = JSON.parse(readFileSync(join(registeredDirectory(game, asset), REGISTRATION_MARKER), 'utf8'))
    return new Map(Object.entries(isRecord(marker) && isRecord(marker.motions) ? marker.motions : {})
      .flatMap(([name, motion]) => isRecord(motion) && typeof motion.motionId === 'string' ? [[name, motion.motionId]] : []))
  } catch { return new Map() } // Not from aixel.
}

const opened = new Map<string, Map<string, Map<string, string>>>()
/** Keeps the names an editor opens a room with, under a key it sends back with its drafts. Another process may do the import. */
export function keepMotionNames(game: string, assets: string[]): string {
  const names = new Map(assets.filter(asset => ASSET_NAME.test(asset)).map(asset => [asset, motionIds(game, asset)]))
  const key = sha256(JSON.stringify([...names].map(([asset, ids]) => [asset, ...ids])))
  opened.set(key, names)
  return key
}
/** The room with the names its motions have now. The room itself when none changed since `key`. */
export function followMotionNames<T>(game: string, room: T, key: string | undefined): T {
  const before = opened.get(key ?? '')
  if (!before) return room
  const assets = new Set<string>()
  visitMotions(room, owner => { if (typeof owner === 'string' && before.get(owner)?.size) assets.add(owner) })
  let next: T | undefined
  let changes = 0
  for (const asset of assets) {
    const now = motionIds(game, asset)
    const names = new Map([...now].map(([name, id]) => [id, name]))
    const renamed = new Map([...before.get(asset)!].flatMap(([from, id]): [string, string][] => {
      const to = names.get(id)
      // One linked to another motion of the game leaves its old name there, and rooms stay with it.
      const stays = !now.has(from) && hasMotionPicture(registeredDirectory(game, asset), from)
      return to && to !== from && !stays ? [[from, to]] : []
    }))
    if (renamed.size) changes += renameRoom(next ??= structuredClone(room), asset, renamed).changes
  }
  return next && changes ? next : room
}
/** Editors holding a motion name from before an import. Their draft has the new names; the editor itself must be opened again. */
export const oldMotionSessions = new Set<string>()

/** Whether the room in the game names motions its characters no longer have, or the same places name others in the working room.
 * Read from the files, so it still holds after the app was closed. */
export function installedRoomMotions(game: string, inGame: unknown, working: unknown): { missing: string[]; differs: boolean } {
  const missing = new Set<string>()
  const named = (room: unknown) => {
    const names: unknown[] = []
    const rest: unknown = structuredClone(isRecord(room) ? { actors: room.actors } : null)
    visitMotions(rest, (_owner, record, key) => {
      names.push(record[key])
      delete record[key]
    })
    return { names, rest }
  }
  visitMotions(inGame, (owner, record, key) => {
    const name = record[key]
    if (typeof owner !== 'string' || !ASSET_NAME.test(owner) || typeof name !== 'string') return
    const dir = registeredDirectory(game, owner)
    if (existsSync(join(dir, 'asset.json')) && !hasMotionPicture(dir, name)) missing.add(name)
  })
  const [installed, work] = [named(inGame), named(working)]
  return { missing: [...missing],
    differs: isDeepStrictEqual(installed.rest, work.rest) && !isDeepStrictEqual(installed.names, work.names) }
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
  const unread: string[] = []
  const sessions: string[] = []
  function entries(folder: string) {
    const root = registrationPath(game, folder)
    return root.stat?.isDirectory() ? readdirSync(root.path, { withFileTypes: true }) : []
  }
  // One broken file keeps its old names. It does not stop the character.
  function json(path: string, label: string) {
    try {
      const raw = read(path)
      return raw && JSON.parse(raw.toString('utf8')) as unknown
    } catch {
      unread.push(label)
      return null
    }
  }
  for (const entry of entries('art/make')) {
    if (!entry.isDirectory() || !ASSET_NAME.test(entry.name)) continue
    const path = placement(entry.name)
    const work = json(path, '방 ' + entry.name)
    const result = renameRoom(work, asset, names)
    if (!result.changes) continue
    writes.set(path, work)
    rooms++
    lines += result.lines
  }
  for (const entry of entries(drafts)) {
    if (!entry.isFile() || !draftName.test(entry.name)) continue
    const path = drafts + '/' + entry.name
    const draft = json(path, '방 초안 ' + entry.name)
    if (!isRecord(draft)) continue
    const base = renameRoom(draft.base, asset, names)
    const result = renameRoom(draft.placement ?? draft, asset, names)
    if (!base.changes && !result.changes) continue
    writes.set(path, draft)
    sessions.push(draftName.exec(entry.name)![1])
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
  const preview = json(judgments, '에셋 미리 보기 속도')
  if (isRecord(preview) && isRecord(preview.fps)) {
    const saved = preview.fps
    const keys = Array.from(names, ([from, to]) => [asset + '/' + from, asset + '/' + to])
      .filter(([from]) => Object.hasOwn(saved, from))
    // Read both sides of a name swap before replacing either.
    const fps = { ...saved }
    for (const [from] of keys) delete fps[from]
    for (const [from, to] of keys) fps[to] = saved[from]
    if (keys.length) {
      writes.set(judgments, { ...preview, fps })
      summary.push(`미리 보기 속도 ${keys.length}곳`)
    }
  }
  const path = dir + '/' + ASSET_EFFECTS_FILE
  const effects = json(path, ASSET_EFFECTS_FILE)
  if (isRecord(effects) && isRecord(effects.targets)) {
    const entries = Object.entries(effects.targets)
    const count = entries.filter(([name]) => names.has(name)).length
    // No motion has the new name yet, so effects already under it are left from one that is gone.
    const taken = new Set(entries.flatMap(([name]) => names.get(name) ?? []))
    const targets = Object.fromEntries(entries.filter(([name]) => names.has(name) || !taken.has(name))
      .map(([name, value]) => [names.get(name) ?? name, value]))
    if (count) {
      writes.set(path, { ...effects, targets })
      summary.push(`동작 효과 ${count}곳`)
    }
  }
  return { writes, summary: summary.join(', '),
    problem: unread.length ? unread.join(', ') + '은(는) 읽을 수 없어 동작 이름을 바꾸지 않습니다.' : null, committed() {
    for (const session of sessions) oldMotionSessions.add(session)
    for (const [path, change] of changes) {
      if (isDeepStrictEqual(change.before, change.after)) pending.delete(path)
      else pending.set(path, change)
    }
  } }
}
