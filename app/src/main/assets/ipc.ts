import { execFile } from 'node:child_process'
import { toolEnv } from '../agents/executable'
import { isRecord } from '../workbench'
import { refreshMakerWatch } from '../watch'
import { getSound, importSound, saveSound } from './sounds'
import { labDelete, labList, labSave } from '../gym/lab'
import { saveReactions } from './reactions'
import { saveHurtboxes } from './hurtboxes'
import { saveHand } from './hand'
import { saveItemCombat } from './itemCombat'
import { equipment, saveEquipment, weaponItems } from './equipment'
import { bakeEffect, effectBakeStatus } from './effectBake'
import type { AgentOrchestrator } from '../agents/orchestrator'
import { DIRECTION_LABELS, type AnimationResult, type AnimationView } from '../../shared/animation'
import { getGame } from '../config'
import { app, BrowserWindow, dialog, shell } from 'electron'
import { dirname, join } from 'node:path'
import type { ActionResult } from '../../shared/types'
import { handle } from '../context'
import { gameCodeHandoff } from './gameCodeHandoff'
import { setRegisteredAssetMetadata } from './transfer'
import { renameRegisteredAsset, sharesDisplayName } from '../maker/management'
import { getCharacter, listCharacters, registeredThumb, setFps } from './scan'
import { readAssetEffects, saveAssetEffects } from './assetEffects'
import { makeMaterial, materialView } from './effectMaterialView'
import { getEffectMaterial } from './effectMaterial'
import { existsSync, realpathSync } from 'node:fs'
import { createMakeStore } from '../maker/store'
import { makeThumb } from '../maker/usecases'
import { launchAseprite, openAssetInAseprite } from './aseprite'
import { createEffect, createSkill, deleteEffect, deleteSkill, duplicateEffect, importEffectSheet, listPlayAssets, saveEffect, saveSkill, playRoot } from './playAssets'
import { animationWorkFile, compareAnimationMarkup, createAnimation, createOtherDirectionRequests, deleteAnimation, getAnimation, getAnimationLiveFrames, getAnimationReviewReference, getAnimationRevisionBaseline, getAnimationScopeBaseline, listAnimationMarkup, listAnimations, openAnimationMarkup, publishAnimation, retryAnimation, revertAnimation, sameMotionRequests, saveAnimationMarkup } from './animation'
import { scanCleanup, trashCleanup, type CleanupBusy } from '../cleanup'
import type { AgentTarget } from '../../shared/agents'
import { diagnoseExportExclusions } from './exportExclusions'
import { getPath, getSkillPathLink, listPaths, savePath, saveSkillPathLink } from './pathStore'
import { exportPathEffect } from './pathEffect'

/** An agent works on it or waits to: not deleted, by 요청 삭제, 정리 or registering. */
const busy = (agents: AgentOrchestrator, target: AgentTarget): boolean => agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null

/** Assets tab methods: listCharacters, getCharacter, setFps. */
export function registerAssetsIpc(agents: AgentOrchestrator): void {
  const repo = dirname(app.getAppPath())
  const rechecks = new Set<string>()
  const assetKey = (path: string, asset: string): string => JSON.stringify([realpathSync(path), asset])
  const checkingMessage = '고친 그림을 검사하고 있습니다. 잠시 뒤 다시 시도하세요.'
  function animationNotice(gameId: string, asset: string, view: AnimationView): AnimationView {
    if (view.state !== 'requested' || view.stale || view.superseded || view.running) return view
    const target = { kind: 'animation', gameId, asset, id: view.spec.id } as const
    const queued = agents.queuedOf(target)
    if (queued !== null) return { ...view, queued, message: '요청을 저장했습니다. 앞 작업이 끝나면 시작합니다.' }
    if (agents.waiting(target) === 'starting') return { ...view, running: true, message: '에이전트 실행을 준비하고 있습니다.' }
    return view
  }
  handle('animationList', (gameId, asset) => listAnimations(getGame(gameId).path, asset, repo, (id) => agents.runOf({ kind: 'animation', gameId, asset, id }))
    .map((view) => animationNotice(gameId, asset, view)))
  handle('animationGet', (gameId, asset, id) => animationNotice(gameId, asset,
    getAnimation(getGame(gameId).path, asset, id, repo, agents.runOf({ kind: 'animation', gameId, asset, id }))))
  handle('animationScopeBaseline', (gameId, asset, id) => getAnimationScopeBaseline(getGame(gameId).path, asset, id))
  handle('animationRevisionBaseline', (gameId, asset, id, sheetSha256) => getAnimationRevisionBaseline(getGame(gameId).path, asset, id, sheetSha256))
  handle('animationReviewReference', (gameId, asset, id, frame) => getAnimationReviewReference(getGame(gameId).path, asset, id, frame))
  // A new request (or 다시 요청) is the agent's turn: 확정하면 자동으로 이어서 실행.
  const thenAgent = async (gameId: string, asset: string, result: AnimationResult): Promise<AnimationResult> => {
    if (!result.ok) return result
    refreshMakerWatch(gameId)
    return { ...result, autoRun: await agents.continueAfterDecision({ kind: 'animation', gameId, asset, id: result.id }) }
  }
  handle('animationCreate', (gameId, asset, request) => thenAgent(gameId, asset, createAnimation(getGame(gameId).path, asset, request)))
  const markupBusy = (gameId: string, asset: string, id: string): void => {
    if (busy(agents, { kind: 'animation', gameId, asset, id })) throw new Error('에이전트 작업이 끝난 뒤 표시를 사용하세요.')
  }
  handle('animationRetry', (gameId, asset, id, reason, options) => {
    if (!Array.isArray(options) && options?.attachments?.markup?.length) markupBusy(gameId, asset, id)
    return thenAgent(gameId, asset, retryAnimation(getGame(gameId).path, asset, id, reason, options))
  })
  handle('animationMarkupOpen', (gameId, asset, id, frame, expectedSheet) => {
    markupBusy(gameId, asset, id)
    return openAnimationMarkup(getGame(gameId).path, asset, id, frame, expectedSheet)
  })
  handle('animationMarkupSave', (gameId, asset, id, frame, source, marks) => {
    markupBusy(gameId, asset, id)
    return saveAnimationMarkup(getGame(gameId).path, asset, id, frame, source, marks)
  })
  handle('animationMarkupList', (gameId, asset, id, sha256) => listAnimationMarkup(getGame(gameId).path, asset, id, sha256))
  handle('animationMarkupCompare', (gameId, asset, id, frame, sheetSha256) => compareAnimationMarkup(getGame(gameId).path, asset, id, frame, sheetSha256))
  handle('animationPublish', async (gameId, asset, id): Promise<AnimationResult> => {
    const game = getGame(gameId).path
    const target = { kind: 'animation' as const, gameId, asset, id }
    if (rechecks.has(assetKey(game, asset))) return { ok: false, message: checkingMessage }
    const result = publishAnimation(game, asset, id, repo, agents.runOf(target), agents.waiting(target))
    if (!result.ok) return result
    // The registered request is the final one: the asset's other requests for the motion can never be registered, so
    // they go to the trash (2026-11-24 user). One an agent works on stays, for 정리 to list once it stops.
    let trashed = 0
    try {
      for (const other of sameMotionRequests(game, asset, id)) {
        if (busy(agents, { kind: 'animation', gameId, asset, id: other.id }) || !other.unchanged()) continue
        await shell.trashItem(other.dir)
        trashed += 1
      }
    } catch { /* What did not go stays listed on 정리. */ }
    let directionMessage: string | undefined
    try {
      const requests = createOtherDirectionRequests(game, asset, id)
      const messages: string[] = []
      for (const { direction, result: request } of requests) {
        try {
          const next = await thenAgent(gameId, asset, request)
          messages.push(`${DIRECTION_LABELS[direction]} ${next.ok ? '요청 저장함' : next.message}`)
        } catch {
          messages.push(`${DIRECTION_LABELS[direction]} 요청은 저장했습니다. 동작 목록에서 실행 상태를 확인하세요.`)
        }
      }
      directionMessage = messages.length ? messages.join(' · ') : undefined
    } catch {
      directionMessage = '방향별 요청을 준비하지 못했습니다. 동작 목록에서 빠진 방향을 요청하세요.'
    }
    return { ...result, trashed, directionMessage }
  })
  handle('animationOpen', async (gameId, asset, id): Promise<ActionResult> => {
    try {
      await launchAseprite(animationWorkFile(getGame(gameId).path, asset, id))
      return { ok: true }
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
  })
  /** The app's own clip.py checks of a job in review: one at a time per asset, never while an agent works on it. */
  type Check = { command: string[]; ready: (view: AnimationView) => boolean; notReady: string; generic: string; afterAgent: string }
  const checkJob = async (gameId: string, asset: string, id: string, { command, ready, notReady, generic, afterAgent }: Check): Promise<ActionResult> => {
    const target = { kind: 'animation' as const, gameId, asset, id }
    const agentMessage = `에이전트가 작업 중이거나 기다리고 있습니다. 끝나거나 멈춘 뒤 ${afterAgent}`
    let reserved: string | undefined
    try {
      const game = getGame(gameId).path
      const key = assetKey(game, asset)
      if (rechecks.has(key)) return { ok: false, message: checkingMessage }
      if (busy(agents, target)) return { ok: false, message: agentMessage }
      const view = getAnimation(game, asset, id, repo, agents.runOf(target))
      if (!ready(view) || view.stale) return { ok: false, message: notReady }
      const folder = dirname(animationWorkFile(game, asset, id))
      rechecks.add(key)
      reserved = key
      const env = await toolEnv()
      if (busy(agents, target)) return { ok: false, message: agentMessage }
      return await new Promise<ActionResult>((resolve) => {
        execFile('python3', [join(repo, 'tools/animate/clip.py'), command[0], folder, ...command.slice(1)], { cwd: repo, env, timeout: 120_000 },
          (error, stdout) => {
            let result: unknown
            try { result = JSON.parse(stdout) } catch { /* Process errors use the on-screen message. */ }
            if (!error && isRecord(result) && result.ok === true) return resolve({ ok: true })
            const message = isRecord(result) && typeof result.error === 'string' ? result.error.split('\n')[0] : generic
            resolve({ ok: false, message })
          })
      })
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : generic }
    } finally {
      if (reserved !== undefined) rechecks.delete(reserved)
    }
  }
  handle('animationRecheck', (gameId, asset, id): Promise<ActionResult> => checkJob(gameId, asset, id, {
    command: ['recheck'], ready: (view) => view.state === 'edited', notReady: '손으로 고친 그림을 저장한 뒤 다시 검사하세요.',
    generic: '고친 그림을 검사하지 못했습니다. 저장한 뒤 다시 시도하세요.', afterAgent: '다시 검사하세요.' }))
  handle('animationRestoreCut', (gameId, asset, id, change): Promise<ActionResult> => checkJob(gameId, asset, id, 'undo' in change ? {
    command: ['restore-cut', '--undo'], ready: (view) => view.state === 'review' && view.restoredCut !== undefined,
    notReady: '취소할 컷 되돌리기가 없습니다.', generic: '되돌리기를 취소하지 못했습니다. 다시 시도하세요.', afterAgent: '취소하세요.'
  } : {
    command: ['restore-cut', String(change.frame)], ready: (view) => view.state === 'review' && !!view.facts.revision?.redrawn.includes(change.frame),
    notReady: '검토 중인 동작에서 새로 그린 컷만 수정 전으로 되돌릴 수 있습니다.',
    generic: '컷을 되돌리지 못했습니다. 다시 시도하세요.', afterAgent: '되돌리세요.'
  }))
  handle('animationRevert', (gameId, asset, id): ActionResult => {
    const game = getGame(gameId).path
    const key = assetKey(game, asset)
    if (rechecks.has(key)) return { ok: false, message: checkingMessage }
    if (busy(agents, { kind: 'animation', gameId, asset, id }))
      return { ok: false, message: '에이전트가 작업 중이거나 기다리고 있습니다. 끝나거나 멈춘 뒤 되돌리세요.' }
    rechecks.add(key)
    try {
      return revertAnimation(game, asset, id)
    } finally {
      rechecks.delete(key)
    }
  })
  handle('animationDelete', (gameId, asset, id): ActionResult | Promise<ActionResult> => {
    const target = { kind: 'animation' as const, gameId, asset, id }
    if (rechecks.has(assetKey(getGame(gameId).path, asset))) return { ok: false, message: checkingMessage }
    if (busy(agents, target)) return { ok: false, message: '에이전트가 작업 중이거나 차례를 기다리는 요청은 지울 수 없습니다. 먼저 멈춰 주세요.' }
    return deleteAnimation(getGame(gameId).path, asset, id, (path) => shell.trashItem(path))
  })
  const busyOf = (gameId: string): CleanupBusy => ({
    animation: (asset, id) => rechecks.has(assetKey(getGame(gameId).path, asset)) || busy(agents, { kind: 'animation', gameId, asset, id }),
    make: (char) => busy(agents, { kind: 'make', gameId, char })
  })
  handle('cleanupList', (gameId) => scanCleanup(getGame(gameId).path, busyOf(gameId)))
  handle('cleanupTrash', (gameId, ids) => trashCleanup(getGame(gameId).path, ids, busyOf(gameId), (path) => shell.trashItem(path)))
  handle('listCharacters', (gameId) => listCharacters(getGame(gameId).path))
  handle('assetThumb', (gameId, source, name) => {
    const game = getGame(gameId).path
    return source === 'registered' ? registeredThumb(game, name) : makeThumb(createMakeStore(game), name, new Date().toISOString())
  })
  handle('saveHand', (gameId, character, motion, hand) => saveHand(getGame(gameId).path, character, motion, hand))
  handle('equipment', (gameId) => equipment(getGame(gameId).path))
  handle('saveEquipment', (gameId, character, item) => saveEquipment(getGame(gameId).path, character, item))
  handle('weaponItems', (gameId) => weaponItems(getGame(gameId).path))
  handle('saveItemCombat', (gameId, item, combat) => saveItemCombat(getGame(gameId).path, item, combat))
  handle('gameCodeHandoff', (gameId, room, draft) => gameCodeHandoff(getGame(gameId), room, draft))
  handle('assetSetRole', (gameId, name, role) => setRegisteredAssetMetadata(getGame(gameId).path, name, { role }))
  handle('assetRename', (gameId, name, displayName) => renameRegisteredAsset(getGame(gameId).path, name, displayName))
  handle('assetSharesName', (gameId, name, source) => sharesDisplayName(getGame(gameId).path, name, source === 'registered' ? 'registered' : 'make'))
  handle('assetSetGameScale', (gameId, name, gameScale) => setRegisteredAssetMetadata(getGame(gameId).path, name, { gameScale }))
  handle('getCharacter', (gameId, character) => getCharacter(getGame(gameId).path, character))
  handle('openAssetInAseprite', (gameId, name, source, motion) => openAssetInAseprite(getGame(gameId).path, name, source, motion))
  handle('setFps', (gameId, character, motion, fps) => setFps(getGame(gameId).path, character, motion, fps))
  handle('assetEffectsGet', (gameId, asset) => readAssetEffects(getGame(gameId).path, asset))
  handle('assetEffectsSave', (gameId, asset, target, effects, folder) => saveAssetEffects(getGame(gameId).path, asset, target, effects, folder))
  handle('effectMaterialGet', (gameId, asset, target) => materialView(getGame(gameId).path, asset, target))
  handle('effectMaterialMake', (gameId, asset, target) => makeMaterial(getGame(gameId).path, asset, target))
  handle('effectMaterialOpen', async (gameId, asset, target): Promise<ActionResult> => {
    try {
      const { folder, state } = getEffectMaterial(getGame(gameId).path, asset, target)
      if (state === 'missing' || !existsSync(folder)) return { ok: false, message: '아직 만든 머티리얼이 없습니다.' }
      const failed = await shell.openPath(folder)
      return failed ? { ok: false, message: failed } : { ok: true }
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
  })

  handle('getSound', (gameId, id) => getSound(getGame(gameId).path, id))
  handle('saveSound', (gameId, sound) => saveSound(getGame(gameId).path, sound))
  handle('importSound', async (gameId) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const options = { title: '가져올 소리 고르기', filters: [{ name: 'WAV / OGG', extensions: ['wav', 'ogg'] }], properties: ['openFile' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return importSound(getGame(gameId).path, result.canceled ? null : result.filePaths[0] ?? null)
  })
  handle('listPlayAssets', (gameId) => listPlayAssets(getGame(gameId).path))
  handle('createEffect', (gameId, draft) => createEffect(getGame(gameId).path, draft))
  handle('saveEffect', (gameId, effect, useImported) => saveEffect(getGame(gameId).path, effect, useImported))
  handle('effectBakeStatus', (gameId, input) => effectBakeStatus(getGame(gameId).path, input))
  handle('bakeEffect', (gameId, input) => bakeEffect(getGame(gameId).path, input))
  handle('labList', (gameId) => labList(getGame(gameId).path))
  handle('labSave', (gameId, draft) => labSave(getGame(gameId).path, draft))
  handle('labDelete', (gameId, id) => labDelete(getGame(gameId).path, id, (path) => shell.trashItem(path)))
  handle('saveReactions', (gameId, character, reactions) => saveReactions(getGame(gameId).path, character, reactions))
  handle('saveHurtboxes', (gameId, character, motion, hurtboxes) => saveHurtboxes(getGame(gameId).path, character, motion, hurtboxes))
  handle('importEffectSheet', async (gameId, id) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const options = { title: '이펙트 프레임 시트(PNG) 고르기', filters: [{ name: 'PNG', extensions: ['png'] }], properties: ['openFile' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const picked = result.canceled ? undefined : result.filePaths[0]
    return picked === undefined ? null : importEffectSheet(getGame(gameId).path, id, picked)
  })
  handle('duplicateEffect', (gameId, id) => duplicateEffect(getGame(gameId).path, id))
  handle('deleteEffect', (gameId, id) => deleteEffect(getGame(gameId).path, id))
  handle('openEffectAseprite', async (gameId, id): Promise<ActionResult> => {
    try {
      const root = playRoot(getGame(gameId).path, 'effects', false)
      if (root === null || !/^[a-z][a-z0-9-]*$/.test(id)) throw new Error('이펙트가 없습니다.')
      await launchAseprite(join(root, id, 'sheet.aseprite'))
      return { ok: true }
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
  })
  handle('createSkill', (gameId, draft) => createSkill(getGame(gameId).path, draft))
  handle('saveSkill', (gameId, skill) => saveSkill(getGame(gameId).path, skill))
  handle('deleteSkill', (gameId, id, checkOnly) => deleteSkill(getGame(gameId).path, id, checkOnly))
  handle('diagnoseExportExclusions', gameId => diagnoseExportExclusions(getGame(gameId).path))
  handle('listPaths', gameId => listPaths(getGame(gameId).path))
  handle('getPath', (gameId, ref) => getPath(getGame(gameId).path, ref))
  handle('savePath', (gameId, base, draft) => savePath(getGame(gameId).path, base, draft))
  handle('getSkillPathLink', (gameId, skillId) => getSkillPathLink(getGame(gameId).path, skillId))
  handle('saveSkillPathLink', (gameId, skillId, edit) => saveSkillPathLink(getGame(gameId).path, skillId, edit))
  handle('exportPathEffect', (gameId, ref, sha256, placement) => exportPathEffect(getGame(gameId).path, ref, sha256, placement))
  handle('animationLiveFrames', (gameId, asset, id) => getAnimationLiveFrames(getGame(gameId).path, asset, id))
}
