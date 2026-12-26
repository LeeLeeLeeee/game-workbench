import { fixedBugScenes, listBugMemos, requestBugFix, saveBugMemo } from './bugMemos'
import { EVENTS } from '../../shared/ipc'
import type { GymPlayConnectionResult, PlayAddonUpdateResult } from '../../shared/gymPlayConnection'
import { app, BrowserWindow, dialog, shell, type OpenDialogOptions } from 'electron'
import { playAddonDir } from './addonFiles'
import { playArena } from './arena'
import { deleteFight, listFights, saveFight } from './fightRecords'
import { cancelCombat, prepareCombat, runCombat } from './combat'
import { saveSkillChecks } from './checks'
import { dirname, join, relative } from 'node:path'
import { addFeedback, applyAttempt, adoptAttempt, createExperiment, deleteExperimentAttempt, getExperiment, listExperiments, saveRequest, setVerdict } from './experiments'
import { deleteRefusal, type AgentOrchestrator } from '../agents/orchestrator'
import { getGame, godotPathFor } from '../config'
import type { MainContext } from '../context'
import { handle } from '../context'
import { gymServiceFor, type GymGame } from './service'
import { adoptSkillCase, readSkillAgentReport } from './skillAgent'
import { readFile } from 'node:fs/promises'
import { snapshotFile } from './store'
import { readFailedRun, readLogicAgentReport } from './logicAgent'
import { skillBoxParts, proposeSkillBoxes } from './skillBoxProposal'
import { checkSkillLook, readSkillLook } from './skillLook'
import { validItemName } from './inputs'
import { loadItem } from './item'
import { refreshInstalledRoomRuntime } from '../maker/roomRuntime'
import { readSettings } from '../workbench'
import { connectPlay, enableGym, importAddon, readPlayConnection, recordPlayVerified, validatePlayConnection } from './playConnection'
import { checkWiring, requestWiring } from './wiring'
import { readPlayAddon, restorePlayAddon, updatePlayAddon } from './playAddon'
import { importSkillNames, previewSkillNamesImport, readSkillNames, setSkillNames } from '../assets/skillNames'

/** Game entry + effective Godot path (per-game override, else global). */
function resolveGame(gameId: string): GymGame {
  const entry = getGame(gameId)
  return { id: entry.id, path: entry.path, name: entry.name, godot: godotPathFor(entry), view: readSettings(entry.path).view }
}

export function registerGymIpc(ctx: MainContext, agents: AgentOrchestrator): void {
  const gym = gymServiceFor(ctx)
  handle('listGymItems', (gameId) => gym.listGymItems(resolveGame(gameId)))
  handle('getGymItem', (gameId, item, runId, input) => gym.getGymItem(resolveGame(gameId), item, runId ?? null, input))
  handle('gymCaptureSnapshot', (gameId, item, runId) => gym.captureSnapshot(resolveGame(gameId), item, runId))
  handle('gymReadSnapshot', async (gameId, item, runId, reveal) => {
    const game = resolveGame(gameId)
    const result = await readFailedRun(game, item, runId)
    if (!result?.snapshotPath) return null
    const file = await snapshotFile(game.path, item, runId, result.snapshotPath)
    if (!file) return null
    if (reveal) {
      shell.showItemInFolder(file)
      return null
    }
    const bytes = await readFile(file)
    return `data:image/png;base64,${bytes.toString('base64')}`
  })
  handle('gymPlay', (gameId, item) => gym.play(resolveGame(gameId), item))
  handle('gymSaveAttempt', (gameId, item, session, attempt) => gym.saveAttempt(resolveGame(gameId), item, session, attempt))
  handle('gymRun', (gameId, item) => gym.run(resolveGame(gameId), item))
  handle('gymRunAll', (gameId) => gym.runAll(resolveGame(gameId)))
  handle('gymCancelRunAll', (gameId) => gym.cancelRunAll(gameId))
  handle('gymReplay', (gameId, item, inputName) => gym.replay(resolveGame(gameId), item, inputName))
  handle('getGymInput', (gameId, item, name) => gym.getInput(resolveGame(gameId), item, name))
  handle('gymForkInput', (gameId, item, name, frame, presses, hash) => gym.forkInput(resolveGame(gameId), item, name, frame, presses, hash))
  handle('gymRunInput', (gameId, item, name, presses, hash) => gym.runInput(resolveGame(gameId), item, name, presses, hash))
  handle('gymReplayInput', (gameId, item, name, frame, presses, hash) => gym.replayInput(resolveGame(gameId), item, name, frame, presses, hash))
  handle('gymDeleteInput', (gameId, item, inputName) =>
    gym.deleteInput(resolveGame(gameId), item, inputName, (path) => shell.trashItem(path))
  )
  handle('setGymJudgment', (gameId, item, session, verdict, memo) =>
    gym.setJudgment(resolveGame(gameId), item, session, verdict, memo)
  )
  handle('gymNewItem', (gameId, name, displayName) => gym.newItem(resolveGame(gameId), name, displayName))
  handle('gymLog', (gameId, item, runId) => gym.log(resolveGame(gameId), item, runId))

  const repo = dirname(app.getAppPath())
  const game = (gameId: string): string => getGame(gameId).path
  handle('skillNames', (gameId, includeImports) => readSkillNames(game(gameId), includeImports))
  handle('setSkillNames', (gameId, id, names, sha256) => {
    const result = setSkillNames(game(gameId), id, names, sha256)
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'effects' })
    return result
  })
  handle('skillNamesImportPreview', async (gameId, source) => {
    const path = game(gameId)
    if (source === '') {
      const window = BrowserWindow.getFocusedWindow()
      const options: OpenDialogOptions = {
        title: '게임 이름을 가져올 파일', defaultPath: path, properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }]
      }
      const picked = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options))
      if (picked.canceled || !picked.filePaths[0]) return { skills: {}, problems: [] }
      source = relative(path, picked.filePaths[0])
    }
    return previewSkillNamesImport(path, source)
  })
  handle('importSkillNames', (gameId, source, sha256) => {
    const result = importSkillNames(game(gameId), source, sha256)
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'effects' })
    return result
  })
  handle('gymBugList', (gameId) => listBugMemos(game(gameId), repo))
  handle('gymBugSave', async (gameId, memo) => {
    const result = await saveBugMemo(game(gameId), repo, memo)
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  handle('gymBugRequestFix', async (gameId, id, request, evidence) => {
    const run = evidence ? await readFailedRun(resolveGame(gameId), evidence.item, evidence.runId) : null
    if (evidence && !run) return { ok: false as const, message: '고른 실패 실행을 찾을 수 없습니다.' }
    const result = await requestBugFix(game(gameId), repo, id, request, run)
    if (!result.ok || !result.experiment) return result
    ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return { ...result, autoRun: await agents.continueAfterDecision({ kind: 'experiment', gameId, experiment: result.experiment, attempt: result.id }) }
  })
  handle('gymRunFixedBugs', async (gameId) => {
    const scenes = await fixedBugScenes(game(gameId), repo)
    if (scenes.length === 0) return { ok: false, message: '고침 확인한 메모가 없습니다' }
    return gym.runAll(resolveGame(gameId), scenes)
  })
  handle('gymArenaPlay', (gameId, input) => playArena(resolveGame(gameId), repo, input))
  handle('gymFights', (gameId) => listFights(game(gameId)))
  handle('gymSaveFight', (gameId, fight) => {
    const result = saveFight(game(gameId), fight)
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  handle('gymDeleteFight', async (gameId, id) => {
    const result = await deleteFight(game(gameId), id, (path) => shell.trashItem(path))
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  const gymSource = join(repo, 'godot/addons/gym')
  handle('gymPlayConnection', (gameId) => validatePlayConnection(resolveGame(gameId), gymSource))
  handle('gymPlayConnect', async (gameId, action): Promise<GymPlayConnectionResult> => {
    const entry = resolveGame(gameId)
    if (action === 'open-guide') {
      const message = await shell.openPath(join(playAddonDir(repo), 'README.md'))
      return message ? { ok: false, message } : { ok: true, connection: readPlayConnection(entry, gymSource) }
    }
    let chosen: string | undefined
    if (action === 'pick-scene') {
      const options: OpenDialogOptions = { title: '내 게임 전투 장면 고르기', defaultPath: entry.path,
        properties: ['openFile'], filters: [{ name: 'Godot 전투 장면', extensions: ['tscn'] }] }
      const window = BrowserWindow.getFocusedWindow()
      const result = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options))
      if (!result.canceled) chosen = result.filePaths[0]
    }
    const result = await connectPlay(entry, gymSource, chosen)
    if (result.ok && (action !== 'pick-scene' || chosen)) ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  const addon = playAddonDir(repo)
  handle('playAddon', (gameId) => readPlayAddon(resolveGame(gameId).path, addon))
  handle('playAddonUpdate', async (gameId, token): Promise<PlayAddonUpdateResult> => {
    const entry = resolveGame(gameId)
    const result = updatePlayAddon(entry.path, addon, token)
    ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    if (!result.ok) return result
    // The rooms' own copies too, so a game run from Godot plays the new code without putting its rooms in again.
    let rooms: string | undefined
    try { refreshInstalledRoomRuntime(entry.path, addon) } catch (error) { rooms = error instanceof Error ? error.message : String(error) }
    const imported = await importAddon(entry, 'workbench_play')
    const warning = imported.problem ? [imported.problem, imported.log, 'Godot 편집기에서 이 게임을 열어 가져오기를 마치세요.'].filter(Boolean).join('\n') : imported.warning
    return { ...result, warning: [rooms, warning].filter(Boolean).join('\n') || undefined }
  })
  handle('playAddonRestore', (gameId, name = 'workbench_play'): PlayAddonUpdateResult => {
    if (name !== 'gym' && name !== 'workbench_play') throw new Error('알 수 없는 애드온입니다.')
    const result = restorePlayAddon(resolveGame(gameId).path, name === 'gym' ? gymSource : addon, name)
    ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  handle('gymAddon', (gameId) => readPlayAddon(game(gameId), gymSource, 'gym'))
  handle('gymEnable', async (gameId, token) => {
    const result = await enableGym(resolveGame(gameId), gymSource, token, (addonStage) =>
      ctx.emit(EVENTS.gymProgress, { gameId, item: null, activity: 'auto', addonStage, done: 0, total: 0, finished: false }))
    ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  handle('gymWiringRequest', async (gameId, request) => {
    const result = requestWiring(resolveGame(gameId), repo, request)
    if (!result.ok || !result.experiment) return result
    ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return { ...result, autoRun: await agents.continueAfterDecision({ kind: 'experiment', gameId, experiment: result.experiment, attempt: result.id }) }
  })
  handle('gymWiringCheck', async (gameId, experiment, attempt) => {
    const result = await checkWiring(resolveGame(gameId), repo, experiment, attempt)
    ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  handle('gymSkillBoxParts', (gameId, skill) => skillBoxParts(game(gameId), skill, true))
  handle('gymProposeSkillBoxes', (gameId, input) => proposeSkillBoxes(game(gameId), input))
  handle('gymSkillLook', (gameId, skillId) => readSkillLook(game(gameId), skillId))
  handle('gymReadSkillLook', (gameId, input) => checkSkillLook(game(gameId), input))
  handle('gymCombatPrepare', (gameId, input) => prepareCombat(resolveGame(gameId), input))
  handle('gymCombatRun', async (gameId, input) => {
    const entry = resolveGame(gameId)
    const scene = input.venue === 'game' ? readPlayConnection(entry).scene : null
    const result = await runCombat(entry, repo, input, (event) => ctx.emit(EVENTS.gymCombatProgress, event))
    if (scene && result.ok && recordPlayVerified(entry.path, scene, result)) ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  handle('gymCombatCancel', (gameId, requestId) => cancelCombat(gameId, requestId))
  handle('saveSkillChecks', (gameId, skillId, checks) => {
    const path = game(gameId)
    if (typeof checks === 'object' && checks !== null && 'kind' in checks && checks.kind === 'adopt') {
      const result = adoptSkillCase(path, skillId, checks.caseId, checks.skillSha256, checks.proposedAt)
      if (result.ok) gym.notifyAgentChange(gameId)
      return result
    }
    return saveSkillChecks(path, skillId, checks)
  })
  handle('gymSkillAgentReport', (gameId, skillId) => readSkillAgentReport(game(gameId), skillId))
  handle('gymLogicAgentReport', (gameId, item) => readLogicAgentReport(game(gameId), item))
  handle('gymSaveConditionRequest', async (gameId, item, want) => {
    const path = game(gameId)
    if (typeof want !== 'string' || !want.trim() || want.length > 2000) return { ok: false, message: '원하는 조건을 1~2000자로 적으세요.' }
    if (!validItemName(item) || !(await loadItem(path, item))) return { ok: false, message: '장면을 찾을 수 없습니다.' }
    const draft = createExperiment(path, { name: `${item} 조건 쓰기`, kind: 'logic', targetLabel: item, scene: item, staging: null, importedFrom: null })
    if (!draft.ok) return draft
    const result = saveRequest(path, repo, draft.id, { want: want.trim(), keep: '', problem: '' }, null)
    if (result.ok) gym.notifyAgentChange(gameId)
    return result
  })
  handle('listExperiments', (gameId) => listExperiments(game(gameId)))
  handle('getExperiment', (gameId, id) => getExperiment(game(gameId), repo, id))
  handle('deleteExperimentAttempt', async (gameId, experiment, attempt) => {
    const targets = attempt === '' ? agents.activeTargets(gameId).filter((target) => target.kind === 'experiment' && target.experiment === experiment)
      : [{ kind: 'experiment' as const, gameId, experiment, attempt }]
    for (const target of targets) {
      const refusal = deleteRefusal(agents, target)
      if (refusal !== null) return { ok: false as const, message: refusal }
    }
    const result = await deleteExperimentAttempt(game(gameId), repo, experiment, attempt, (path) => shell.trashItem(path))
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  handle('createExperiment', (gameId, draft) => createExperiment(game(gameId), draft))
  // A saved request is a new attempt, the agent's turn: 확정하면 자동으로 이어서 실행.
  handle('saveExperimentRequest', async (gameId, id, request, from, evidence) => {
    const run = evidence ? await readFailedRun(resolveGame(gameId), evidence.item, evidence.runId) : null
    if (evidence && !run) return { ok: false as const, message: '고른 실패 실행을 찾을 수 없습니다.' }
    const result = saveRequest(game(gameId), repo, id, request, from, run)
    return result.ok ? { ...result, autoRun: await agents.continueAfterDecision({ kind: 'experiment', gameId, experiment: id, attempt: result.id }) } : result
  })
  handle('addExperimentFeedback', (gameId, id, attempt, item) => addFeedback(game(gameId), id, attempt, item))
  handle('setExperimentVerdict', (gameId, id, attempt, verdict) => {
    const result = setVerdict(game(gameId), repo, id, attempt, verdict)
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
  handle('applyExperimentAttempt', (gameId, id, attempt, mode, name) => applyAttempt(game(gameId), repo, id, attempt, mode, name))
  handle('adoptExperimentAttempt', (gameId, id, attempt, apply) => {
    const result = adoptAttempt(game(gameId), repo, id, attempt, apply)
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'gym' })
    return result
  })
}
