import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { parseRoomChecks, roomChecksPath, type RoomChecksFile, type RoomPlayCheck } from '../../shared/maker/roomChecks'
import type { RoomPlacement } from '../../shared/maker/room'
import { ROOM_TRY_NOTE_MAX, ROOM_VERSION_SNAPSHOTS, parseRoomVersions, roomVersionsFolder, type RoomCheckMark, type RoomVersionRecord, type RoomVersions, type RoomVersionsFile } from '../../shared/maker/roomVersions'
import { isRecord } from '../../shared/validators'
import { readJsonOptional, sha256, writeJsonAtomic } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { writeBytesAtomic } from './store'

const indexPath = (game: string, room: string) => resolveInside(game, join(roomVersionsFolder(room), 'index.json'))
const snapshotPath = (game: string, room: string, version: number) =>
  resolveInside(game, join(roomVersionsFolder(room), `${version}.json`))
/** One picture of any kept version, by its content. */
export const versionPicturePath = (room: string, hash: string): string => join(roomVersionsFolder(room), 'pictures', `${hash}.png`)
const checksPath = (game: string, room: string) => resolveInside(game, roomChecksPath(room))

/** A file that cannot be read counts as no record: these notes never block editing. */
function readOptional(file: string): unknown {
  try { return readJsonOptional(file) } catch { return undefined }
}

export function sceneVersions(game: string, name: string) {
  const folder = resolveInside(game, join('generated/rooms', name))
  const versions = existsSync(folder) ? readdirSync(folder)
    .filter((entry) => /^[1-9]\d*$/.test(entry)).map(Number).filter(Number.isSafeInteger).sort((a, b) => b - a) : []
  return { folder, versions }
}

export const readRoomVersionsFile = (game: string, room: string): RoomVersionsFile => parseRoomVersions(readOptional(indexPath(game, room)))

const unreadableIndex = '저장한 방의 판 기록(index.json)을 읽을 수 없어 기록을 바꾸지 않았습니다. 그 파일을 고치거나 옮긴 뒤 다시 하세요.'

/** Before writing: an index that exists but cannot be read is never replaced by an empty one. */
function readIndexForWrite(game: string, room: string): RoomVersionsFile {
  let raw: unknown
  try { raw = readJsonOptional(indexPath(game, room)) } catch { throw new Error(unreadableIndex) }
  if (raw !== undefined && (!isRecord(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.versions))) throw new Error(unreadableIndex)
  return parseRoomVersions(raw)
}

const unreadableChecks = '이 방의 점검 기록(room-checks.json)을 읽을 수 없어 기록을 바꾸지 않았습니다. 그 파일을 고치거나 옮긴 뒤 다시 하세요.'

function readChecksForWrite(game: string, room: string): RoomChecksFile {
  let raw: unknown
  try { raw = readJsonOptional(checksPath(game, room)) } catch { throw new Error(unreadableChecks) }
  if (raw !== undefined && (!isRecord(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.checks))) throw new Error(unreadableChecks)
  return parseRoomChecks(raw)
}

/** Numbers of the stored rooms, `<n>.json`, which outlive an index that was lost or never written. */
function snapshotVersions(game: string, room: string): number[] {
  const folder = resolveInside(game, roomVersionsFolder(room))
  return existsSync(folder) ? readdirSync(folder).flatMap((entry) => /^[1-9]\d*\.json$/.test(entry) ? [Number(entry.slice(0, -5))] : [])
    .filter(Number.isSafeInteger) : []
}
export const readRoomChecks = (game: string, room: string): RoomChecksFile => parseRoomChecks(readOptional(checksPath(game, room)))

/** The stored room of one version, as it was saved. The caller checks its shape. */
export function readRoomVersion(game: string, room: string, version: number): unknown {
  if (!Number.isSafeInteger(version) || version < 1) return undefined
  return readOptional(snapshotPath(game, room, version))
}

/** Numbers are never reused, even after old scene folders are pruned or a record is lost. */
function nextVersion(game: string, room: string, file: RoomVersionsFile, checks: RoomChecksFile): number {
  return 1 + Math.max(0, ...file.versions.map(({ version }) => version), ...checks.checks.map(({ version }) => version),
    ...sceneVersions(game, room).versions, ...snapshotVersions(game, room))
}

export const nextRoomVersion = (game: string, room: string): number =>
  nextVersion(game, room, readRoomVersionsFile(game, room), readRoomChecks(game, room))

export function roomVersionsView(game: string, room: string, read: (value: unknown) => RoomPlacement | undefined): RoomVersions {
  const file = readRoomVersionsFile(game, room)
  const checks = readRoomChecks(game, room)
  const byVersion = new Map(checks.checks.map((check) => [check.version, check]))
  const versions = file.versions.map((record) => ({ ...record, check: byVersion.get(record.version) })).reverse()
  const latest = versions.length ? read(readRoomVersion(game, room, versions[0].version)) : undefined
  return { versions, inGame: file.inGame, latest, next: nextVersion(game, room, file, checks) }
}

/** `pictures`: the room's pictures by id, kept with the version because their files can be written over. */
export function addRoomVersion(game: string, room: string, placement: RoomPlacement, pictures: Record<string, Buffer>, now = new Date().toISOString()): RoomVersionRecord {
  const file = readIndexForWrite(game, room)
  const hashes = Object.fromEntries(Object.entries(pictures).map(([id, bytes]) => [id, sha256(bytes)]))
  const record: RoomVersionRecord = { version: nextVersion(game, room, file, readRoomChecks(game, room)), savedAt: now,
    ...(Object.keys(hashes).length && { pictures: hashes }) }
  mkdirSync(resolveInside(game, roomVersionsFolder(room)), { recursive: true })
  if (record.pictures) mkdirSync(resolveInside(game, join(roomVersionsFolder(room), 'pictures')), { recursive: true })
  for (const [id, bytes] of Object.entries(pictures)) {
    const copy = resolveInside(game, versionPicturePath(room, hashes[id]))
    if (!existsSync(copy)) writeBytesAtomic(copy, bytes)
  }
  writeJsonAtomic(snapshotPath(game, room, record.version), placement)
  const versions = [...file.versions, record]
  writeJsonAtomic(indexPath(game, room), { ...file, versions })
  const kept = new Set(versions.slice(-ROOM_VERSION_SNAPSHOTS).map(({ version }) => version))
  for (const { version } of versions) {
    if (!kept.has(version) && version !== file.inGame) rmSync(snapshotPath(game, room, version), { force: true })
  }
  const used = new Set(versions.flatMap(({ version, pictures }) => kept.has(version) || version === file.inGame ? Object.values(pictures ?? {}) : []))
  const copies = resolveInside(game, join(roomVersionsFolder(room), 'pictures'))
  for (const entry of existsSync(copies) ? readdirSync(copies) : []) {
    const hash = /^([a-f0-9]{64})\.png$/.exec(entry)?.[1]
    if (hash && !used.has(hash)) rmSync(join(copies, entry), { force: true })
  }
  return record
}

export function markRoomInGame(game: string, room: string, version: number): void {
  const file = readIndexForWrite(game, room)
  if (!file.versions.some((record) => record.version === version)) return
  writeJsonAtomic(indexPath(game, room), { ...file, inGame: version })
}

export function markRoomCheck(game: string, room: string, version: number, mark: RoomCheckMark, now = new Date().toISOString()): void {
  if (!readRoomVersionsFile(game, room).versions.some((record) => record.version === version)) {
    throw new Error(`저장한 방 ${version}판의 기록이 없습니다.`)
  }
  if (!isRecord(mark)) throw new Error('남길 기록을 읽을 수 없습니다.')
  // Read again right before writing, so a record of another version is not lost.
  const file = readChecksForWrite(game, room)
  const previous = file.checks.find((check) => check.version === version)
  const next: RoomPlayCheck = { ...previous, version }
  if ('opened' in mark) next.sceneOpenedAt = now
  else if (mark.tried === 'ok') next.tried = { result: 'ok', note: '', at: now }
  else if (mark.tried === 'problem' && typeof mark.note === 'string') {
    const note = mark.note.replace(/\s+/gu, ' ').trim().slice(0, ROOM_TRY_NOTE_MAX)
    if (!note) throw new Error('무엇이 문제였는지 한 줄로 적어 주세요.')
    next.tried = { result: 'problem', note, at: now }
  } else throw new Error('남길 기록을 읽을 수 없습니다.')
  const checks = [...file.checks.filter((check) => check.version !== version), next].sort((a, b) => a.version - b.version)
  writeJsonAtomic(checksPath(game, room), { schemaVersion: 1, checks })
}
