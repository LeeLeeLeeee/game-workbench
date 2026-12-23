import { assertMakerWritable, migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { PNG } from 'pngjs'
import type { ActionResult, AssetManifest, MakerRegistrationResult, MakerView, MaterialRegistrationPreview, MaterialRecoveryChoice, GameEntry } from '../../shared/types'
import type { RegistrationChoiceImages } from '../../shared/contracts/maker'
import { CHAR_NAME } from '../../shared/maker/spec'
import { makeDisplayName, readCharacterCopy } from '../maker/management'
import { requireMapOutputMaterials } from '../maker/mapAssetSources'
import { mapRegistrationVersionProblem } from '../../shared/maker/map'
import { readMapCompatibility } from '../maker/mapCompatibility'
import { supportsShadowFreeRoom } from '../gym/playAddon'
import { roomPictureLoader } from './mapPictures'
import { verifyRoomOutputMaterials } from '../maker/roomMaterialRevisions'
import { createMakeStore } from '../maker/store'
import { makeDir } from '../productionFiles'
import { getMake } from '../maker/usecases'
import { isRecord, readSettings, writeJsonAtomic } from '../workbench'
import { readAssetLayout } from './layout'
import { ASSET_ROLES, isAssetRole, isGameScale, type AssetRegistrationMetadata, type AssetRole } from '../../shared/contracts/assets'
import { scaleHurtboxes } from '../../shared/bodyBox'
import { registeredAsset } from './scan'
import { registeredDirectory, registeredDirectoryForWrite, requireSeparateRegistrationRoot } from './registeredDirectory'

export { registeredDirectory } from './registeredDirectory'
import { directoryExists, realInside, within } from '../infra/pathGuard'
import { sha256 } from '../infra/jsonStore'

import { changedPngPixels, compareRegistration, hasV2Registration, isStaticRegistrationStep, outputContract, registrationBytes, registrationJson, registrationPath, safeRegistrationPath } from './registrationOutput'
import { pendingRegistration, readRegistration, registrationBackups, registrationJournalPaths } from './registrationState'
import { verifyReinstallationSearch } from './registrationSearch'
import { planStaticRegistration, readMapRegistrationVersions, materialPngGuidance, unexpectedMaterialPng } from './staticRegistration'
import { applyDefaultRegistrationSettings, executeRegistration, recoverRegistration, RegistrationConflict, registrationWorkInProgress, withRegistrationLock, type RegistrationCheckpoint } from './registrationTransaction'

/** Resolve only existing, ordinary files inside this game's folder. */
export function assetFile(gamePath: string, file: string): string | null {
  const path = resolve(gamePath, file)
  if (!existsSync(path)) return null
  if (!lstatSync(path).isFile() || !realInside(path, gamePath)) {
    throw new Error('게임 폴더 안의 일반 파일만 열 수 있습니다.')
  }
  return path
}


function copyTree(gamePath: string, from: string, to: string): void {
  const stat = lstatSync(from)
  if (stat.isSymbolicLink() || !realInside(from, gamePath)) throw new Error('제작 파일에 바로가기가 있어 등록할 수 없습니다.')
  if (stat.isDirectory()) {
    mkdirSync(to, { recursive: true })
    for (const name of readdirSync(from)) {
      // Review pictures and earlier attempts (a redo's `_attempt-<n>/`) stay in the maker folder.
      if (name === 'review' || name.startsWith('_attempt-')) continue
      copyTree(gamePath, join(from, name), join(to, name))
    }
    return
  }
  if (!stat.isFile()) throw new Error('일반 제작 파일만 등록할 수 있습니다.')
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
}

/** art/make/<char>/registered.json: this make was put in the game as that asset folder (game-relative). */
const REGISTERED = 'registered.json'

export class RoomShadowAddonError extends Error {}

export function requireShadowFreeRoomAddon(game: string): void {
  if (readMapCompatibility(game).ownRoomLoader) return
  const loader = registrationBytes(game, roomPictureLoader)
  if (loader && !supportsShadowFreeRoom(loader.toString('utf8'))) {
    throw new RoomShadowAddonError('그림자 없는 방을 그리려면 새 실행 애드온이 필요합니다.')
  }
}

export function hasRoomRegistration(game: string, name: string, destination = registeredDirectory(game, name)): boolean {
  return lstatSync(destination, { throwIfNoEntry: false }) !== undefined ||
    [REGISTERED, 'registered-v2.json'].some(file => lstatSync(join(makeDir(game), name, file), { throwIfNoEntry: false }) !== undefined)
}

/** What copyTree copies from a folder, as {path inside it: sha256}; null when there is no such folder. */
function treeHashes(gamePath: string, dir: string): Map<string, string> | null {
  if (!existsSync(dir)) return null
  const out = new Map<string, string>()
  const walk = (from: string, rel: string): void => {
    const stat = lstatSync(from)
    if (stat.isSymbolicLink() || !realInside(from, gamePath)) throw new Error('제작 파일에 바로가기가 있어 등록할 수 없습니다.')
    if (stat.isDirectory()) {
      for (const name of readdirSync(from)) {
        if (name === 'review' || name.startsWith('_attempt-')) continue
        walk(join(from, name), rel ? `${rel}/${name}` : name)
      }
      return
    }
    if (stat.isFile()) out.set(rel, createHash('sha256').update(readFileSync(from)).digest('hex'))
  }
  walk(dir, '')
  return out
}

const sameTree = (a: Map<string, string> | null, b: Map<string, string> | null): boolean =>
  a !== null && b !== null && a.size === b.size && [...a].every(([file, hash]) => b.get(file) === hash)

function registeredRecord(maker: string): { files?: Record<string, string> } | null {
  try {
    const record = JSON.parse(readFileSync(join(maker, REGISTERED), 'utf8')) as unknown
    return typeof record === 'object' && record !== null ? record as { files?: Record<string, string> } : null
  } catch {
    return null
  }
}

/**
 * Whether the maker's final step is unchanged since registration. Rebuilt parts need to be put in the game again.
 * For older registrations without hashes, compare with the game's copy if it has that folder.
 */
export function registeredCurrent(gamePath: string, char: string, finalStep: string): boolean {
  try {
    const maker = join(makeDir(gamePath), char)
    const makerRel = relative(gamePath, maker)
    const configured = relative(gamePath, registeredDirectory(gamePath, char))
    if (isStaticRegistrationStep(finalStep) || finalStep === '04-touch' || finalStep === '06-parts') return registrationPreview(gamePath, char)?.state === 'current'
    const state = readRegistration(gamePath, makerRel, char, configured)
    if (state.state === 'v2') {
      const view = getMake(createMakeStore(gamePath), char, new Date().toISOString())
      const final = view?.job.steps.at(-1)
      if (!final || final.id !== finalStep || view?.job.kind !== state.record.kind) return false
      const contract = outputContract(gamePath, makerRel, char, state.record.kind, final)
      const hashes = Object.fromEntries(Object.entries(state.record.files).map(([file, owned]) => [file, owned.sha256]))
      return compareRegistration(gamePath, state.record.dir, contract, hashes).todo === 'current'
    }
    if (state.state !== 'v1' && state.state !== 'none') return false
    const made = join(maker, finalStep)
    const recorded = registeredRecord(maker)?.files
    if (recorded) {
      return sameTree(treeHashes(gamePath, made) ?? new Map(), new Map(Object.entries(recorded)))
    }
    const there = treeHashes(gamePath, join(registeredDirectory(gamePath, char), finalStep))
    return there === null || sameTree(treeHashes(gamePath, made), there)
  } catch {
    return true
  }
}

/**
 * 게임에 넣기 again for an asset this make registered (2026-11-21): only the final step folder (the parts) is replaced.
 * The 기준 그림 must be the same, so the motions made from it still fit; the folder must be as it was registered (the
 * hashes recorded then, or for an older registration one of the make's earlier results), so a hand edit made in the
 * game's copy is never overwritten. Motions, asset.json and everything else in the asset stay.
 */
function updateRegistered(gamePath: string, maker: string, destination: string, finalStep: string, picture: string | null): ActionResult {
  const registeredPicture = join(destination, '기준그림.png')
  if (picture && existsSync(registeredPicture) && !readFileSync(picture).equals(readFileSync(registeredPicture))) {
    throw new Error('이미 등록한 에셋의 기준 그림이 이 제작 결과와 다릅니다. 등록한 동작이 맞지 않게 되므로 덮어쓰지 않았습니다.')
  }
  const target = join(destination, finalStep)
  const made = treeHashes(gamePath, join(maker, finalStep))
  if (made === null) throw new Error('완성한 제작 결과 폴더를 찾을 수 없습니다.')
  const there = treeHashes(gamePath, target)
  const previous = registeredRecord(maker)
  const recorded = previous?.files
  const record = { ...previous, version: 1, updatedAt: new Date().toISOString(), files: Object.fromEntries(made) }
  if (sameTree(made, there)) {
    if (recorded && !sameTree(made, new Map(Object.entries(recorded)))) writeJsonAtomic(join(maker, REGISTERED), record)
    return { ok: true }
  }
  const earlier = (): boolean => readdirSync(join(maker, finalStep)).filter((name) => name.startsWith('_attempt-'))
    .some((name) => sameTree(treeHashes(gamePath, join(maker, finalStep, name)), there))
  const untouched = there === null || (recorded ? Object.entries(recorded).every(([file, hash]) => there.get(file) === hash) : earlier())
  if (!untouched) throw new Error('등록 에셋의 부위 파일이 등록한 뒤 바뀌었습니다(Aseprite 손질 등). 손질을 지키려고 덮어쓰지 않았습니다.')
  const staging = join(destination, `.update-${randomUUID()}`)
  const old = join(destination, `.replaced-${randomUUID()}`)
  try {
    copyTree(gamePath, join(maker, finalStep), staging)
    if (there !== null) renameSync(target, old)
    renameSync(staging, target)
  } catch (error) {
    if (!existsSync(target) && existsSync(old)) renameSync(old, target)
    rmSync(staging, { recursive: true, force: true })
    throw error
  }
  rmSync(old, { recursive: true, force: true })
  writeJsonAtomic(join(maker, REGISTERED), record)
  return { ok: true }
}

/**
 * Whether the asset folder named `char` was put there by this make: the record registerMake writes or, for a
 * registration from before that record, this make's final PNGs unchanged in it. null: no such folder yet.
 * Otherwise the name is taken by another asset, and 게임에 넣기 refuses to overwrite it.
 */
export function registeredFromMake(gamePath: string, char: string, outputs: readonly string[]): boolean | null {
  let destination: string
  try {
    destination = registeredDirectory(gamePath, char)
  } catch {
    return null
  }
  const maker = join(makeDir(gamePath), char)
  const state = readRegistration(gamePath, relative(gamePath, maker), char, relative(gamePath, destination))
  if (state.state === 'v2') return true
  if (state.state !== 'v1' && state.state !== 'none') return false
  if (!existsSync(destination)) return null
  try {
    const record = JSON.parse(readFileSync(join(maker, REGISTERED), 'utf8')) as { asset?: unknown; dir?: unknown }
    if (record.asset === char && record.dir === relative(gamePath, destination)) return true
  } catch { /* no record: compare the pictures */ }
  const pictures = outputs.filter((file) => file.endsWith('.png') && !file.includes('/review/') && !file.includes('\\'))
  return pictures.length > 0 && pictures.every((file) => {
    const mine = join(maker, file)
    const theirs = join(destination, file)
    return existsSync(mine) && existsSync(theirs) && readFileSync(mine).equals(readFileSync(theirs))
  })
}

const recoveryProblems = new Map<string, { reason: string; conflict?: MaterialRegistrationPreview['conflict'] }>()

function runAssetRecovery(gamePath: string, maker: string, char: string, journal: string, choice?: MaterialRecoveryChoice) {
  const key = join(gamePath, journal)
  try {
    const result = recoverRegistration(gamePath, maker, char, journal, choice)
    recoveryProblems.delete(key)
    return result
  } catch (error) {
    recoveryProblems.set(key, {
      reason: error instanceof Error ? error.message : String(error),
      conflict: error instanceof RegistrationConflict ? error.conflict : undefined
    })
    throw error
  }
}

export function recoverAssetRegistrations(games: readonly Pick<GameEntry, 'path'>[]) {
  for (const { path: game } of games) {
    if (!directoryExists(game)) {
      console.info('게임 폴더가 없어 중단된 등록 복구를 건너뜁니다.', game)
      continue
    }
    try {
      for (const path of registrationJournalPaths(game)) {
        try {
          const raw = registrationJson(game, path)
          if (!isRecord(raw) || raw.migration || raw.state === 'complete' || raw.state === 'restored' || !safeRegistrationPath(raw.maker)) continue
          const char = raw.maker.split('/').at(-1)!
          if (!CHAR_NAME.test(char) || relative(game, join(makeDir(game), char)) !== raw.maker) continue
          runAssetRecovery(game, raw.maker, char, path)
        } catch (error) {
          console.warn('중단된 등록을 자동으로 복구하지 못했습니다.', join(game, path), error instanceof Error ? error.message : error)
        }
      }
    } catch (error) {
      console.warn('등록 일지 폴더를 읽지 못했습니다.', game, error)
    }
  }
}

export function registrationPreview(gamePath: string, char: string, loaded?: Omit<MakerView, 'runCommands'>): MaterialRegistrationPreview | undefined {
  const view = loaded ?? getMake(createMakeStore(gamePath), char, new Date().toISOString())
  if (!view || !hasV2Registration(view.job.kind, view.job.steps.at(-1)?.id)) return undefined
  try {
    const maker = view.dir
    requireSeparateRegistrationRoot(gamePath)
    const waiting = pendingRegistration(gamePath, maker)
    if (waiting) {
      const journal = registrationJson(gamePath, waiting)
      if (isRecord(journal) && journal.maker === maker && safeRegistrationPath(journal.dir)) {
        if (registrationWorkInProgress(gamePath, maker, journal.dir)) {
          return { state: 'blocked', dir: journal.dir, files: [], reason: '다른 앱에서 등록 작업을 진행 중입니다.' }
        }
        const problem = recoveryProblems.get(join(gamePath, waiting))
        return { state: 'recovery-needed', dir: journal.dir, files: [], journal: waiting,
          reason: problem?.reason ?? `중단된 등록 작업이 있습니다: ${waiting}`, conflict: problem?.conflict }
      }
    }
    const dir = relative(gamePath, registeredDirectory(gamePath, char))
    const extra = view.job.kind === 'material' && unexpectedMaterialPng(gamePath, view)
    if (extra) return { state: 'blocked', dir, files: [], reason: extra, guidance: materialPngGuidance }
    if (registrationWorkInProgress(gamePath, maker, dir)) {
      return { state: 'blocked', dir, files: [], reason: '다른 앱에서 등록 작업을 진행 중입니다.' }
    }
    return planStaticRegistration(gamePath, view, dir).preview
  } catch (error) {
    return { state: 'blocked', dir: '', files: [], reason: error instanceof Error ? error.message : String(error) }
  }
}

export function registrationChoiceImages(game: string, char: string, path: string, approval: string): RegistrationChoiceImages | null {
  if (!CHAR_NAME.test(char) || !path.endsWith('.png')) return null
  const view = getMake(createMakeStore(game), char, new Date().toISOString())
  if (!view) return null
  const preview = registrationPreview(game, char, view)
  if (!preview) return null
  const bulkChoice = (preview.approval === approval || preview.keepApproval === approval) && preview.choicePaths?.includes(path)
  const fileChoice = preview.fileChoices?.token === approval && preview.fileChoices.files.some(file => file.path === path)
  if (!bulkChoice && !fileChoice) return null
  const current = registrationBytes(game, preview.dir + '/' + path)
  const next = registrationBytes(game, view.dir + '/' + path)
  if (!current || !next) return null
  const images: RegistrationChoiceImages = {
    game: 'data:image/png;base64,' + current.toString('base64'),
    maker: 'data:image/png;base64,' + next.toString('base64')
  }
  const changedPixels = changedPngPixels(current, next)
  return changedPixels === undefined ? images : { ...images, changedPixels }
}

export function restoreAssetRegistration(gamePath: string, char: string, choice?: MaterialRecoveryChoice): ActionResult & { message?: string } {
  try {
    if (!CHAR_NAME.test(char)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
    const maker = relative(gamePath, join(makeDir(gamePath), char))
    assertMakerWritable(gamePath, maker)
    const journal = pendingRegistration(gamePath, maker)
    if (!journal) throw new Error('복원할 등록 일지를 찾을 수 없습니다.')
    const result = runAssetRecovery(gamePath, maker, char, journal, choice)
    if (!result.editorSaves.length) return { ok: true }
    const prefix = result.keptEditedFile ? '게임에서 변경한 파일을 유지했습니다. ' : ''
    return { ok: true, message: `${prefix}복원 중 발견한 외부 저장본의 보관 위치: ${result.editorSaves.join(', ')}` }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export function setRegisteredAssetMetadata(game: string, name: string, metadata: AssetRegistrationMetadata): ActionResult {
  try {
    const { role, gameScale } = metadata
    if (role !== undefined && !isAssetRole(role)) throw new Error('게임에서 쓰는 역할을 고르세요.')
    if (gameScale !== undefined && !isGameScale(gameScale)) throw new Error('게임 배율은 0보다 커야 합니다.')
    const asset = registeredAsset(game, name)
    if (!asset || !['character', 'prop', 'item'].includes(asset.kind)) throw new Error('역할을 지정할 에셋을 찾을 수 없습니다.')
    if (gameScale !== undefined && asset.kind !== 'character') throw new Error('캐릭터의 게임 배율만 바꿀 수 있습니다.')
    const dir = relative(game, asset.dir)
    return withRegistrationLock(game, undefined, dir, () => {
      if (migrationReservation(game, { dir })) throw new Error(migrationBusyText)
      const pending = pendingRegistration(game, undefined, dir)
      if (pending) throw new Error(pending)
      const file = dir + '/asset.json'
      const previous = registrationJson(game, file)
      if (previous !== undefined && (!isRecord(previous) || previous.version !== 1)) {
        throw new Error('asset.json의 형식을 확인하세요.')
      }
      const manifest = previous ?? { version: 1, kind: asset.kind, motions: {} }
      const ratio = gameScale === undefined ? 1 : gameScale / (isGameScale(manifest.gameScale) ? manifest.gameScale : 1)
      const motions = ratio === 1 || !isRecord(manifest.motions) ? manifest.motions : Object.fromEntries(Object.entries(manifest.motions).map(([motion, saved]) =>
        [motion, isRecord(saved) && Array.isArray(saved.hurtboxes) ? { ...saved, hurtboxes: scaleHurtboxes(saved.hurtboxes, ratio) } : saved]))
      writeJsonAtomic(registrationPath(game, file).path, {
        ...manifest,
        ...(motions === undefined ? {} : { motions }),
        ...(role === undefined ? {} : { role }),
        ...(gameScale === undefined ? {} : { gameScale }),
      }, false)
      return { ok: true }
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

type RegisterOptions = {
  approval?: string
  metadata?: AssetRegistrationMetadata
  beforeWrite?: () => void
  checkpoint?: (point: RegistrationCheckpoint) => void
}

/**
 * A copy (새 이름으로 복사) made to move its source's role takes it when it is put in the game with that role: the source's
 * asset.json, in the folder recorded at the copy, loses it, so the game has one 주인공. A failure here is told, never undoes
 * the registration.
 */
function moveCopiedRole(game: string, char: string, role: AssetRole): string | undefined {
  const copy = readCharacterCopy(game, char)
  if (!copy || copy.role !== role) return
  try {
    const asset = registeredAsset(game, copy.from)
    if (!asset) return
    const dir = relative(game, asset.dir)
    // Only the registered asset the copy was made from, not one of the same name found elsewhere since.
    if (copy.fromDir !== dir) return `${copy.from}의 등록 폴더가 복사할 때와 달라 역할을 옮기지 않았습니다. 필요하면 에셋 화면에서 역할을 고치세요.`
    return withRegistrationLock(game, undefined, dir, () => {
      if (migrationReservation(game, { dir })) throw new Error(migrationBusyText)
      const pending = pendingRegistration(game, undefined, dir)
      if (pending) throw new Error(pending)
      const file = dir + '/asset.json'
      const manifest = registrationJson(game, file)
      if (!isRecord(manifest) || manifest.version !== 1 || manifest.role !== role) return undefined
      const { role: _moved, ...rest } = manifest
      writeJsonAtomic(registrationPath(game, file).path, rest, false)
      const title = typeof manifest.displayName === 'string' && manifest.displayName.trim() ? manifest.displayName : copy.from
      return `${title}의 역할(${ASSET_ROLES[role]})을 이 에셋으로 옮겼습니다. ${title}에는 이제 역할이 없습니다.`
    })
  } catch (error) {
    return `${copy.from}의 역할을 비우지 못했습니다: ${error instanceof Error ? error.message : String(error)}`
  }
}

/** Copy a finished result, leaving the maker's request, layers and history intact. */
export function registerMake(gamePath: string, char: string, options?: RegisterOptions): MakerRegistrationResult {
  const result = registerMakeOnce(gamePath, char, options)
  const role = options?.metadata?.role
  if (!result.ok || !isAssetRole(role)) return result
  const moved = moveCopiedRole(gamePath, char, role)
  return moved ? { ...result, notice: [result.notice, moved].filter(Boolean).join(' ') } : result
}

function registerMakeOnce(gamePath: string, char: string, options?: RegisterOptions): MakerRegistrationResult {
  try {
    if (!CHAR_NAME.test(char)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
    const maker = `art/make/${char}`
    assertMakerWritable(gamePath, maker)
    let statusHash: string | undefined
    const store = createMakeStore(gamePath, (name, bytes) => {
      if (name === char && statusHash === undefined) statusHash = sha256(bytes)
    })
    const destination = registeredDirectoryForWrite(gamePath, char)
    const dir = relative(gamePath, destination)
    if (migrationReservation(gamePath, { dir })) throw new Error(migrationBusyText)
    const spec = store.readSpec(char)
    const metadata: AssetRegistrationMetadata = {}
    if (spec?.kind && ['character', 'prop', 'item'].includes(spec.kind) && isAssetRole(options?.metadata?.role)) metadata.role = options.metadata.role
    if (spec?.kind === 'character' && isGameScale(options?.metadata?.gameScale)) metadata.gameScale = options.metadata.gameScale
    const requireRegistrableMap = () => {
      if (spec?.kind !== 'map') return
      requireShadowFreeRoomAddon(gamePath)
      const { reason } = readMapRegistrationVersions(gamePath, relative(gamePath, join(makeDir(gamePath), char)), dir, spec.map)
      if (reason) throw new Error(reason)
    }
    requireRegistrableMap()
    const view = getMake(store, char, new Date().toISOString())
    if (!view || view.fileProblem || view.stale || view.job.broken || !view.job.started || view.job.steps.some((s) => s.state !== 'done' || s.waiting !== null)) {
      throw new Error('모든 제작 단계와 확인을 마친 뒤 등록할 수 있습니다.')
    }
    const stalePreview = '등록 미리보기가 바뀌었습니다. 갱신된 경로와 변경 내용을 확인하세요.'
    if (hasV2Registration(view.job.kind, view.job.steps.at(-1)?.id)) {
      const { preview, transaction, roomOutput } = planStaticRegistration(gamePath, view, dir, statusHash, options?.approval, metadata)
      if (options?.approval !== undefined && (!transaction || (preview.approval ?? preview.revision) !== options.approval)) {
        throw new Error(!transaction && preview.reason ? `${stalePreview} ${preview.reason}` : stalePreview)
      }
      if (preview.state !== 'current' && (!transaction || (preview.approval && preview.approval !== options?.approval))) {
        if (preview.state === 'migrate' && preview.approval) {
          return { ok: false, message: '등록 미리보기에서 경로를 확인한 뒤 ‘등록 기록 이전’을 눌러 승인하세요.', nextAction: 'migrate-registration' }
        }
        if (preview.approval) {
          const reason = (preview.replacesPreserved || preview.replacesReferencedPose) ? ` ${preview.reason ?? ''}` : ''
          throw new Error(`등록 미리보기에서 경로와 근거를 확인한 뒤 승인하세요.${reason}`)
        }
        return { ok: false, message: preview.reason ?? '등록 미리보기를 확인하세요.',
          ...(preview.nextAction === 'restore-character-basis' ? { nextAction: preview.nextAction } : {}) }
      }
      if (preview.state === 'current' && readSettings(gamePath).characterDir !== null) return { ok: true }
      return withRegistrationLock(gamePath, view.dir, dir, () => {
        if (registeredDirectory(gamePath, char) !== destination) throw new Error('등록 폴더 설정이 바뀌었습니다.')
        if (preview.state === 'reinstall') verifyReinstallationSearch(gamePath, char)
        options?.beforeWrite?.()
        if (!transaction) {
          requireRegistrableMap()
          applyDefaultRegistrationSettings(gamePath, dir)
          return { ok: true }
        }
        requireRegistrableMap()
        if (roomOutput) {
          const reason = mapRegistrationVersionProblem(roomOutput, readMapCompatibility(gamePath))
          if (reason) throw new Error(reason)
          requireMapOutputMaterials(store, char)
          const rendered = verifyRoomOutputMaterials(gamePath, roomOutput)
          if (rendered) transaction.record.roomMaterials = rendered
          else delete transaction.record.roomMaterials
        }
        executeRegistration(gamePath, transaction, options?.checkpoint)
        const backups = registrationBackups(transaction.record, transaction.record.transactionId)
        const notice = [preview.partMotionNotice, preview.directionMotionNotice].filter(Boolean).join(' ')
        return { ok: true, ...(backups.length ? { backups } : {}), ...(notice ? { notice } : {}) }
      })
    }
    if (options?.approval !== undefined) throw new Error(stalePreview)
    return withRegistrationLock(gamePath, view.dir, dir, () => {
      if (registeredDirectory(gamePath, char) !== destination) throw new Error('등록 폴더 설정이 바뀌었습니다.')
      requireRegistrableMap()
      return registerLegacy(gamePath, char, view, destination, metadata)
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error),
      ...(error instanceof RoomShadowAddonError && { addonOutdated: true }) }
  }
}

function registerLegacy(gamePath: string, char: string, view: Omit<MakerView, 'runCommands'>, destination: string, metadata: AssetRegistrationMetadata): MakerRegistrationResult {
  let staging: string | null = null
  let created: string | null = null
  try {
    const maker = join(gamePath, view.dir)
    const final = view.job.steps.at(-1)!
    const state = readRegistration(gamePath, view.dir, char, relative(gamePath, destination))
    if (state.state === 'v2' || state.state === 'removed') throw new Error('이 종류의 v2 재등록을 아직 지원하지 않습니다.')
    if ('reason' in state) throw new Error(state.reason)
    if (existsSync(destination)) {
      if (registeredFromMake(gamePath, char, final.outputs.map((o) => o.file)) !== true) throw new Error('같은 ID의 등록 에셋이 이미 있습니다. 기존 파일을 덮어쓰지 않았습니다.')
      const kept = view.job.kind === 'character' ? assetFile(gamePath, join(maker, final.id, final.id === '04-touch' ? 'base.png' : 'recompose.png')) : null
      return updateRegistered(gamePath, maker, destination, final.id, kept)
    }
    const root = dirname(destination)
    mkdirSync(root, { recursive: true })
    staging = join(root, `.register-${randomUUID()}`)
    mkdirSync(staging)
    // The character's rig refers to sibling parts/ and layers/; keep that folder structure.
    const finalDir = join(maker, final.id)
    if (existsSync(finalDir)) copyTree(gamePath, finalDir, join(staging, final.id))
    const files = final.outputs.map((o) => o.file).filter((file) => !file.includes('/review/') && !file.includes('\\'))
    for (const file of files) {
      const from = assetFile(gamePath, join(maker, file))
      if (!from || !within(from, resolve(maker), false)) throw new Error(`완성 파일을 찾을 수 없습니다: ${file}`)
      copyTree(gamePath, from, join(staging, relative(maker, from)))
    }
    if (view.job.kind === 'character') {
      // With parts, the recomposed parts are the 기준 그림; a character without parts ends at its confirmed 04 picture.
      const parts = final.id !== '04-touch'
      const picture = assetFile(gamePath, join(maker, final.id, parts ? 'recompose.png' : 'base.png'))
      if (!picture) throw new Error(parts ? '다시 합친 기준 그림을 찾을 수 없습니다.' : '확정한 픽셀 그림을 찾을 수 없습니다.')
      copyFileSync(picture, join(staging, '기준그림.png'))
    }
    const originalLayout = readAssetLayout(maker)
    if (originalLayout.issue) throw new Error(originalLayout.issue)
    const manifest: AssetManifest = { version: 1, kind: view.job.kind, displayName: makeDisplayName(gamePath, char),
      palette: view.spec.criteria.palette, ...metadata, motions: {} }
    for (const name of readdirSync(staging).filter((file) => file.endsWith('.png') && !file.endsWith('_n.png'))) {
      const key = name.slice(0, -4)
      const image = PNG.sync.read(readFileSync(join(staging, name)))
      manifest.motions[key] = originalLayout.motions[key] ?? { frameWidth: image.width, frameHeight: image.height, frameCount: 1 }
    }
    if (Object.keys(manifest.motions).length === 0) throw new Error('등록할 완성 PNG가 없습니다.')
    writeJsonAtomic(join(staging, 'asset.json'), manifest)
    renameSync(staging, destination)
    staging = null
    created = destination
    writeJsonAtomic(join(maker, REGISTERED), { version: 1, asset: char, dir: relative(gamePath, destination), at: new Date().toISOString(),
      files: Object.fromEntries(treeHashes(gamePath, join(destination, final.id)) ?? []) })
    applyDefaultRegistrationSettings(gamePath)
    return { ok: true }
  } catch (error) {
    if (created) rmSync(created, { recursive: true, force: true })
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true })
  }
}
