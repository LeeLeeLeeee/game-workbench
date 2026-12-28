import { buildSetPlan, persistSet } from './aixelEffectSetImport'
import { buildValueEffectPlan, persistValueEffect } from './aixelValueImport'
import { migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { realpathSync } from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import type { AixelImportAnswer, AixelImportApply, AixelImportChoice, AixelImportPlan, AixelImportResult } from '../../shared/aixelImport'
import { readPalette } from './scan'
import { isAssetRole, isGameScale } from '../../shared/contracts/assets'
import { writeJsonAtomic } from '../infra/jsonStore'
import { directoryExists } from '../infra/pathGuard'
import { identityBelongsHere, readGameIdentity } from '../gameIdentity'
import { isRecord, readSettings } from '../workbench'
import { giveFirstControls } from '../characterSettings'
import { aixelAssetName, aixelBundleHeader, aixelEffectName, interruptedBundles, listedBundle, readAixelBundle, type AixelBundle } from './aixelBundle'
import type { AixelInstallResult } from './aixelFiles'
import { getGameMake, productionSettings } from '../productionFiles'
import { RejoinRequired } from './aixelRejoin'
import { buildCharacterPlan, persistCharacter } from './aixelCharacterImport'
import { buildKindPlan, persistKind } from './aixelKindImport'
import { buildTilePlan, persistTileKind } from './aixelTileImport'
import { aixelMaker, aixelMakerAsset } from './aixelInstalled'
import { fileHash } from './aixelMerge'
import {
  readImage, registrationBytes, registrationJson, registrationPath, safeRegistrationPath
} from './registrationOutput'
import { pendingRegistration, REGISTRATION_MARKER, registrationJournalPaths } from './registrationState'
import { recoverRegistration, withRegistrationLock, type RegistrationCheckpoint } from './registrationTransaction'

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
const failed = (why: string): AixelImportResult => ({ status: 'failed', why, unchanged: true })

function buildPlan(folder: string, game: string, bundle: AixelBundle, rejoins?: AixelImportApply['rejoins']) {
  if (bundle.kind === 'effect-set') return { kind: 'set' as const, context: buildSetPlan(folder, game, bundle) }
  if (bundle.kind === 'background') throw new Error('배경은 방에서 놓습니다. 방의 「방 그림」에서 고르세요.')
  if (bundle.kind === 'ui') throw new Error('UI 한 벌은 「방」의 「게임 화면」에서 골라 놓습니다.')
  return bundle.kind === 'character'
    ? { kind: 'character' as const, context: buildCharacterPlan(folder, game, bundle, rejoins) }
    : 'materials' in bundle ? { kind: 'tile' as const, context: buildTilePlan(folder, game, bundle) }
      : bundle.kind === 'effect' && bundle.mode !== 'sheet'
        ? { kind: 'values' as const, context: buildValueEffectPlan(folder, game, bundle) }
        : { kind: 'other' as const, context: buildKindPlan(folder, game, bundle) }
}

function recoveryAsset(game: string, path: string, id: string) {
  const journal = registrationJson(game, path)
  return isRecord(journal) && journal.kind === 'effect' ? aixelEffectName(id) : aixelAssetName(id)
}

function recover(game: string, id: string) {
  if (migrationReservation(game, { assetId: id })) throw new Error(migrationBusyText)
  const maker = aixelMaker(id)
  const pending = pendingRegistration(game, maker)
  if (pending) recoverRegistration(game, maker, recoveryAsset(game, pending, id), pending)
}

export function recoverAixelImports(game: string): { assetId: string; state: 'complete' | 'restored' }[] {
  const recovered: { assetId: string; state: 'complete' | 'restored' }[] = []
  if (!directoryExists(game)) {
    console.info('게임 폴더가 없어 중단된 aixel 가져오기 복구를 건너뜁니다.', game)
    return recovered
  }
  for (const path of registrationJournalPaths(game)) {
    try {
      const journal = registrationJson(game, path)
      if (!isRecord(journal) || journal.migration || journal.state === 'complete' || journal.state === 'restored' ||
          typeof journal.maker !== 'string') continue
      const assetId = aixelMakerAsset(journal.maker)
      if (!assetId) continue
      const { state } = recoverRegistration(game, journal.maker, recoveryAsset(game, path, assetId), path)
      recovered.push({ assetId, state })
    } catch (error) {
      console.warn('중단된 aixel 가져오기를 복구하지 못했습니다.', join(game, path), errorText(error))
    }
  }
  return recovered
}

function bundleIds(bundle: AixelBundle): string[] {
  return [bundle.source.assetId, ...(bundle.kind === 'effect-set' ? bundle.members.keys() : [])]
}

function comparisonSnapshot(built: ReturnType<typeof buildPlan>, manifestHash: string | null) {
  const { context } = built
  const files = built.kind === 'set'
    ? [built.context.setCheck, ...built.context.members.flatMap(member => member.context.checks)]
    : built.context.checks
  return { bundleHash: context.bundle.hash, manifestHash, files: Array.from(new Map(files.map(file => [file.path, file])).values()) }
}

function staleComparison(before: AixelImportApply['comparison'], after: ReturnType<typeof comparisonSnapshot>): AixelImportResult {
  const retry = '계획을 다시 읽으세요.'
  const changes: string[] = []
  if (!isRecord(before) || !Array.isArray(before.files)) {
    return { status: 'stale', why: '계획을 본 뒤 게임 파일이나 묶음이 바뀌었습니다. ' + retry }
  }
  if (before.manifestHash !== after.manifestHash) changes.push('aixel 묶음의 export.json 변경')
  else if (before.bundleHash !== after.bundleHash) changes.push('aixel 묶음 내용 변경')
  const old = new Map(before.files.filter(file => isRecord(file) && typeof file.path === 'string')
    .map(file => [file.path, file.hash]))
  const current = new Map(after.files.map(file => [file.path, file.hash]))
  const gameChanges = [...new Set([...old.keys(), ...current.keys()])].flatMap(path => {
    const from = old.get(path) ?? null
    const to = current.get(path) ?? null
    return from === to ? [] : [path + (from === null ? ' 추가' : to === null ? ' 삭제' : ' 변경')]
  })
  changes.push(...gameChanges.slice(0, 8))
  if (gameChanges.length > 8) changes.push('그 외 ' + (gameChanges.length - 8) + '개')
  return { status: 'stale', why: changes.length ? changes.join(' · ') + '. ' + retry : '비교 결과가 바뀌었습니다. ' + retry,
    gameChanged: gameChanges.length > 0 }
}

export type ImportReceiver = Pick<import('../../shared/types').GameEntry, 'id' | 'aixelLibrary'> & { libraryId?: string }

function checkGameArt(game: string, bundle: Extract<AixelBundle, { kind: 'character' }>) {
  if (!bundle.targetCamera) return
  getGameMake(productionSettings(game))
  if (bundle.smooth) return
  const { palette, paletteIssue } = readPalette(game, readSettings(game).palette)
  if (paletteIssue) throw new Error('게임 팔레트를 확인하세요. ' + paletteIssue)
  if (!palette) return
  const allowed = new Set(palette.map(color => Number.parseInt(color.slice(1), 16)))
  const models = new Set(Array.from(bundle.motions.values()).filter(({ motion }) => motion.pictureSource).map(({ path }) => path))
  for (const [path, bytes] of bundle.inputs) {
    if (models.has(path)) continue
    const { data } = readImage(bytes, path)
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue
      const rgb = data[i] << 16 | data[i + 1] << 8 | data[i + 2]
      if (!allowed.has(rgb)) throw new Error(path + '에 현재 게임 팔레트 밖 색이 있습니다. 색을 맞춘 뒤 다시 보내세요.')
    }
  }
}

function checkReceiver(folder: string, game: string, bundle: AixelBundle, receiver?: ImportReceiver): string | undefined {
  if (receiver?.libraryId && receiver.libraryId !== bundle.source.libraryId) throw new Error('보관함과 묶음의 출처가 다릅니다.')
  const target = 'targetProfile' in bundle ? bundle.targetProfile : undefined
  if (receiver?.libraryId && !target && bundle.profile && bundle.profile.gameId !== receiver.id) throw new Error('다른 게임에 보낸 묶음입니다.')
  if (bundle.kind !== 'character' && !target) return
  const identity = receiver ? undefined : readGameIdentity(game)
  const id = receiver?.id ?? (identity && identityBelongsHere(identity.folder, game) ? identity.id : undefined)
  if (target && !id) throw new Error('받는 게임을 확인할 수 없습니다. 먼저 Workbench에 게임을 등록하세요.')
  if (target && target.gameId !== id) throw new Error('다른 게임에 보낸 묶음입니다.')
  if (!target && basename(dirname(dirname(folder))) === 'exports-by-game') throw new Error('받는 게임 표시가 없는 묶음입니다.')
  if (!id && !receiver) {
    if (bundle.profile) return '옛 묶음의 제작 게임(' + bundle.profile.gameId + ')과 현재 게임이 같은지 확인하지 못했습니다. Workbench에 게임을 등록하면 확인할 수 있습니다.'
    return
  }
  if (!target && bundle.profile && bundle.profile.gameId !== id) throw new Error('다른 게임에 보낸 묶음입니다.')
  if (!safeRegistrationPath(id) || id.includes('/') || (receiver && !receiver.aixelLibrary)) throw new Error('받는 게임과 라이브러리를 확인하세요.')
  const library = receiver?.aixelLibrary ? realpathSync(receiver.aixelLibrary) : target ? dirname(dirname(dirname(folder))) : dirname(dirname(folder))
  const dedicated = join(library, 'exports-by-game', id, bundle.source.assetId)
  const previous = () => interruptedBundles(library, id).get(bundle.source.assetId)?.folder
  if (target) {
    if (folder !== dedicated && folder !== previous()) throw new Error('묶음 경로와 받는 게임이 다릅니다.')
    if (bundle.kind === 'character') checkGameArt(game, bundle)
    return
  }
  if (folder.startsWith(join(library, 'exports-by-game') + sep)) throw new Error('받는 게임 표시가 없는 묶음입니다.')
  let latest: unknown
  try { latest = registrationJson(library, 'exports-by-game/' + id + '/' + bundle.source.assetId + '/export.json') }
  catch (error) { if (!(error instanceof SyntaxError)) throw error }
  if (listedBundle(latest, bundle.source.assetId, id) || previous()) {
    throw new Error('이 게임에 새로 보낸 묶음이 있습니다. 목록을 다시 읽어 주세요.')
  }
}

export function planAixelImport(bundle: string, game: string, receiver?: ImportReceiver, rejoins?: AixelImportApply['rejoins']): AixelImportPlan {
  let origin: ReturnType<typeof readAixelBundle> | undefined
  let header: ReturnType<typeof aixelBundleHeader> = null
  try {
    const folder = realpathSync(bundle)
    const bytes = registrationBytes(folder, 'export.json')
    const manifest: unknown = bytes ? JSON.parse(bytes.toString('utf8')) : null
    header = aixelBundleHeader(folder, manifest)
    origin = readAixelBundle(folder, manifest)
    const warning = checkReceiver(folder, game, origin, receiver)
    for (const id of bundleIds(origin)) recover(game, id)
    const built = buildPlan(folder, realpathSync(game), origin, rejoins)
    const plan: AixelImportPlan = built.context.plan
    if (warning) plan.notes = [...(plan.notes ?? []), warning]
    return { ...plan, comparison: comparisonSnapshot(built, fileHash(bytes)) }
  } catch (error) {
    const pending = error instanceof RejoinRequired
    return { status: pending ? 'update' : 'blocked', why: pending ? null : errorText(error), planHash: '', bundle,
      ...(pending && { rejoin: error.prompt }), kind: header?.kind ?? 'character',
      source: header?.source ?? { type: 'asset-tool', libraryId: '', assetId: '', exportVersion: 0 },
      name: header?.name ?? basename(bundle), exportedAt: header?.exportedAt ?? null, installed: null,
      ...(!origin && { unreadableBundle: true }),
      bundleSummary: { base: null, motions: [], colors: 0 }, choices: [], motions: [], files: [],
      gameKeeps: null, suggested: null }
  }
}

function validAnswer(choice: AixelImportChoice, answer: AixelImportAnswer | undefined) {
  if (!answer || answer.kind !== choice.kind) return false
  switch (answer.kind) {
    case 'file': return answer.pick === 'take-bundle' ||
      (answer.pick === 'keep-game' && choice.kind === 'file' && !choice.keepGameDisabledReason)
    case 'item-made-for': return answer.pick === 'keep-game' || answer.pick === 'take-bundle'
    case 'item-poses': return answer.pick === 'delete' ||
      (answer.pick === 'keep' && choice.kind === 'item-poses' && !choice.keepGameDisabledReason)
    case 'effect-sheet': return choice.kind === 'effect-sheet' && !choice.disabledReason && answer.pick === 'update'
    case 'hand': return answer.pick === 'take-bundle' ||
      (answer.pick === 'keep-game' && choice.kind === 'hand' && !choice.keepGameDisabledReason)
    case 'removed-trail':
    case 'removed-direction':
    case 'removed-motion': return answer.pick === 'keep' || answer.pick === 'delete'
    case 'lost-frames':
      if (answer.pick === 'keep-game') return choice.kind === 'lost-frames' && !choice.keepGameDisabledReason
      if (answer.pick === 'drop') return true
      if (answer.pick !== 'move' || choice.kind !== 'lost-frames' || !isRecord(answer.moves)) return false
      return Object.keys(answer.moves).length === choice.values.length && choice.values.every(({ id }) => {
        const value = answer.moves[id]
        return Object.hasOwn(answer.moves, id) && Number.isSafeInteger(value) && value >= 0 && value < choice.bundleFrames
      })
  }
}

function apply(gameFolder: string, request: AixelImportApply, checkpoint?: (point: RegistrationCheckpoint) => void, receiver?: ImportReceiver): AixelInstallResult {
  let folder: string
  let game: string
  let bundle: ReturnType<typeof readAixelBundle>
  try {
    folder = realpathSync(request.bundle)
    game = realpathSync(gameFolder)
    bundle = readAixelBundle(folder)
    checkReceiver(folder, game, bundle, receiver)
  } catch (error) { return { status: 'stale', why: errorText(error) } }
  try {
    for (const id of bundleIds(bundle)) recover(game, id)
    return withRegistrationLock(game, undefined, undefined, () => {
      for (const id of bundleIds(bundle)) {
        if (migrationReservation(game, { assetId: id })) throw new Error(migrationBusyText)
        if (pendingRegistration(game, aixelMaker(id))) throw new Error('중단된 가져오기를 복원하려면 다시 시도하세요.')
      }
      let built: ReturnType<typeof buildPlan>
      try { built = buildPlan(folder, game, bundle, request.rejoins) } catch (error) {
        return { status: 'stale', why: error instanceof RejoinRequired && request.rejoins
          ? '게임 파일이나 묶음이 바뀌었습니다. 이름이 같은 동작을 다시 고르세요.' : errorText(error) }
      }
      const { context } = built
      const { plan } = context
      if (plan.planHash !== request.planHash) {
        return staleComparison(request.comparison, comparisonSnapshot(built, fileHash(registrationBytes(folder, 'export.json'))))
      }
      if (plan.status === 'same') {
        if (built.kind === 'other' && built.context.plan.refreshDoorSet) {
          const { previous, aixelDoorSet, dir } = built.context
          const path = registrationPath(game, dir + '/' + REGISTRATION_MARKER).path
          writeJsonAtomic(path, { ...(isRecord(previous?.marker) ? previous.marker : {}), aixelDoorSet }, false)
        }
        return { status: 'already-installed', dir: context.dir, asset: context.gameAsset, from: bundle.source.exportVersion,
          to: bundle.source.exportVersion, received: [], kept: [] }
      }
      const submitted: AixelImportApply['answers'] = isRecord(request.answers) ? request.answers : {}
      const answers: AixelImportApply['answers'] = {}
      const missing: string[] = []
      for (const choice of plan.choices) {
        if (choice.kind === 'effect-sheet' && choice.withBundleOnly?.every(id => submitted[id]?.pick === 'keep-game')) continue
        if (validAnswer(choice, submitted[choice.id])) answers[choice.id] = submitted[choice.id]
        else if (choice.kind === 'item-made-for' && submitted[choice.id] === undefined) answers[choice.id] = { kind: 'item-made-for', pick: 'keep-game' }
        else if (choice.kind === 'file' && (choice.propLayers || choice.effectLayers || choice.tileMotion) && submitted[choice.id] === undefined) answers[choice.id] = { kind: 'file', pick: 'keep-game' }
        else if (choice.kind === 'removed-motion' && choice.model && submitted[choice.id] === undefined) answers[choice.id] = { kind: 'removed-motion', pick: 'keep' }
        else missing.push(choice.id)
      }
      if (missing.length) return { status: 'needs-choices', missing, why: '가져오기에 필요한 선택을 마쳐 주세요.' }
      if (built.kind === 'set') return persistSet(game, built.context, answers, checkpoint)
      if (built.kind === 'tile') return persistTileKind(game, built.context, answers, checkpoint, request.roomApproval)
      if (built.kind === 'values') return persistValueEffect(game, built.context, answers, checkpoint)
      if (built.kind === 'other') return persistKind(game, built.context, answers, checkpoint, request.roomApproval)
      const promote = plan.status === 'update' && built.context.bundle.portrait && plan.gameKeeps?.role !== 'portrait' && request.gameValues?.role === 'portrait'
      const values = promote && plan.gameKeeps ? { displayName: plan.gameKeeps.displayName, role: 'portrait' as const, gameScale: 1 }
        : plan.status === 'first-install' ? request.gameValues : null
      if (plan.status === 'first-install' && (!values || typeof values.displayName !== 'string' || !values.displayName.trim() ||
          (values.role !== null && !isAssetRole(values.role)) || !isGameScale(values.gameScale))) {
        return { status: 'needs-choices', missing: ['gameValues'], why: '표시 이름, 역할과 게임 크기를 확인하세요.' }
      }
      const result = persistCharacter(game, built.context, answers, values ?? null, checkpoint, request.strikes)
      // After the registration, not in it: two interrupted ones could not both take the shared file back.
      if (result.status === 'installed') giveFirstControls(game, built.context.gameAsset, built.context.camera === 'side')
      return result
    })
  } catch (error) {
    if (checkpoint) throw error
    try { for (const id of bundleIds(bundle)) recover(game, id) } catch (recovery) { return failed(errorText(error) + ' ' + errorText(recovery)) }
    return failed(errorText(error))
  }
}

export function applyAixelImport(game: string, request: AixelImportApply, onPicturesChanged?: () => void, receiver?: ImportReceiver): AixelImportResult {
  const { picturesChanged, ...result } = apply(game, request, undefined, receiver)
  if (picturesChanged) onPicturesChanged?.()
  return result
}

export function importAixelBundle(folder: string, game: string, checkpoint?: (point: RegistrationCheckpoint) => void) {
  const plan = planAixelImport(folder, game)
  if (plan.status === 'blocked') throw new Error(plan.why ?? '묶음을 읽을 수 없습니다.')
  for (const note of plan.notes ?? []) console.warn(note)
  if (plan.choices.some(choice => choice.kind !== 'item-made-for' && !(choice.kind === 'removed-motion' && choice.model) && !(choice.kind === 'file' && (choice.propLayers || choice.effectLayers || choice.tileMotion)))) throw new Error('가져오기 화면에서 다음 항목을 골라 주세요.\n' + JSON.stringify(plan.choices, null, 2))
  const result = apply(game, { bundle: plan.bundle, planHash: plan.planHash, comparison: plan.comparison, answers: {}, gameValues: plan.suggested ?? undefined }, checkpoint)
  if ('why' in result) throw new Error(result.why)
  const { status, dir } = result
  return status === 'updated' ? { status, dir, from: result.from, to: result.to } : { status, dir }
}
