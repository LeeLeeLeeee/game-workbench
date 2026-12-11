import { randomUUID } from 'node:crypto'
import { closeSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync, type Dirent } from 'node:fs'
import { join, sep } from 'node:path'
import { type MigrationDraftOwnership, type MigrationEntry, type MigrationPlan, MIGRATION_DRAFT_MARKER } from '../../shared/migration'
import { RegistrationConflict } from '../assets/registrationTransaction'
import { aixelUuid } from '../assets/aixelIdentity'
import { registrationHash, registrationJson, registrationPath } from '../assets/registrationOutput'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { isRecord } from '../workbench'

const plansPath = '.workbench/aixel-migrations'
const planPath = (id: string) => {
  if (!aixelUuid(id)) throw new Error('이전 계획 ID를 확인하세요.')
  return `${plansPath}/${id}/plan.json`
}
export const migrationBusyText = '일괄 이전 진행 중 · 이전 화면에서 이어서 진행하세요.'
export const migrationManagedText = 'aixel에서 관리 · aixel에서 손질하세요.'

function readableReservation(entry: unknown): boolean {
  if (!isRecord(entry) || !isRecord(entry.status) || typeof entry.status.state !== 'string' || !isRecord(entry.source)) return false
  const dest = entry.source.destination
  if (!isRecord(dest) || (typeof entry.assetId !== 'string' && entry.assetId !== null)) return false
  if (dest.mode === 'rehearsal') return true
  if (dest.mode === 'draft') return typeof dest.makerDir === 'string'
  return dest.mode === 'registered' && typeof dest.registeredDir === 'string' &&
    (typeof dest.makerDir === 'string' || dest.makerDir === null)
}

/** Overview callers can report unreadable records and use the remaining plans. Migration commands require every record. */
export function migrationPlans(root: string, onUnreadable?: (id: string, reason: string) => void): MigrationPlan[] {
  let items: Dirent[]
  const unreadable = (id: string, error: unknown, reason = '이전 기록을 읽을 수 없습니다.'): [] => {
    if (!onUnreadable) throw error
    onUnreadable(id, reason)
    return []
  }
  try {
    const folder = registrationPath(root, plansPath)
    if (!folder.stat) return []
    items = readdirSync(folder.path, { withFileTypes: true })
  } catch (error) {
    return unreadable('aixel-migrations', error)
  }
  return items
    .filter(item => item.isDirectory() && aixelUuid(item.name))
    .flatMap(item => {
      let plan: unknown
      try { plan = registrationJson(root, planPath(item.name)) }
      catch (error) { return unreadable(item.name, error) }
      if (plan === undefined) return []
      const error = new Error('이전 계획을 읽을 수 없습니다.')
      if (!isRecord(plan) || plan.version !== 1 || plan.planId !== item.name ||
          !isRecord(plan.source) || typeof plan.source.root !== 'string') return unreadable(item.name, error)
      if (plan.source.root !== realpathSync(root)) return unreadable(item.name, error, '다른 게임 폴더의 이전 기록입니다.')
      if (typeof plan.createdAt !== 'string' || !Array.isArray(plan.entries) || !plan.entries.every(readableReservation)) {
        return unreadable(item.name, error)
      }
      return [plan as unknown as MigrationPlan]
    }).sort((first, second) => second.createdAt.localeCompare(first.createdAt))
}

export function saveMigrationPlan(plan: MigrationPlan) {
  writeJsonAtomic(registrationPath(plan.source.root, planPath(plan.planId)).path, plan)
}

export function activeMigration(entry: MigrationEntry) {
  return ['pending', 'running', 'failed'].includes(entry.status.state) ||
    ['pending', 'installed', 'reverting'].some(state => state === entry.registration?.state)
}

const overlaps = (first: string, second: string) =>
  first === second || first.startsWith(second.endsWith(sep) ? second : second + sep) ||
  second.startsWith(first.endsWith(sep) ? first : first + sep)

export function migrationRealpath(path: string) {
  try { return realpathSync(path) } catch { return path }
}

function separateFolder(root: string, protectedPaths: string[]) {
  return root === realpathSync(root) && lstatSync(root).isDirectory() &&
    !protectedPaths.some(path => overlaps(root, migrationRealpath(path)))
}

export function requireCopy(root: string, originals: string[]) {
  if (!separateFolder(root, originals)) {
    throw new Error('등록된 원본 및 라이브러리와 떨어진 사본 폴더를 고르세요.')
  }
}

export function requireOriginal(root: string, gamePath: string, protectedPaths: string[]) {
  if (root !== realpathSync(gamePath)) throw new Error('현재 게임 설정의 원본 경로를 다시 확인하세요.')
  if (!separateFolder(root, protectedPaths)) throw new Error('원본 폴더가 다른 게임, 사본 또는 라이브러리와 겹칩니다.')
}

export function requireMigrationLibrary(root: string, protectedPaths: string[]) {
  if (!separateFolder(root, protectedPaths)) {
    throw new Error('게임 원본과 사본 및 다른 등록 라이브러리와 떨어진 라이브러리를 고르세요.')
  }
}

function alive(pid: number) {
  try { process.kill(pid, 0); return true } catch (error) { return !isRecord(error) || error.code !== 'ESRCH' }
}

export async function withMigrationLock<T>(root: string, action: () => Promise<T>): Promise<T> {
  const folder = registrationPath(root, plansPath)
  mkdirSync(folder.path, { recursive: true })
  const name = `${plansPath}/.lock`
  const lock = registrationPath(root, name).path
  const temporary = join(folder.path, `.lock-${randomUUID()}`)
  const fd = openSync(temporary, 'wx', 0o600)
  try {
    writeFileSync(fd, JSON.stringify({ pid: process.pid }))
    try { linkSync(temporary, lock) } catch (error) {
      if (!isRecord(error) || error.code !== 'EEXIST') throw error
      const stat = lstatSync(lock)
      const previous = registrationJson(root, name)
      if (!isRecord(previous) || typeof previous.pid !== 'number' || !Number.isSafeInteger(previous.pid) ||
          previous.pid < 1 || alive(previous.pid) || lstatSync(lock).ino !== stat.ino) throw new Error(migrationBusyText)
      unlinkSync(lock)
      linkSync(temporary, lock)
    }
    unlinkSync(temporary)
    try { return await action() } finally {
      const stat = lstatSync(lock)
      if (stat.dev === fstatSync(fd).dev && stat.ino === fstatSync(fd).ino) unlinkSync(lock)
    }
  } finally {
    closeSync(fd)
    try { unlinkSync(temporary) } catch (error) {
      if (!isRecord(error) || error.code !== 'ENOENT') throw error
    }
  }
}

/** Reservations come from readable plans for the current game. */
export function migrationReservation(root: string, target: { maker?: string; dir?: string; assetId?: string }, plans = migrationPlans(root, () => undefined)) {
  const matches = (a: string | undefined, b: string | null) => Boolean(a && b && a.normalize('NFC') === b.normalize('NFC'))
  return plans.some(plan => plan.entries.some(entry => {
    if (!activeMigration(entry) && !entry.registration && !entry.ownership) return false
    if (entry.status.state === 'complete' || entry.status.state === 'managed') return false
    const dest = entry.source.destination
    return matches(target.assetId, entry.assetId) ||
      (dest.mode !== 'rehearsal' && matches(target.maker, dest.makerDir)) ||
      (dest.mode === 'registered' && matches(target.dir, dest.registeredDir))
  }))
}

export function readDraftOwnership(game: string, maker: string): MigrationDraftOwnership | null {
  const raw = registrationJson(game, `${maker}/${MIGRATION_DRAFT_MARKER}`)
  if (!isRecord(raw) || raw.version !== 1 || raw.managedBy !== 'aixel' || raw.state !== 'draft' ||
      !aixelUuid(raw.planId) || !aixelUuid(raw.entryId) || !aixelUuid(raw.assetId) || typeof raw.libraryId !== 'string' ||
      typeof raw.name !== 'string' || typeof raw.migratedAt !== 'string') return null
  return raw as unknown as MigrationDraftOwnership
}

export function makerMigrationReason(root: string, maker: string) {
  if (migrationReservation(root, { maker })) return migrationBusyText
  if (readDraftOwnership(root, maker) || registrationHash(root, `${maker}/aixel-managed.json`)) return migrationManagedText
  return null
}

export function assertMakerWritable(root: string, maker: string) {
  const why = makerMigrationReason(root, maker)
  if (why) throw new Error(why)
}

export function writeMigrationMarker(root: string, path: string, value: Record<string, unknown>) {
  const { path: target, stat } = registrationPath(root, path)
  if (stat) {
    const raw = registrationJson(root, path)
    if (!isRecord(raw) || Object.entries(value).some(([key, item]) => key !== 'migratedAt' && JSON.stringify(item) !== JSON.stringify(raw[key]))) {
      throw new RegistrationConflict({ current: path, target: path, token: sha256(path) })
    }
    return
  }
  const temporary = target + '.' + randomUUID()
  const bytes = Buffer.from(JSON.stringify(value, null, 2) + '\n')
  try {
    writeFileSync(temporary, bytes, { flag: 'wx' })
    linkSync(temporary, target)
    if (sha256(readFileSync(target)) !== sha256(bytes)) throw new Error(`이전 표식을 확인하세요. ${path}`)
  } finally { unlinkSync(temporary) }
}
