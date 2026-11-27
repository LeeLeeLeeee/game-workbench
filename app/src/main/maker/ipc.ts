import { existsSync } from 'node:fs'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, shell, type OpenDialogOptions } from 'electron'
import { execFile, execFileSync } from 'node:child_process'
import type { AgentOrchestrator } from '../agents/orchestrator'
import { finishMake } from './finish'
import { toolEnv } from '../agents/executable'
import { applyPartMoves } from './partEdits'
import type { MakerActionResult } from '../../shared/types'
import { EVENTS, IPC, type InvokeArgs, type InvokeResult } from '../../shared/ipc'
import { getGame } from '../config'
import { readSettings } from '../workbench'
import { handle, type MainContext } from '../context'
import { makeRunCommands } from './commands'
import { createDefaultPalette, importPaletteFile, readPaletteFile } from './palette'
import { listMapAssets } from './mapAssetSources'
import { createRoom, keepRoomDraft, openRoom, publishRoom, saveRoom } from './roomEditor'
import { createMakeStore, makeDir } from './store'
import { makerAsepriteFile } from '../assets/aseprite'
import { materialRegistrationPreview, registerMake, restoreMaterialRegistration } from '../assets/transfer'
import { deleteMake, makeDisplayName, renameMake } from './management'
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
  requestRedo,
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

/**
 * Why the folder cannot go to the trash now: an agent writes in it (running, being started) or will (대기). 이름 변경
 * only writes _display.json, which no agent touches, so it is not refused.
 */
function deleteRefusal(agents: AgentOrchestrator, gameId: string, char: string): string | null {
  const target = { kind: 'make' as const, gameId, char }
  if (agents.runOf(target)?.state === 'running') return '작업 중에는 지울 수 없습니다. 먼저 멈춰 주세요.'
  const waiting = agents.waiting(target)
  if (waiting === 'starting') return '작업을 시작하는 중이라 지울 수 없습니다. 먼저 멈춰 주세요.'
  if (waiting === 'queued') return '대기 중에는 지울 수 없습니다. 먼저 대기를 취소해 주세요.'
  return null
}

/**
 * Character maker methods: makerGet, makerCreate, makerSaveSkeleton, makerSaveCriteria, makerPreviewRequests,
 * makerSend, makerConfirm, makerRedo, makerPick, makerPresets, makerSavePreset, makerPoses, makerSavePose, makerImage,
 * makerReadPalette, makerPickPalette, makerGameSettings, makerSaveGameSettings.
 */
export function registerMakerIpc(agents: AgentOrchestrator, ctx?: MainContext): void {
  handle('makerMapAssets', (gameId) => listMapAssets(store(gameId)))
  handle('makerRoomOpen', async (gameId, room, draft) => {
    const repo = dirname(app.getAppPath())
    const env = await toolEnv()
    const result = openRoom(getGame(gameId).path, room, draft, (maker) => {
      try {
        return JSON.parse(execFileSync('python3', [join(repo, 'tools/make/map_terrain.py'), 'placement-edits', maker],
          { cwd: repo, env, timeout: 5000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) as unknown
      } catch (error) {
        const detail = isRecord(error) && typeof error.stderr === 'string' ? error.stderr.trim() : ''
        throw new Error(detail || '옛 방에서 칠한 지형 칸을 읽을 수 없습니다.')
      }
    })
    if (draft) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerRoomCreate', (gameId, source, room, size) => {
    const result = createRoom(getGame(gameId).path, source, room, size)
    if (result.ok) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerRoomSave', (gameId, room, session, revision, placement, confirm) =>
    saveRoom(getGame(gameId).path, room, session, revision, placement, confirm))
  ipcMain.on(IPC.makerRoomDraft, (event, ...[gameId, room, session, placement, base]: InvokeArgs<'makerRoomDraft'>) => {
    let result: InvokeResult<'makerRoomDraft'>
    try {
      result = { ok: true, path: keepRoomDraft(getGame(gameId).path, room, session, placement, base) }
    } catch (error) {
      result = { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
    event.returnValue = result
  })
  handle('makerRoomPublish', (gameId, room, revision) => {
    const result = publishRoom(getGame(gameId).path, room, revision)
    if (result.ok) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerMaterials', (gameId) => listFinishedMaterials(store(gameId)))
  handle('makerGet', (gameId, char) => {
    const view = getMake(store(gameId), char, now())
    if (view === null) return null
    const game = getGame(gameId).path
    let canOpenAseprite = false
    try { canOpenAseprite = makerAsepriteFile(game, view) !== null } catch { /* Unreadable work files cannot be opened. */ }
    return { ...view, canOpenAseprite, registration: materialRegistrationPreview(game, char, view),
      displayName: makeDisplayName(game, char), runCommands: makeRunCommands(dirname(app.getAppPath()), join(game, view.dir), char) }
  })
  handle('makerCreate', (gameId, char, start, options) => createAsset(store(gameId), char, start, now(), options))
  handle('makerRename', (gameId, char, name) => renameMake(getGame(gameId).path, char, name))
  handle('makerDelete', (gameId, char): MakerActionResult | Promise<MakerActionResult> => {
    const refusal = deleteRefusal(agents, gameId, char)
    if (refusal !== null) return { ok: false, problems: [{ field: 'agent', message: refusal }] }
    return deleteMake(getGame(gameId).path, char, (path) => shell.trashItem(path))
  })
  handle('makerRegister', (gameId, char, approval) => {
    const result = registerMake(getGame(gameId).path, char, { approval })
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerRestoreRegistration', (gameId, char) => {
    const result = restoreMaterialRegistration(getGame(gameId).path, char)
    ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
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
  const terrainSaves = new Set<string>()
  const terrainBusy = (gameId: string, char: string): MakerActionResult | null =>
    terrainSaves.has(join(makeDir(getGame(gameId).path), char))
      ? { ok: false, problems: [{ field: '02-pixel', message: '칸 색상표를 저장하고 있습니다. 저장이 끝난 뒤 다시 시도하세요.' }] }
      : null
  handle('makerSend', (gameId, char) => terrainBusy(gameId, char) ?? thenAgent(gameId, char, sendToAgent(store(gameId), char, now())))
  handle('makerMapTerrain', async (gameId, char) => {
    const result = await terrainCommand(gameId, char, 'review')
    if (isRecord(result) && result.retired === true) ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerConfirm', async (gameId, char, step, reason, terrainReview) => {
    const saving = terrainBusy(gameId, char)
    if (saving !== null) return saving
    const view = getMake(store(gameId), char, now())
    if (view?.spec.kind === 'map' && step === '02-pixel') {
      const target = { kind: 'make' as const, gameId, char }
      const path = join(makeDir(getGame(gameId).path), char)
      if (view.stale || !view.job.steps.find((s) => s.id === step)?.canConfirm || !terrainReview
          || agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null) {
        return { ok: false, problems: [{ field: step, message: '작업이 끝난 뒤 칸 색상표를 다시 열어 확인하세요.' }] }
      }
      terrainSaves.add(path)
      try {
        const result = await terrainCommand(gameId, char, 'confirm', terrainReview)
        const notice = isRecord(result) && typeof result.notice === 'string' ? result.notice : undefined
        return thenAgent(gameId, char, { ok: true, notice })
      } catch (error) {
        return { ok: false, problems: [{ field: step, message: error instanceof Error ? error.message : String(error) }] }
      } finally {
        terrainSaves.delete(path)
        ctx?.emit(EVENTS.changed, { gameId, scope: 'maker' })
      }
    }
    const last = view?.job.steps.at(-1)?.id === step
    const result = confirmGate(store(gameId), char, step, now(), reason)
    if (!result.ok || !last) return thenAgent(gameId, char, result)
    // 확정하고 게임에 넣기: the last confirm also registers; if it could not even be recorded, the agent records it.
    const register = await finishMake(gameId, char)
    const waiting = getMake(store(gameId), char, now())?.job.steps.some((s) => s.waiting !== null) ?? false
    return { ...result, register, ...(waiting ? { autoRun: await agents.continueAfterDecision({ kind: 'make', gameId, char }) } : {}) }
  })
  handle('makerFinish', async (gameId, char): Promise<MakerActionResult> => terrainBusy(gameId, char) ?? { ok: true, register: await finishMake(gameId, char) })
  handle('makerRedo', (gameId, char, step, reason, discardPlacement) => terrainBusy(gameId, char) ?? thenAgent(gameId, char, requestRedo(store(gameId), char, step, reason, now(), discardPlacement)))
  handle('makerFix', (gameId, char, step, edits, reason) => terrainBusy(gameId, char) ?? thenAgent(gameId, char, requestFix(store(gameId), char, step, edits, reason, now())))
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
  handle('makerPick', (gameId, char, step, choice) => terrainBusy(gameId, char) ?? thenAgent(gameId, char, pickCandidate(store(gameId), char, step, choice, now())))
  handle('makerPresets', (gameId) => listPresets(store(gameId)))
  handle('makerSavePreset', (gameId, preset) => savePreset(store(gameId), preset))
  handle('makerGameSettings', (gameId) => getGameMake(store(gameId)))
  handle('makerDefaults', (gameId) => {
    const game = getGame(gameId).path
    return newAssetDefaults(store(gameId), readSettings(game).palette, (char) => makeDisplayName(game, char))
  })
  handle('makerSaveGameSettings', (gameId, view, tileSize) => saveGameMake(store(gameId), view, tileSize))
  handle('makerPoses', (gameId) => listPoses(store(gameId)))
  handle('makerSavePose', (gameId, pose) => savePose(store(gameId), pose))
  handle('makerImage', (gameId, char, relPath) => readImage(store(gameId), char, relPath))
  handle('makerJson', (gameId, char, relPath) => readJson(store(gameId), char, relPath))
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
}
