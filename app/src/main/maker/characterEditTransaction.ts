import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { GameEntry } from '../../shared/types'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registrationHash, registrationJson, registrationPath, safeRegistrationPath } from '../assets/registrationOutput'
import { validHash } from '../assets/registrationState'
import { withRegistrationLock } from '../assets/registrationTransaction'
import { registeredDirectory } from '../assets/registeredDirectory'
import { writeJsonAtomic } from '../infra/jsonStore'
import { makeDir } from './store'

const root = '.workbench/character-edits'
export const characterArchiveInputs = '_attempt-character-inputs.json'
export const characterAttempt = /^_attempt-[1-9]\d*$/
export type CharacterStep = '04-touch' | '06-parts'
export type CharacterEditCheckpoint = (point: 'before-originals' | 'after-originals' | 'after-publish' | 'during-copy') => void

type FolderIdentity = { dev: number; ino: number }
type Restore = {
  version: 1
  kind: 'restore'
  step: CharacterStep
  archive: string
  beforeStatus: string
  afterStatus: string
  inputs: Record<string, string>
  original: FolderIdentity
  restored: FolderIdentity
}

const folderIdentity = (value: unknown): value is FolderIdentity => isRecord(value) &&
  Number.isSafeInteger(value.dev) && Number.isSafeInteger(value.ino)
const sameFolder = (file: ReturnType<typeof registrationPath>, id: FolderIdentity) =>
  file.stat?.isDirectory() && file.stat.dev === id.dev && file.stat.ino === id.ino

export function parseCharacterInputs(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return
  const entries = Object.entries(value).filter((entry): entry is [string, string] =>
    safeRegistrationPath(entry[0]) && validHash(entry[1]))
  if (entries.length && entries.length === Object.keys(value).length) return Object.fromEntries(entries)
}

export function changedCharacterInputs(game: string, maker: string, inputs: Record<string, string>) {
  return Object.entries(inputs).filter(([path, hash]) => registrationHash(game, maker + '/' + path) !== hash).map(([path]) => path)
}

export function prepareCharacterEdit(game: string, char: string) {
  const work = `${root}/${char}`
  if (!ASSET_NAME.test(char)) throw new Error('제작 이름을 확인하세요.')
  const parent = registrationPath(game, root)
  mkdirSync(parent.path, { recursive: true })
  try { writeFileSync(registrationPath(game, root + '/.gitignore').path, '*\n', { flag: 'wx' }) }
  catch (error) { if (!isRecord(error) || error.code !== 'EEXIST') throw error }
  mkdirSync(registrationPath(game, work).path)
  return work
}

function parseRestore(raw: unknown): Restore {
  const inputs = isRecord(raw) ? parseCharacterInputs(raw.inputs) : undefined
  if (!isRecord(raw) || raw.version !== 1 || raw.kind !== 'restore' || typeof raw.archive !== 'string' ||
      !characterAttempt.test(raw.archive) || !validHash(raw.beforeStatus) || !validHash(raw.afterStatus) || !inputs ||
      (raw.step !== '04-touch' && raw.step !== '06-parts') || !folderIdentity(raw.original) || !folderIdentity(raw.restored)) {
    throw new Error('캐릭터 되돌리기 일지를 읽을 수 없습니다.')
  }
  return { version: 1, kind: 'restore', step: raw.step, archive: raw.archive, beforeStatus: raw.beforeStatus,
    afterStatus: raw.afterStatus, inputs, original: raw.original, restored: raw.restored }
}

function finishRestore(game: string, maker: string, work: string, journal: Restore, checkpoint?: CharacterEditCheckpoint) {
  const resolve = (path: string) => registrationPath(game, path)
  const stage = `${maker}/${journal.step}`
  const status = maker + '/status.json'
  const saved = resolve(work + '/previous')
  const staged = resolve(work + '/staged/' + journal.step)
  const current = resolve(stage)
  const archive = resolve(stage + '/' + journal.archive)
  const statusHash = registrationHash(game, status)
  const removeWork = () => rmSync(resolve(work).path, { recursive: true })
  if (!saved.stat && (sameFolder(current, journal.original) ||
      (sameFolder(current, journal.restored) && sameFolder(archive, journal.original) && statusHash === journal.afterStatus))) {
    removeWork()
    return
  }
  const retained = resolve(work + '/previous/' + journal.archive)
  if (sameFolder(saved, journal.original) && !current.stat && sameFolder(retained, journal.restored)) {
    // The previous process was interrupted during rollback after preserving the restored tree.
    renameSync(saved.path, current.path)
    removeWork()
    return
  }
  if (!sameFolder(saved, journal.original) ||
      (current.stat ? !sameFolder(current, journal.restored) : !sameFolder(staged, journal.restored))) {
    throw new Error('되돌리던 제작 폴더가 바뀌었습니다. 일지와 보관 폴더를 확인하세요.')
  }

  if (statusHash !== journal.afterStatus) {
    const next = resolve(work + '/status.next')
    if (registrationHash(game, work + '/status.next') !== journal.afterStatus) throw new Error('되돌리기 상태 기록이 바뀌었습니다.')
    const problem = () => {
      const changed = changedCharacterInputs(game, maker, journal.inputs)
      if (registrationHash(game, status) !== journal.beforeStatus || changed.length) {
        return `제작 상태나 기준 입력이 바뀌어 되돌리기를 취소했습니다. ${changed.join(' · ')}`.trim()
      }
    }
    let reason = problem()
    if (!reason && !current.stat) {
      renameSync(staged.path, current.path)
      checkpoint?.('after-publish')
      reason = problem()
    }
    if (reason) {
      // Keep any saves made to the restored folder before putting the original folder back.
      const live = resolve(stage)
      if (live.stat) {
        if (!sameFolder(live, journal.restored) || retained.stat) throw new Error('되돌린 작업을 보관할 경로를 확인하세요.')
        renameSync(live.path, retained.path)
      }
      renameSync(saved.path, current.path)
      removeWork()
      return reason
    }
    renameSync(next.path, resolve(status).path)
  }

  // Move the actual source tree, including late saves. Leave prior attempts at their old paths.
  for (const name of readdirSync(saved.path).filter(name => characterAttempt.test(name))) {
    const target = resolve(stage + '/' + name)
    if (target.stat) throw new Error(`이전 시도를 옮길 경로가 이미 사용 중입니다. ${name}`)
    renameSync(resolve(work + '/previous/' + name).path, target.path)
  }
  const metadata = resolve(work + '/archive-inputs.json')
  if (metadata.stat) renameSync(metadata.path, resolve(work + '/previous/' + characterArchiveInputs).path)
  if (resolve(stage + '/' + journal.archive).stat) throw new Error('현재 시도를 보관할 경로가 이미 사용 중입니다.')
  renameSync(saved.path, archive.path)
  removeWork()
}

export function publishCharacterRestore(game: string, maker: string, work: string,
  prepared: Pick<Restore, 'step' | 'archive' | 'beforeStatus' | 'inputs'>, checkpoint?: CharacterEditCheckpoint) {
  const current = registrationPath(game, `${maker}/${prepared.step}`)
  const staged = registrationPath(game, `${work}/staged/${prepared.step}`)
  const afterStatus = registrationHash(game, work + '/status.next')
  if (!current.stat?.isDirectory() || !staged.stat?.isDirectory() || !afterStatus) throw new Error('되돌릴 제작 폴더를 확인하세요.')
  const journal: Restore = { version: 1, kind: 'restore', ...prepared, afterStatus,
    original: { dev: current.stat.dev, ino: current.stat.ino }, restored: { dev: staged.stat.dev, ino: staged.stat.ino } }
  writeJsonAtomic(registrationPath(game, work + '/journal').path, journal)
  checkpoint?.('before-originals')
  if (!sameFolder(registrationPath(game, `${maker}/${prepared.step}`), journal.original) ||
      registrationHash(game, maker + '/status.json') !== journal.beforeStatus) throw new Error('제작 상태나 폴더가 바뀌었습니다.')
  renameSync(current.path, registrationPath(game, work + '/previous').path)
  checkpoint?.('after-originals')
  const problem = finishRestore(game, maker, work, journal, checkpoint)
  if (problem) throw new Error(problem)
}

/** Called with the maker and game registration locks held. */
export function recoverCharacterEdit(game: string, maker: string, char: string) {
  const work = `${root}/${char}`
  const folder = registrationPath(game, work)
  if (!folder.stat) return
  const raw = registrationJson(game, work + '/journal')
  if (raw === undefined || (isRecord(raw) && raw.version === 1 && raw.kind === 'copy')) {
    // No original can move before a restore journal. A copy publishes only via one rename.
    rmSync(folder.path, { recursive: true })
    return
  }
  finishRestore(game, maker, work, parseRestore(raw))
}

export function recoverCharacterEdits(games: readonly Pick<GameEntry, 'path'>[]) {
  for (const { path: game } of games) {
    try {
      const folder = registrationPath(game, root)
      if (!folder.stat) continue
      for (const entry of readdirSync(folder.path, { withFileTypes: true })) {
        if (!entry.isDirectory() || !ASSET_NAME.test(entry.name)) continue
        const maker = relative(game, join(makeDir(game), entry.name))
        try {
          const dir = relative(game, registeredDirectory(game, entry.name))
          withRegistrationLock(game, maker, dir, () => recoverCharacterEdit(game, maker, entry.name))
        } catch (error) {
          console.warn('중단된 캐릭터 작업을 복구하지 못했습니다.', maker, error)
        }
      }
    } catch (error) {
      console.warn('캐릭터 작업 일지 폴더를 읽을 수 없습니다.', game, error)
    }
  }
}
