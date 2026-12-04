import { readRoomDoodle, roomDoodleProblem, saveRoomDoodle } from './roomDoodle'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { dirname, join, relative } from 'node:path'
import { app, BrowserWindow, dialog, shell, type OpenDialogOptions } from 'electron'
import { execFile } from 'node:child_process'
import { deleteRefusal, type AgentOrchestrator } from '../agents/orchestrator'
import { finishMake, mapFinishCheck } from './finish'
import { touchEditorUnexported } from './characterEditTransaction'
import { characterRegistrationReview, copyCharacterForRegistration, restoreCharacterBasis } from './characterRegistration'
import { toolEnv } from '../agents/executable'
import { applyPartMoves } from './partEdits'
import type { MakerActionResult } from '../../shared/types'
import { EVENTS } from '../../shared/ipc'
import { poseAsepriteUnexportedMessage } from '../../shared/contracts/maker'
import { getGame } from '../config'
import { readSettings } from '../workbench'
import { handle, type MainContext } from '../context'
import { compareMakerMarkup, openMakerMarkup, redoMakerMarkup, saveMakerMarkup, TOUCH_SOURCE } from './makerMarkup'
import { attachRegisteredDirections, attachRegisteredWeaponPoses, registeredAttachment } from './registrationAttachment'
import { writeWeaponPoseReferences } from './weaponPoses'
import { makeRunCommands } from './commands'
import { createDefaultPalette, importPaletteFile, readPaletteFile } from './palette'
import { roomReadOnlyReason } from './roomEditor'
import { installedRoomMaterialChanges } from './roomMaterialRevisions'
import { listMapAssets, mapOutputMaterialBlockers } from './mapAssetSources'
import { readMapCompatibility } from './mapCompatibility'
import { isTilesetFix, type TilesetInspection } from '../../shared/maker/tileset'
import { missingMapHeightRegistrationMessage } from '../../shared/maker/map'
import { mapCompatibilityWarning } from '../../shared/maker/mapCompatibility'
import { createMakeStore, makeDir } from './store'
import { directionInfo } from '../../shared/maker/directions'
import { sha256File } from '../infra/jsonStore'
import type { MakerView } from '../../shared/types'
import { kindOf } from '../../shared/maker/kinds'
import { registeredDirectoryForWrite } from '../assets/registeredDirectory'
import { registrationPath } from '../assets/registrationOutput'
import { linkRegistration, searchRegistration } from '../assets/registrationSearch'
import { withRegistrationLock } from '../assets/registrationTransaction'
import { makerAsepriteFile } from '../assets/aseprite'
import { registeredCharacterScales, registeredPropRooms } from '../assets/scan'
import { assetFile, registrationChoiceImages, registrationPreview, registerMake, restoreAssetRegistration } from '../assets/transfer'
import { deleteMake, makeDisplayName, readMakeDisplayName, renameMake } from './management'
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

function changedDirectionEditors(game: string, make: ReturnType<typeof store>, char: string, view: Pick<MakerView, 'spec' | 'dir'>): string[] {
  if (!('skeleton' in view.spec)) return []
  const inputs = make.readStatus(char)?.steps['07-directions']?.inputs
  if (!inputs) return []
  return (directionInfo(view.spec)?.draw ?? []).map((dir) => `07-directions/${dir}.aseprite`).filter((file) => {
    const expected = inputs[file]
    return expected ? editorChanged(game, view.dir, file, expected) : false
  })
}

function editorChanged(game: string, dir: string, file: string, expected: string): boolean {
  try {
    const path = assetFile(game, join(dir, file))
    return path === null || sha256File(path) !== expected
  } catch {
    return true
  }
}

function unexportedEditors(game: string, make: ReturnType<typeof store>, char: string, view: Pick<MakerView, 'job' | 'spec' | 'dir'>): MakerView['asepriteUnexported'] {
  const step = view.job.steps.at(-1)
  if (step?.state !== 'needs_review') return
  if (step.id === '07-directions') {
    const files = changedDirectionEditors(game, make, char, view)
    return files.length ? { step: step.id, files } : undefined
  }
  if (step.id !== '06-poses') return
  const file = `06-poses/${char}-poses.aseprite`
  try {
    const path = assetFile(game, join(view.dir, '06-poses/export.json'))
    if (path === null) return
    const snapshot: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (isRecord(snapshot) && typeof snapshot.asepriteSha256 === 'string'
        && !editorChanged(game, view.dir, file, snapshot.asepriteSha256)) return
  } catch { /* An unreadable export record cannot verify the editor. */ }
  return { step: step.id, files: [file] }
}

function tileWorkHash(make: ReturnType<typeof store>, char: string, file: typeof tileWorkFiles[number]): string | null {
  const src = readImage(make, char, `05-tileset/${file}`)
  return src ? createHash('sha256').update(Buffer.from(src.slice(src.indexOf(',') + 1), 'base64')).digest('hex') : null
}

/**
 * Character maker methods: makerGet, makerCreate, makerSaveSkeleton, makerSaveCriteria, makerPreviewRequests,
 * makerSend, makerConfirm, makerRedo, makerPick, makerPresets, makerSavePreset, makerPoses, makerSavePose, makerImage,
 * makerReadPalette, makerPickPalette, makerGameSettings, makerSaveGameSettings.
 */
export function registerMakerIpc(agents: AgentOrchestrator, ctx?: MainContext): void {
  handle('makerMapAssets', (gameId) => listMapAssets(store(gameId)))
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
    if (map && final?.id === '05-map' && (final.canConfirm || final.state === 'done')) {
      const check = mapFinishCheck(game, char)
      mapRegistrationProblem = check.reason
      compatibilityWarning = check.warning
      if (!compatibilityWarning && mapRegistrationProblem !== missingMapHeightRegistrationMessage) {
        try {
          const output = make.readJson(char, 'map.json')
          if (isRecord(output)) compatibilityWarning = mapCompatibilityWarning(output.version, readMapCompatibility(game))
        } catch { /* The registration preview reports unreadable output. */ }
      }
    }
    const asepriteUnexported = unexportedEditors(game, make, char, view)
    const propRooms = view.spec.kind === 'prop' && view.spec.prop.view === 'quarter'
      && (final?.state === 'done' || final?.state === 'needs_review') ? registeredPropRooms(game, char) : undefined
    return { ...view, ...materials, mapCompatibilityWarning: compatibilityWarning, mapRegistrationProblem, propRooms, canOpenAseprite, touchAsepriteUnexported, asepriteUnexported, registration: registrationPreview(game, char, view),
      characterRegistration: characterRegistrationReview(game, view),
      displayName: makeDisplayName(game, char), runCommands: makeRunCommands(dirname(app.getAppPath()), join(game, view.dir), char, game) }
  })
  handle('makerCreate', (gameId, char, start, options) => createAsset(store(gameId), char, start, now(), options))
  handle('makerSearchRegistration', (gameId, char, action) => searchRegistration(getGame(gameId).path, char, action))
  handle('makerLinkRegistration', (gameId, char, approval) => {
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
  handle('makerRename', (gameId, char, name) => renameMake(getGame(gameId).path, char, name))
  handle('makerDelete', (gameId, char): MakerActionResult | Promise<MakerActionResult> => {
    const refusal = deleteRefusal(agents, { kind: 'make', gameId, char })
    if (refusal !== null) return { ok: false, problems: [{ field: 'agent', message: refusal }] }
    return deleteMake(getGame(gameId).path, char, (path) => shell.trashItem(path))
  })
  handle('makerRegister', (gameId, char, approval) => {
    const result = registerMake(getGame(gameId).path, char, { approval })
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerRegistrationImages', (gameId, char, path, approval) =>
    registrationChoiceImages(getGame(gameId).path, char, path, approval))
  handle('makerRestoreRegistration', (gameId, char, choice) => {
    const result = restoreAssetRegistration(getGame(gameId).path, char, choice)
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  const makerAgentBusy = (gameId: string, char: string): boolean => {
    const target = { kind: 'make' as const, gameId, char }
    return agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null
  }
  handle('makerReadRoomDoodle', (gameId, char, source) => readRoomDoodle(store(gameId), char, source))
  handle('makerSaveRoomDoodle', (gameId, char, draft) => {
    if (makerAgentBusy(gameId, char)) {
      return { ok: false as const, problems: [roomDoodleProblem('에이전트 작업이 끝나거나 대기를 취소한 뒤 낙서를 저장하세요.')] }
    }
    const make = store(gameId)
    return saveRoomDoodle(make, char, draft, () => listMapAssets(make))
  })
  handle('makerSaveSetup', (gameId, char, setup) => saveSetup(store(gameId), char, setup))
  handle('makerSaveSkeleton', (gameId, char, skeleton) => saveSkeleton(store(gameId), char, skeleton))
  // 뼈대 고치기: refused while an agent works on the asset or waits to; the saved redo is the agent's turn like any other.
  handle('makerChangeSkeleton', (gameId, char, skeleton, reason): MakerActionResult | Promise<MakerActionResult> => {
    const target = { kind: 'make' as const, gameId, char }
    if (agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
      return { ok: false, problems: [{ field: 'agent', message: '에이전트가 이 에셋을 작업하는 중입니다. 끝나거나 멈춘 뒤 뼈대를 고칩니다.' }] }
    }
    return thenAgent(gameId, char, changeSkeleton(store(gameId), char, skeleton, reason, now()))
  })
  handle('makerSaveCriteria', (gameId, char, patch) => saveCriteria(store(gameId), char, patch))
  handle('makerSaveOptions', (gameId, char, options) => saveOptions(store(gameId), char, options))
  handle('makerStyleRefs', (gameId) => listStyleRefs(store(gameId)))
  handle('makerPreviewRequests', (gameId, char) => previewRequests(store(gameId), char))
  // A saved request or decision is the agent's turn: 확정하면 자동으로 이어서 실행 (agents/orchestrator continueAfterDecision).
  const thenAgent = async (gameId: string, char: string, result: MakerActionResult): Promise<MakerActionResult> =>
    result.ok ? { ...result, autoRun: await agents.continueAfterDecision({ kind: 'make', gameId, char }) } : result
  const terrainCommand = async (gameId: string, char: string, action: 'review' | 'confirm', draft?: unknown): Promise<unknown> => {
    if (!ASSET_NAME.test(char) || getMake(store(gameId), char, now())?.spec.kind !== 'map') throw new Error('맵을 찾을 수 없습니다.')
    const repo = dirname(app.getAppPath())
    const env = await toolEnv()
    return new Promise((resolve, reject) => {
      const child = execFile('python3', [join(repo, 'tools/make/map_terrain.py'), action, join(makeDir(getGame(gameId).path), char)],
        { cwd: repo, env, timeout: 60_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
          if (error) { reject(new Error(stderr.trim() || error.message)); return }
          try { resolve(JSON.parse(stdout) as unknown) } catch { reject(new Error('칸 색상표를 읽을 수 없습니다.')) }
        })
      child.stdin?.on('error', () => { /* The command reports errors on stderr. */ })
      child.stdin?.end(draft === undefined ? undefined : JSON.stringify(draft))
    })
  }
  const pixelSaves = new Map<string, string>()
  const pixelBusy = (gameId: string, char: string): MakerActionResult | null => {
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
  handle('makerRestoreCharacterBasis', (gameId, char) => changeCharacter(gameId, char, game => restoreCharacterBasis(game, char)))
  handle('makerCopyCharacter', (gameId, char, name) => changeCharacter(gameId, char, game => copyCharacterForRegistration(game, char, name)))
  handle('makerSend', (gameId, char) => pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ?? thenAgent(gameId, char, sendToAgent(store(gameId), char, now())))
  handle('makerTouchWallOutline', async (gameId, char, attempt): Promise<MakerActionResult> => {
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
      return thenAgent(gameId, char, { ok: true })
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    } finally {
      pixelSaves.delete(path)
      ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    }
  })
  handle('makerMapTerrain', async (gameId, char) => {
    const result = await terrainCommand(gameId, char, 'review')
    if (isRecord(result) && result.retired === true) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  const finish = async (gameId: string, char: string) => {
    const result = await finishMake(gameId, char)
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  }
  handle('makerConfirm', async (gameId, char, step, reason, terrainReview) => {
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
        return thenAgent(gameId, char, { ok: true, notice })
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
    if (!result.ok || !last) return thenAgent(gameId, char, result)
    // 확정하고 게임에 넣기: the last confirm also registers; if it could not even be recorded, the agent records it.
    const register = await finish(gameId, char)
    const waiting = getMake(store(gameId), char, now())?.job.steps.some((s) => s.waiting !== null) ?? false
    return { ...result, register, ...(waiting ? { autoRun: await agents.continueAfterDecision({ kind: 'make', gameId, char }) } : {}) }
  })
  handle('makerFinish', async (gameId, char): Promise<MakerActionResult> => pixelBusy(gameId, char) ?? { ok: true, register: await finish(gameId, char) })
  handle('makerRedo', (gameId, char, step, reason, discardPlacement) => pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ?? thenAgent(gameId, char, redoRoomDoodle(store(gameId), char, step, reason, now(), discardPlacement, makerAgentBusy(gameId, char))))
  handle('makerSaveTilesetWeights', async (gameId, char, edit): Promise<MakerActionResult> => {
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
  handle('makerApplyTileTransform', async (gameId, char, attempt, edits): Promise<MakerActionResult> => {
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
  handle('makerFix', (gameId, char, step, edits, reason) =>
    isRecord(edits) && 'transforms' in edits ? tileRefusal('보정 적용·재검사에서 회전·반전을 적용하세요.')
      : pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ?? thenAgent(gameId, char, requestFix(store(gameId), char, step, edits, reason, now())))
  // 부위 고치기: the moves are saved like any fix, then applied at once with the repository's tools (partEdits.ts).
  // Refused while an agent works on the asset; a failed apply leaves the decision to the agent (자동 이어서 실행).
  handle('makerApplyPartMoves', async (gameId, char, moves): Promise<MakerActionResult> => {
    const target = { kind: 'make' as const, gameId, char }
    if (agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
      return { ok: false, problems: [{ field: 'parts', message: '에이전트가 이 에셋을 작업하는 중입니다. 끝난 뒤 적용하세요.' }] }
    }
    const saved = requestFix(store(gameId), char, '06-parts', { moves }, '', now())
    if (!saved.ok) return saved
    const repo = dirname(app.getAppPath())
    const env = await toolEnv()
    const applied = await applyPartMoves(join(makeDir(getGame(gameId).path), char), char, moves, (script, args) => new Promise((resolve) => {
      execFile('python3', [join(repo, 'tools', 'make', script), ...args], { cwd: repo, env, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 },
        (error, stdout, stderr) => resolve({ code: error === null ? 0 : typeof error.code === 'number' ? error.code : null, stdout: String(stdout), stderr: String(stderr) }))
    }))
    if (!applied.ok) await agents.continueAfterDecision(target)
    return applied
  })
  handle('makerPick', (gameId, char, step, choice) => pixelBusy(gameId, char) ?? thenAgent(gameId, char, pickCandidate(store(gameId), char, step, choice, now())))
  handle('makerPresets', (gameId) => listPresets(store(gameId)))
  handle('makerSavePreset', (gameId, preset) => savePreset(store(gameId), preset))
  handle('makerGameSettings', (gameId) => getGameMake(store(gameId)))
  handle('makerDefaults', (gameId) => {
    const game = getGame(gameId).path
    const defaults = newAssetDefaults(store(gameId), readSettings(game).palette, (char) => readMakeDisplayName(game, char))
    return { ...defaults, registeredCharacters: registeredCharacterScales(game) }
  })
  handle('makerSaveGameSettings', (gameId, view, tileSize, heightRatio) => saveGameMake(store(gameId), view, tileSize, heightRatio))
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
  handle('makerReadPalette', (gameId, file) => readPaletteFile(getGame(gameId).path, file))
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
  handle('makerOpenDesignMarkup', (gameId, char, file) => openMakerMarkup(getGame(gameId).path, char, file, now()))
  handle('makerSaveDesignMarkup', (gameId, char, file, base, marks) =>
    saveMakerMarkup(getGame(gameId).path, char, file, base, marks, now()))
  handle('makerRedoDesignMarkup', (gameId, char, file, ref) => pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ??
    thenAgent(gameId, char, redoMakerMarkup(getGame(gameId).path, char, file, ref, now())))
  handle('makerCompareDesignMarkup', (gameId, char, file) => compareMakerMarkup(getGame(gameId).path, char, file, now()))
  handle('makerOpenTouchMarkup', (gameId, char) => openMakerMarkup(getGame(gameId).path, char, TOUCH_SOURCE, now(), '04-touch'))
  handle('makerSaveTouchMarkup', (gameId, char, base, marks) => {
    const busy = pixelBusy(gameId, char)
    return busy?.ok === false ? busy : saveMakerMarkup(getGame(gameId).path, char, TOUCH_SOURCE, base, marks, now(), '04-touch')
  })
  handle('makerRedoTouchMarkup', (gameId, char, ref) => pixelBusy(gameId, char) ??
    thenAgent(gameId, char, redoMakerMarkup(getGame(gameId).path, char, TOUCH_SOURCE, ref, now(), '04-touch')))
  handle('makerCompareTouchMarkup', (gameId, char) => compareMakerMarkup(getGame(gameId).path, char, TOUCH_SOURCE, now(), '04-touch'))
  const reflectEditor = async (gameId: string, char: string, step: '04-touch' | '06-poses' | '07-directions', attempt: number): Promise<MakerActionResult> => {
    const refuse = (message: string): MakerActionResult => ({ ok: false, problems: [{ field: step, message }] })
    const busy = pixelBusy(gameId, char)
    if (busy !== null) return busy
    if (makerAgentBusy(gameId, char)) return refuse('에이전트 작업이 끝난 뒤 Aseprite 저장을 반영하세요.')
    const game = getGame(gameId).path
    const path = join(makeDir(game), char)
    const repo = dirname(app.getAppPath())
    const script = { '04-touch': 'touch.py', '06-poses': 'poses.py', '07-directions': 'directions.py' }[step]
    try {
      if (step === '04-touch') {
        const review = openMakerMarkup(game, char, TOUCH_SOURCE, now(), step)
        if (!review.ok) return review
        if (!Number.isSafeInteger(attempt) || review.value.reflectAttempt !== attempt) {
          return refuse('손질 그림이 바뀌었습니다. 원본을 다시 여세요.')
        }
      } else {
        const make = store(gameId)
        const view = getMake(make, char, now())
        const review = view?.job.steps.find(record => record.id === step)
        if (!view || view.stale || view.fileProblem || review?.state !== 'needs_review'
          || !Number.isSafeInteger(attempt) || review.attempt !== attempt) {
          return refuse(step === '06-poses'
            ? '현재 무기 자세 확인에서만 Aseprite 저장을 반영할 수 있습니다.'
            : '현재 방향 그림 확인에서만 Aseprite 저장을 반영할 수 있습니다.')
        }
        if (unexportedEditors(game, make, char, view)?.step !== step) {
          return refuse(step === '06-poses' ? '반영할 무기 자세가 없습니다.' : '반영할 방향 그림이 없습니다.')
        }
      }
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    }
    pixelSaves.set(path, 'Aseprite 저장을 반영하고 있습니다. 잠시 뒤 다시 시도하세요.')
    try {
      const env = await toolEnv()
      await new Promise<void>((resolve, reject) =>
        execFile('python3', [join(repo, 'tools', 'make', script), path, '--reflect-aseprite', String(attempt)],
          { cwd: repo, env, timeout: 180_000 },
          (error, stdout, stderr) => error ? reject(new Error(stderr.trim() || stdout.trim() || error.message)) : resolve()))
      return { ok: true }
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    } finally {
      pixelSaves.delete(path)
      ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    }
  }
  handle('makerReflectTouchAseprite', (gameId, char, attempt) => reflectEditor(gameId, char, '04-touch', attempt))
  handle('makerAttachment', (gameId, char) => {
    const game = getGame(gameId).path
    const busy = pixelBusy(gameId, char)
    const attachment = registeredAttachment(game, char, now(), makerAgentBusy(gameId, char))
    return attachment && busy?.ok === false ? { ...attachment, reason: busy.problems[0].message } : attachment
  })
  handle('makerAttach', (gameId, char, madeFor) => {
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
  handle('makerReflectAseprite', (gameId, char, step, attempt) => step === '07-directions' || step === '06-poses'
    ? reflectEditor(gameId, char, step, attempt)
    : { ok: false, problems: [{ field: 'step', message: '이 단계에서는 Aseprite 저장을 반영할 수 없습니다.' }] })
}
