import { motionReferenceFile, motionReferenceFolder } from './aixelRoomMotions'
import { aixelMakerAsset } from './aixelIdentity'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  closeSync, constants, fsyncSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { sha256 } from '../infra/jsonStore'
import { directoryExists } from '../infra/pathGuard'
import { CHARACTER_SETTINGS_FILE } from '../../shared/characterSettings'
import { isMapPictureFile } from '../../shared/maker/map'
import { isEffectLayerPath } from '../../shared/playAssets'
import { isPropPartPath } from '../../shared/maker/prop'
import { isTilesetMotionPath } from '../../shared/maker/tileset'
import type { GameEntry, GameSettings, MaterialRecoveryChoice, MaterialRecoveryConflict } from '../../shared/types'
import { isRecord, normalizeSettings, readSettings, writeSettings } from '../workbench'
import { requireSeparateRegistrationRoot } from './registeredDirectory'
import { characterMotionSheets, emptyRegistrationDirectory, hasStaticRegistration, registrationHash, registrationJson, registrationPath, safeRegistrationPath, TILESET_VARIANTS } from './registrationOutput'
import {
  matchingMarker, registrationSiblings, parseV2, pendingRegistration, REGISTRATION_JOURNALS, REGISTRATION_MARKER, registrationId, registrationRecordPath, registrationWorkPath, validHash,
  type RegistrationV2
} from './registrationState'

export type RegistrationCheckpoint = 'after-probe-link' | 'before-prepared' | 'after-prepared' |
  'before-originals' | 'after-originals' | 'before-publish' |
  'after-directory' | 'after-publish' | 'before-commit' | 'after-commit'
type FileIdentity = { dev: number; ino: number }
type ExpectedFile = { path: string; hash: string | null }
export type RegistrationWrite = { path: string; before: string | null; bytes: Buffer | null; gamePath?: true }
type Capture = FileIdentity & { folder: string }
type FileVersion = FileIdentity & { hash: string }
type RecoveryDecision = MaterialRecoveryChoice & {
  current: FileVersion
  original?: FileVersion
  currentAt?: string
  move?: Capture
}
type RecordAdoption = { id: string; before: string; after: string; generation?: string }

export class RegistrationConflict extends Error {
  constructor(readonly conflict: MaterialRecoveryConflict) {
    super(conflict.original
      ? `현재 파일과 보관 위치를 확인하세요: ${conflict.current}, ${conflict.original}`
      : `게시한 파일이 게임에서 바뀌었습니다: ${conflict.current}`)
  }
}
type JournalFile = {
  path: string
  gamePath?: true
  before: string | null
  after: string | null
  original: FileIdentity | null
  publication?: FileIdentity
  originalMove?: Capture
  externalOriginal?: FileIdentity
  rollbackMove?: Capture
  externalRollback?: FileIdentity
  decision?: RecoveryDecision
}
export type RegistrationMigration = { planId: string; entryId: string; makerDir: string | null }
type Journal = {
  migration?: RegistrationMigration
  version: 1
  state: 'prepared' | 'complete' | 'restored'
  maker: string
  dir: string
  kind?: RegistrationV2['kind']
  previousRevision: number
  previousHash: string | null
  nextHash: string
  files: JournalFile[]
  parents: Record<string, FileIdentity>
  adoption?: RecordAdoption
}
type Probe = { parent: string | null; source?: FileVersion; move?: Capture }
type ProbingJournal = Pick<Journal, 'version' | 'maker' | 'dir' | 'kind' | 'previousRevision' | 'previousHash' | 'parents' | 'migration'> & {
  state: 'probing' | 'restored'
  registrationId: string
  transactionId: string
  root: FileIdentity
  createdId?: FileIdentity
  name: string
  source?: FileVersion // Older journals used one source for every probe.
  probes: Probe[]
  keepWork?: boolean
}
export type RegistrationTransaction = {
  migration?: RegistrationMigration
  maker: string
  record: RegistrationV2
  previousHash: string | null
  writes: RegistrationWrite[]
  checks: ExpectedFile[]
  settingsHash: string | null
  statusHash: string | null
  makerLayoutHash: string | null
  basisMotionSheets?: string[]
  destination: 'empty' | 'absent' | 'existing'
}
const writeTarget = (dir: string, file: Pick<RegistrationWrite, 'path' | 'gamePath'>) =>
  file.gamePath === true ? file.path : dir + '/' + file.path

const staysInPlace = (journal: Journal, file: JournalFile) => Boolean(journal.migration && file.before !== null && file.before === file.after)

const isAixelMaker = (maker: string) => aixelMakerAsset(maker) !== undefined
const aixelSkillFolder = /^assets\/skills\/[a-z][a-z0-9-]{0,47}$/

function isAixelRegistration(record: RegistrationV2, maker: string) {
  return isAixelMaker(maker) && ['character', 'item', 'prop', 'effect', 'material', 'tileset', 'wall'].includes(record.kind) &&
    isRecord(record) && isRecord(record.source) && record.source.type === 'asset-tool' &&
    maker === '.workbench/aixel-imports/' + record.source.assetId
}

function aixelExternalFile(record: RegistrationV2, maker: string, file: JournalFile) {
  if (!isAixelRegistration(record, maker) || !isRecord(record) || !isRecord(record.aixelTransactionFiles) ||
      !Object.hasOwn(record.aixelTransactionFiles, file.path) || !validHash(file.after) ||
      record.aixelTransactionFiles[file.path] !== file.after) return false
  return file.path === maker + '/pictures/' + file.after + '.png' ||
    (record.kind === 'character' && (file.path.endsWith('/skill.json') && aixelSkillFolder.test(dirname(file.path)) ||
      // Only the motion names in it follow an import, so there is always one before.
      file.before !== null && (file.path === CHARACTER_SETTINGS_FILE || motionReferenceFile(file.path, record.dir))))
}

function aixelEffectFile(record: RegistrationV2, maker: string, file: JournalFile) {
  return record.kind === 'effect' && isAixelRegistration(record, maker) && isRecord(record) && isRecord(record.aixelTransactionFiles) &&
    validHash(file.after) && record.aixelTransactionFiles[file.path] === file.after &&
    (file.path === 'effect.json' || /^baked\/(?:latest\.json|[a-f0-9]{64}\/(?:manifest\.json|[a-z][a-z0-9-]{0,47}\.(?:png|tres)))$/.test(file.path))
}

function aixelRemovedSheet(record: RegistrationV2, maker: string, file: JournalFile) {
  return isAixelRegistration(record, maker) && isRecord(record) && isRecord(record.aixelDeletedFiles) &&
    (record.kind === 'character' && !file.path.includes('/') && !file.path.startsWith('.') && file.path.endsWith('.png') ||
      record.kind === 'item' && ['.poses.png', '.animation.png'].some(end => file.path === basename(record.dir) + end) ||
      record.kind === 'prop' && file.path === basename(record.dir) + '.animation.png' ||
      record.kind === 'tileset' && (file.path === TILESET_VARIANTS || isTilesetMotionPath(file.path)) ||
      record.kind === 'prop' && isPropPartPath(file.path) ||
      record.kind === 'effect' && isEffectLayerPath(file.path)) &&
    validHash(file.before) && Object.hasOwn(record.aixelDeletedFiles, file.path) &&
    record.aixelDeletedFiles[file.path] === file.before && !Object.hasOwn(record.files, file.path)
}

export const registrationJsonBytes = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + '\n')

function syncFile(path: string) {
  const fd = openSync(path, 'r')
  try { fsyncSync(fd) } finally { closeSync(fd) }
}

function writeNew(path: string, bytes: Buffer) {
  const fd = openSync(path, 'wx')
  try {
    writeFileSync(fd, bytes)
    fsyncSync(fd)
  } finally { closeSync(fd) }
}

function identity(stat: FileIdentity): FileIdentity {
  return { dev: stat.dev, ino: stat.ino }
}

function sameFile(first: FileIdentity | null | undefined, second: FileIdentity | null | undefined) {
  return Boolean(first && second && first.dev === second.dev && first.ino === second.ino)
}

function ensureDirectory(game: string, rel: string) {
  const item = registrationPath(game, rel)
  if (item.stat?.isDirectory()) return item
  if (item.stat) throw new Error(`등록 폴더를 만들 수 없습니다: ${rel}`)
  if (rel.includes('/')) ensureDirectory(game, dirname(rel))
  const current = registrationPath(game, rel)
  try { mkdirSync(current.path) } catch (error) {
    if (!isRecord(error) || error.code !== 'EEXIST' || !registrationPath(game, rel).stat?.isDirectory()) throw error
  }
  syncFile(dirname(current.path))
  return registrationPath(game, rel)
}

const locks = '.workbench/registration-locks'
const busy = '다른 앱에서 등록 작업을 진행 중입니다.'
const lockKey = (path: string) => sha256(path.normalize('NFC').toLowerCase())
const unknownStart = 'unknown'
// Darwin's open(2) can acquire the inode lock atomically, before the claim becomes visible.
const exclusiveClaim = constants.O_RDWR | constants.O_NONBLOCK | 0x20 // O_EXLOCK (Darwin)
const inodeClaim = 'workbench-inode-lock-v1\n'

function reapInodeClaim(path: string): boolean | undefined {
  let fd: number
  try {
    if (readFileSync(path, 'utf8') !== inodeClaim) return undefined
    fd = openSync(path, exclusiveClaim)
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') return true
    if (isRecord(error) && error.code === 'EAGAIN') return false
    throw error
  }
  try {
    unlinkSync(path)
    return true
  } finally { closeSync(fd) }
}

function ensureRegistrationGitignore(folder: string) {
  // Keep the ignore file itself out of Git status.
  try { writeFileSync(join(folder, '.gitignore'), '*\n', { flag: 'wx' }) }
  catch (error) {
    if (!isRecord(error) || error.code !== 'EEXIST') console.warn('등록 작업 폴더의 .gitignore를 만들지 못했습니다.', error)
  }
}

export function syncRegistrationGitignores(games: readonly GameEntry[]): void {
  for (const game of games) {
    if (!directoryExists(game.path)) continue
    for (const relative of [REGISTRATION_JOURNALS, locks]) {
      try {
        const folder = registrationPath(game.path, relative)
        if (!folder.stat?.isDirectory()) continue
        ensureRegistrationGitignore(folder.path)
        if (relative === REGISTRATION_JOURNALS) cleanRegistrationPreparations(game.path, folder.path)
      } catch (error) {
        if (!isRecord(error) || error.code !== 'ENOENT') console.warn('등록 작업 폴더를 확인하지 못했습니다.', error)
      }
    }
  }
}

function processStart(pid: number) {
  const result = spawnSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
    encoding: 'utf8', env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' }
  })
  const started = result.status === 0 ? result.stdout?.trim() : ''
  const token = started ? Buffer.from(started).toString('base64url') : ''
  return validStart(token) ? token : undefined
}

function ownerExists(pid: number) {
  try {
    process.kill(pid, 0)
  } catch (error) {
    if (isRecord(error) && error.code === 'ESRCH') return false
  }
  return true
}

const settingsClaim = 'settings'

function validStart(token: string) {
  if (token === unknownStart) return true
  const bytes = Buffer.from(token, 'base64url')
  return token === bytes.toString('base64url') &&
    /^[A-Z][a-z]{2} [A-Z][a-z]{2} [ 0-9][0-9] [0-9]{2}:[0-9]{2}:[0-9]{2} [0-9]{4}$/.test(bytes.toString())
}

/** Whether any app holds or left a claim. It ends with its process, and no file changes then. */
export function registrationClaimed(game: string) {
  const folder = registrationPath(game, locks)
  return !!folder.stat && readdirSync(folder.path).some(name => name !== '.gitignore')
}

export function registrationWorkInProgress(game: string, maker?: string, dir?: string, own?: string) {
  const folder = registrationPath(game, locks)
  if (!folder.stat) return false
  const makerKey = maker && lockKey(maker)
  const dirKey = dir && lockKey(dir)
  let busy = false
  for (const entry of readdirSync(folder.path, { withFileTypes: true })) {
    const { name } = entry
    if (name === own || !entry.isFile()) continue
    const [source, destination, pid, nonce, started, ...extra] = name.split('.')
    if (extra.length || !started || !validStart(started) ||
        !((source === settingsClaim && destination === settingsClaim) || (validHash(source) && validHash(destination))) ||
        !/^[1-9][0-9]*$/.test(pid) || Number(pid) > 0x7fffffff ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(nonce)) continue
    if (makerKey && source !== settingsClaim && source !== makerKey && (!dirKey || destination !== dirKey)) continue
    const path = join(folder.path, name)
    if (process.platform === 'darwin') {
      const reaped = reapInodeClaim(path)
      if (reaped !== undefined) {
        if (!reaped) busy = true
        continue
      }
    }
    const owner = Number(pid)
    if (ownerExists(owner)) {
      const current = started === unknownStart ? undefined : processStart(owner)
      if (!current || current === started) {
        busy = true
        continue
      }
    }
    try { unlinkSync(path) } catch (error) {
      if (!isRecord(error) || error.code !== 'ENOENT') throw error
    }
  }
  return busy
}

export function withRegistrationLock<T>(game: string, maker: string | undefined, dir: string | undefined, action: () => T): T {
  const started = processStart(process.pid) ?? unknownStart
  const folder = ensureDirectory(game, locks)
  ensureRegistrationGitignore(folder.path)
  const name = [maker ? lockKey(maker) : settingsClaim, dir ? lockKey(dir) : settingsClaim, process.pid, randomUUID(), started].join('.')
  const path = join(folder.path, name)
  // Publish the locked claim before looking for competing claims.
  const temporary = join(folder.path, '.claim-' + randomUUID())
  let fd: number | undefined
  try {
    if (process.platform === 'darwin') {
      fd = openSync(temporary, exclusiveClaim | constants.O_CREAT | constants.O_EXCL, 0o600)
      try {
        writeFileSync(fd, inodeClaim)
        renameSync(temporary, path)
      } catch (error) {
        unlinkSync(temporary)
        throw error
      }
    } else closeSync(openSync(path, 'wx'))
    try {
      if (registrationWorkInProgress(game, maker, dir, name)) throw new Error(busy)
      return action()
    } finally { unlinkSync(path) }
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** `aixelPalette: null` lets the game's aixel palette reference go and keeps its palette file. */
export function saveRegistrationSettings(game: string, patch: Partial<Omit<GameSettings, 'aixelPalette'>> & { aixelPalette?: GameSettings['aixelPalette'] | null }, acceptFirstPalette = false) {
  return withRegistrationLock(game, undefined, undefined, () => {
    const previous = readSettings(game)
    // A new palette path is a plain file unless the same patch says which aixel palette it copies.
    const palettePicked = patch.palette !== undefined && patch.palette !== previous.palette && patch.aixelPalette === undefined
    const next = normalizeSettings({ ...previous, ...patch, ...(palettePicked ? { aixelPalette: null } : {}) })
    if (acceptFirstPalette && previous.palette !== null && previous.palette !== next.palette) {
      throw new Error('게임 팔레트가 이미 정해져 있습니다.')
    }
    if (previous.characterDir !== next.characterDir && pendingRegistration(game)) {
      throw new Error('중단된 에셋 등록을 복원한 뒤 등록 폴더를 바꿀 수 있습니다.')
    }
    writeSettings(game, next)
    return previous.palette !== next.palette || previous.aixelPalette?.version !== next.aixelPalette?.version
  })
}

function checkHash(game: string, path: string, hash: string | null) {
  if (registrationHash(game, path) !== hash) throw new Error(`등록을 준비한 뒤 파일이 바뀌었습니다: ${path}`)
}

function returnEditorSave(game: string, from: string, to: string) {
  try {
    const former = registrationPath(game, from).path
    linkSync(registrationPath(game, to).path, former)
    syncFile(dirname(former))
  } catch { /* The captured save stays in its private folder. */ }
}

function checkParents(game: string, parents: Journal['parents']) {
  for (const [path, expected] of Object.entries(parents)) {
    const { stat } = registrationPath(game, path)
    if (!sameFile(stat, expected)) throw new Error(`등록 폴더가 바뀌었습니다: ${path}`)
  }
}

function writeJournal(game: string, path: string, journal: unknown) {
  const target = registrationPath(game, path).path
  const temporary = registrationPath(game, path + '.' + randomUUID()).path
  writeNew(temporary, registrationJsonBytes(journal))
  renameSync(temporary, target)
  syncFile(dirname(target))
}

const slot = (work: string, folder: 'staged' | 'originals', index: number) => `${work}/${folder}/${index}`
const publicationSlot = (work: string, index: number, file: JournalFile) =>
  file.publication ? `${work}/staged/publish-${index}` : slot(work, 'staged', index)

// Aixel keeps a separate copy of the bytes. After the record commits, recovery can identify each publication
// from the journal even if the private link has already been removed.
function releasePublications(game: string, work: string, journal: Journal) {
  if (!journal.files.some(file => file.publication)) return
  const dir = work + '/staged'
  checkParents(game, { [dir]: journal.parents[dir] })
  for (const [index, file] of journal.files.entries()) {
    if (!file.publication) continue
    const published = registrationPath(game, publicationSlot(work, index, file))
    if (!published.stat) continue
    if (!sameFile(published.stat, file.publication)) throw new Error(`게시 작업 파일이 교체되었습니다: ${published.path}`)
    unlinkSync(published.path)
  }
  syncFile(registrationPath(game, dir).path)
}
const directoryEntry = (work: string, path: string) => `${work}/staged/directory-${sha256(path)}`
const isIdentity = (value: unknown): value is FileIdentity =>
  isRecord(value) && Number.isSafeInteger(value.dev) && Number.isSafeInteger(value.ino)
const isHashOrNull = (value: unknown): value is string | null => value === null || validHash(value)

function createdDirectory(game: string, work: string, path: string) {
  let entry: unknown
  try {
    entry = registrationJson(game, directoryEntry(work, path))
  } catch {
    // An interrupted write can leave no readable proof that we created this folder.
    return undefined
  }
  if (entry === undefined) return undefined
  if (!isRecord(entry) || entry.path !== path || !isIdentity(entry)) throw new Error(`등록 일지의 폴더를 확인하세요: ${path}`)
  return entry
}

function capturePath(game: string, backup: string, capture: Capture | undefined) {
  if (capture === undefined) return undefined
  const prefix = 'capture-' + basename(backup) + '-'
  if (!isIdentity(capture) || !isRecord(capture) || typeof capture.folder !== 'string' ||
      !capture.folder.startsWith(prefix) || !/^[a-zA-Z0-9]{6}$/.test(capture.folder.slice(prefix.length))) {
    throw new Error(`등록 일지의 보관 경로를 확인하세요: ${backup}`)
  }
  const path = dirname(backup) + '/' + capture.folder
  const folder = registrationPath(game, path)
  if (!folder.stat?.isDirectory() || !sameFile(folder.stat, capture)) throw new Error(`보관 폴더가 바뀌었습니다: ${path}`)
  const entries = readdirSync(folder.path)
  if (!entries.length) return undefined
  if (entries.length !== 1 || !registrationId(entries[0])) throw new Error(`보관 폴더를 확인하세요: ${path}`)
  return path + '/' + entries[0]
}

function captureGameFile(game: string, journalPath: string, journal: Journal | ProbingJournal,
  setCapture: (capture: Capture) => void, target: string, backup: string, parents = journal.parents, existing?: Capture) {
  const saved = registrationPath(game, backup)
  if (saved.stat) throw new Error(`보관 위치가 이미 사용 중입니다: ${backup}`)
  let capture = existing
  if (!capture) {
    const folder = mkdtempSync(join(dirname(saved.path), 'capture-' + basename(backup) + '-'))
    capture = { folder: basename(folder), ...identity(lstatSync(folder)) }
    setCapture(capture)
    syncFile(dirname(folder))
    writeJournal(game, journalPath, journal)
  }
  const path = dirname(backup) + '/' + capture.folder
  checkParents(game, parents)
  if ('root' in journal) checkProbeRoot(game, journal.root)
  if (capturePath(game, backup, capture)) throw new Error(`보관 폴더가 비어 있지 않습니다: ${path}`)

  // Take the directory entry itself in a fresh private directory. Linking the game file and then
  // unlinking its name could delete an editor save that took the name in between.
  const captured = path + '/' + randomUUID()
  const current = registrationPath(game, target).path
  renameSync(current, registrationPath(game, captured).path)
  syncFile(dirname(registrationPath(game, captured).path))
  syncFile(dirname(current))
  return captured
}

function saveCapture(game: string, captured: string, backup: string, expected: FileIdentity | null | undefined, hash: string | null) {
  const moved = registrationPath(game, captured)
  if (!moved.stat?.isFile() || !sameFile(moved.stat, expected) || registrationHash(game, captured) !== hash) {
    throw new Error(`옮긴 파일이 등록 기록과 다릅니다: ${captured}`)
  }
  const saved = registrationPath(game, backup)
  if (!sameFile(saved.stat, moved.stat)) {
    try { linkSync(moved.path, saved.path) } catch (error) {
      if (!isRecord(error) || error.code !== 'EEXIST') throw error
      throw new Error(`보관 위치가 이미 사용 중입니다: ${backup}. 옮긴 파일: ${captured}`)
    }
  }
  syncFile(dirname(saved.path))
  if (!sameFile(registrationPath(game, backup).stat, moved.stat) ||
      !sameFile(registrationPath(game, captured).stat, moved.stat)) {
    throw new Error(`보관 파일과 옮긴 파일의 식별자가 다릅니다: ${backup}, ${captured}`)
  }
  unlinkSync(moved.path)
  syncFile(dirname(moved.path))
}

function movedFileMatches(game: string, captured: string, expected: FileIdentity | null | undefined, hash: string | null) {
  return sameFile(registrationPath(game, captured).stat, expected) && registrationHash(game, captured) === hash
}

const crossDevice = (path: string) =>
  new Error(`게임·제작 폴더와 보관소를 하드 링크를 지원하는 같은 디스크에 두세요. 다른 디스크의 경로: ${path}`)

function checkProbeRoot(game: string, expected: FileIdentity) {
  const path = realpathSync(game)
  const stat = lstatSync(path)
  if (!stat.isDirectory() || !sameFile(stat, expected)) throw new Error(`게임 폴더가 바뀌었습니다: ${path}`)
}

const probeTarget = (name: string, parent: string | null) => parent === null ? name : parent + '/' + name
const probePrivateName = (journal: ProbingJournal, index: number) => journal.name + (journal.source ? '' : '-' + index)
const probeSource = (work: string, journal: ProbingJournal, index: number) => work + '/staged/' + probePrivateName(journal, index)
const probeBackup = (work: string, index: number) => work + '/originals/probe-' + index

function removePreparation(game: string, work: string, folder?: FileIdentity, createdId?: FileIdentity) {
  const item = registrationPath(game, work)
  if (item.stat) {
    if (!item.stat.isDirectory() || !sameFile(item.stat, folder)) throw new Error(`등록 작업 폴더가 바뀌었습니다: ${work}`)
    rmSync(item.path, { recursive: true })
  }
  const id = registrationPath(game, dirname(work))
  if (!id.stat?.isDirectory()) return
  syncFile(id.path)
  if (sameFile(id.stat, createdId) && readdirSync(id.path).length === 0) {
    rmdirSync(id.path)
    syncFile(dirname(id.path))
  }
}

// Persist the marker before creating the work directory. Startup can find the work even
// if the journal was never published or the work directory was only partly removed.
const preparationMarker = (id: string, tx: string, newId: boolean) =>
  `${REGISTRATION_JOURNALS}/.preparing.${id}.${tx}.${newId ? 'new' : 'existing'}`

function removePreparationMarker(game: string, marker: string) {
  const item = registrationPath(game, marker)
  if (!item.stat) return
  rmdirSync(item.path)
  syncFile(dirname(item.path))
}

function cleanRegistrationPreparations(game: string, root: string) {
  const markers = () => readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name.startsWith('.preparing.'))
  if (!markers().length) return
  try {
    withRegistrationLock(game, undefined, undefined, () => {
      for (const { name } of markers()) {
        const [, , id, tx, kind, ...rest] = name.split('.')
        if (rest.length || !registrationId(id) || !registrationId(tx) || (kind !== 'new' && kind !== 'existing')) continue
        const work = registrationWorkPath(id, tx)
        const marker = preparationMarker(id, tx, kind === 'new')
        try {
          const raw = registrationJson(game, work + '/journal')
          if (raw === undefined) {
            const folder = registrationPath(game, work)
            const createdId = kind === 'new' ? registrationPath(game, dirname(work)).stat : undefined
            removePreparation(game, work, folder.stat, createdId)
          } else if (isRecord(raw) && raw.version === 1 && raw.state === 'restored' &&
              raw.registrationId === id && raw.transactionId === tx && raw.keepWork === false) {
            if (!isRecord(raw.parents) || !isIdentity(raw.parents[work])) continue
            removePreparation(game, work, raw.parents[work], isIdentity(raw.createdId) ? raw.createdId : undefined)
          } else if (!isRecord(raw) || raw.version !== 1 ||
              (raw.state !== 'prepared' && raw.state !== 'complete' && raw.state !== 'restored')) continue
          removePreparationMarker(game, marker)
        } catch (error) {
          console.warn(`중단된 등록 준비 폴더를 정리하지 못했습니다: ${work}`, error)
        }
      }
    })
  } catch (error) {
    if (!(error instanceof Error) || error.message !== busy) throw error
  }
}

function reclaimProbes(game: string, path: string, journal: ProbingJournal) {
  const work = dirname(path)
  checkProbeRoot(game, journal.root)
  checkParents(game, journal.parents)
  const captured = journal.probes.flatMap((probe, index) => {
    const target = probeTarget(journal.name, probe.parent)
    const backup = probeBackup(work, index)
    const saved = capturePath(game, backup, probe.move) ??
      (registrationPath(game, target).stat && captureGameFile(game, path, journal,
        capture => { probe.move = capture }, target, backup, journal.parents, probe.move))
    return saved ? [{ target, saved, expected: journal.source ?? probe.source! }] : []
  })
  const editorSaves: string[] = []
  let keepWork = false
  const returnedSources = new Set<FileVersion>()
  for (const { target, saved, expected } of captured) {
    const from = registrationPath(game, saved)
    if (from.stat?.isFile() && movedFileMatches(game, saved, expected, expected.hash)) continue
    returnEditorSave(game, target, saved)
    const to = registrationPath(game, target)
    if (sameFile(from.stat, to.stat)) {
      editorSaves.push(target)
      if (sameFile(from.stat, expected)) returnedSources.add(expected)
      continue
    }
    keepWork = true
    editorSaves.push(target, saved)
  }
  const sources = journal.source ? [journal.source] : journal.probes.map(probe => probe.source!)
  sources.forEach((expected, index) => {
    const source = probeSource(work, journal, index)
    if (!returnedSources.has(expected) && registrationPath(game, source).stat &&
        !movedFileMatches(game, source, expected, expected.hash)) {
      keepWork = true
      editorSaves.push(source)
    }
  })
  if (!keepWork) {
    const privatePaths = sources.flatMap((_source, index) => [
      probeSource(work, journal, index), work + '/originals/' + probePrivateName(journal, index)
    ])
    for (const privatePath of [...captured.map(({ saved }) => saved), ...privatePaths]) {
      const item = registrationPath(game, privatePath)
      if (!item.stat) continue
      unlinkSync(item.path)
      syncFile(dirname(item.path))
    }
  }
  return { editorSaves, keepWork }
}

function finishProbing(game: string, path: string, journal: ProbingJournal, keepWork: boolean) {
  writeJournal(game, path, { ...journal, state: 'restored', keepWork })
  const work = dirname(path)
  if (!keepWork) removePreparation(game, work, journal.parents[work], journal.createdId)
  removePreparationMarker(game, preparationMarker(journal.registrationId, journal.transactionId, Boolean(journal.createdId)))
}

function checkedProbeLink(game: string, source: string, target: string) {
  try {
    linkSync(registrationPath(game, source).path, registrationPath(game, target).path)
  } catch (error) {
    const code = isRecord(error) && error.code
    if (code === 'ENOTSUP' || code === 'EOPNOTSUPP') {
      throw Object.assign(new Error(`이 경로에서 하드 링크를 만들 수 없습니다. 하드 링크를 지원하는 디스크를 사용하세요. 경로: ${target}`), { code })
    }
    if (code === 'EXDEV') throw Object.assign(crossDevice(target), { code })
    throw error
  }
}

function recoverOriginalCapture(game: string, path: string, journal: Journal, file: JournalFile, backup: string) {
  const captured = capturePath(game, backup, file.originalMove)
  const archived = registrationPath(game, backup).stat
  if (file.externalOriginal === undefined) {
    if (!captured) return
    if (archived || sameFile(registrationPath(game, captured).stat, file.original)) {
      saveCapture(game, captured, backup, file.original, registrationHash(game, captured))
      return
    }
  }
  const saved = captured && registrationPath(game, captured).stat
  if (!captured || !saved || !saved.isFile() || archived ||
      (file.externalOriginal !== undefined &&
        (!isIdentity(file.externalOriginal) || !sameFile(saved, file.externalOriginal)))) {
    throw new Error(`등록 중 보관한 외부 저장본의 위치를 확인하세요: ${captured ?? backup}`)
  }
  // A crash can leave the editor's save in the capture folder before this marker was written.
  if (file.externalOriginal === undefined) {
    file.externalOriginal = identity(saved)
    writeJournal(game, path, journal)
  }
  return captured
}

function publishRecord(game: string, work: string, tx: RegistrationTransaction, nextHash: string) {
  const path = registrationRecordPath(tx.maker)
  const record = registrationPath(game, path)
  const temporary = registrationPath(game, `${tx.maker}/.registered-v2-${tx.record.transactionId}`).path
  checkHash(game, work + '/staged/record', nextHash)
  linkSync(registrationPath(game, work + '/staged/record').path, temporary)
  checkHash(game, path, tx.previousHash)
  checkHash(game, '.workbench/settings.json', tx.settingsHash)
  checkHash(game, tx.maker + '/asset.json', tx.makerLayoutHash)
  checkHash(game, tx.maker + '/status.json', tx.statusHash)
  if (tx.previousHash === null) {
    linkSync(temporary, record.path)
    unlinkSync(temporary)
  } else renameSync(temporary, record.path)
  syncFile(dirname(record.path))
}

export function applyDefaultRegistrationSettings(game: string, dir?: string) {
  if (dir !== undefined && dirname(dir) !== 'assets/characters') return
  const settings = readSettings(game)
  if (settings.characterDir === null) writeSettings(game, { ...settings, characterDir: 'assets/characters' })
}

export function executeRegistration(game: string, tx: RegistrationTransaction, checkpoint?: (point: RegistrationCheckpoint) => void) {
  const { record, maker } = tx
  const { dir, registrationId: id, transactionId: transaction } = record
  const work = registrationWorkPath(id, transaction)
  const journalPath = work + '/journal'
  const makerStat = registrationPath(game, maker).stat
  if (!makerStat?.isDirectory()) throw new Error(`제작 폴더를 찾을 수 없습니다: ${maker}`)
  if (pendingRegistration(game, maker, dir)) throw new Error('중단된 작업을 먼저 복원하세요.')
  const checkDestination = () => {
    if (tx.destination === 'existing') return
    if (record.revision > 1) {
      const siblings = registrationSiblings(game, record)
      if (siblings.length) throw new Error(`같은 등록 표식이 다른 경로에 있습니다: ${siblings.join(', ')}`)
    }
    const folder = registrationPath(game, dir)
    if (tx.destination === 'absent' ? folder.stat : !emptyRegistrationDirectory(folder)) {
      throw new Error(`같은 ID의 등록 에셋이 이미 있습니다: ${dir}`)
    }
  }
  const checkMotionSheets = () => {
    const { basisMotionSheets } = tx
    if (!basisMotionSheets) return
    const current = characterMotionSheets(game, dir)
    if (current.length !== basisMotionSheets.length || current.some((motion, index) => motion !== basisMotionSheets[index])) {
      throw new Error(`등록을 준비한 뒤 동작 PNG가 바뀌었습니다: ${current.join(', ')}`)
    }
  }
  checkDestination()
  checkMotionSheets()
  checkHash(game, registrationRecordPath(maker), tx.previousHash)
  checkHash(game, maker + '/status.json', tx.statusHash)
  checkHash(game, maker + '/asset.json', tx.makerLayoutHash)
  ensureRegistrationGitignore(ensureDirectory(game, REGISTRATION_JOURNALS).path)
  const idExisted = registrationPath(game, dirname(work)).stat
  const privateFolder = registrationPath(game, work)
  if (privateFolder.stat) throw new Error(`등록 작업 폴더가 이미 있습니다: ${work}`)
  const marker = preparationMarker(id, transaction, !idExisted)
  const markerPath = registrationPath(game, marker).path
  mkdirSync(markerPath)
  syncFile(dirname(markerPath))
  let createdId: FileIdentity | undefined
  let workIdentity: FileIdentity | undefined
  const parents: Journal['parents'] = Object.create(null)
  let journal: Journal
  try {
    const idFolder = ensureDirectory(game, dirname(work))
    if (!idExisted) createdId = identity(idFolder.stat!)
    mkdirSync(privateFolder.path)
    workIdentity = identity(lstatSync(privateFolder.path))
    syncFile(idFolder.path)
    ensureDirectory(game, work + '/staged')
    ensureDirectory(game, work + '/originals')
    const workFolder = registrationPath(game, work)
    const device = workFolder.stat!.dev
    const root = identity(lstatSync(realpathSync(game)))
    if (root.dev !== device) throw crossDevice(work)
    const folders = [...tx.writes.map(file => dirname(writeTarget(dir, file))), maker]
    for (const path of [work, work + '/staged', work + '/originals', ...folders]) {
      // Record existing ancestors too, including those above newly created destination directories.
      for (let parent = path; parent !== '.'; parent = dirname(parent)) {
        if (Object.hasOwn(parents, parent)) continue
        const item = registrationPath(game, parent)
        if (!item.stat) continue
        if (!item.stat.isDirectory()) throw new Error(`등록 경로의 부모가 폴더가 아닙니다: ${parent}`)
        if (item.stat.dev !== device) throw crossDevice(parent)
        parents[parent] = identity(item.stat)
      }
    }
    if (!sameFile(makerStat, parents[maker])) throw new Error(`제작 폴더가 바뀌었습니다: ${maker}`)
    checkParents(game, parents)
    for (const file of tx.writes) {
      const target = writeTarget(dir, file)
      const stat = registrationPath(game, target).stat
      if (stat && stat.dev !== device) throw crossDevice(target)
    }
    const probeParents = new Set(folders.map(folder => {
      let parent = folder
      while (parent !== '.' && !Object.hasOwn(parents, parent)) parent = dirname(parent)
      return parent === '.' ? null : parent
    }))
    const name = '.registration-probe-' + randomUUID()
    const bytes = Buffer.alloc(0)
    const sourceHash = sha256(bytes)
    const probing: ProbingJournal = {
      version: 1, state: 'probing', migration: tx.migration, maker, dir, ...(isAixelRegistration(record, maker) ? { kind: record.kind } : {}), previousRevision: record.revision - 1, previousHash: tx.previousHash,
      registrationId: id, transactionId: transaction, root, createdId, name, parents, probes: []
    }
    for (const parent of probeParents) {
      const sourcePath = registrationPath(game, probeSource(work, probing, probing.probes.length)).path
      writeNew(sourcePath, bytes)
      probing.probes.push({ parent, source: { ...identity(lstatSync(sourcePath)), hash: sourceHash } })
    }
    syncFile(registrationPath(game, work + '/staged').path)
    writeJournal(game, journalPath, probing)
    try {
      for (const [index, { parent }] of probing.probes.entries()) {
        const source = probeSource(work, probing, index)
        checkedProbeLink(game, source, work + '/originals/' + probePrivateName(probing, index))
        checkProbeRoot(game, root)
        checkParents(game, parents)
        const target = probeTarget(name, parent)
        checkedProbeLink(game, source, target)
        syncFile(dirname(registrationPath(game, target).path))
        checkpoint?.('after-probe-link')
      }
    } catch (error) {
      if (!isRecord(error) || !['ENOTSUP', 'EOPNOTSUPP', 'EXDEV'].some(code => code === error.code)) throw error
      const { editorSaves, keepWork } = reclaimProbes(game, journalPath, probing)
      finishProbing(game, journalPath, probing, keepWork)
      if (editorSaves.length) throw new Error(`${String(error)}. 외부 저장본의 경로: ${editorSaves.join(', ')}`)
      throw error
    }
    const { editorSaves, keepWork } = reclaimProbes(game, journalPath, probing)
    if (editorSaves.length) {
      finishProbing(game, journalPath, probing, keepWork)
      throw new Error(`등록 검사 중 발견한 외부 저장본의 경로: ${editorSaves.join(', ')}`)
    }
    checkParents(game, parents)
    const recordBytes = registrationJsonBytes(record)
    journal = {
      version: 1, state: 'prepared', migration: tx.migration, maker, dir, ...(isAixelRegistration(record, maker) ? { kind: record.kind } : {}), previousRevision: record.revision - 1,
      previousHash: tx.previousHash, nextHash: sha256(recordBytes), parents,
      files: tx.writes.map((file, index) => {
        const target = writeTarget(dir, file)
        checkHash(game, target, file.before)
        const stat = registrationPath(game, target).stat
        if ((stat?.dev ?? device) !== device) throw crossDevice(target)
        let after: string | null = null
        let publication: FileIdentity | undefined
        if (file.bytes !== null) {
          const staged = slot(work, 'staged', index)
          writeNew(registrationPath(game, staged).path, file.bytes)
          after = sha256(file.bytes)
          checkHash(game, staged, after)
          if (isAixelRegistration(record, maker) && !(tx.migration && after === file.before)) {
            const publish = registrationPath(game, `${work}/staged/publish-${index}`).path
            writeNew(publish, file.bytes)
            publication = identity(lstatSync(publish))
          }
        }
        const output = { path: file.path, gamePath: file.gamePath, before: file.before, after, original: stat ? identity(stat) : null, publication }
        if (file.gamePath && !aixelExternalFile(record, maker, output)) throw new Error(`가져오기 파일 경로를 확인하세요. ${target}`)
        return output
      })
    }
    const stagedRecord = registrationPath(game, work + '/staged/record').path
    writeNew(stagedRecord, recordBytes)
    syncFile(dirname(stagedRecord))
    checkpoint?.('before-prepared')
    writeJournal(game, journalPath, journal)
    checkpoint?.('after-prepared')
    removePreparationMarker(game, marker)
    for (const probe of probing.probes) {
      if (probe.move) rmdirSync(registrationPath(game, work + '/originals/' + probe.move.folder).path)
    }
    syncFile(registrationPath(game, work + '/originals').path)
  } catch (error) {
    if (!registrationPath(game, journalPath).stat && registrationPath(game, marker).stat) {
      removePreparation(game, work, workIdentity, createdId)
      removePreparationMarker(game, marker)
    }
    throw error
  }
  const verify = () => {
    checkParents(game, parents)
    checkMotionSheets()
    checkHash(game, registrationRecordPath(maker), tx.previousHash)
    for (const file of tx.checks) checkHash(game, file.path, file.hash)
  }
  verify()
  checkpoint?.('before-originals')
  for (const [index, file] of journal.files.entries()) {
    if (file.before === null || staysInPlace(journal, file)) continue
    checkParents(game, parents)
    const target = writeTarget(dir, file)
    checkHash(game, target, file.before)
    const current = registrationPath(game, target)
    if (!sameFile(current.stat, file.original)) throw new Error(`등록 원본이 교체되었습니다: ${target}`)
    const backup = slot(work, 'originals', index)
    const captured = captureGameFile(game, journalPath, journal, capture => { file.originalMove = capture }, target, backup)
    if (!movedFileMatches(game, captured, file.original, file.before)) {
      const saved = registrationPath(game, captured)
      if (!saved.stat?.isFile()) throw new Error(`등록 중 보관한 파일을 확인하세요: ${captured}`)
      file.externalOriginal = identity(saved.stat)
      writeJournal(game, journalPath, journal)
      returnEditorSave(game, target, captured)
      throw new Error(`등록 중 다른 저장본을 발견했습니다: ${target}, ${captured}`)
    }
    saveCapture(game, captured, backup, file.original, file.before)
  }
  checkpoint?.('after-originals')
  checkpoint?.('before-publish')
  checkParents(game, parents)
  checkDestination()
  const publishParents = { ...parents }
  const createTargetFolder = (path: string) => {
    if (Object.hasOwn(publishParents, path)) return
    if (path === '.') return
    createTargetFolder(dirname(path))
    checkParents(game, publishParents)
    const location = registrationPath(game, path)
    if (location.stat) throw new Error(`등록 경로가 이미 사용 중입니다: ${path}`)
    const entry = registrationPath(game, directoryEntry(work, path)).path
    mkdirSync(location.path)
    const { stat } = registrationPath(game, path)
    if (!stat?.isDirectory()) throw new Error(`만든 등록 폴더를 확인하세요: ${path}`)
    writeNew(entry, registrationJsonBytes({ path, ...identity(stat) }))
    syncFile(dirname(entry))
    syncFile(dirname(location.path))
    checkpoint?.('after-directory')
    publishParents[path] = identity(stat)
  }
  if (tx.destination !== 'existing') createTargetFolder(dir)
  for (const [index, file] of journal.files.entries()) {
    const target = writeTarget(dir, file)
    if (staysInPlace(journal, file)) continue
    if (file.after === null) {
      if (index === 0) verify()
      continue // The original already moved to the journal's backup.
    }
    const parent = dirname(target)
    checkParents(game, publishParents)
    createTargetFolder(parent)
    checkParents(game, publishParents)
    const staged = publicationSlot(work, index, file)
    checkHash(game, staged, file.after)
    if (index === 0) verify()
    const published = registrationPath(game, target).path
    linkSync(registrationPath(game, staged).path, published)
    syncFile(dirname(published))
  }
  checkpoint?.('after-publish')
  checkpoint?.('before-commit')
  verify()
  checkParents(game, publishParents)
  for (const [index, file] of journal.files.entries()) {
    const staged = registrationPath(game, publicationSlot(work, index, file))
    const target = writeTarget(dir, file)
    checkHash(game, target, file.after)
    if (staysInPlace(journal, file)) {
      if (!sameFile(file.original, registrationPath(game, target).stat)) throw new Error(`채택할 파일이 교체되었습니다: ${target}`)
      continue
    }
    if (file.after !== null && !sameFile(staged.stat, registrationPath(game, target).stat)) {
      throw new Error(`게시한 파일이 교체되었습니다: ${target}`)
    }
    if (file.before !== null) checkHash(game, slot(work, 'originals', index), file.before)
  }
  publishRecord(game, work, tx, journal.nextHash)
  checkpoint?.('after-commit')
  if (!tx.migration) applyDefaultRegistrationSettings(game, dir)
  releasePublications(game, work, journal)
  writeJournal(game, journalPath, { ...journal, state: 'complete' })
  return { picturesChanged: journal.files.some(file =>
    !file.gamePath && /\.png$/i.test(file.path) && file.before !== file.after) }
}

function fileVersion(game: string, path: string): FileVersion | undefined {
  const { stat } = registrationPath(game, path)
  if (!stat?.isFile()) return undefined
  const hash = registrationHash(game, path)
  if (!hash || !sameFile(stat, registrationPath(game, path).stat)) return undefined
  return { ...identity(stat), hash }
}

function matchesVersion(game: string, path: string, version: FileVersion) {
  return movedFileMatches(game, path, version, version.hash)
}

const recoveryToken = (journal: string, target: string, current: FileVersion, original?: FileVersion, currentAt?: string) =>
  sha256(JSON.stringify(currentAt ? [journal, target, current, original, currentAt] : [journal, target, current, original]))

function applyRecoveryDecision(game: string, path: string, journal: Journal, decision: RecoveryDecision,
  target: string, backup: string, archive: string, parents: Journal['parents']) {
  checkParents(game, parents)
  const original = decision.original
  if (original && !sameFile(registrationPath(game, backup).stat, original)) {
    throw new Error(`복원 중 원본의 위치가 바뀌었습니다: ${backup}`)
  }
  const current = registrationPath(game, target)
  const kept = registrationPath(game, archive)
  if (kept.stat && !sameFile(kept.stat, decision.current)) {
    throw new Error(`외부 저장본의 보관 위치를 확인하세요: ${archive}`)
  }
  const originalMatches = () => !original || matchesVersion(game, backup, original)
  if (decision.use === 'archive' && decision.currentAt) {
    if (current.stat) return false
    if (!kept.stat) {
      if (!matchesVersion(game, decision.currentAt, decision.current)) return false
      linkSync(registrationPath(game, decision.currentAt).path, kept.path)
      syncFile(dirname(kept.path))
    }
    return true
  }
  if (decision.currentAt) {
    const selected = decision.use === 'current' ? decision.current : original!
    if (kept.stat && sameFile(current.stat, selected)) return true
    if (current.stat || !originalMatches() || !matchesVersion(game, decision.currentAt, decision.current)) return false
    if (!kept.stat) {
      linkSync(registrationPath(game, decision.currentAt).path, kept.path)
      syncFile(dirname(kept.path))
    }
    const selectedPath = decision.use === 'current' ? archive : backup
    checkParents(game, parents)
    if (!matchesVersion(game, selectedPath, selected)) return false
    linkSync(registrationPath(game, selectedPath).path, current.path)
    syncFile(dirname(current.path))
    return true
  }
  if (decision.use === 'current') {
    if (kept.stat) return sameFile(current.stat, decision.current)
    if (!matchesVersion(game, target, decision.current) || !originalMatches()) return false
    linkSync(current.path, kept.path)
    syncFile(dirname(kept.path))
    return sameFile(registrationPath(game, archive).stat, decision.current) &&
      sameFile(registrationPath(game, target).stat, decision.current)
  }
  // Both links prove that the choice took effect, including when an open editor wrote to an inode afterward.
  if (kept.stat && sameFile(current.stat, original)) return true
  const captured = capturePath(game, archive, decision.move)
  if (captured) {
    if (!matchesVersion(game, captured, decision.current)) {
      if (!current.stat) returnEditorSave(game, target, captured)
      return false
    }
    if (current.stat) return false
    saveCapture(game, captured, archive, decision.current, decision.current.hash)
  } else if (!kept.stat) {
    if (!matchesVersion(game, target, decision.current)) return false
    const moved = captureGameFile(game, path, journal, capture => { decision.move = capture }, target, archive, parents)
    if (!matchesVersion(game, moved, decision.current)) {
      returnEditorSave(game, target, moved)
      return false
    }
    saveCapture(game, moved, archive, decision.current, decision.current.hash)
  } else if (current.stat) return false
  if (decision.use === 'archive') return true
  checkParents(game, parents)
  if (!originalMatches()) {
    returnEditorSave(game, target, archive)
    return false
  }
  linkSync(registrationPath(game, backup).path, current.path)
  syncFile(dirname(current.path))
  return true
}

function applyRecordAdoption(game: string, path: string, journal: Journal, adoption: RecordAdoption) {
  const staged = `${dirname(path)}/staged/adoption-${adoption.id}`
  const temporary = `${journal.maker}/.registered-v2-recovery-${adoption.id}`
  const record = registrationRecordPath(journal.maker)
  checkParents(game, journal.parents)
  checkHash(game, staged, adoption.after)
  if (registrationHash(game, record) === adoption.after) return
  checkHash(game, record, adoption.before)
  const copy = registrationPath(game, temporary)
  const source = registrationPath(game, staged)
  if (!copy.stat) linkSync(source.path, copy.path)
  if (!sameFile(registrationPath(game, temporary).stat, source.stat)) {
    throw new Error(`등록 기록의 임시 경로가 이미 사용 중입니다: ${temporary}`)
  }
  checkParents(game, journal.parents)
  checkHash(game, record, adoption.before)
  renameSync(copy.path, registrationPath(game, record).path)
  syncFile(dirname(copy.path))
}

export function recoverRegistration(game: string, maker: string, asset: string, path: string, choice?: MaterialRecoveryChoice) {
  requireSeparateRegistrationRoot(game)
  const parts = path.split('/')
  if (parts.length !== 5 || !path.startsWith(REGISTRATION_JOURNALS + '/') || parts[4] !== 'journal' ||
      !registrationId(parts[2]) || !registrationId(parts[3])) throw new Error(`올바르지 않은 등록 일지 경로입니다: ${path}`)
  const raw = registrationJson(game, path)
  if (!isRecord(raw) || raw.version !== 1 || (raw.state !== 'prepared' && raw.state !== 'probing') || raw.maker !== maker ||
      !safeRegistrationPath(raw.dir) || !Number.isSafeInteger(raw.previousRevision) || !isHashOrNull(raw.previousHash) ||
      (raw.state === 'prepared' && (!validHash(raw.nextHash) || !Array.isArray(raw.files))) || !isRecord(raw.parents) ||
      !Object.entries(raw.parents).every(([parent, stat]) => safeRegistrationPath(parent) && isIdentity(stat))) {
    throw new Error(`등록 일지를 확인하세요: ${path}`)
  }
  const journal = raw as unknown as Journal
  requireSeparateRegistrationRoot(game, dirname(resolve(game, journal.dir)))
  return withRegistrationLock(game, maker, journal.dir, () => {
    const current = registrationJson(game, path)
    if (JSON.stringify(current) !== JSON.stringify(raw)) throw new Error(`복원할 등록 일지가 바뀌었습니다: ${path}`)
    ensureRegistrationGitignore(registrationPath(game, REGISTRATION_JOURNALS).path)
    if (raw.state === 'probing') return recoverProbing(game, maker, asset, path, raw)
    return recoverLocked(game, maker, asset, path, journal, choice)
  })
}

function recoverProbing(game: string, maker: string, asset: string, path: string, raw: Record<string, unknown>) {
  const work = dirname(path)
  const [, , id, tx] = path.split('/')
  if (raw.registrationId !== id || raw.transactionId !== tx || !isIdentity(raw.root) ||
      (raw.createdId !== undefined && !isIdentity(raw.createdId)) || typeof raw.name !== 'string' ||
      !raw.name.startsWith('.registration-probe-') || !registrationId(raw.name.slice('.registration-probe-'.length)) ||
      !Array.isArray(raw.probes) || raw.probes.length === 0) {
    throw new Error(`검사 일지를 확인하세요: ${path}`)
  }
  const journal = raw as ProbingJournal
  const emptyHash = sha256(Buffer.alloc(0))
  const isProbeSource = (source: unknown): source is FileVersion =>
    isRecord(source) && source.hash === emptyHash && isIdentity(source)
  if (raw.source !== undefined && !isProbeSource(raw.source)) throw new Error(`검사 원본을 확인하세요: ${path}`)
  if (pendingRegistration(game, maker, journal.dir) !== path) throw new Error(`복원할 등록 일지가 바뀌었습니다: ${path}`)
  if (![maker, work, work + '/staged', work + '/originals'].every(parent => Object.hasOwn(journal.parents, parent)) ||
      journal.probes.some(probe => !isRecord(probe) || (!journal.source && !isProbeSource(probe.source)) || (probe.parent !== null &&
        (!safeRegistrationPath(probe.parent) || !Object.hasOwn(journal.parents, probe.parent) ||
          !(probe.parent === maker || journal.dir === probe.parent || journal.dir.startsWith(probe.parent + '/') ||
            probe.parent.startsWith(journal.dir + '/') ||
            (isAixelMaker(maker) && (probe.parent === maker + '/pictures' || aixelSkillFolder.test(probe.parent) ||
              motionReferenceFolder(probe.parent))))))) ||
      new Set(journal.probes.map(probe => probe.parent)).size !== journal.probes.length) {
    throw new Error(`검사 일지의 폴더를 확인하세요: ${path}`)
  }
  const record = registrationRecordPath(maker)
  checkHash(game, record, journal.previousHash)
  if (journal.previousHash !== null) {
    const previous = parseV2(registrationJson(game, record), maker, asset)
    if (previous.revision !== journal.previousRevision || previous.registrationId !== id) {
      throw new Error(`검사 일지와 등록 세대가 다릅니다: ${path}`)
    }
  } else if (journal.previousRevision !== 0) throw new Error(`검사 일지의 등록 세대를 확인하세요: ${path}`)
  const { editorSaves, keepWork } = reclaimProbes(game, path, journal)
  finishProbing(game, path, journal, keepWork)
  if (editorSaves.length) console.warn(`등록 검사 복원에서 발견한 외부 저장본의 경로: ${editorSaves.join(', ')}`)
  return { state: 'restored' as const, editorSaves, keptEditedFile: false }
}

function recoverLocked(game: string, maker: string, asset: string, path: string, journal: Journal, choice?: MaterialRecoveryChoice) {
  if (pendingRegistration(game, maker, journal.dir) !== path) throw new Error(`복원할 등록 일지가 바뀌었습니다: ${path}`)
  const parts = path.split('/')
  const work = dirname(path)
  const { dir } = journal
  const recordPath = registrationRecordPath(maker)
  checkHash(game, work + '/staged/record', journal.nextHash)
  const next = parseV2(registrationJson(game, work + '/staged/record'), maker, asset)
  if (next.dir !== dir || !(next.kind === 'effect' || next.kind === 'character' || hasStaticRegistration(next.kind)) ||
      (journal.kind !== undefined && journal.kind !== next.kind) || next.registrationId !== parts[2] ||
      next.transactionId !== parts[3] || next.revision !== journal.previousRevision + 1) throw new Error(`등록 세대를 확인하세요: ${path}`)
  const currentHash = registrationHash(game, recordPath)
  const adoption = journal.adoption
  const adoptionGeneration = adoption?.generation ?? adoption?.before
  if (adoption && (!isRecord(adoption) || !registrationId(adoption.id) || !validHash(adoption.before) || !validHash(adoption.after) ||
      (adoptionGeneration !== journal.nextHash && adoptionGeneration !== journal.previousHash))) {
    throw new Error(`복구한 등록 기록을 확인하세요: ${path}`)
  }
  const generationHash = adoption && (currentHash === adoption.before || currentHash === adoption.after)
    ? adoptionGeneration : currentHash
  const committed = generationHash === journal.nextHash
  if (!committed && generationHash !== journal.previousHash) throw new Error(`등록 기록과 일지의 세대가 다릅니다: ${path}`)
  const removesPicture = journal.files.some(file => isRecord(file) && file.after === null)
  const previousFiles = !committed && removesPicture && journal.previousRevision > 0 ? parseV2(registrationJson(game, recordPath), maker, asset).files : undefined
  // Reinstallation and v1 migration publish a new marker. An update to a live v2 folder must keep its marker.
  const publishesMarker = journal.files.some(file => isRecord(file) && file.path === REGISTRATION_MARKER && file.before === null)
  const marker = dir + '/' + REGISTRATION_MARKER
  if (committed || journal.previousRevision > 0) {
    const liveMarker = registrationJson(game, marker)
    // An update stopped after its originals moved away: the old marker is only in this journal's backup.
    const archivedMarker = () => {
      const index = journal.files.findIndex(file => isRecord(file) && file.path === REGISTRATION_MARKER)
      const file = journal.files[index]
      if (index < 0 || !isRecord(file) || !validHash(file.before) || !isIdentity(file.original)) return false
      const backup = slot(work, 'originals', index)
      const saved = registrationPath(game, backup).stat ? backup : capturePath(game, backup, file.originalMove)
      return saved !== undefined && movedFileMatches(game, saved, file.original, file.before) &&
        matchingMarker(registrationJson(game, saved), next)
    }
    if ((liveMarker !== undefined || committed || !publishesMarker) && !matchingMarker(liveMarker, next) &&
        !(liveMarker === undefined && !committed && archivedMarker())) {
      throw new Error(`복구할 등록의 표식을 확인하세요: ${marker}`)
    }
  }
  if (![maker, work, work + '/staged', work + '/originals'].every(parent => Object.hasOwn(journal.parents, parent))) {
    throw new Error(`등록 일지의 폴더를 확인하세요: ${path}`)
  }
  const state = committed ? 'complete' as const : 'restored' as const
  const finish = () => writeJournal(game, path, { ...journal, state })
  const keptEditedFile = () => journal.files.some(file => file.decision?.use === 'current' && !file.decision.original)
  const firstRegistration = !committed && journal.previousRevision === 0 && journal.previousHash === null
  const wasDetached = (path: string) => {
    const folder = registrationPath(game, path)
    return !sameFile(folder.stat, journal.parents[path]) && emptyRegistrationDirectory(folder)
  }
  const detached = firstRegistration && Object.hasOwn(journal.parents, dir) && wasDetached(dir)
  const detachedChildren = firstRegistration && !detached
    ? Object.keys(journal.parents).filter(parent => parent.startsWith(dir + '/') && wasDetached(parent))
    : []
  const inDetachedChild = (path: string) => detachedChildren.some(folder => path === folder || path.startsWith(folder + '/'))
  const required = [maker, work + '/staged', work + '/originals']
  const parents = Object.fromEntries(Object.entries(journal.parents).filter(([parent]) => detached
    ? required.some(folder => folder === parent || folder.startsWith(parent + '/'))
    : !inDetachedChild(parent)))
  checkParents(game, parents)
  const seen = new Set<string>()
  const selectedFiles = new Map<string, string>()
  let appliedChoice = false
  const locations = journal.files.map((file, index) => {
    if (!isRecord(file) || !safeRegistrationPath(file.path) || !isHashOrNull(file.before) || !isHashOrNull(file.after) ||
        (file.gamePath !== undefined && file.gamePath !== true) ||
        (file.publication !== undefined && (!isIdentity(file.publication) || file.after === null || !isAixelRegistration(next, maker))) ||
        (file.before === null ? file.original !== null : !isIdentity(file.original))) throw new Error(`등록 일지의 파일 위치를 확인하세요: ${path}`)
    const spelling = writeTarget(dir, file).normalize('NFC').toLowerCase()
    const removed = file.after === null
    const owner = previousFiles && Object.hasOwn(previousFiles, file.path) ? previousFiles[file.path] : undefined
    const validOutput = file.gamePath === true ? aixelExternalFile(next, maker, file)
      : removed
      ? aixelRemovedSheet(next, maker, file) || (next.kind === 'map' && journal.previousRevision > 0 && journal.previousHash !== null && file.before !== null &&
        isMapPictureFile(file.path) && !Object.hasOwn(next.files, file.path) &&
        (committed || (owner?.writer === 'make' && owner.role === 'output' && owner.state === 'active' &&
          (owner.sha256 === file.before || currentHash === adoption?.after))))
      : ['asset.json', REGISTRATION_MARKER].includes(file.path) || aixelEffectFile(next, maker, file) ||
        (Object.hasOwn(next.files, file.path) && next.files[file.path].sha256 === file.after)
    if (seen.has(spelling) || !validOutput) {
      throw new Error(`등록 일지의 파일 위치를 확인하세요: ${file.path}`)
    }
    seen.add(spelling)
    const target = writeTarget(dir, file)
    if (staysInPlace(journal, file)) {
      if (registrationHash(game, target) !== file.before || !sameFile(registrationPath(game, target).stat, file.original)) {
        throw new RegistrationConflict({ current: target, target, token: sha256(target) })
      }
      return undefined
    }
    const backup = slot(work, 'originals', index)
    const staged = publicationSlot(work, index, file)
    const retained = `${work}/originals/rollback-${index}`
    const selectedArchive = (token: string) => `${work}/originals/selected-${index}-${token}`
    const stagedFile = registrationPath(game, staged).stat
    if (file.publication && (stagedFile ? !sameFile(stagedFile, file.publication) : !committed)) {
      throw new Error(`게시 작업 파일을 확인하세요: ${staged}`)
    }
    if (removed && (stagedFile || file.rollbackMove || file.externalRollback)) {
      throw new Error(`삭제한 방 그림의 복원 위치를 확인하세요: ${target}`)
    }
    const originalSave = committed ? undefined : recoverOriginalCapture(game, path, journal, file, backup)
    const savedRollback = committed ? undefined : capturePath(game, retained, file.rollbackMove)
    let editorSave: string | undefined
    if (file.externalRollback !== undefined) {
      if (!savedRollback || !isIdentity(file.externalRollback) ||
          !sameFile(registrationPath(game, savedRollback).stat, file.externalRollback)) {
        throw new Error(`복원 중 보관한 외부 저장본의 위치를 확인하세요: ${savedRollback ?? retained}`)
      }
      editorSave = savedRollback
    } else if (savedRollback) {
      const captured = registrationPath(game, savedRollback)
      if (!captured.stat?.isFile()) throw new Error(`복원 보관 파일을 확인하세요: ${savedRollback}`)
      if (movedFileMatches(game, savedRollback, stagedFile, file.after)) {
        saveCapture(game, savedRollback, retained, stagedFile, file.after)
      } else {
        file.externalRollback = identity(captured.stat)
        writeJournal(game, path, journal)
        editorSave = savedRollback
      }
    }
    const rollbackStored = committed ? undefined : registrationPath(game, retained).stat
    if (rollbackStored) {
      if (!sameFile(rollbackStored, stagedFile)) throw new Error(`복원 보관 위치를 확인하세요: ${target}, ${retained}`)
      if (registrationHash(game, retained) !== file.after &&
          (!editorSave || sameFile(registrationPath(game, editorSave).stat, rollbackStored))) editorSave = retained
    }
    const current = registrationPath(game, target)
    const previous = registrationPath(game, backup)
    let movedCreatedFolder = false
    for (let parent = dirname(target); parent !== '.'; parent = dirname(parent)) {
      if (Object.hasOwn(journal.parents, parent)) continue
      const created = createdDirectory(game, work, parent)
      if (!created) continue
      if (sameFile(registrationPath(game, parent).stat, created)) {
        parents[parent] = identity(created)
      } else {
        movedCreatedFolder = true
      }
    }
    if ((!file.gamePath && detached) || inDetachedChild(target) || movedCreatedFolder) {
      const stagedNow = registrationPath(game, staged).stat
      // A published inode can survive an entire destination rename. Count private links only.
      const archived = file.decision?.use === 'archive' && validHash(file.decision.token)
        ? selectedArchive(file.decision.token) : undefined
      const privateLinks = [...new Set([retained, savedRollback, editorSave, archived])].filter(location =>
        location && sameFile(registrationPath(game, location).stat, stagedNow)).length
      if (file.before !== null || !stagedNow?.isFile() || stagedNow.nlink !== 1 + privateLinks || current.stat) {
        throw new Error(`등록 폴더가 바뀌었습니다: ${dir}. 게시 파일을 확인하세요: ${target}, ${staged}`)
      }
    }
    const ours = sameFile(current.stat, file.publication ?? stagedFile)
    const original = sameFile(current.stat, file.original)
    if (previous.stat && !sameFile(previous.stat, file.original)) {
      throw new Error(`원본 보관 파일의 위치를 확인하세요: ${backup}`)
    }
    let decision = file.decision
    const cancelRegistration = !committed && file.before === null && file.path !== REGISTRATION_MARKER
    if (decision && (!isIdentity(decision.current) || !validHash(decision.current.hash) ||
        (decision.original ? !isIdentity(decision.original) || !validHash(decision.original.hash) || decision.use === 'archive'
          : !(cancelRegistration && decision.use === 'archive') && !(committed && file.before === null && decision.use === 'current')) ||
        (decision.currentAt !== undefined && decision.currentAt !== retained && decision.currentAt !== savedRollback) ||
        !['current', 'original', 'archive'].includes(decision.use) ||
        decision.token !== recoveryToken(path, target, decision.current, decision.original, decision.currentAt))) {
      throw new Error(`복구 선택 기록을 확인하세요: ${path}`)
    }
    const resolve = (decision: RecoveryDecision) => {
      const archive = selectedArchive(decision.token)
      if (!applyRecoveryDecision(game, path, journal, decision, target, backup, archive, parents)) return undefined
      if (choice?.token === decision.token && choice.use === decision.use) appliedChoice = true
      if (decision.use !== 'archive') {
        const selected = decision.use === 'current' ? decision.current : decision.original!
        selectedFiles.set(file.path, selected.hash)
      }
      return { target, backup, staged, retained, previous, original, ours, file, editorSave, originalSave, archive }
    }
    if (decision) {
      const resolved = resolve(decision)
      if (resolved) return resolved
    }
    const published = removed ? !current.stat : ours
    const unexpected = committed ? !published : current.stat && !ours && !original
    const changedOutput = ours && registrationHash(game, target) !== file.after
    const changedBackup = previous.stat && registrationHash(game, backup) !== file.before
    const currentAt = current.stat ? target : editorSave
    const singleFile = committed && !previous.stat && file.before === null && file.path !== REGISTRATION_MARKER
    if (currentAt && (previous.stat || singleFile || cancelRegistration) && (decision || unexpected || changedOutput || changedBackup || editorSave)) {
      const externalVersion = fileVersion(game, currentAt)
      const originalVersion = previous.stat ? fileVersion(game, backup) : undefined
      if (externalVersion && (!previous.stat || originalVersion) && !sameFile(externalVersion, originalVersion)) {
        const archived = currentAt === target ? undefined : currentAt
        const token = recoveryToken(path, target, externalVersion, originalVersion, archived)
        const conflict = new RegistrationConflict({
          token, target, current: currentAt, original: originalVersion ? backup : undefined,
          cancelRegistration: cancelRegistration ? true : undefined
        })
        if (choice?.token !== token || (cancelRegistration ? choice.use !== 'archive'
          : choice.use !== 'current' && !(choice.use === 'original' && originalVersion))) throw conflict
        decision = { token, use: choice.use, current: externalVersion, original: originalVersion, currentAt: archived }
        file.decision = decision
        writeJournal(game, path, journal)
        const resolved = resolve(decision)
        if (resolved) return resolved
        throw conflict
      }
    }
    if (decision) throw new Error(`선택한 파일의 위치를 확인하세요: ${target}, ${backup}`)
    if (ours && (rollbackStored || editorSave)) {
      throw new Error(`복원 중 게시 파일이 다시 나타났습니다: ${target}, ${editorSave ?? retained}`)
    }
    const unexpectedCurrent = originalSave ? current.stat && !sameFile(current.stat, file.externalOriginal)
      : (current.stat && !ours && !original) || (file.original && !previous.stat && !original)
    if (committed ? !published || (file.original && !previous.stat) : unexpectedCurrent) {
      const external = originalSave ?? editorSave
      throw new Error(`현재 파일과 보관 위치를 확인하세요: ${target}, ${backup}${external ? ', ' + external : ''}`)
    }
    if (changedOutput) {
      throw new Error(`게시한 파일이 바뀌었습니다: ${target}, ${backup}`)
    }
    // An editor that opened the original before it moved can still write to its retained inode.
    if (original && !originalSave && !previous.stat) checkHash(game, target, file.before)
    return { target, backup, staged, retained, previous, original, ours, file, editorSave, originalSave, archive: undefined }
  }).filter(location => location !== undefined)
  if (choice && !appliedChoice) throw new Error('선택한 파일이 바뀌었습니다. 복구 경로를 다시 확인하세요.')
  if (!committed) {
    for (const { target, backup, staged, retained, previous, original, ours, file, originalSave, archive } of locations) {
      if (archive || (detached && !file.gamePath) || inDetachedChild(target)) continue
      checkParents(game, parents)
      const current = registrationPath(game, target)
      if (originalSave) {
        if (!current.stat) returnEditorSave(game, target, originalSave)
        if (!sameFile(registrationPath(game, target).stat, file.externalOriginal)) {
          throw new Error(`외부 저장본을 게임 경로에 돌려놓을 수 없습니다: ${target}, ${originalSave}`)
        }
        continue
      }
      if (ours && file.after !== null) {
        const stagedFile = registrationPath(game, staged).stat
        if (!stagedFile || !sameFile(current.stat, stagedFile)) throw new Error(`복원 중 파일이 바뀌었습니다: ${target}`)
        checkHash(game, target, file.after)
        const captured = captureGameFile(game, path, journal, capture => { file.rollbackMove = capture }, target, retained, parents)
        if (!movedFileMatches(game, captured, stagedFile, file.after)) {
          const saved = registrationPath(game, captured)
          if (!saved.stat?.isFile()) throw new Error(`복원 중 보관한 파일을 확인하세요: ${captured}`)
          file.externalRollback = identity(saved.stat)
          writeJournal(game, path, journal)
          returnEditorSave(game, target, captured)
          throw new Error(`복원 중 다른 저장본을 발견했습니다: ${target}, ${captured}`)
        }
        saveCapture(game, captured, retained, stagedFile, file.after)
      }
      if (!previous.stat || original) continue
      const saved = registrationPath(game, backup)
      if (!sameFile(saved.stat, file.original)) throw new Error(`복원 중 원본이 바뀌었습니다: ${backup}`)
      linkSync(saved.path, registrationPath(game, target).path)
      syncFile(dirname(current.path))
    }
    // Empty directories are removable only with evidence that this transaction created them.
    const directories = new Set<string>()
    for (let parent = dir; parent !== '.' && !Object.hasOwn(journal.parents, parent); parent = dirname(parent)) directories.add(parent)
    for (const { target } of locations) {
      for (let parent = dirname(target); parent !== '.' && !Object.hasOwn(journal.parents, parent); parent = dirname(parent)) {
        directories.add(parent)
      }
    }
    for (const expected of [...directories].sort((a, b) => b.length - a.length)) {
      if (inDetachedChild(expected)) continue
      const entry = createdDirectory(game, work, expected)
      if (!entry) continue
      if (Object.hasOwn(journal.parents, expected)) throw new Error(`기존 등록 폴더는 복원 중에 지울 수 없습니다: ${expected}`)
      const folder = registrationPath(game, expected)
      if (!sameFile(folder.stat, entry)) continue
      try {
        rmdirSync(folder.path)
        syncFile(dirname(folder.path))
      } catch (error) {
        if (!isRecord(error) || !['ENOTEMPTY', 'EEXIST'].includes(String(error.code))) throw error
      }
    }
  }
  const temporary = registrationPath(game, `${maker}/.registered-v2-${next.transactionId}`)
  if (sameFile(temporary.stat, registrationPath(game, work + '/staged/record').stat)) {
    checkHash(game, `${maker}/.registered-v2-${next.transactionId}`, journal.nextHash)
    unlinkSync(temporary.path)
    syncFile(dirname(temporary.path))
  }
  if (committed && !journal.migration) applyDefaultRegistrationSettings(game, dir)
  // Resume a staged record only after checking all publications, including files without a saved choice.
  if (adoption) applyRecordAdoption(game, path, journal, adoption)
  const recordHash = adoption?.after ?? currentHash
  if (selectedFiles.size && recordHash !== null && generationHash) {
    checkHash(game, recordPath, recordHash)
    const record = parseV2(registrationJson(game, recordPath), maker, asset)
    const files = { ...record.files }
    let changed = false
    for (const [file, hash] of selectedFiles) {
      if (!Object.hasOwn(files, file) || files[file].sha256 === hash) continue
      files[file] = { ...files[file], sha256: hash }
      changed = true
    }
    if (changed) {
      const bytes = registrationJsonBytes({ ...record, files })
      const adoption = { id: randomUUID(), before: recordHash, after: sha256(bytes), generation: generationHash }
      const staged = registrationPath(game, `${work}/staged/adoption-${adoption.id}`).path
      writeNew(staged, bytes)
      syncFile(dirname(staged))
      journal.adoption = adoption
      writeJournal(game, path, journal)
      applyRecordAdoption(game, path, journal, adoption)
    }
  }
  if (committed) releasePublications(game, work, journal)
  finish()
  return { state, keptEditedFile: keptEditedFile(), editorSaves: locations.flatMap(({ originalSave, editorSave, archive }) =>
    [originalSave, editorSave, archive].filter((save): save is string => save !== undefined)) }
}

/** An adoption changed the record, marker and possibly new basis files. Its reverse journals those paths separately. */
export function reverseMigrationRegistration(game: string, owner: RegistrationMigration, maker: string, asset: string,
  transaction: string, reversal: string, checkpoint?: () => void) {
  if (![owner.entryId, transaction, reversal].every(registrationId) || transaction === reversal) throw new Error('되돌릴 거래 ID를 확인하세요.')
  const work = registrationWorkPath(owner.entryId, transaction)
  const revert = registrationWorkPath(owner.entryId, reversal)
  const path = revert + '/journal'
  const raw = registrationJson(game, work + '/journal')
  if (!isRecord(raw) || raw.state !== 'complete' || raw.maker !== maker || !safeRegistrationPath(raw.dir) ||
      JSON.stringify(raw.migration) !== JSON.stringify(owner) || raw.previousHash !== null ||
      !validHash(raw.nextHash) || !Array.isArray(raw.files) || !isRecord(raw.parents)) throw new Error('되돌릴 이전 거래를 확인하세요.')
  const journal = raw as unknown as Journal
  const { dir } = journal
  requireSeparateRegistrationRoot(game, dirname(resolve(game, dir)))
  withRegistrationLock(game, maker, dir, () => {
    const record = parseV2(registrationJson(game, work + '/staged/record'), maker, asset)
    if (record.dir !== dir || record.transactionId !== transaction || record.registrationId !== owner.entryId) throw new Error('되돌릴 등록 기록을 확인하세요.')
    checkParents(game, journal.parents)
    checkHash(game, work + '/staged/record', journal.nextHash)
    const files = journal.files.flatMap((file, index) => {
      if (!safeRegistrationPath(file.path) || !validHash(file.after) || !isHashOrNull(file.before)) throw new Error('이전 일지의 파일을 확인하세요.')
      if (staysInPlace(journal, file)) return []
      if (file.gamePath ? (file.before !== null || !aixelExternalFile(record, maker, file)) : file.path !== REGISTRATION_MARKER) {
        throw new Error('되돌릴 이전 일지의 파일을 확인하세요.')
      }
      return [{ target: writeTarget(dir, file), before: file.before, after: file.after, backup: slot(work, 'originals', index) }]
    })
    files.push({ target: registrationRecordPath(maker), before: null, after: journal.nextHash, backup: '' })
    const pending = { version: 1, state: 'reverting', maker, dir, migration: owner, transaction, files }
    const previous = registrationJson(game, path)
    if (JSON.stringify(previous) === JSON.stringify({ ...pending, state: 'complete' })) return
    if (previous !== undefined && JSON.stringify(previous) !== JSON.stringify(pending)) throw new Error('되돌리는 거래 일지를 확인하세요.')
    ensureDirectory(game, revert + '/removed')
    const conflict = (target: string) => new RegistrationConflict({ current: target, target, token: sha256(target) })
    const verify = (item: typeof files[number], index: number) => {
      const current = registrationHash(game, item.target)
      const saved = registrationHash(game, revert + '/removed/' + index)
      if (!(current === item.after && (saved === null || saved === item.after) ||
          saved === item.after && (current === null || current === item.before))) throw conflict(item.target)
      if (item.before !== null) checkHash(game, item.backup, item.before)
      return { current, saved }
    }
    files.forEach(verify)
    if (previous === undefined) {
      writeJournal(game, path, pending)
    }
    for (const [index, item] of files.entries()) {
      checkParents(game, journal.parents)
      const { current, saved } = verify(item, index)
      const target = registrationPath(game, item.target).path
      const removed = registrationPath(game, revert + '/removed/' + index).path
      if (current === item.after) {
        if (saved === null) linkSync(target, removed)
        if (!sameFile(lstatSync(removed), lstatSync(target)) || sha256(readFileSync(removed)) !== item.after) throw conflict(item.target)
        syncFile(dirname(removed))
        unlinkSync(target)
        syncFile(dirname(target))
        checkpoint?.()
      }
      if (item.before !== null && !registrationPath(game, item.target).stat) {
        linkSync(registrationPath(game, item.backup).path, target)
        syncFile(dirname(target))
      }
      checkHash(game, item.target, item.before)
    }
    writeJournal(game, path, { ...pending, state: 'complete' })
  })
}
