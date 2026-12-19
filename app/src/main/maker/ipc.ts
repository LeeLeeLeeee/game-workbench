import { assertMakerWritable } from '../aixel/migrationFiles'
import type { InvokeArgs, InvokeMethod, InvokeResult } from '../../shared/ipc'
import { readRoomDoodle, roomDoodleProblem, saveRoomDoodle } from './roomDoodle'
import { existsSync } from 'node:fs'
import { isRoomBoundaryProblem, ROOM_BOUNDARY_NOT_FOUND } from '../../shared/maker/files'
import { designReadyForRejectedPick } from '../../shared/maker/job'
import type { Point } from '../../shared/maker/projection'
import { readFile } from 'node:fs/promises'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { dirname, join, relative } from 'node:path'
import { app, BrowserWindow, dialog, shell, type OpenDialogOptions } from 'electron'
import { execFile } from 'node:child_process'
import { deleteRefusal, type AgentOrchestrator } from '../agents/orchestrator'
import { finishMake, mapFinishCheck } from './finish'
import { pythonToolProblem, toolEnv } from '../agents/executable'
import type { AssetRegistrationMetadata } from '../../shared/contracts/assets'
import type { MakerActionResult } from '../../shared/types'
import { EVENTS } from '../../shared/ipc'
import { agentSettings, getGame } from '../config'
import { strongerRetryModel } from '../../shared/agents'
import { readSettings } from '../workbench'
import { handle, type MainContext } from '../context'
import { compareMakerMarkup, openMakerMarkup, redoMakerMarkup, saveMakerMarkup } from './makerMarkup'
import { productionSettings } from '../productionFiles'
import { makeRunCommands } from './commands'
import { defaultPaletteColors, FIRST_CHARACTER_PALETTE, importPaletteFile } from './palette'
import { roomReadOnlyReason, roomViewport } from './roomEditor'
import { roomMaterialChoices } from './roomResources'
import { installedRoomMaterialChanges } from './roomMaterialRevisions'
import { listMapAssets, mapOutputMaterialBlockers } from './mapAssetSources'
import { readMapCompatibility } from './mapCompatibility'
import { missingMapHeightRegistrationMessage, screenRoomSize } from '../../shared/maker/map'
import { combatViewOf, GAME_GENRES } from '../../shared/gameGenre'
import { mapCompatibilityWarning } from '../../shared/maker/mapCompatibility'
import { createMakeStore, makeDir } from './store'
import { assetIdTaken, type AssetIds, type CameraView } from '../../shared/maker/kinds'
import { registeredDirectoryForWrite } from '../assets/registeredDirectory'
import { registrationPath } from '../assets/registrationOutput'
import { linkRegistration, searchRegistration } from '../assets/registrationSearch'
import { saveRegistrationSettings, withRegistrationLock } from '../assets/registrationTransaction'
import { registeredAssetIds, registeredCharacterScales, registeredPropRooms } from '../assets/scan'
import { registrationChoiceImages, registrationPreview, registerMake, restoreAssetRegistration } from '../assets/transfer'
import { deleteMake, makeDisplayName, readMakeDisplayName, renameMake } from './management'
import {
  confirmGate,
  createAsset,
  getGameMake,
  getMake,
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
  saveSetup,
  sendToAgent
} from './usecases'

const store = (gameId: string) => createMakeStore(getGame(gameId).path)
const now = (): string => new Date().toISOString()
function assetIds(path: string, drafts: string[]): AssetIds {
  return { drafts, registered: registeredAssetIds(path) }
}

export function registerMakerIpc(agents: AgentOrchestrator, ctx?: MainContext): void {
  function handleMakeWrite<M extends InvokeMethod>(method: M, fn: (...args: InvokeArgs<M>) => InvokeResult<M> | Promise<InvokeResult<M>>, mapOnly = true) {
    handle(method, (...args) => {
      const [gameId, char] = args as unknown[]
      if (typeof gameId === 'string' && typeof char === 'string' && char && !/[\\/]/.test(char) && char !== '.' && char !== '..') {
        assertMakerWritable(getGame(gameId).path, `art/make/${char}`)
        if (mapOnly && store(gameId).readSpec(char)?.kind !== 'map') throw new Error('방 제작에만 이 작업을 할 수 있습니다.')
      }
      return fn(...args)
    })
  }
  handle('makerReadDiagnosis', async (gameId, char, step, file) => {
    const game = getGame(gameId).path
    const recorded = store(gameId).readStatus(char)?.steps[step]?.diagnosis
    if (!recorded || recorded !== file || !recorded.toLowerCase().endsWith('.md')) return null
    const { path, stat } = registrationPath(game, `art/make/${char}/${recorded}`)
    return stat?.isFile() ? readFile(path, 'utf8') : null
  })
  handle('makerMapAssets', (gameId) => roomMaterialChoices(getGame(gameId).path))
  handle('makerGet', (gameId, char) => {
    const make = store(gameId)
    const view = getMake(make, char, now())
    if (!view) return null
    const game = getGame(gameId).path
    const displayName = makeDisplayName(game, char)
    if (view.spec.kind !== 'map') return { ...view, displayName, runCommands: { claude: '', codex: '', agy: '' } }
    const map = view.spec.map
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
    return { ...view, ...materials, mapCompatibilityWarning: compatibilityWarning, mapCompatibilityProblem, mapRegistrationProblem,
      registration: registrationPreview(game, char, view), displayName,
      runCommands: makeRunCommands(dirname(app.getAppPath()), join(game, view.dir), game) }
  })
  handle('makerCreate', (gameId, char, start, options) => {
    const game = getGame(gameId)
    const make = store(gameId)
    if (start.kind !== 'map') return { ok: false, problems: [{ field: 'kind', message: '이 앱에서는 방을 만듭니다.' }] }
    const kind = start.kind
    if (assetIdTaken(assetIds(game.path, make.listChars()), char, kind)) {
      return { ok: false, problems: [{ field: 'char', message: '이미 쓰는 파일 ID입니다. 다른 ID를 입력하세요.' }] }
    }
    return createAsset(make, char, start, now(), options)
  })
  handle('makerSearchRegistration', (gameId, char, action) => searchRegistration(getGame(gameId).path, char, action))
  handleMakeWrite('makerLinkRegistration', (gameId, char, approval) => {
    const result = linkRegistration(getGame(gameId).path, char, approval)
    if (result.ok) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  }, false)
  handle('makerCreateAlternative', (gameId, source, char, start, options): MakerActionResult => {
    try {
      if (!ASSET_NAME.test(source) || !ASSET_NAME.test(char)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
      const game = getGame(gameId).path
      const make = createMakeStore(game)
      if (make.readSpec(source)?.kind !== 'map' || start.kind !== 'map') throw new Error('기존 방과 같은 종류로 새로 만드세요.')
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
  handleMakeWrite('makerRename', (gameId, char, name) => renameMake(getGame(gameId).path, char, name), false)
  handleMakeWrite('makerDelete', (gameId, char): MakerActionResult | Promise<MakerActionResult> => {
    const refusal = deleteRefusal(agents, { kind: 'make', gameId, char })
    if (refusal !== null) return { ok: false, problems: [{ field: 'agent', message: refusal }] }
    return deleteMake(getGame(gameId).path, char, (path) => shell.trashItem(path))
  })
  handleMakeWrite('makerRegister', (gameId, char, approval, metadata) => {
    const result = registerMake(getGame(gameId).path, char, { approval, metadata })
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  }, false)
  handle('makerRegistrationImages', (gameId, char, path, approval) =>
    registrationChoiceImages(getGame(gameId).path, char, path, approval))
  handleMakeWrite('makerRestoreRegistration', (gameId, char, choice) => {
    const result = restoreAssetRegistration(getGame(gameId).path, char, choice)
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  }, false)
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
          if (error) { reject(new Error(pythonToolProblem(stderr, error.message))); return }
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
  handleMakeWrite('makerSend', (gameId, char) => pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ?? thenAgent(gameId, char, sendToAgent(store(gameId), char, now())))
  handle('makerRoomProjection', async (gameId, char): Promise<Point[]> => {
    const problem = '방 바닥 경계를 표시할 수 없습니다.'
    if (!ASSET_NAME.test(char)) throw new Error(problem)
    const spec = store(gameId).readSpec(char)
    if (spec?.kind !== 'map' || spec.map.view !== 'quarter') throw new Error(problem)
    const game = getGame(gameId).path
    const { path } = registrationPath(game, relative(game, join(makeDir(game), char)))
    const repo = dirname(app.getAppPath())
    const env = await toolEnv()
    return new Promise((resolve, reject) => {
      execFile('python3', [join(repo, 'tools/map/pixel.py'), path, '--projection'],
        { cwd: repo, env, timeout: 15_000 }, (error, stdout) => {
          if (!error) {
            try {
              const points: unknown = JSON.parse(stdout)
              if (Array.isArray(points) && points.length === 4 && points.every((point: unknown): point is Point =>
                Array.isArray(point) && point.length === 2 && point.every((n: unknown) => typeof n === 'number' && n >= 0 && n <= 1))) {
                resolve(points)
                return
              }
            } catch { /* The error is shown beside the boundary controls. */ }
          }
          reject(new Error(problem))
        })
    })
  })
  handleMakeWrite('makerRoomBoundary', async (gameId, char, file, sha256, box, retry): Promise<MakerActionResult> => {
    const problem = (message: string): MakerActionResult => ({ ok: false, problems: [{ field: '02-pixel', message }] })
    if (!ASSET_NAME.test(char) || !/^01-design\/[^/\\]+\.png$/.test(file) || !/^[a-f0-9]{64}$/.test(sha256) ||
        !Array.isArray(box) || box.length !== 4 || box.some(n => !Number.isSafeInteger(n) || n < 0) || typeof retry !== 'boolean') {
      return problem('바닥 경계의 원본과 크기를 다시 확인해 주세요.')
    }
    const saving = pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char)
    if (saving) return saving
    const target = { kind: 'make' as const, gameId, char }
    const view = getMake(store(gameId), char, now())
    if (view?.spec.kind !== 'map' || view.spec.map.view !== 'quarter' || view.stale || view.fileProblem || view.job.broken ||
        agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null || view.job.steps.some(step => step.state === 'running')) {
      return problem('지금은 바닥 경계를 조절할 수 없습니다.')
    }
    const design = view.job.steps.find(step => step.id === '01-design')
    const pixel = view.job.steps.find(step => step.id === '02-pixel')
    const restoreCandidate = !retry && view.rejected?.includes(file) && designReadyForRejectedPick(view.job) &&
      !(view.rejectedChecks?.[file] ?? []).some(check => check.severity !== 'warning' && !isRoomBoundaryProblem(check.detail))
    const candidateFailed = (design?.candidates.includes(file) || restoreCandidate) &&
      (view.previews[file]?.problems.some(isRoomBoundaryProblem) ||
        view.rejectedChecks?.[file]?.some(check => isRoomBoundaryProblem(check.detail)))
    const pixelFailed = pixel?.state === 'failed' && design?.outputs.find(output => output.file.endsWith('.png'))?.file === file &&
      (isRoomBoundaryProblem(pixel.message) || pixel.checks.some(check => isRoomBoundaryProblem(check.detail)))
    if (retry ? !pixelFailed : !candidateFailed) return problem('바닥 경계를 조절할 그림을 다시 열어 주세요.')
    const game = getGame(gameId).path
    const path = join(makeDir(game), char)
    pixelSaves.set(path, '바닥 경계를 저장하고 있습니다.')
    try {
      registrationPath(game, relative(game, join(path, file)))
      registrationPath(game, relative(game, join(path, file.replace(/\.png$/, '.preview.json'))))
      const repo = dirname(app.getAppPath())
      const env = await toolEnv()
      await new Promise<void>((resolve, reject) => {
        execFile('python3', [join(repo, 'tools/map/pixel.py'), path, retry ? '--recover' : '--preview', file,
          '--source-sha256', sha256, '--box', ...box.map(String), ...(restoreCandidate ? ['--restore-candidate'] : [])], { cwd: repo, env, timeout: 60_000 }, (error, _stdout, stderr) => {
          if (error) reject(new Error(stderr.trim() ? pythonToolProblem(stderr, error.message) : '칸 색상표를 다시 만들지 못했습니다.'))
          else resolve()
        })
      })
      return { ok: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return problem(isRoomBoundaryProblem(message) ? ROOM_BOUNDARY_NOT_FOUND : message)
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
    if (last && view?.spec.kind === 'map') {
      const { reason: problem } = mapFinishCheck(getGame(gameId).path, char)
      if (problem) return { ok: false, problems: [{ field: step, message: problem }] }
    }
    const result = confirmGate(store(gameId), char, step, now(), reason)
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
  handleMakeWrite('makerFix', (gameId, char, step, edits, reason) => {
    return pixelBusy(gameId, char) ?? mapWriteBlocked(gameId, char) ?? thenAgent(gameId, char, requestFix(store(gameId), char, step, edits, reason, now()))
  })
  handleMakeWrite('makerPick', (gameId, char, step, choice, fromRejected) => {
    if (fromRejected && makerAgentBusy(gameId, char)) {
      return { ok: false, problems: [{ field: 'agent', message: '에이전트 작업이 끝나거나 대기를 취소한 뒤 후보를 고르세요.' }] }
    }
    const busy = pixelBusy(gameId, char)
    if (busy) return busy
    const make = store(gameId)
    const result = pickCandidate(make, char, step, choice, now(), fromRejected, step === '01-design' ? decisions => {
      make.writeDesignPick(char, choice, decisions)
    } : undefined)
    return thenAgent(gameId, char, result, true)
  })
  handle('makerGameSettings', (gameId) => getGameMake(productionSettings(getGame(gameId).path)))
  handle('makerDefaults', (gameId) => {
    const { path, genre, screen, suggestFirstPalette } = getGame(gameId)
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
      registeredCharacters: registeredCharacterScales(path),
      roomSize: screenRoomSize(defaults.view, defaults.tileSize,
        roomViewport(path, screen ? [screen.width, screen.height] : genre ? [GAME_GENRES[genre].screen.width, GAME_GENRES[genre].screen.height] : undefined))
    }
  })
  handle('makerSaveGameSettings', (gameId, view, tileSize, heightRatio, floorThickness) => {
    const game = getGame(gameId).path
    const store = productionSettings(game)
    let previous: CameraView | null
    try { previous = getGameMake(store).view } catch { previous = null }
    const result = saveGameMake(store, view, tileSize, heightRatio, floorThickness)
    // A game keeps a 전투 시점 that differs from its production view until the user changes the production view.
    if (result.ok && previous !== view) saveRegistrationSettings(game, { view: combatViewOf(view) })
    return result
  })
  handle('makerImage', (gameId, char, relPath, source) => {
    const make = store(gameId)
    if (source !== 'registered-prop') return readImage(make, char, relPath)
    if (!ASSET_NAME.test(char) || relPath !== `${char}.png`) return null
    try {
      const bytes = make.readRegisteredMapMaterial(char, relPath)
      return bytes ? `data:image/png;base64,${bytes.toString('base64')}` : null
    } catch { return null }
  })
  handle('makerOpenPlacementFile', async (gameId, char): Promise<InvokeResult<'makerOpenPlacementFile'>> => {
    if (!ASSET_NAME.test(char)) return { ok: false, message: '방 이름을 확인하세요.' }
    const recovery = getMake(store(gameId), char, now())?.job.steps.find(step => step.id === '05-map')?.placementRecovery
    // Older recovery records include the original file path at the start of the diagnostic.
    const file = recovery?.file ?? recovery?.message.match(/^다시 요청을 처리할 수 없습니다\. ([^\s]+\.json)에서 /)?.[1]
    if (!file || !['placement.json', 'map.json'].includes(file.split('/').at(-1) ?? '')) {
      return { ok: false, message: '복구할 배치 파일을 찾을 수 없습니다.' }
    }
    const { path, stat } = registrationPath(getGame(gameId).path, `art/make/${char}/${file}`)
    if (!stat?.isFile()) return { ok: false, message: '복구할 배치 파일을 찾을 수 없습니다.' }
    const message = await shell.openPath(path)
    return message ? { ok: false, message } : { ok: true }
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

}
