import { assertMakerWritable } from '../aixel/migrationFiles'
import type { InvokeArgs, InvokeMethod, InvokeResult } from '../../shared/ipc'
import { readRoomDoodle, roomDoodleProblem, saveRoomDoodle } from './roomDoodle'
import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { dirname, join, relative } from 'node:path'
import { app, BrowserWindow, dialog, shell, type OpenDialogOptions } from 'electron'
import { execFile } from 'node:child_process'
import { deleteRefusal, type AgentOrchestrator } from '../agents/orchestrator'
import { finishMake, mapFinishCheck } from './finish'
import { characterScalePreview } from '../assets/characterScalePreview'
import { createEditorReflector, unexportedEditors } from './editorReflection'
import { touchEditorUnexported } from './characterEditTransaction'
import { characterRegistrationReview, copyCharacterForRegistration, restoreCharacterBasis } from './characterRegistration'
import { toolEnv } from '../agents/executable'
import { applyPartMoves, failedPartEdit, partMoveRefusal, preparePartReview, previewPartMoves, readPartReview, type ToolRun } from './partEdits'
import { isFixEdits, type Decision, type PartMove } from '../../shared/maker/files'
import type { AssetRegistrationMetadata } from '../../shared/contracts/assets'
import type { MakerActionResult, MakerView } from '../../shared/types'
import { EVENTS } from '../../shared/ipc'
import { poseAsepriteUnexportedMessage, type DesignRecheckResult, type PartMoveBasis, type PartMoveMode, type PartMoveResult } from '../../shared/contracts/maker'
import { agentSettings, getGame } from '../config'
import { strongerRetryModel } from '../../shared/agents'
import { readSettings } from '../workbench'
import { handle, type MainContext } from '../context'
import { compareMakerMarkup, openMakerMarkup, redoMakerMarkup, saveMakerMarkup, TOUCH_SOURCE } from './makerMarkup'
import { attachRegisteredDirections, attachRegisteredWeaponPoses, registeredAttachment } from './registrationAttachment'
import { writeWeaponPoseReferences } from './weaponPoses'
import { productionSettings } from '../productionFiles'
import { makeRunCommands } from './commands'
import { characterPalette, createDefaultPalette, defaultPaletteColors, FIRST_CHARACTER_PALETTE, importPaletteFile, suggestCharacterPalette } from './palette'
import { roomReadOnlyReason } from './roomEditor'
import { listRegisteredRoomMaterials } from './roomResources'
import { installedRoomMaterialChanges } from './roomMaterialRevisions'
import { listMapAssets, mapOutputMaterialBlockers } from './mapAssetSources'
import { readMapCompatibility } from './mapCompatibility'
import { isTilesetFix, type TilesetInspection } from '../../shared/maker/tileset'
import { missingMapHeightRegistrationMessage } from '../../shared/maker/map'
import { mapCompatibilityWarning } from '../../shared/maker/mapCompatibility'
import { createMakeStore, makeDir } from './store'
import { assetIdTaken, isReadyAssetKind, kindOf, type AssetIds } from '../../shared/maker/kinds'
import { canRecheckDesign } from '../../shared/maker/stages'
import { registeredDirectoryForWrite } from '../assets/registeredDirectory'
import { registrationPath } from '../assets/registrationOutput'
import { linkRegistration, searchRegistration } from '../assets/registrationSearch'
import { withRegistrationLock } from '../assets/registrationTransaction'
import { makerAsepriteFile } from '../assets/aseprite'
import { registeredAsset, registeredAssetIds, registeredCharacterScales, registeredPropRooms } from '../assets/scan'
import { readAssetInfo } from '../assets/layout'
import { registrationChoiceImages, registrationPreview, registerMake, restoreAssetRegistration } from '../assets/transfer'
import { deleteMake, makeDisplayName, readCharacterCopy, readMakeDisplayName, renameMake } from './management'
import {
  confirmGate,
  changeSkeleton,
  createAsset,
  getGameMake,
  getMake,
  listFinishedMaterials,
  listPoses,
  listPresets,
  listStyleRefs,
  newAssetDefaults,
  pickCandidate,
  pixelRequestMarkdown,
  previewRequests,
  readImage,
  readJson,
  requestFix,
  redoRoomDoodle,
  saveGameMake,
  saveCriteria,
  saveOptions,
  savePose,
  savePreset,
  saveSkeleton,
  saveSetup,
  sendToAgent
} from './usecases'

const store = (gameId: string) => createMakeStore(getGame(gameId).path)
const now = (): string => new Date().toISOString()
const tileWorkFiles = ['tiles.png', 'lower.png'] as const

const directionExportProblem = 'Aseprite에서 고친 방향 그림이 아직 반영되지 않았습니다. 「Aseprite에서 고친 것 반영」을 누르세요.'

function tileWorkHash(make: ReturnType<typeof store>, char: string, file: typeof tileWorkFiles[number]): string | null {
  const src = readImage(make, char, `05-tileset/${file}`)
  return src ? createHash('sha256').update(Buffer.from(src.slice(src.indexOf(',') + 1), 'base64')).digest('hex') : null
}

/** MakerView.copiedFrom: the source of a 새 이름으로 복사 copy, named as the game shows it. */
function copiedFrom(game: string, char: string): Pick<MakerView, 'copiedFrom'> {
  const copy = readCharacterCopy(game, char)
  if (!copy) return {}
  const asset = registeredAsset(game, copy.from)
  const title = (asset && readAssetInfo(asset.dir).displayName) ?? readMakeDisplayName(game, copy.from) ?? copy.from
  return { copiedFrom: { name: copy.from, title, ...(copy.role ? { role: copy.role } : {}) } }
}

function assetIds(path: string, drafts: string[]): AssetIds {
  return { drafts, registered: registeredAssetIds(path) }
}

export function registerMakerIpc(agents: AgentOrchestrator, ctx?: MainContext): void {
  function handleMakeWrite<M extends InvokeMethod>(method: M, fn: (...args: InvokeArgs<M>) => InvokeResult<M> | Promise<InvokeResult<M>>) {
    handle(method, (...args) => {
      const [gameId, char] = args as unknown[]
      if (typeof gameId === 'string' && typeof char === 'string' && char && !/[\\/]/.test(char) && char !== '.' && char !== '..') {
        assertMakerWritable(getGame(gameId).path, `art/make/${char}`)
      }
      return fn(...args)
    })
  }
  handle('makerMapAssets', (gameId) => {
    const game = getGame(gameId).path
    const make = createMakeStore(game)
    // Python map generation reads the maker folders for these choices.
    const assets = listMapAssets(make, make.listChars())
    const named = <T extends { name: string; displayName: string }>(choices: T[], kind: 'tileset' | 'wall' | 'prop'): T[] =>
      choices.map((choice) => {
        if (choice.displayName !== choice.name) return choice
        const asset = registeredAsset(game, choice.name)
        if (asset?.kind !== kind) return choice
        const displayName = readAssetInfo(asset.dir).displayName
        return displayName ? { ...choice, displayName } : choice
      })
    return {
      tilesets: named(assets.tilesets, 'tileset'),
      wallSets: named(assets.wallSets ?? [], 'wall'),
      props: named(assets.props, 'prop'),
      materials: listRegisteredRoomMaterials(game, make),
    }
  })
  handle('makerMaterials', (gameId) => listFinishedMaterials(store(gameId)))
  handle('makerGet', (gameId, char) => {
    const make = store(gameId)
    const view = getMake(make, char, now())
    if (view === null) return null
    const game = getGame(gameId).path
    let canOpenAseprite = false
    try { canOpenAseprite = makerAsepriteFile(game, view) !== null } catch { /* Unreadable work files cannot be opened. */ }
    let touchAsepriteUnexported = false
    if (view.touchReview?.base) {
      try { touchAsepriteUnexported = touchEditorUnexported(game, view.dir) }
      catch { /* The registration review reports unreadable work files. */ }
    }
    const map = view.spec.kind === 'map' ? view.spec.map : null
    const final = view.job.steps.at(-1)
    const materials = map ? {
      changedRoomMaterials: installedRoomMaterialChanges(game, char, map),
      mapMaterialBlockers: final?.id === '05-map' && (final.canConfirm || final.state === 'done')
        ? mapOutputMaterialBlockers(make, char, map) : []
    } : {}
    let compatibilityWarning: string | undefined
    let mapRegistrationProblem: string | undefined
    let mapCompatibilityProblem: string | undefined
    if (map && final?.id === '05-map' && (final.canConfirm || final.state === 'done')) {
      const check = mapFinishCheck(game, char)
      mapRegistrationProblem = check.reason
      compatibilityWarning = check.warning
      mapCompatibilityProblem = readMapCompatibility(game).problem
      if (!compatibilityWarning && mapRegistrationProblem !== missingMapHeightRegistrationMessage) {
        try {
          const output = make.readJson(char, 'map.json')
          if (isRecord(output)) compatibilityWarning = mapCompatibilityWarning(output.version, readMapCompatibility(game))
        } catch { /* The registration preview reports unreadable output. */ }
      }
    }
    const asepriteUnexported = unexportedEditors(game, make, char, view)
    const partsStep = view.job.steps.find((step) => step.id === '06-parts')
    const partEdit = partsStep?.state === 'failed' ? { partEdit: failedPartEdit(join(game, view.dir), char, partsStep) } : {}
    const propRooms = view.spec.kind === 'prop' && view.spec.prop.view === 'quarter'
      && (final?.state === 'done' || final?.state === 'needs_review') ? registeredPropRooms(game, char) : undefined
    return { ...view, ...materials, ...partEdit, mapCompatibilityWarning: compatibilityWarning, mapCompatibilityProblem, mapRegistrationProblem, propRooms, canOpenAseprite, touchAsepriteUnexported, asepriteUnexported, registration: registrationPreview(game, char, view),
      characterRegistration: characterRegistrationReview(game, view), ...copiedFrom(game, char),
      displayName: makeDisplayName(game, char), runCommands: makeRunCommands(dirname(app.getAppPath()), join(game, view.dir), char, game, view.spec.kind === 'map') }
  })
  handle('makerCreate', (gameId, char, start, options) => {
    const game = getGame(gameId)
    const make = store(gameId)
    const kind = isReadyAssetKind(start.kind) ? start.kind : 'character'
    if (assetIdTaken(assetIds(game.path, make.listChars()), char, kind)) {
      return { ok: false, problems: [{ field: 'char', message: '이미 쓰는 파일 ID입니다. 다른 ID를 입력하세요.' }] }
    }
    const front = game.genre === 'top-shooter' && getGameMake(make).view === 'top-down'
      && (start.kind === undefined || start.kind === 'character') && options?.parts !== true && options?.view === undefined
    return createAsset(make, char, start, now(), front ? { ...options, parts: false, view: 'front' } : options)
  })
  handle('makerSearchRegistration', (gameId, char, action) => searchRegistration(getGame(gameId).path, char, action))
  handleMakeWrite('makerLinkRegistration', (gameId, char, approval) => {
    const result = linkRegistration(getGame(gameId).path, char, approval)
    if (result.ok) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerCreateAlternative', (gameId, source, char, start, options): MakerActionResult => {
    try {
      if (!ASSET_NAME.test(source) || !ASSET_NAME.test(char)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
      const game = getGame(gameId).path
      const make = createMakeStore(game)
      const spec = make.readSpec(source)
      const kind = 'kind' in start && start.kind !== 'template' && start.kind !== 'preset' ? start.kind : 'character'
      if (!spec || kindOf(spec) !== kind) throw new Error('기존 에셋과 같은 종류로 새로 만드세요.')
      const maker = relative(game, join(makeDir(game), char))
      const dir = relative(game, registeredDirectoryForWrite(game, char))
      return withRegistrationLock(game, maker, dir, () => {
        if (relative(game, registeredDirectoryForWrite(game, char)) !== dir) throw new Error('등록 폴더 설정이 바뀌었습니다.')
        if (registrationPath(game, maker).stat || registrationPath(game, dir).stat) {
          throw new Error('제작 폴더와 게임 폴더에서 모두 쓰지 않는 새 에셋 이름을 입력하세요.')
        }
        return createAsset(make, char, start, now(), options)
      })
    } catch (error) {
      return { ok: false, problems: [{ field: 'char', message: error instanceof Error ? error.message : String(error) }] }
    }
  })
  handleMakeWrite('makerRename', (gameId, char, name) => renameMake(getGame(gameId).path, char, name))
  handleMakeWrite('makerDelete', (gameId, char): MakerActionResult | Promise<MakerActionResult> => {
    const refusal = deleteRefusal(agents, { kind: 'make', gameId, char })
    if (refusal !== null) return { ok: false, problems: [{ field: 'agent', message: refusal }] }
    return deleteMake(getGame(gameId).path, char, (path) => shell.trashItem(path))
  })
  handleMakeWrite('makerRegister', (gameId, char, approval, metadata) => {
    const result = registerMake(getGame(gameId).path, char, { approval, metadata })
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerRegistrationImages', (gameId, char, path, approval) =>
    registrationChoiceImages(getGame(gameId).path, char, path, approval))
  handleMakeWrite('makerRestoreRegistration', (gameId, char, choice) => {
    const result = restoreAssetRegistration(getGame(gameId).path, char, choice)
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  const makerAgentBusy = (gameId: string, char: string): boolean => {
    const target = { kind: 'make' as const, gameId, char }
    return agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null
  }
  handle('makerReadRoomDoodle', (gameId, char, source) => readRoomDoodle(store(gameId), char, source))
  handleMakeWrite('makerSaveRoomDoodle', (gameId, char, draft) => {
    if (makerAgentBusy(gameId, char)) {
      return { ok: false as const, problems: [roomDoodleProblem('에이전트 작업이 끝나거나 대기를 취소한 뒤 낙서를 저장하세요.')] }
    }
    const make = store(gameId)
    return saveRoomDoodle(make, char, draft, () => listMapAssets(make))
  })
  handleMakeWrite('makerSaveSetup', (gameId, char, setup) => saveSetup(store(gameId), char, setup))
  handleMakeWrite('makerSaveSkeleton', (gameId, char, skeleton) => saveSkeleton(store(gameId), char, skeleton))
  // 뼈대 고치기: refused while an agent works on the asset or waits to; the saved redo is the agent's turn like any other.
  handleMakeWrite('makerChangeSkeleton', (gameId, char, skeleton, reason): MakerActionResult | Promise<MakerActionResult> => {
    const target = { kind: 'make' as const, gameId, char }
    if (agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
      return { ok: false, problems: [{ field: 'agent', message: '에이전트가 이 에셋을 작업하는 중입니다. 끝나거나 멈춘 뒤 뼈대를 고칩니다.' }] }
    }
    return thenAgent(gameId, char, changeSkeleton(store(gameId), char, skeleton, reason, now()))
  })
  handleMakeWrite('makerSaveCriteria', (gameId, char, patch) => saveCriteria(store(gameId), char, patch))
  handleMakeWrite('makerSaveOptions', (gameId, char, options) => saveOptions(store(gameId), char, options))
  handle('makerStyleRefs', (gameId) => listStyleRefs(store(gameId)))
  handle('makerPreviewRequests', (gameId, char) => previewRequests(store(gameId), char))
  // A saved request or decision is the agent's turn: 확정하면 자동으로 이어서 실행 (agents/orchestrator continueAfterDecision).
  const thenAgent = async (gameId: string, char: string, result: MakerActionResult, priority = false): Promise<MakerActionResult> =>
    result.ok ? { ...result, autoRun: await agents.continueAfterDecision({ kind: 'make', gameId, char }, priority) } : result
  const terrainCommand = async (gameId: string, char: string, action: 'review' | 'confirm' | 'reclassify', draft?: unknown): Promise<unknown> => {
    if (!ASSET_NAME.test(char) || getMake(store(gameId), char, now())?.spec.kind !== 'map') throw new Error('맵을 찾을 수 없습니다.')
    const repo = dirname(app.getAppPath())
    const env = await toolEnv()
    return new Promise((resolve, reject) => {
      const child = execFile('python3', [join(repo, 'tools/map/map_terrain.py'), action, join(makeDir(getGame(gameId).path), char)],
        { cwd: repo, env, timeout: 60_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
          if (error) { reject(new Error(stderr.trim() || error.message)); return }
          try { resolve(JSON.parse(stdout) as unknown) } catch { reject(new Error('칸 색상표를 읽을 수 없습니다.')) }
        })
      child.stdin?.on('error', () => { /* The command reports errors on stderr. */ })
      child.stdin?.end(draft === undefined ? undefined : JSON.stringify(draft))
    })
  }
  const pixelSaves = new Map<string, string>()
  const pixelBusy = (gameId: string, char: string): Extract<MakerActionResult, { ok: false }> | null => {
    const message = pixelSaves.get(join(makeDir(getGame(gameId).path), char))
    return message === undefined ? null : { ok: false, problems: [{ field: '02-pixel', message }] }
  }
  const mapWriteBlocked = (gameId: string, char: string): MakerActionResult | null => {
    try {
      if (store(gameId).readSpec(char)?.kind !== 'map') return null
      const message = roomReadOnlyReason(getGame(gameId).path, char)
      if (message) return { ok: false, problems: [{ field: '05-map', message }] }
    } catch { /* The action reports unreadable production files. */ }
    return null
  }
  const changeCharacter = (gameId: string, char: string, action: (game: string) => MakerActionResult): MakerActionResult => {
    const target = { kind: 'make' as const, gameId, char }
    if (agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
      return { ok: false, problems: [{ field: 'agent', message: '에이전트 작업이 끝나거나 대기를 취소한 뒤 시도하세요.' }] }
    }
    const result = action(getGame(gameId).path)
    if (result.ok) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  }
  handleMakeWrite('makerRestoreCharacterBasis', (gameId, char) => changeCharacter(gameId, char, game => restoreCharacterBasis(game, char)))
  handle('makerCopyCharacter', (gameId, char, name, moveRole) =>
    changeCharacter(gameId, char, game => copyCharacterForRegistration(game, char, name, undefined, { moveRole: moveRole === true })))
  handleMakeWrite('makerSend', (gameId, char) => pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ?? thenAgent(gameId, char, sendToAgent(store(gameId), char, now())))
  handleMakeWrite('makerTouchWallOutline', async (gameId, char, attempt): Promise<MakerActionResult> => {
    const refuse = (message: string): MakerActionResult => ({ ok: false, problems: [{ field: '02-pixel', message }] })
    if (!ASSET_NAME.test(char) || !Number.isSafeInteger(attempt)) return refuse('벽 세트를 찾을 수 없습니다.')
    const saving = pixelBusy(gameId, char)
    if (saving !== null) return saving
    const view = getMake(store(gameId), char, now())
    const step = view?.job.steps.find((entry) => entry.id === '02-pixel')
    const target = { kind: 'make' as const, gameId, char }
    if (view?.spec.kind !== 'wall' || view.stale || view.fileProblem || step?.state !== 'failed' || step.attempt !== attempt
        || !step.checks.some((check) => check.id === 'wallTouch' && check.ok)
        || agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
      return refuse('지금 결과는 손질로 넘길 수 없습니다. 픽셀 그림을 다시 열어 확인하세요.')
    }
    const path = join(makeDir(getGame(gameId).path), char)
    const repo = dirname(app.getAppPath())
    pixelSaves.set(path, '벽 그림을 손질로 넘기고 있습니다. 잠시 뒤 다시 시도하세요.')
    try {
      const env = await toolEnv()
      await new Promise<void>((resolve, reject) =>
        execFile('python3', [join(repo, 'tools/make/pixel.py'), path, '--touch-outline', String(attempt)], { cwd: repo, env, timeout: 180_000 },
          (error, stdout, stderr) => error ? reject(new Error(stderr.trim() || stdout.trim() || error.message)) : resolve()))
      return thenAgent(gameId, char, { ok: true }, true)
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    } finally {
      pixelSaves.delete(path)
      ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    }
  })
  handleMakeWrite('makerRecheckDesign', async (gameId, char, attempt): Promise<DesignRecheckResult> => {
    const refuse = (message: string): DesignRecheckResult => ({ ok: false, problems: [{ field: '01-design', message }] })
    if (!ASSET_NAME.test(char) || !Number.isSafeInteger(attempt)) return refuse('후보를 찾을 수 없습니다.')
    const saving = pixelBusy(gameId, char)
    if (saving !== null) return saving
    const view = getMake(store(gameId), char, now())
    const design = view?.job.steps.find(step => step.id === '01-design')
    if (!view || view.stale || view.fileProblem || view.job.broken || design?.attempt !== attempt
        || !canRecheckDesign(design, view.job.kind, view.designFiles) || makerAgentBusy(gameId, char)) {
      return refuse('지금 후보를 다시 검사할 수 없습니다. 디자인 화면을 다시 열어 확인하세요.')
    }
    const path = join(makeDir(getGame(gameId).path), char)
    const repo = dirname(app.getAppPath())
    pixelSaves.set(path, '현재 후보를 다시 검사하는 중입니다.')
    try {
      const env = await toolEnv()
      const notice = await new Promise<string>((resolve, reject) =>
        execFile('python3', [join(repo, 'tools', view.spec.kind === 'map' ? 'map' : 'make', 'pixel.py'), path, '--recheck-design', String(attempt)],
          { cwd: repo, env, timeout: 180_000 }, (error, stdout, stderr) =>
            error ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout.trim())))
      const updated = store(gameId).readStatus(char)?.steps['01-design']
      return { ok: true, notice, promoted: updated?.attempt === attempt && updated.state === 'needs_review' }
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    } finally {
      pixelSaves.delete(path)
      ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    }
  })
  handleMakeWrite('makerMapTerrain', async (gameId, char, draft) => {
    const result = await terrainCommand(gameId, char, draft ? 'reclassify' : 'review', draft)
    if (isRecord(result) && result.retired === true) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  const finish = async (gameId: string, char: string, metadata?: AssetRegistrationMetadata) => {
    const result = await finishMake(gameId, char, metadata)
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  }
  handleMakeWrite('makerConfirm', async (gameId, char, step, reason, terrainReview, metadata) => {
    const saving = pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char)
    if (saving !== null) return saving
    const view = getMake(store(gameId), char, now())
    if (view?.spec.kind === 'map' && step === '02-pixel') {
      const target = { kind: 'make' as const, gameId, char }
      const path = join(makeDir(getGame(gameId).path), char)
      if (view.stale || !view.job.steps.find((s) => s.id === step)?.canConfirm || !terrainReview
          || agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
        return { ok: false, problems: [{ field: step, message: '작업이 끝난 뒤 칸 색상표를 다시 열어 확인하세요.' }] }
      }
      pixelSaves.set(path, '칸 색상표를 저장하고 있습니다. 저장이 끝난 뒤 다시 시도하세요.')
      try {
        const result = await terrainCommand(gameId, char, 'confirm', terrainReview)
        const notice = isRecord(result) && typeof result.notice === 'string' ? result.notice : undefined
        return thenAgent(gameId, char, { ok: true, notice }, true)
      } catch (error) {
        return { ok: false, problems: [{ field: step, message: error instanceof Error ? error.message : String(error) }] }
      } finally {
        pixelSaves.delete(path)
        ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
      }
    }
    const last = view?.job.steps.at(-1)?.id === step
    if (last && (step === '07-directions' || step === '06-poses')) {
      try {
        if (unexportedEditors(getGame(gameId).path, store(gameId), char, view)?.step === step) {
          const message = step === '07-directions' ? directionExportProblem : poseAsepriteUnexportedMessage
          return { ok: false, problems: [{ field: step, message }] }
        }
      } catch (error) {
        return { ok: false, problems: [{ field: step, message: error instanceof Error ? error.message : String(error) }] }
      }
    }
    if (last && view?.spec.kind === 'map') {
      const { reason: problem } = mapFinishCheck(getGame(gameId).path, char)
      if (problem) return { ok: false, problems: [{ field: step, message: problem }] }
    }
    if (last && step === '05-tileset' && view.spec.kind === 'tileset' && !view.stale && !view.fileProblem) {
      const make = store(gameId)
      const record = make.readStatus(char)?.steps[step]
      const target = { kind: 'make' as const, gameId, char }
      if (record?.state === 'needs_review' && agents.runOf(target)?.state !== 'running' && agents.waiting(target) === null &&
          tileWorkFiles.some((file) => tileWorkHash(make, char, file) !== record.workPngSha256?.[file])) {
        const path = join(makeDir(getGame(gameId).path), char)
        pixelSaves.set(path, '작업 PNG를 다시 검사하는 중입니다.')
        try {
          await tileCommand(gameId, char, '--recheck')
          return tileRefusal('작업 PNG가 바뀌어 다시 검사했습니다. 새 결과를 확인한 뒤 확정하세요.')
        } catch (error) {
          return tileRefusal(error instanceof Error ? error.message : String(error))
        } finally {
          pixelSaves.delete(path)
          ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
        }
      }
    }
    const weapon = step === '05-item' && view?.spec.kind === 'item' && view.spec.item.madeFor ? view.spec.item : null
    const prepare = weapon ? () => writeWeaponPoseReferences(getGame(gameId).path, char, weapon.size) : undefined
    const result = confirmGate(store(gameId), char, step, now(), reason, prepare)
    if (!result.ok || !last) return thenAgent(gameId, char, result, true)
    // 확정하고 게임에 넣기: the last confirm also registers; if it could not even be recorded, the agent records it.
    const register = await finish(gameId, char, metadata)
    const waiting = getMake(store(gameId), char, now())?.job.steps.some((s) => s.waiting !== null) ?? false
    return { ...result, register, ...(waiting ? { autoRun: await agents.continueAfterDecision({ kind: 'make', gameId, char }, true) } : {}) }
  })
  handleMakeWrite('makerFinish', async (gameId, char, metadata): Promise<MakerActionResult> => pixelBusy(gameId, char) ?? { ok: true, register: await finish(gameId, char, metadata) })
  handleMakeWrite('makerRedo', async (gameId, char, step, reason, discardPlacement, retry): Promise<MakerActionResult> => {
    const blocked = pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char)
    if (blocked) return blocked
    const make = store(gameId)
    const busy = makerAgentBusy(gameId, char)
    if (retry) {
      const job = getMake(make, char, now())?.job
      const failed = job?.steps.find((entry) => entry.state !== 'done')
      const model = strongerRetryModel(agentSettings(), retry.agent, agents.models())
      if (busy || failed?.id !== step || failed.state !== 'failed' || failed.attempt !== retry.attempt ||
          (failed.failureCount ?? 0) < 2 || !model || model.value !== retry.model) {
        return { ok: false, problems: [{ field: 'agent', message: '단계 상태나 실행할 모델이 바뀌었습니다. 실패 화면을 다시 확인하세요.' }] }
      }
    }
    const at = now()
    const result = redoRoomDoodle(make, char, step, reason, at, discardPlacement, busy)
    if (!retry) return thenAgent(gameId, char, result)
    if (!result.ok) return result
    const decision = make.readDecisions(char).decisions.at(-1)
    if (decision?.kind !== 'redo' || decision.step !== step || decision.at !== at) {
      return { ...result, autoRun: { state: 'failed', message: '저장한 다시 요청을 찾을 수 없습니다.' } }
    }
    const target = { kind: 'make' as const, gameId, char }
    const started = await agents.start(target, retry.agent, { model: retry.model, decision: { id: decision.id, at: decision.at } })
    if (!started.ok) return { ...result, autoRun: { state: 'failed', message: started.message } }
    if ('queued' in started) return { ...result, autoRun: { state: 'queued', ahead: (agents.queuedOf(target)?.total ?? 1) - 1 } }
    return { ...result, autoRun: { state: 'started' } }
  })
  handleMakeWrite('makerSaveTilesetWeights', async (gameId, char, edit): Promise<MakerActionResult> => {
    const field = '05-tileset'
    const refuse = (message: string): MakerActionResult => ({ ok: false, problems: [{ field, message }] })
    if (!ASSET_NAME.test(char) || !isRecord(edit) || !Number.isSafeInteger(edit.attempt)) return refuse('타일셋을 다시 열어 비율을 확인하세요.')
    const saving = pixelBusy(gameId, char)
    if (saving !== null) return saving
    const view = getMake(store(gameId), char, now())
    const step = view?.job.steps.find((entry) => entry.id === field)
    const target = { kind: 'make' as const, gameId, char }
    if (view?.spec.kind !== 'tileset' || view.stale || view.fileProblem || !step?.canFix || step.attempt !== edit.attempt
        || agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
      return refuse('작업이 끝난 뒤 타일셋을 다시 열어 비율을 확인하세요.')
    }
    const path = join(makeDir(getGame(gameId).path), char)
    const repo = dirname(app.getAppPath())
    pixelSaves.set(path, '타일 비율을 저장하고 있습니다. 저장이 끝난 뒤 다시 시도하세요.')
    try {
      const env = await toolEnv()
      await new Promise<void>((resolve, reject) => {
        const child = execFile('python3', [join(repo, 'tools/make/tileset.py'), path, '--save-weights'], { cwd: repo, env, timeout: 60_000 },
          (error, _stdout, stderr) => error ? reject(new Error(stderr.trim() || error.message)) : resolve())
        child.stdin?.on('error', () => { /* The command reports failure on stderr. */ })
        child.stdin?.end(JSON.stringify(edit))
      })
      ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
      return { ok: true }
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    } finally {
      pixelSaves.delete(path)
    }
  })
  async function tileCommand(gameId: string, char: string, mode: '--inspect' | '--prepare' | '--recheck', tile?: number): Promise<string> {
    const repo = dirname(app.getAppPath())
    const path = join(makeDir(getGame(gameId).path), char)
    const env = await toolEnv()
    return new Promise((resolve, reject) => {
      execFile('python3', [join(repo, 'tools/make/tileset_edit.py'), path, mode, ...(tile === undefined ? [] : ['--tile', String(tile)])], {
        cwd: repo, env, timeout: 120_000, maxBuffer: 12 * 1024 * 1024
      }, (error, stdout, stderr) => {
        // A completed recheck returns 1 for failed picture checks. Rejection of the edit returns 2.
        if (error && !(mode !== '--inspect' && error.code === 1)) reject(new Error(stderr.trim() || error.message))
        else resolve(stdout)
      })
    })
  }
  const tileRefusal = (message: string): MakerActionResult => ({ ok: false, problems: [{ field: '05-tileset', message }] })
  handle('makerInspectTileset', async (gameId, char, tile): Promise<TilesetInspection> => {
    if (!ASSET_NAME.test(char) || store(gameId).readSpec(char)?.kind !== 'tileset' || tile !== undefined && !Number.isSafeInteger(tile)) throw new Error('타일셋을 다시 열어 주세요.')
    return JSON.parse(await tileCommand(gameId, char, '--inspect', tile)) as TilesetInspection
  })
  handleMakeWrite('makerApplyTileTransform', async (gameId, char, attempt, edits): Promise<MakerActionResult> => {
    if (!ASSET_NAME.test(char) || !Number.isSafeInteger(attempt)) return tileRefusal('타일셋을 다시 열어 주세요.')
    const saving = pixelBusy(gameId, char)
    if (saving) return saving
    const make = store(gameId)
    const view = getMake(make, char, now())
    const step = view?.job.steps.find((s) => s.id === '05-tileset')
    const target = { kind: 'make' as const, gameId, char }
    if (view?.spec.kind !== 'tileset' || view.stale || view.fileProblem || !step?.canFix || step.attempt !== attempt ||
        agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
      return tileRefusal('작업이 끝난 뒤 타일셋을 다시 열어 보정하세요.')
    }
    if (!isTilesetFix(edits, view.spec.tileset) || !edits.transforms) return tileRefusal('타일에 적용할 회전·반전을 확인하세요.')
    const path = join(makeDir(getGame(gameId).path), char)
    pixelSaves.set(path, '타일을 보정하고 다시 검사하는 중입니다.')
    let saved = false
    try {
      if (tileWorkHash(make, char, 'tiles.png') !== edits.atlasSha256 ||
          (edits.lowerSha256 !== undefined && tileWorkHash(make, char, 'lower.png') !== edits.lowerSha256)) {
        return tileRefusal('미리 보기 뒤 작업 PNG가 바뀌었습니다. 보정 화면을 닫았다가 다시 열어 주세요.')
      }
      const result = requestFix(make, char, '05-tileset', edits, '', now())
      if (!result.ok) return result
      saved = true
      await tileCommand(gameId, char, '--prepare')
      return { ok: true }
    } catch (error) {
      return tileRefusal(error instanceof Error ? error.message : String(error))
    } finally {
      pixelSaves.delete(path)
      if (saved) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    }
  })
  handleMakeWrite('makerFix', (gameId, char, step, edits, reason) => {
    if (isRecord(edits) && 'transforms' in edits) return tileRefusal('보정 적용·재검사에서 회전·반전을 적용하세요.')
    if (step === '06-parts' && isRecord(edits) && 'moves' in edits && Array.isArray(edits.moves)
      && edits.moves.some((move: unknown) => isRecord(move) && 'clearHidden' in move)) {
      return partMoveRefusal('부위 화면에서 지울 칸을 확인하고 적용하세요.')
    }
    if (step === '06-parts' && isRecord(edits) && 'moves' in edits && Array.isArray(edits.moves)
      && edits.moves.some((move: unknown) => isRecord(move) && move.eraseHidden === true)) {
      return partMoveRefusal('부위 화면의 가려진 부스러기 지우기를 사용하세요.')
    }
    return pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ?? thenAgent(gameId, char, requestFix(store(gameId), char, step, edits, reason, now()))
  })
  handle('makerPartReview', (gameId, char) => {
    if (!ASSET_NAME.test(char)) return null
    const view = getMake(store(gameId), char, now())
    const step = view?.job.steps.find((step) => step.id === '06-parts')
    if (!view || !step) return null
    try { return readPartReview(join(makeDir(getGame(gameId).path), char), char, step.attempt) } catch { return null }
  })
  async function editParts(gameId: string, char: string, basis: PartMoveBasis, moves?: PartMove[], mode: PartMoveMode = 'selected'): Promise<PartMoveResult> {
    if (!ASSET_NAME.test(char) || !isRecord(basis) || !Number.isSafeInteger(basis.attempt) || typeof basis.fingerprint !== 'string') {
      return partMoveRefusal('고칠 부위 시도를 다시 확인하세요.')
    }
    const busy = pixelBusy(gameId, char)
    if (busy) return busy
    const dir = join(makeDir(getGame(gameId).path), char)
    const make = store(gameId)
    const validate = (): string | null => {
      if (makerAgentBusy(gameId, char)) return '에이전트가 이 에셋을 작업하는 중입니다. 끝난 뒤 적용하세요.'
      const view = getMake(make, char, now())
      const step = view?.job.steps.find((item) => item.id === '06-parts')
      const directions = view?.job.steps.find((item) => item.id === '07-directions')
      if (!view || view.stale || !step || step.attempt !== basis.attempt
        || (step.state !== 'needs_review' && step.state !== 'failed') || !step.canFix
        || (directions !== undefined && directions.state !== 'pending')) {
        return '부위 시도가 바뀌었거나 지금 칸을 옮길 수 없습니다. 제작 화면을 다시 확인하세요.'
      }
      const current = readPartReview(dir, char, step.attempt)
      if (current.basis.fingerprint !== basis.fingerprint) return '부위 그림이 바뀌었습니다. 다시 읽고 고르세요'
      return moves === undefined && current.canPrepare ? null : current.problem ?? (moves === undefined ? '이미 준비한 시도입니다.' : null)
    }
    pixelSaves.set(dir, moves === undefined ? '부위 그림을 대조하는 중입니다. 잠시 뒤 다시 시도하세요.'
      : '고친 칸을 다시 검사하고 있습니다. 잠시 뒤 다시 시도하세요.')
    let saved = false
    try {
      const problem = validate()
      if (problem !== null) return partMoveRefusal(problem)
      const repo = dirname(app.getAppPath())
      const env = await toolEnv()
      const run: ToolRun = (script, args) => new Promise((resolve) => {
        execFile('python3', [join(repo, 'tools', 'make', script), ...args], { cwd: repo, env, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 },
          (error, stdout, stderr) => resolve({ code: error === null ? 0 : typeof error.code === 'number' ? error.code : null, stdout: String(stdout), stderr: String(stderr) }))
      })
      if (moves === undefined) {
        const result = await preparePartReview(dir, run, validate)
        saved = result.ok
        return result
      }
      if (mode === 'preview') return await previewPartMoves(dir, moves, run, validate)
      return await applyPartMoves(dir, char, basis.attempt, moves, run, make, (appliedMoves) => {
        const changed = validate()
        if (changed !== null) return partMoveRefusal(changed)
        let decision: Decision | undefined
        const result = requestFix({
          ...make,
          writeDecisions(id, file) {
            make.writeDecisions(id, file)
            decision = file.decisions.at(-1)
          }
        }, char, '06-parts', { moves: appliedMoves }, '', now())
        saved = result.ok
        if (!result.ok) return result
        return decision ? { ok: true, decision } : partMoveRefusal('저장한 부위 결정을 확인하지 못했습니다. 제작 화면을 다시 확인하세요.')
      }, mode === 'together')
    } catch {
      return partMoveRefusal('부위 지도나 검사 결과를 읽지 못했습니다. 제작 화면을 다시 확인하세요.')
    } finally {
      pixelSaves.delete(dir)
      if (saved) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    }
  }
  handleMakeWrite('makerPreparePartReview', (gameId, char, basis) => editParts(gameId, char, basis))
  handleMakeWrite('makerApplyPartMoves', (gameId, char, moves, basis, mode) =>
    isFixEdits('06-parts', { moves }) && moves.every((move) => !('clearHidden' in move))
    && (mode === undefined || mode === 'preview' || mode === 'selected' || mode === 'together')
      ? editParts(gameId, char, basis, moves, mode) : partMoveRefusal('옮길 칸과 부위 시도를 다시 확인하세요.'))
  handleMakeWrite('makerPick', (gameId, char, step, choice, fromRejected) => {
    if (fromRejected && makerAgentBusy(gameId, char)) {
      return { ok: false, problems: [{ field: 'agent', message: '에이전트 작업이 끝나거나 대기를 취소한 뒤 후보를 고르세요.' }] }
    }
    const busy = pixelBusy(gameId, char)
    if (busy) return busy
    const make = store(gameId)
    let colors: string[] | null = null
    const result = pickCandidate(make, char, step, choice, now(), fromRejected, step === '01-design' ? decisions => {
      colors = make.writeDesignPick(char, choice, decisions, pixelRequestMarkdown)
    } : undefined)
    const game = getGame(gameId)
    if (!result.ok || step !== '01-design' || !game.suggestFirstPalette) return thenAgent(gameId, char, result, true)
    let notice: string | undefined
    try {
      const spec = make.readSpec(char)
      if (spec && kindOf(spec) === 'character' && readSettings(game.path).palette === null && !make.readPalette(FIRST_CHARACTER_PALETTE).ok) {
        const design = colors === null ? readImage(make, char, choice) : null
        if (suggestCharacterPalette(game.path, colors ?? (design ? characterPalette(design) : []))) {
          notice = '첫 캐릭터에서 게임 팔레트를 뽑았습니다. 설정의 「게임 팔레트」에서 확인하세요.'
          ctx?.emit(EVENTS.changed, { gameId, scope: 'settings' })
        } else {
          notice = '디자인을 확정했습니다. 게임 팔레트는 뽑지 못했습니다.'
        }
      }
    } catch (error) {
      console.warn('Could not suggest a game palette', error)
      notice = '디자인을 확정했습니다. 게임 팔레트는 뽑지 못했습니다.'
    }
    return thenAgent(gameId, char, { ...result, notice }, true)
  })
  handle('makerPresets', (gameId) => listPresets(store(gameId)))
  handle('makerSavePreset', (gameId, preset) => savePreset(store(gameId), preset))
  handle('makerGameSettings', (gameId) => getGameMake(productionSettings(getGame(gameId).path)))
  handle('makerScalePreview', (gameId, char) => characterScalePreview(getGame(gameId).path, char))
  handle('makerDefaults', (gameId) => {
    const { path, genre, suggestFirstPalette } = getGame(gameId)
    const make = store(gameId)
    const gamePalette = readSettings(path).palette
    const defaults = newAssetDefaults(make, gamePalette, (char) => readMakeDisplayName(path, char))
    const firstPalette = suggestFirstPalette && gamePalette !== null ? make.readPalette(gamePalette) : null
    if (firstPalette?.ok) {
      defaults.palette = { file: gamePalette, colors: firstPalette.colors }
      defaults.from = { kind: 'game' }
    } else if (suggestFirstPalette && gamePalette === null) {
      defaults.palette = { file: null, colors: defaultPaletteColors(), fromDesign: !make.readPalette(FIRST_CHARACTER_PALETTE).ok }
      defaults.from = null
    }
    return {
      ...defaults,
      assetIds: assetIds(path, make.listChars()),
      characterFacing: genre === 'top-shooter' && defaults.view === 'top-down' ? 'front' as const : undefined,
      registeredCharacters: registeredCharacterScales(path)
    }
  })
  handle('makerSaveGameSettings', (gameId, view, tileSize, heightRatio) => saveGameMake(productionSettings(getGame(gameId).path), view, tileSize, heightRatio))
  handle('makerPoses', (gameId) => listPoses(store(gameId)))
  handle('makerSavePose', (gameId, pose) => savePose(store(gameId), pose))
  handle('makerImage', (gameId, char, relPath, source) => {
    const make = store(gameId)
    if (source !== 'registered-prop') return readImage(make, char, relPath)
    if (!ASSET_NAME.test(char) || relPath !== `${char}.png`) return null
    try {
      const bytes = make.readRegisteredMapMaterial(char, relPath)
      return bytes ? `data:image/png;base64,${bytes.toString('base64')}` : null
    } catch { return null }
  })
  handle('makerJson', (gameId, char, relPath, source) => {
    const make = store(gameId)
    if (source !== 'registered-prop') return readJson(make, char, relPath)
    if (!ASSET_NAME.test(char) || relPath !== 'prop.json') return null
    try {
      const bytes = make.readRegisteredMapMaterial(char, relPath)
      return bytes ? JSON.parse(bytes.toString('utf8')) as unknown : null
    } catch { return null }
  })
  handle('makerCreateDefaultPalette', (gameId) => createDefaultPalette(getGame(gameId).path))
  handle('makerPickPalette', async (gameId, forGame = false) => {
    const game = getGame(gameId).path
    const palettes = join(game, 'palettes')
    const options: OpenDialogOptions = {
      title: '팔레트 파일 고르기',
      defaultPath: existsSync(palettes) ? palettes : game,
      filters: forGame
        ? [{ name: '게임 팔레트 (.gpl)', extensions: ['gpl'] }]
        : [{ name: '팔레트 (.gpl, .hex, .txt)', extensions: ['gpl', 'hex', 'txt'] }],
      properties: ['openFile']
    }
    // Modal on the app window, so the form cannot change while the dialog is open.
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const picked = result.canceled ? undefined : result.filePaths[0]
    return picked === undefined ? null : importPaletteFile(game, picked, forGame)
  })
  handleMakeWrite('makerOpenDesignMarkup', (gameId, char, file) => openMakerMarkup(getGame(gameId).path, char, file, now()))
  handleMakeWrite('makerSaveDesignMarkup', (gameId, char, file, base, marks) =>
    saveMakerMarkup(getGame(gameId).path, char, file, base, marks, now()))
  handleMakeWrite('makerRedoDesignMarkup', (gameId, char, file, ref) => pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ??
    thenAgent(gameId, char, redoMakerMarkup(getGame(gameId).path, char, file, ref, now())))
  handleMakeWrite('makerCompareDesignMarkup', (gameId, char, file) => compareMakerMarkup(getGame(gameId).path, char, file, now()))
  handleMakeWrite('makerOpenTouchMarkup', (gameId, char) => openMakerMarkup(getGame(gameId).path, char, TOUCH_SOURCE, now(), '04-touch'))
  handleMakeWrite('makerSaveTouchMarkup', (gameId, char, base, marks) => {
    const busy = pixelBusy(gameId, char)
    return busy?.ok === false ? busy : saveMakerMarkup(getGame(gameId).path, char, TOUCH_SOURCE, base, marks, now(), '04-touch')
  })
  handleMakeWrite('makerRedoTouchMarkup', (gameId, char, ref) => pixelBusy(gameId, char) ??
    thenAgent(gameId, char, redoMakerMarkup(getGame(gameId).path, char, TOUCH_SOURCE, ref, now(), '04-touch')))
  handleMakeWrite('makerCompareTouchMarkup', (gameId, char) => compareMakerMarkup(getGame(gameId).path, char, TOUCH_SOURCE, now(), '04-touch'))
  const reflectEditor = createEditorReflector({
    pixelSaves, pixelBusy, makerAgentBusy, now,
    onChanged: (gameId) => ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
  })
  handleMakeWrite('makerReflectTouchAseprite', (gameId, char, attempt) => reflectEditor(gameId, char, '04-touch', attempt))
  handle('makerAttachment', (gameId, char) => {
    const game = getGame(gameId).path
    const busy = pixelBusy(gameId, char)
    const attachment = registeredAttachment(game, char, now(), makerAgentBusy(gameId, char))
    return attachment && busy?.ok === false ? { ...attachment, reason: busy.problems[0].message } : attachment
  })
  handleMakeWrite('makerAttach', (gameId, char, madeFor) => {
    const busy = pixelBusy(gameId, char)
    if (busy !== null) return busy
    const game = getGame(gameId).path
    if (madeFor !== undefined && (typeof madeFor !== 'string' || !madeFor)) {
      return { ok: false, problems: [{ field: 'madeFor', message: '무기를 들 캐릭터를 고르세요.' }] }
    }
    const agentBusy = () => makerAgentBusy(gameId, char)
    const result = madeFor === undefined
      ? attachRegisteredDirections(game, char, now(), agentBusy)
      : attachRegisteredWeaponPoses(game, char, madeFor, now(), agentBusy)
    if (result.ok) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return thenAgent(gameId, char, result)
  })
  handleMakeWrite('makerReflectAseprite', (gameId, char, step, attempt) => step === '07-directions' || step === '06-poses'
    ? reflectEditor(gameId, char, step, attempt)
    : { ok: false, problems: [{ field: 'step', message: '이 단계에서는 Aseprite 저장을 반영할 수 없습니다.' }] })
}
