import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { GameEntry } from '../../shared/types'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registrationHash, registrationJson, registrationPath, safeRegistrationPath } from '../assets/registrationOutput'
import { registrationId, validHash } from '../assets/registrationState'
import { withRegistrationLock } from '../assets/registrationTransaction'
import { registeredDirectoryForWrite } from '../assets/registeredDirectory'
import { writeJsonAtomic } from '../infra/jsonStore'
import { makeDir } from './store'

const root = '.workbench/character-edits'
export const characterArchiveInputs = '_attempt-character-inputs.json'
export const characterAttempt = /^_attempt-[1-9]\d*$/
export type CharacterStep = '04-touch' | '06-parts'
export type CharacterEditCheckpoint = (point: 'before-originals' | 'after-originals' | 'after-publish' | 'after-status' | 'during-copy') => void

type FolderIdentity = { dev: number; ino: number }
type Restore = {
  version: 2
  kind: 'restore'
  step: CharacterStep
  archive: string
  beforeStatus: string
  afterStatus: string
  inputs: Record<string, string>
  outputs: Record<string, string>
  recoveryId: string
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
  return Object.entries(inputs).filter(([path, hash]) => {
    try { return registrationHash(game, maker + '/' + path) !== hash }
    catch { return true }
  }).map(([path]) => path)
}

export function touchEditorUnexported(game: string, maker: string): boolean {
  // Match status.py's aseprite_edited for old jobs that predate touch.json.
  const hash = registrationHash(game, maker + '/04-touch/base.aseprite')
  if (!hash) return false
  try {
    const exported = registrationJson(game, maker + '/04-touch/touch.json')
    return exported !== undefined && (!isRecord(exported) || exported.aseprite !== hash)
  } catch {
    return true
  }
}

export function prepareCharacterEdit(game: string, char: string) {
  const work = `${root}/${char}`
  if (!ASSET_NAME.test(char)) throw new Error('제작 이름을 확인하세요.')
  registeredDirectoryForWrite(game, char)
  const parent = registrationPath(game, root)
  mkdirSync(parent.path, { recursive: true })
  try { writeFileSync(registrationPath(game, root + '/.gitignore').path, '*\n', { flag: 'wx' }) }
  catch (error) { if (!isRecord(error) || error.code !== 'EEXIST') throw error }
  mkdirSync(registrationPath(game, work).path)
  const { stat } = registrationPath(game, work)
  if (!stat?.isDirectory()) throw new Error('캐릭터 작업 폴더를 확인하세요.')
  writeJsonAtomic(registrationPath(game, work + '/owner').path, { version: 1, char, dev: stat.dev, ino: stat.ino })
  return work
}

function parseRestore(raw: unknown): Restore {
  const inputs = isRecord(raw) ? parseCharacterInputs(raw.inputs) : undefined
  const outputs = isRecord(raw) ? parseCharacterInputs(raw.outputs) : undefined
  if (!isRecord(raw) || raw.version !== 2 || raw.kind !== 'restore' || typeof raw.archive !== 'string' ||
      !characterAttempt.test(raw.archive) || !validHash(raw.beforeStatus) || !validHash(raw.afterStatus) || !inputs || !outputs ||
      !registrationId(raw.recoveryId) ||
      (raw.step !== '04-touch' && raw.step !== '06-parts') || !folderIdentity(raw.original) || !folderIdentity(raw.restored)) {
    throw new Error('캐릭터 되돌리기 일지를 읽을 수 없습니다.')
  }
  return { version: 2, kind: 'restore', step: raw.step, archive: raw.archive, beforeStatus: raw.beforeStatus,
    afterStatus: raw.afterStatus, inputs, outputs, recoveryId: raw.recoveryId, original: raw.original, restored: raw.restored }
}

const recoveryNotices = new Map<string, string>()
export const characterEditRecoveryNotice = (game: string, maker: string) => recoveryNotices.get(join(game, maker))

function finishRestore(game: string, maker: string, work: string, journal: Restore, checkpoint?: CharacterEditCheckpoint) {
  const resolve = (path: string) => registrationPath(game, path)
  const stage = `${maker}/${journal.step}`
  const status = maker + '/status.json'
  const saved = resolve(work + '/previous')
  const staged = resolve(work + '/staged/' + journal.step)
  const current = resolve(stage)
  const archive = resolve(stage + '/' + journal.archive)
  const next = resolve(work + '/status.next')
  // This private file is created before the journal and only consumed by the atomic status replacement.
  // The published status can subsequently change, for example when the producer sends a heartbeat.
  const committed = !next.stat
  const removeWork = () => rmSync(resolve(work).path, { recursive: true })
  const rollbackFile = work + '/rollback.json'
  const retainedPath = `${maker}/_recovered-character-edits/${journal.recoveryId}`
  const rollback = (reason: string) => {
    if (committed) throw new Error('되돌린 상태 기록과 취소 일지가 충돌합니다.')
    if (sameFolder(resolve(stage), journal.restored)) {
      const retained = resolve(retainedPath)
      if (retained.stat) throw new Error(`되돌린 작업을 보관할 경로가 이미 사용 중입니다. ${retainedPath}`)
      mkdirSync(dirname(retained.path), { recursive: true })
      renameSync(current.path, retained.path)
    }
    if (sameFolder(saved, journal.original) && !resolve(stage).stat) renameSync(saved.path, current.path)
    if (!sameFolder(resolve(stage), journal.original) || resolve(work + '/previous').stat) {
      throw new Error('취소한 되돌리기의 원래 제작 폴더를 확인하세요.')
    }
    const message = sameFolder(resolve(retainedPath), journal.restored) ? `${reason} 작업 보관 위치 ${retainedPath}` : reason
    recoveryNotices.set(join(game, maker), message)
    removeWork()
    return message
  }
  const canceled = registrationJson(game, rollbackFile)
  if (typeof canceled === 'string') return rollback(canceled)
  if (canceled !== undefined) throw new Error('되돌리기 취소 일지를 읽을 수 없습니다.')

  if (!saved.stat && (sameFolder(current, journal.original) ||
      (committed && sameFolder(current, journal.restored) && sameFolder(archive, journal.original)))) {
    removeWork()
    return
  }
  if (!sameFolder(saved, journal.original) ||
      (current.stat ? !sameFolder(current, journal.restored) : committed || !sameFolder(staged, journal.restored))) {
    throw new Error('되돌리던 제작 폴더가 바뀌었습니다. 일지와 보관 폴더를 확인하세요.')
  }

  if (!committed) {
    if (registrationHash(game, work + '/status.next') !== journal.afterStatus) throw new Error('되돌리기 상태 기록이 바뀌었습니다.')
    const problem = () => {
      const changed = changedCharacterInputs(game, maker, journal.inputs)
      if (journal.step === '06-parts' && touchEditorUnexported(game, maker)) changed.push('04-touch/base.aseprite')
      if (registrationHash(game, status) !== journal.beforeStatus || changed.length) {
        return `제작 상태나 기준 입력이 바뀌어 되돌리기를 취소했습니다. ${changed.join(' · ')}`.trim()
      }
    }
    let reason = problem()
    let published = !!current.stat
    if (!reason && !published) {
      renameSync(staged.path, current.path)
      published = true
      checkpoint?.('after-publish')
      reason = problem()
    }
    if (published) {
      const changed = changedCharacterInputs(game, stage, journal.outputs).map(path => `${journal.step}/${path}`)
      if (changed.length) {
        const files = changed.join(' · ')
        reason = reason ? `${reason} 등록할 때와 달라진 복원 파일은 ${files}입니다.`
          : `되살리던 파일이 등록할 때와 달라 되돌리기를 취소했습니다. ${files}`
      }
    }
    if (reason) {
      writeJsonAtomic(resolve(rollbackFile).path, reason)
      return rollback(reason)
    }
    renameSync(next.path, resolve(status).path)
    checkpoint?.('after-status')
  }

  // Move the actual source tree, including late saves. Leave prior attempts at their old paths.
  for (const name of readdirSync(saved.path).filter(name => characterAttempt.test(name))) {
    const target = resolve(stage + '/' + name)
    if (target.stat) throw new Error(`이전 시도를 옮길 경로가 이미 사용 중입니다. ${name}`)
    renameSync(resolve(work + '/previous/' + name).path, target.path)
  }
  const metadata = resolve(work + '/archive-inputs.json')
  if (metadata.stat) {
    const target = resolve(work + '/previous/' + characterArchiveInputs)
    if (target.stat) throw new Error(`현재 시도의 입력을 보관할 경로가 이미 사용 중입니다. ${characterArchiveInputs}`)
    renameSync(metadata.path, target.path)
  }
  if (resolve(stage + '/' + journal.archive).stat) throw new Error('현재 시도를 보관할 경로가 이미 사용 중입니다.')
  renameSync(saved.path, archive.path)
  removeWork()
}

export function publishCharacterRestore(game: string, maker: string, work: string,
  prepared: Pick<Restore, 'step' | 'archive' | 'beforeStatus' | 'inputs' | 'outputs'>, checkpoint?: CharacterEditCheckpoint) {
  const current = registrationPath(game, `${maker}/${prepared.step}`)
  const staged = registrationPath(game, `${work}/staged/${prepared.step}`)
  const afterStatus = registrationHash(game, work + '/status.next')
  if (!current.stat?.isDirectory() || !staged.stat?.isDirectory() || !afterStatus) throw new Error('되돌릴 제작 폴더를 확인하세요.')
  const journal: Restore = { version: 2, kind: 'restore', ...prepared, afterStatus, recoveryId: randomUUID(),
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
  registeredDirectoryForWrite(game, char)
  const work = `${root}/${char}`
  const folder = registrationPath(game, work)
  if (!folder.stat) return
  const owner = registrationJson(game, work + '/owner')
  if (!isRecord(owner) || owner.version !== 1 || owner.char !== char || !folderIdentity(owner) || !sameFolder(folder, owner)) {
    throw new Error('앱이 만든 캐릭터 작업 폴더인지 확인할 수 없습니다.')
  }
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
          const dir = relative(game, registeredDirectoryForWrite(game, entry.name))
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
