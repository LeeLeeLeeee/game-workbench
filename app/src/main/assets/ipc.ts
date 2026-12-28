import { addSoundFiles, getSound, importSound, importSoundFiles, saveSound } from './sounds'
import { saveMotionSounds } from './motionSounds'
import { labDelete, labList, labSave } from '../gym/lab'
import { saveReactions } from './reactions'
import { saveHurtboxes } from './hurtboxes'
import { saveHand } from './hand'
import { saveItemCombat } from './itemCombat'
import { equipment, saveEquipment, weaponItems } from './equipment'
import { effectBakeStatus } from './effectBake'
import type { AgentOrchestrator } from '../agents/orchestrator'
import { characterRoom } from '../characterRoom'
import { pickupEffects, savePickupEffect, readCharacterGame, roomActors, saveCharacterSettings } from '../characterSettings'
import { saveWeaponArms, weaponArms } from '../weapons'
import { getGame } from '../config'
import { generateSound } from './generateSound'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { ActionResult } from '../../shared/types'
import { handle } from '../context'
import { gameCheckBase, setGameCheckKept } from './gameCheck'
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
import { createRoomPlayerAttack, createSkill, deleteSkill, listPlayAssets, repairSkillMotion, listStatuses, readMotionNameRules, roomPlayerAttack, saveSkill } from './playAssets'
import { IPC } from '../../shared/ipc'
import motionNamesFile from '../../shared/motionNames.json?asset'
import { scanCleanup, trashCleanup, type CleanupBusy } from '../cleanup'
import type { AgentTarget } from '../../shared/agents'
import { removeAsset, removedAssets, restoreAsset } from './assetRemoval'
import { removalPlan } from './assetUses'
import type { RemovalResult } from '../../shared/assetRemoval'
import { diagnoseExportExclusions } from './exportExclusions'
import { getPath, getSkillPathLink, listPaths, saveSkillPathLink } from './pathStore'

/** An agent works on it or waits to: not deleted, by 요청 삭제, 정리 or registering. */
const busy = (agents: AgentOrchestrator, target: AgentTarget): boolean => agents.runOf(target)?.state === 'running' || agents.waiting(target) !== null

export function registerAssetsIpc(agents: AgentOrchestrator): void {
  const motionNameRules = readMotionNameRules(motionNamesFile)
  ipcMain.on(IPC.motionNameRules, (event) => { event.returnValue = motionNameRules })
  const busyOf = (gameId: string): CleanupBusy => ({
    make: (char) => busy(agents, { kind: 'make', gameId, char })
  })
  handle('gameCheckBase', (gameId) => gameCheckBase(getGame(gameId).path))
  handle('setGameCheckKept', (gameId, id, mark) => setGameCheckKept(getGame(gameId).path, id, mark))
  handle('cleanupList', (gameId) => scanCleanup(getGame(gameId).path, busyOf(gameId)))
  handle('cleanupTrash', (gameId, ids) => trashCleanup(getGame(gameId).path, ids, busyOf(gameId), (path) => shell.trashItem(path)))
  handle('assetRemovalPlan', (gameId, target) => {
    const { subject: _, ...plan } = removalPlan(getGame(gameId).path, target)
    return plan
  })
  handle('assetRemove', (gameId, target, withSkills): RemovalResult => {
    if (target.type === 'asset' && busyOf(gameId).make(target.id)) return { ok: false, message: '에이전트가 이 에셋을 작업하고 있습니다. 끝난 뒤 빼세요.' }
    return removeAsset(getGame(gameId).path, target, withSkills)
  })
  handle('removedAssets', (gameId) => removedAssets(getGame(gameId).path))
  handle('assetRestore', (gameId, id) => restoreAsset(getGame(gameId).path, id))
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
  handle('getCharacterGame', (gameId, character) => readCharacterGame(getGame(gameId).path, character))
  handle('characterIsEnemyInRoom', (gameId, character) => roomActors(getGame(gameId).path, ['enemy', 'boss']).has(character))
  handle('getCharacterRoom', (gameId, character) => characterRoom(getGame(gameId).path, character))
  handle('pickupEffects', (gameId) => pickupEffects(getGame(gameId).path))
  handle('savePickupEffect', (gameId, item, id) => savePickupEffect(getGame(gameId).path, item, id))
  handle('saveCharacterSettings', (gameId, character, settings) => saveCharacterSettings(getGame(gameId).path, character, settings))
  handle('weaponArms', (gameId) => weaponArms(getGame(gameId).path))
  handle('saveWeaponArms', (gameId, item, arms) => saveWeaponArms(getGame(gameId).path, item, arms))
  handle('assetSetRole', (gameId, name, role) => setRegisteredAssetMetadata(getGame(gameId).path, name, { role }))
  handle('assetRename', (gameId, name, displayName) => renameRegisteredAsset(getGame(gameId).path, name, displayName))
  handle('assetSharesName', (gameId, name, source) => sharesDisplayName(getGame(gameId).path, name, source === 'registered' ? 'registered' : 'make'))
  handle('assetSetGameScale', (gameId, name, gameScale) => setRegisteredAssetMetadata(getGame(gameId).path, name, { gameScale }))
  handle('getCharacter', (gameId, character, purpose) => getCharacter(getGame(gameId).path, character, purpose === 'gameCheck'))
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
  const chooseSounds = async (): Promise<string[] | null> => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const options = { title: '가져올 소리 고르기', filters: [{ name: 'WAV / OGG', extensions: ['wav', 'ogg'] }], properties: ['openFile' as const, 'multiSelections' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return result.canceled || !result.filePaths.length ? null : result.filePaths
  }
  handle('generateSound', (gameId, request) => {
    getGame(gameId)
    return generateSound(app.getPath('downloads'), request)
  })
  handle('importSound', async (gameId) => importSound(getGame(gameId).path, await chooseSounds()))
  handle('importSoundFiles', (gameId, files) => importSoundFiles(getGame(gameId).path, files))
  handle('addSoundFiles', async (gameId, id, files, replace) => addSoundFiles(getGame(gameId).path, id, files ?? await chooseSounds(), replace))
  handle('saveMotionSounds', (gameId, character, motion, sounds) => saveMotionSounds(getGame(gameId).path, character, motion, sounds))
  handle('listPlayAssets', (gameId) => listPlayAssets(getGame(gameId).path))
  handle('repairSkillMotion', (gameId, id, character, motion, action, expected) => repairSkillMotion(getGame(gameId).path, id, character, motion, action, expected))
  handle('effectBakeStatus', (gameId, input) => effectBakeStatus(getGame(gameId).path, input))
  handle('labList', (gameId) => labList(getGame(gameId).path))
  handle('labSave', (gameId, draft) => labSave(getGame(gameId).path, draft))
  handle('labDelete', (gameId, id) => labDelete(getGame(gameId).path, id, (path) => shell.trashItem(path)))
  handle('saveReactions', (gameId, character, reactions) => saveReactions(getGame(gameId).path, character, reactions))
  handle('saveHurtboxes', (gameId, character, motion, hurtboxes) => saveHurtboxes(getGame(gameId).path, character, motion, hurtboxes))
  handle('createSkill', (gameId, draft) => createSkill(getGame(gameId).path, draft))
  handle('roomPlayerAttack', (gameId, character) => roomPlayerAttack(getGame(gameId).path, character, motionNameRules))
  handle('createRoomPlayerAttack', (gameId, character, view) => createRoomPlayerAttack(getGame(gameId).path, character, view, motionNameRules))
  handle('saveSkill', (gameId, skill, statuses, timing) => saveSkill(getGame(gameId).path, skill, statuses, timing))
  handle('listStatuses', (gameId) => listStatuses(getGame(gameId).path))
  handle('deleteSkill', (gameId, id, checkOnly) => deleteSkill(getGame(gameId).path, id, checkOnly))
  handle('diagnoseExportExclusions', gameId => diagnoseExportExclusions(getGame(gameId).path))
  handle('listPaths', gameId => listPaths(getGame(gameId).path))
  handle('getPath', (gameId, ref) => getPath(getGame(gameId).path, ref))
  handle('getSkillPathLink', (gameId, skillId) => getSkillPathLink(getGame(gameId).path, skillId))
  handle('saveSkillPathLink', (gameId, skillId, edit) => saveSkillPathLink(getGame(gameId).path, skillId, edit))
}
