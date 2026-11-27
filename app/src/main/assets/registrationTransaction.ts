import { randomUUID } from 'node:crypto'
import {
  accessSync, closeSync, constants, fsyncSync, linkSync, mkdirSync, openSync, renameSync, rmdirSync, unlinkSync, writeFileSync
} from 'node:fs'
import { dirname } from 'node:path'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { registrationHash, registrationJson, registrationPath, safeRegistrationPath } from './registrationOutput'
import {
  matchingMarker, parseV2, pendingRegistration, REGISTRATION_JOURNALS, REGISTRATION_MARKER, registrationId, registrationRecordPath, validHash,
  type RegistrationV2
} from './registrationState'

export type RegistrationCheckpoint = 'before-originals' | 'after-originals' | 'before-publish' |
  'after-publish' | 'before-commit' | 'after-commit'
type FileIdentity = { dev: number; ino: number }
type ExpectedFile = { path: string; hash: string | null }
export type RegistrationWrite = { path: string; before: string | null; bytes: Buffer }
type JournalFile = { path: string; before: string | null; after: string; original: FileIdentity | null }
type Journal = {
  version: 1
  state: 'prepared' | 'complete' | 'restored'
  maker: string
  dir: string
  previousRevision: number
  previousHash: string | null
  nextHash: string
  files: JournalFile[]
  parents: Record<string, FileIdentity>
}
export type RegistrationTransaction = {
  maker: string
  record: RegistrationV2
  previousHash: string | null
  writes: RegistrationWrite[]
  checks: ExpectedFile[]
  fresh: boolean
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
  mkdirSync(current.path)
  syncFile(dirname(current.path))
  return registrationPath(game, rel)
}

function checkHash(game: string, path: string, hash: string | null) {
  if (registrationHash(game, path) !== hash) throw new Error(`등록을 준비한 뒤 파일이 바뀌었습니다: ${path}`)
}

function checkParents(game: string, parents: Journal['parents']) {
  for (const [path, expected] of Object.entries(parents)) {
    const { stat } = registrationPath(game, path)
    if (!sameFile(stat, expected)) throw new Error(`등록 폴더가 바뀌었습니다: ${path}`)
  }
}

function writeJournal(game: string, path: string, journal: Journal) {
  const target = registrationPath(game, path).path
  const temporary = registrationPath(game, path + '.' + randomUUID()).path
  writeNew(temporary, registrationJsonBytes(journal))
  renameSync(temporary, target)
  syncFile(dirname(target))
}

const slot = (work: string, folder: 'staged' | 'originals', index: number) => `${work}/${folder}/${index}`
const directoryEntry = (work: string, path: string) => `${work}/staged/directory-${sha256(path)}`
const isIdentity = (value: unknown): value is FileIdentity =>
  isRecord(value) && Number.isSafeInteger(value.dev) && Number.isSafeInteger(value.ino)
const isHashOrNull = (value: unknown): value is string | null => value === null || validHash(value)

function publishRecord(game: string, work: string, tx: RegistrationTransaction, nextHash: string) {
  const path = registrationRecordPath(tx.maker)
  const record = registrationPath(game, path)
  const temporary = registrationPath(game, `${tx.maker}/.registered-v2-${tx.record.transactionId}`).path
  checkHash(game, work + '/staged/record', nextHash)
  linkSync(registrationPath(game, work + '/staged/record').path, temporary)
  checkHash(game, path, tx.previousHash)
  if (tx.previousHash === null) {
    linkSync(temporary, record.path)
    unlinkSync(temporary)
  } else renameSync(temporary, record.path)
  syncFile(dirname(record.path))
}

export function executeRegistration(game: string, tx: RegistrationTransaction, checkpoint?: (point: RegistrationCheckpoint) => void) {
  const { record, maker } = tx
  const { dir, registrationId: id, transactionId: transaction } = record
  const work = `${REGISTRATION_JOURNALS}/${id}/${transaction}`
  const journalPath = work + '/journal'
  const makerStat = registrationPath(game, maker).stat
  if (!makerStat?.isDirectory()) throw new Error(`제작 폴더를 찾을 수 없습니다: ${maker}`)
  if (pendingRegistration(game, maker, dir)) throw new Error('중단된 작업을 먼저 복원하세요.')
  if (tx.fresh && registrationPath(game, dir).stat) throw new Error(`같은 ID의 등록 에셋이 이미 있습니다: ${dir}`)
  checkHash(game, registrationRecordPath(maker), tx.previousHash)
  ensureDirectory(game, work + '/staged')
  ensureDirectory(game, work + '/originals')
  const workFolder = registrationPath(game, work)
  const device = workFolder.stat!.dev
  const parents: Journal['parents'] = Object.create(null)
  for (const path of [maker, work, work + '/staged', work + '/originals', ...tx.writes.map(file => dirname(`${dir}/${file.path}`))]) {
    // Record existing ancestors too, including those above newly created destination directories.
    for (let parent = path; parent !== '.'; parent = dirname(parent)) {
      if (Object.hasOwn(parents, parent)) continue
      const item = registrationPath(game, parent)
      if (!item.stat) continue
      if (!item.stat.isDirectory() || item.stat.dev !== device) {
        throw new Error(`등록 경로와 보관소가 같은 파일시스템의 폴더여야 합니다: ${parent}`)
      }
      parents[parent] = identity(item.stat)
    }
  }
  if (!sameFile(makerStat, parents[maker])) throw new Error(`제작 폴더가 바뀌었습니다: ${maker}`)
  const bytes = registrationJsonBytes(record)
  const journal: Journal = {
    version: 1, state: 'prepared', maker, dir, previousRevision: record.revision - 1,
    previousHash: tx.previousHash, nextHash: sha256(bytes), parents,
    files: tx.writes.map((file, index) => {
      const target = dir + '/' + file.path
      checkHash(game, target, file.before)
      const stat = registrationPath(game, target).stat
      if ((stat?.dev ?? device) !== device) throw new Error(`보관소와 다른 파일시스템입니다: ${target}`)
      const staged = slot(work, 'staged', index)
      writeNew(registrationPath(game, staged).path, file.bytes)
      const after = sha256(file.bytes)
      checkHash(game, staged, after)
      return { path: file.path, before: file.before, after, original: stat ? identity(stat) : null }
    })
  }
  const stagedRecord = registrationPath(game, work + '/staged/record').path
  writeNew(stagedRecord, bytes)
  // Both publication and restoration require an exclusive hard link. Confirm support
  // on the destination filesystem, and check every existing parent before taking originals.
  const probe = registrationPath(game, work + '/originals/.probe').path
  linkSync(stagedRecord, probe)
  unlinkSync(probe)
  syncFile(dirname(stagedRecord))
  syncFile(dirname(probe))
  for (const path of [maker, ...tx.writes.map(file => dirname(`${dir}/${file.path}`))]) {
    let parent = path
    let location = registrationPath(game, parent)
    while (!location.stat && parent !== '.') {
      parent = dirname(parent)
      location = parent === '.' ? { path: game, stat: undefined } : registrationPath(game, parent)
    }
    accessSync(location.path, constants.W_OK)
  }
  writeJournal(game, journalPath, journal)
  const verify = () => {
    checkParents(game, parents)
    checkHash(game, registrationRecordPath(maker), tx.previousHash)
    for (const file of tx.checks) checkHash(game, file.path, file.hash)
  }
  if (pendingRegistration(game, maker, dir, undefined, journalPath)) {
    writeJournal(game, journalPath, { ...journal, state: 'restored' })
    throw new Error('다른 등록 작업이 진행 중입니다.')
  }
  verify()
  checkpoint?.('before-originals')
  for (const [index, file] of journal.files.entries()) {
    if (file.before === null) continue
    checkParents(game, parents)
    const target = dir + '/' + file.path
    checkHash(game, target, file.before)
    const current = registrationPath(game, target)
    if (!sameFile(current.stat, file.original)) throw new Error(`등록 원본이 교체되었습니다: ${target}`)
    const backup = registrationPath(game, slot(work, 'originals', index))
    if (backup.stat) throw new Error(`원본 보관 위치가 이미 사용 중입니다: ${backup.path}`)
    renameSync(current.path, backup.path)
    syncFile(dirname(current.path))
    syncFile(dirname(backup.path))
    checkHash(game, slot(work, 'originals', index), file.before)
  }
  checkpoint?.('after-originals')
  checkpoint?.('before-publish')
  checkParents(game, parents)
  const destination = registrationPath(game, dir)
  if (tx.fresh && destination.stat) throw new Error(`등록 경로가 이미 사용 중입니다: ${dir}`)
  const publishParents = { ...parents }
  const createTargetFolder = (path: string) => {
    if (Object.hasOwn(publishParents, path)) return
    if (path === dir) ensureDirectory(game, dirname(path))
    else createTargetFolder(dirname(path))
    checkParents(game, publishParents)
    const target = registrationPath(game, path).path
    mkdirSync(target)
    syncFile(dirname(target))
    const { stat } = registrationPath(game, path)
    if (!stat?.isDirectory() || stat.dev !== device) {
      throw new Error(`등록 폴더를 확인하세요: ${path}`)
    }
    const entry = registrationPath(game, directoryEntry(work, path)).path
    writeNew(entry, registrationJsonBytes({ path, ...identity(stat) }))
    syncFile(dirname(entry))
    publishParents[path] = identity(stat)
  }
  if (tx.fresh) createTargetFolder(dir)
  for (const [index, file] of journal.files.entries()) {
    const target = `${dir}/${file.path}`
    const parent = dirname(target)
    checkParents(game, publishParents)
    createTargetFolder(parent)
    const folder = registrationPath(game, parent)
    if (folder.stat?.dev !== device) throw new Error(`보관소와 다른 파일시스템입니다: ${parent}`)
    const staged = slot(work, 'staged', index)
    checkHash(game, staged, file.after)
    linkSync(registrationPath(game, staged).path, registrationPath(game, target).path)
    syncFile(folder.path)
  }
  checkpoint?.('after-publish')
  checkpoint?.('before-commit')
  verify()
  checkParents(game, publishParents)
  for (const [index, file] of journal.files.entries()) {
    const staged = registrationPath(game, slot(work, 'staged', index))
    const target = `${dir}/${file.path}`
    checkHash(game, target, file.after)
    if (!sameFile(staged.stat, registrationPath(game, target).stat)) throw new Error(`게시한 파일이 교체되었습니다: ${target}`)
    if (file.before !== null) checkHash(game, slot(work, 'originals', index), file.before)
  }
  publishRecord(game, work, tx, journal.nextHash)
  checkpoint?.('after-commit')
  writeJournal(game, journalPath, { ...journal, state: 'complete' })
}

export function recoverRegistration(game: string, maker: string, asset: string, path: string) {
  const parts = path.split('/')
  const work = dirname(path)
  if (parts.length !== 5 || !path.startsWith(REGISTRATION_JOURNALS + '/') || parts[4] !== 'journal' ||
      !registrationId(parts[2]) || !registrationId(parts[3])) throw new Error(`올바르지 않은 등록 일지 경로입니다: ${path}`)
  const raw = registrationJson(game, path)
  if (!isRecord(raw) || raw.version !== 1 || raw.state !== 'prepared' || raw.maker !== maker ||
      !safeRegistrationPath(raw.dir) || !Number.isSafeInteger(raw.previousRevision) || !isHashOrNull(raw.previousHash) ||
      !validHash(raw.nextHash) || !Array.isArray(raw.files) || !isRecord(raw.parents) ||
      !Object.entries(raw.parents).every(([parent, stat]) => safeRegistrationPath(parent) && isIdentity(stat))) {
    throw new Error(`등록 일지를 확인하세요: ${path}`)
  }
  const journal = raw as unknown as Journal
  const { dir } = journal
  const recordPath = registrationRecordPath(maker)
  checkHash(game, work + '/staged/record', journal.nextHash)
  const next = parseV2(registrationJson(game, work + '/staged/record'), maker, asset)
  if (next.dir !== dir || next.kind !== 'material' || next.registrationId !== parts[2] ||
      next.transactionId !== parts[3] || next.revision !== journal.previousRevision + 1) throw new Error(`등록 세대를 확인하세요: ${path}`)
  const currentHash = registrationHash(game, recordPath)
  const committed = currentHash === journal.nextHash
  if (!committed && currentHash !== journal.previousHash) throw new Error(`등록 기록과 일지의 세대가 다릅니다: ${path}`)
  if (committed && !matchingMarker(registrationJson(game, dir + '/' + REGISTRATION_MARKER), next)) {
    throw new Error(`확정한 등록의 표식을 확인하세요: ${dir}/${REGISTRATION_MARKER}`)
  }
  if (![maker, work, work + '/staged', work + '/originals'].every(parent => Object.hasOwn(journal.parents, parent))) {
    throw new Error(`등록 일지의 폴더를 확인하세요: ${path}`)
  }
  checkParents(game, journal.parents)
  const seen = new Set<string>()
  const locations = journal.files.map((file, index) => {
    if (!isRecord(file) || !safeRegistrationPath(file.path) || !isHashOrNull(file.before) || !validHash(file.after) ||
        (file.before === null ? file.original !== null : !isIdentity(file.original))) throw new Error(`등록 일지의 파일 위치를 확인하세요: ${path}`)
    const spelling = file.path.normalize('NFC').toLowerCase()
    if (seen.has(spelling) ||
        (!['asset.json', REGISTRATION_MARKER].includes(file.path) &&
          (!Object.hasOwn(next.files, file.path) || next.files[file.path].sha256 !== file.after))) {
      throw new Error(`등록 일지의 파일 위치를 확인하세요: ${file.path}`)
    }
    seen.add(spelling)
    const target = dir + '/' + file.path
    const backup = slot(work, 'originals', index)
    const staged = slot(work, 'staged', index)
    checkHash(game, staged, file.after)
    const current = registrationPath(game, target)
    const previous = registrationPath(game, backup)
    const ours = sameFile(current.stat, registrationPath(game, staged).stat)
    const original = sameFile(current.stat, file.original)
    if (previous.stat) {
      checkHash(game, backup, file.before)
      if (!sameFile(previous.stat, file.original)) throw new Error(`원본 보관 파일의 위치를 확인하세요: ${backup}`)
    }
    if (committed ? !ours || (file.original && !previous.stat)
      : (current.stat && !ours && !original) || (file.original && !previous.stat && !original)) {
      throw new Error(`현재 파일과 보관 위치를 확인하세요: ${target}, ${backup}`)
    }
    if (ours) checkHash(game, target, file.after)
    if (original) checkHash(game, target, file.before)
    return { target, backup, staged, previous, original, ours, file }
  })
  if (!committed) {
    for (const { target, backup, staged, previous, original, ours, file } of locations) {
      checkParents(game, journal.parents)
      const current = registrationPath(game, target)
      if (ours) {
        if (!sameFile(current.stat, registrationPath(game, staged).stat)) throw new Error(`복원 중 파일이 바뀌었습니다: ${target}`)
        checkHash(game, target, file.after)
        unlinkSync(current.path)
        syncFile(dirname(current.path))
      }
      if (!previous.stat || original) continue
      const saved = registrationPath(game, backup)
      if (!sameFile(saved.stat, file.original)) throw new Error(`복원 중 원본이 바뀌었습니다: ${backup}`)
      checkHash(game, backup, file.before)
      linkSync(saved.path, registrationPath(game, target).path)
      syncFile(dirname(current.path))
    }
    // Empty directories are removable only with evidence that this transaction created them.
    const directories = new Set([dir])
    for (const { target } of locations) {
      for (let parent = dirname(target); parent.startsWith(dir + '/'); parent = dirname(parent)) directories.add(parent)
    }
    for (const expected of [...directories].sort((a, b) => b.length - a.length)) {
      const entry = registrationJson(game, directoryEntry(work, expected))
      if (entry === undefined) continue
      if (!isRecord(entry) || entry.path !== expected || !isIdentity(entry)) throw new Error(`등록 일지의 폴더를 확인하세요: ${expected}`)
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
  if (temporary.stat) {
    checkHash(game, `${maker}/.registered-v2-${next.transactionId}`, journal.nextHash)
    unlinkSync(temporary.path)
    syncFile(dirname(temporary.path))
  }
  writeJournal(game, path, { ...journal, state: committed ? 'complete' : 'restored' })
  return committed
}
