// 게임에서 빼기와 되살리기. Taken-out folders are renamed into .workbench/removed-assets/<id>/files, so every byte
// and hand edit goes along; entries of settings files shared with other assets are cut out and kept in record.json.
// The record is written before anything moves. A run that was cut short is put back to where it started.
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { PNG } from 'pngjs'
import { canRemove, type RemovalKind, type RemovalResult, type RemovalTarget, type RemovedAsset, type RemovedAssets } from '../../shared/assetRemoval'
import { CHARACTER_SETTINGS_FILE } from '../../shared/characterSettings'
import { effectLayers } from '../../shared/playAssets'
import type { ActionResult, SpriteSheet } from '../../shared/types'
import { isRecord } from '../../shared/validators'
import { WEAPONS_FILE } from '../../shared/weapons'
import { readManagedLock } from '../aixel/library'
import { jsonBytes, sha256, writeJsonAtomic } from '../infra/jsonStore'
import { directoryExists } from '../infra/pathGuard'
import { pngThumbnail } from '../infra/pngThumb'
import { ensureWorkbenchDir } from '../workbench'
import { aixelAssetName, aixelEffectName, aixelMakerRoot, aixelUuid } from './aixelIdentity'
import { REMOVED_ROOT, SKILL_NAMES_FILE, effectFolder, removalLabel, removalPlan, skillFolder, type RemovalSubject } from './assetUses'
import { readEffect } from './playAssets'
import { configuredRegistrationRoot } from './registeredDirectory'
import { safeRegistrationPath } from './registrationOutput'
import { pendingRegistration } from './registrationState'
import { withRegistrationLock } from './registrationTransaction'
import { registeredThumb } from './scan'

/** `ino`: the folder's own number, which a rename keeps. It tells the moved folder from one made at the same place since. */
interface Move { from: string; to: string; ino: string }
interface Entry { at: string[]; value: unknown }
/** `before` and `after`: the file's hashes around the cut. */
interface Shared { file: string; before: string; after: string; copy: string; entries: Entry[] }
interface Record_ {
  version: 1
  id: string
  /** `restored`: everything is back in the game, and only the archive is left to clear. */
  state: 'removing' | 'removed' | 'restoring' | 'restored'
  at: string
  title: string
  kind: RemovalKind
  asset: string | null
  skills: { id: string; name: string }[]
  thumb: SpriteSheet | null
  moves: Move[]
  shared: Shared[]
}

/** Tests stop here to stand for the app dying. */
export type RemovalCheckpoint = (step: string) => void

const message = (error: unknown): string => error instanceof Error ? error.message : String(error)
const inode = (path: string): string | null => lstatSync(path, { bigint: true, throwIfNoEntry: false })?.ino.toString() ?? null
const archive = (game: string, id: string): string => join(game, REMOVED_ROOT, id)
const write = (game: string, record: Record_): void => writeJsonAtomic(join(archive(game, record.id), 'record.json'), record, false)

function readRecord(game: string, id: string): Record_ {
  const raw: unknown = JSON.parse(readFileSync(join(archive(game, id), 'record.json'), 'utf8'))
  const inside = (path: unknown, folder: string): boolean => safeRegistrationPath(path) && path.startsWith(folder + '/')
  if (!isRecord(raw) || raw.version !== 1 || raw.id !== id || typeof raw.title !== 'string' || !Array.isArray(raw.skills) ||
      !['removing', 'removed', 'restoring', 'restored'].includes(String(raw.state)) ||
      !Array.isArray(raw.moves) || !raw.moves.every((move) => isRecord(move) && safeRegistrationPath(move.from) && inside(move.to, 'files')) ||
      !Array.isArray(raw.shared) || !raw.shared.every((entry) => isRecord(entry) && safeRegistrationPath(entry.file) && inside(entry.copy, 'shared') &&
        Array.isArray(entry.entries))) throw new Error('보관 기록을 읽을 수 없습니다.')
  return raw as unknown as Record_ // Checked above; this app wrote the rest.
}

/** Every archive folder: its record, or null when it cannot be read. */
function records(game: string): { id: string; record: Record_ | null }[] {
  const root = join(game, REMOVED_ROOT)
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name: id }) => {
    try { return { id, record: readRecord(game, id) } } catch { return { id, record: null } }
  })
}

/** Clears an archive folder that holds none of the game's files. rmdir refuses when one is left. */
function clear(game: string, id: string): void {
  const folder = archive(game, id)
  if (existsSync(join(folder, 'files'))) rmdirSync(join(folder, 'files'))
  rmSync(join(folder, 'shared'), { recursive: true, force: true })
  // The record, and what a write of it that was cut short left.
  for (const name of readdirSync(folder)) if (name.startsWith('record.json')) rmSync(join(folder, name))
  rmdirSync(folder)
}

const entryAt = (value: unknown, at: readonly string[]): unknown =>
  at.reduce<unknown>((parent, key) => isRecord(parent) && Object.hasOwn(parent, key) ? parent[key] : undefined, value)

/** A copy without the entries; a value changed since is left alone. */
function without(value: unknown, entries: readonly Entry[]): unknown {
  const next = structuredClone(value)
  for (const { at, value: cut } of entries) {
    const parent = entryAt(next, at.slice(0, -1))
    if (isRecord(parent) && isDeepStrictEqual(parent[at.at(-1)!], cut)) delete parent[at.at(-1)!]
  }
  return next
}

/** A copy with the entries put back; one set again since stays as it is now. */
function withEntries(value: Record<string, unknown>, entries: readonly Entry[]): Record<string, unknown> {
  const next = structuredClone(value)
  for (const { at, value: cut } of entries) {
    let parent = next
    for (const key of at.slice(0, -1)) {
      const child = Object.hasOwn(parent, key) ? parent[key] : (parent[key] = {})
      if (!isRecord(child)) throw new Error('형식이 다릅니다.')
      parent = child
    }
    if (!Object.hasOwn(parent, at.at(-1)!)) parent[at.at(-1)!] = cut
  }
  return next
}

/** What the shared files must hold once the entries are back, found before anything moves. */
function sharedBack(game: string, record: Record_): { file: string; bytes: Buffer }[] {
  return record.shared.flatMap(({ file, before, after, copy, entries }) => {
    const path = join(game, file)
    const now = existsSync(path) ? readFileSync(path) : null
    if (now && sha256(now) === before) return []
    const saved = readFileSync(join(archive(game, record.id), copy))
    if (sha256(saved) !== before) throw new Error(`보관한 ${file} 사본이 달라졌습니다.`)
    if (now && sha256(now) === after) return [{ file, bytes: saved }]
    try {
      const original: unknown = JSON.parse(saved.toString('utf8'))
      const current: unknown = now ? JSON.parse(now.toString('utf8')) : { version: entryAt(original, ['version']) }
      if (!isRecord(current)) throw new Error('형식이 다릅니다.')
      const next = withEntries(current, entries)
      return isDeepStrictEqual(next, current) ? [] : [{ file, bytes: jsonBytes(next) }]
    } catch (error) { throw new Error(`${file}을 읽을 수 없어 설정을 되돌려 넣지 못합니다. ${message(error)}`) }
  })
}

function writeBytes(path: string, bytes: Buffer): void {
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, bytes, { flag: 'wx' })
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

/** Moves to make so that every folder is at `side`. Throws, before any move, when a place holds something else. */
function pending(game: string, record: Record_, side: 'game' | 'archive'): [string, string][] {
  return record.moves.flatMap(({ from, to, ino }): [string, string][] => {
    const inside = join(archive(game, record.id), to)
    const outside = join(game, from)
    const [goal, start] = side === 'game' ? [outside, inside] : [inside, outside]
    if (inode(goal) === ino && inode(start) === null) return []
    if (inode(start) === ino && inode(goal) === null) return [[start, goal]]
    throw new Error(`${relative(game, start)}와 ${relative(game, goal)}를 확인해 주세요. 그 사이 폴더가 바뀌어 건드리지 않았습니다.`)
  })
}

function toGame(game: string, record: Record_, checkpoint?: RemovalCheckpoint): void {
  const moves = pending(game, record, 'game')
  const files = sharedBack(game, record)
  for (const [start, goal] of moves) {
    mkdirSync(dirname(goal), { recursive: true })
    renameSync(start, goal)
    checkpoint?.('move')
  }
  for (const { file, bytes } of files) {
    writeBytes(join(game, file), bytes)
    checkpoint?.('shared')
  }
}

function toArchive(game: string, record: Record_, checkpoint?: RemovalCheckpoint): void {
  const moves = pending(game, record, 'archive')
  for (const [start, goal] of moves) {
    renameSync(start, goal)
    checkpoint?.('move')
  }
  for (const { file, entries } of record.shared) {
    const path = join(game, file)
    if (!existsSync(path)) continue
    const current: unknown = JSON.parse(readFileSync(path, 'utf8'))
    const next = without(current, entries)
    if (isDeepStrictEqual(next, current)) continue
    writeBytes(path, jsonBytes(next))
    checkpoint?.('shared')
  }
}

/** The archive goes only after every folder is seen back in its place. */
function finishRestore(game: string, record: Record_, checkpoint?: RemovalCheckpoint): void {
  if (pending(game, record, 'game').length || sharedBack(game, record).length) throw new Error('제자리로 돌아가지 않은 파일이 있어 보관한 것을 그대로 두었습니다.')
  write(game, { ...record, state: 'restored' })
  checkpoint?.('restored')
  clear(game, record.id)
}

/** Under the lock. A removal or restore that was cut short goes back to where it started; says which could not. */
function recover(game: string): string[] {
  return records(game).flatMap(({ id, record }) => {
    try {
      // Without a record nothing had moved yet; with files in it, only a person can tell what it is.
      if (!record) {
        if (!existsSync(join(archive(game, id), 'record.json'))) clear(game, id)
        return []
      }
      if (record.state === 'restored') clear(game, id)
      if (record.state === 'removing') {
        toGame(game, record)
        finishRestore(game, record)
      }
      if (record.state === 'restoring') {
        toArchive(game, record)
        write(game, { ...record, state: 'removed' })
      }
      return []
    } catch (error) { return [`${record ? removalLabel(record) : id}: ${message(error)}`] }
  })
}

const interrupted = (game: string): boolean => records(game).some(({ id, record }) =>
  record ? record.state !== 'removed' : !existsSync(join(archive(game, id), 'record.json')))

export function recoverRemovedAssets(games: readonly { path: string }[]): void {
  for (const { path: game } of games) {
    try {
      if (!directoryExists(game) || !interrupted(game)) continue
      for (const problem of withRegistrationLock(game, undefined, undefined, () => recover(game))) console.warn('끊긴 에셋 빼기를 되돌리지 못했습니다.', game, problem)
    } catch (error) { console.warn('끊긴 에셋 빼기를 되돌리지 못했습니다.', game, message(error)) }
  }
}

/** The folders that go: the registered ones, their aixel import records, a moved character's maker folder, its skills. */
function foldersOf(game: string, subject: RemovalSubject, skills: readonly { id: string }[]): string[] {
  const own = new Set([...(subject.asset ? [subject.asset] : []), ...subject.effects])
  const imports = join(game, aixelMakerRoot)
  const records = !existsSync(imports) ? [] : readdirSync(imports).filter((id) => {
    if (!aixelUuid(id)) return false
    if (own.has(aixelAssetName(id)) || own.has(aixelEffectName(id))) return true
    try {
      const record: unknown = JSON.parse(readFileSync(join(imports, id, 'registered-v2.json'), 'utf8'))
      return isRecord(record) && typeof record.dir === 'string' && subject.folders.includes(record.dir)
    } catch { return false }
  }).map((id) => `${aixelMakerRoot}/${id}`)
  const makers = !subject.asset || !existsSync(join(game, 'art/make')) ? [] : readdirSync(join(game, 'art/make'), { withFileTypes: true }).filter((entry) => {
    const lock = !entry.isDirectory() || entry.name.startsWith('.') ? null : readManagedLock(game, entry.name)
    return lock !== null && 'registeredDir' in lock && subject.folders.includes(lock.registeredDir)
  }).map(({ name }) => `art/make/${name}`)
  const extra = [...(subject.asset ? [`generated/asset-effects/${subject.kind}/${subject.asset}`] : []),
    ...skills.flatMap(({ id }) => [skillFolder(id), `art/make/.paths/.skill-links/${id}.json`])]
  return [...subject.folders, ...records, ...makers, ...extra.filter((path) => existsSync(join(game, path)))]
}

/** The asset's own entries in settings files it shares: left behind, they would be the next import's. */
function sharedOf(game: string, subject: RemovalSubject, skills: readonly { id: string }[]): Omit<Shared, 'copy'>[] {
  const name = subject.asset
  const files: [string, (raw: Record<string, unknown>) => string[][]][] = [
    ...(name === null ? [] : [
      [CHARACTER_SETTINGS_FILE, () => [['characters', name], ['pickupEffects', name]]],
      [WEAPONS_FILE, () => [['weapons', name]]],
      ['.workbench/equipment.json', () => [['held', name]]],
      ['.workbench/judgments.json', (raw) => ['assets', 'fps'].flatMap((part) => {
        const group = raw[part]
        return isRecord(group) ? Object.keys(group).filter((key) => key.startsWith(name + '/')).map((key) => [part, key]) : []
      })]
    ] satisfies [string, (raw: Record<string, unknown>) => string[][]][]),
    [SKILL_NAMES_FILE, () => skills.map(({ id }) => ['projectileEffects', id])]
  ]
  return files.flatMap(([file, places]) => {
    if (!existsSync(join(game, file))) return []
    const bytes = readFileSync(join(game, file))
    let raw: unknown
    try { raw = JSON.parse(bytes.toString('utf8')) } catch { throw new Error(`${file}을 읽을 수 없습니다.`) }
    if (!isRecord(raw)) return []
    const entries = places(raw).flatMap((at): Entry[] => {
      const value = entryAt(raw, at)
      return value === undefined ? [] : [{ at, value }]
    })
    return entries.length ? [{ file, before: sha256(bytes), after: sha256(jsonBytes(without(raw, entries))), entries }] : []
  })
}

function thumbOf(game: string, subject: RemovalSubject): SpriteSheet | null {
  if (subject.asset) return registeredThumb(game, subject.asset)
  try {
    for (const id of subject.effects) {
      const { effect } = readEffect(game, id)
      const layer = effect && effectLayers(effect).find((item) => item.style === 'sheet')
      if (layer?.style !== 'sheet') continue
      const png = PNG.sync.read(readFileSync(join(game, effectFolder(id), layer.sheet.file)))
      return pngThumbnail(png, Math.min(layer.sheet.frameWidth, png.width), Math.min(layer.sheet.frameHeight, png.height))
    }
  } catch { /* An effect that cannot be drawn goes without a picture. */ }
  return null
}

export function removeAsset(game: string, target: RemovalTarget, withSkills: boolean, checkpoint?: RemovalCheckpoint): RemovalResult {
  try {
    return withRegistrationLock(game, undefined, undefined, () => {
      const stuck = recover(game)
      if (stuck.length) throw new Error(stuck.join('\n'))
      if (pendingRegistration(game)) throw new Error('끝나지 않은 가져오기나 등록이 있습니다. 먼저 마친 뒤 다시 빼세요.')
      // Searched again: the game may have changed since the list was shown.
      const plan = removalPlan(game, target)
      if (!canRemove(plan, withSkills)) throw new Error('아직 쓰는 곳이 있거나 읽지 못한 파일이 있어 빼지 않았습니다.')
      const { subject, skills } = plan
      const id = randomUUID()
      const shared = sharedOf(game, subject, skills).map((entry, index) => ({ ...entry, copy: `shared/${index}` }))
      const moves = foldersOf(game, subject, skills).map((from, index) => ({ from, to: `files/${index}`, ino: inode(join(game, from))! }))
      const record: Record_ = { version: 1, id, state: 'removing', at: new Date().toISOString(), title: subject.title, kind: subject.kind, asset: subject.asset,
        skills, thumb: thumbOf(game, subject), moves, shared }
      ensureWorkbenchDir(game)
      mkdirSync(join(archive(game, id), 'files'), { recursive: true })
      mkdirSync(join(archive(game, id), 'shared'))
      for (const { file, copy } of shared) copyFileSync(join(game, file), join(archive(game, id), copy))
      checkpoint?.('prepared')
      write(game, record)
      checkpoint?.('recorded')
      try {
        toArchive(game, record, checkpoint)
        write(game, { ...record, state: 'removed' })
      } catch (error) {
        if (checkpoint) throw error
        const left = recover(game)
        throw left.length ? new Error([message(error), ...left].join('\n')) : error
      }
      return { ok: true, id, title: subject.title }
    })
  } catch (error) {
    if (checkpoint) throw error
    return { ok: false, message: message(error) }
  }
}

/** Why it cannot go back now, or undefined. */
function blockedRestore(game: string, record: Record_): string | undefined {
  const [first] = record.moves
  if (record.asset && dirname(resolve(game, first.from)) !== configuredRegistrationRoot(game)) return '에셋 폴더 설정이 바뀌어 원래 자리로 되살릴 수 없습니다.'
  const taken = record.moves.filter(({ from }) => existsSync(join(game, from)))
  if (taken.length) return `같은 자리에 다른 것이 있습니다. 지금 게임에 있는 것을 먼저 빼세요: ${taken.map(({ from }) => from).join(', ')}`
  const lost = record.moves.filter(({ to }) => !existsSync(join(archive(game, record.id), to)))
  if (lost.length) return '보관한 파일이 없어져 되살릴 수 없습니다.'
}

export function restoreAsset(game: string, id: string, checkpoint?: RemovalCheckpoint): ActionResult {
  try {
    return withRegistrationLock(game, undefined, undefined, () => {
      const stuck = recover(game)
      if (stuck.length) throw new Error(stuck.join('\n'))
      if (pendingRegistration(game)) throw new Error('끝나지 않은 가져오기나 등록이 있습니다. 먼저 마친 뒤 되살리세요.')
      const found = records(game).find((entry) => entry.id === id)?.record
      if (!found) throw new Error('보관한 에셋을 찾을 수 없습니다.')
      const blocked = blockedRestore(game, found)
      if (blocked) throw new Error(blocked)
      // A copy of the game, or one checked out by git, holds the same folders under new numbers.
      const record: Record_ = { ...found, state: 'restoring', moves: found.moves.map((move) => ({ ...move, ino: inode(join(archive(game, id), move.to))! })) }
      sharedBack(game, record)
      write(game, record)
      checkpoint?.('recorded')
      try {
        toGame(game, record, checkpoint)
        finishRestore(game, record, checkpoint)
      } catch (error) {
        if (checkpoint) throw error
        const left = recover(game)
        throw left.length ? new Error([message(error), ...left].join('\n')) : error
      }
      return { ok: true }
    })
  } catch (error) {
    if (checkpoint) throw error
    return { ok: false, message: message(error) }
  }
}

/** Newest first. */
export function removedAssets(game: string): RemovedAssets {
  if (interrupted(game)) recoverRemovedAssets([{ path: game }])
  const all = records(game)
  return {
    items: all.flatMap(({ record }): RemovedAsset[] => {
      if (!record) return []
      const problem = record.state === 'removed' ? blockedRestore(game, record) : '빼다가 끊긴 것을 되돌리지 못했습니다. 그 사이 폴더가 바뀌었습니다.'
      return [{ id: record.id, title: record.title, kind: record.kind, at: record.at, skills: record.skills.map(({ name }) => name), thumb: record.thumb,
        ...(problem ? { problem } : {}) }]
    }).sort((a, b) => b.at.localeCompare(a.at)),
    unread: all.flatMap(({ id, record }) => record ? [] : [`${REMOVED_ROOT}/${id}`])
  }
}
