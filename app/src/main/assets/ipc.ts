import { getSound, importSound, saveSound } from './sounds'
import { labDelete, labList, labSave } from '../gym/lab'
import { saveReactions } from './reactions'
import { saveHurtboxes } from './hurtboxes'
import { saveHand } from './hand'
import { saveItemCombat } from './itemCombat'
import { equipment, saveEquipment, weaponItems } from './equipment'
import { bakeEffect, effectBakeStatus } from './effectBake'
import type { AgentOrchestrator } from '../agents/orchestrator'
import { getGame } from '../config'
import { BrowserWindow, dialog, shell } from 'electron'
import { join } from 'node:path'
import type { ActionResult } from '../../shared/types'
import { handle } from '../context'
import { gameCodeHandoff } from './gameCodeHandoff'
import { setRegisteredAssetMetadata } from './transfer'
import { renameRegisteredAsset, sharesDisplayName } from '../maker/management'
import { getCharacter, listCharacters, registeredThumb, setFps } from './scan'
import { readAssetEffects, saveAssetEffects } from './assetEffects'
import { makeMaterial, materialView } from './effectMaterialView'
import { getEffectMaterial } from './effectMaterial'
import { existsSync } from 'node:fs'
import { createMakeStore } from '../maker/store'
import { makeThumb } from '../maker/usecases'
import { launchAseprite } from './aseprite'
import { createEffect, createSkill, deleteEffect, deleteSkill, duplicateEffect, importEffectSheet, listPlayAssets, saveEffect, saveSkill, playRoot } from './playAssets'
import { scanCleanup, trashCleanup, type CleanupBusy } from '../cleanup'
import type { AgentTarget } from '../../shared/agents'
import { diagnoseExportExclusions } from './exportExclusions'
import { getPath, getSkillPathLink, listPaths, savePath, saveSkillPathLink } from './pathStore'
import { exportPathEffect } from './pathEffect'

/** An agent works on it or waits to: not deleted, by 요청 삭제, 정리 or registering. */
const busy = (agents: AgentOrchestrator, target: AgentTarget): boolean => agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null

/** Assets tab methods: listCharacters, getCharacter, setFps. */
export function registerAssetsIpc(agents: AgentOrchestrator): void {
  const busyOf = (gameId: string): CleanupBusy => ({
    animation: () => false,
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
}
