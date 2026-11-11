import { getGame } from '../config'
import { app, BrowserWindow, dialog } from 'electron'
import { dirname, join } from 'node:path'
import type { ActionResult } from '../../shared/types'
import { handle } from '../context'
import { getCharacter, listCharacters, setAssetJudgment, setAssetMemo, setFps } from './scan'
import { launchAseprite, openAssetInAseprite } from './aseprite'
import { createEffect, createSkill, deleteEffect, deleteSkill, duplicateEffect, importEffectSheet, listPlayAssets, saveEffect, saveSkill, playRoot } from './playAssets'
import { animationWorkFile, createAnimation, listAnimations, publishAnimation, retryAnimation } from './animation'

/** Assets tab methods: listCharacters, getCharacter, setAssetJudgment, setAssetMemo, setFps. */
export function registerAssetsIpc(): void {
  const repo = dirname(app.getAppPath())
  handle('animationList', (gameId, asset) => listAnimations(getGame(gameId).path, asset, repo))
  handle('animationCreate', (gameId, asset, request) => createAnimation(getGame(gameId).path, asset, request))
  handle('animationRetry', (gameId, asset, id, reason) => retryAnimation(getGame(gameId).path, asset, id, reason))
  handle('animationPublish', (gameId, asset, id) => publishAnimation(getGame(gameId).path, asset, id, repo))
  handle('animationOpen', async (gameId, asset, id): Promise<ActionResult> => {
    try {
      await launchAseprite(animationWorkFile(getGame(gameId).path, asset, id))
      return { ok: true }
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
  })
  handle('listCharacters', (gameId) => listCharacters(getGame(gameId).path))
  handle('getCharacter', (gameId, character) => getCharacter(getGame(gameId).path, character))
  handle('openAssetInAseprite', (gameId, name, source, motion) => openAssetInAseprite(getGame(gameId).path, name, source, motion))
  handle('setAssetJudgment', (gameId, character, motion, verdict, memo) =>
    setAssetJudgment(getGame(gameId).path, character, motion, verdict, memo)
  )
  handle('setAssetMemo', (gameId, character, motion, memo) => setAssetMemo(getGame(gameId).path, character, motion, memo))
  handle('setFps', (gameId, character, motion, fps) => setFps(getGame(gameId).path, character, motion, fps))

  handle('listPlayAssets', (gameId) => listPlayAssets(getGame(gameId).path))
  handle('createEffect', (gameId, draft) => createEffect(getGame(gameId).path, draft))
  handle('saveEffect', (gameId, effect, useImported) => saveEffect(getGame(gameId).path, effect, useImported))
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
  handle('deleteSkill', (gameId, id) => deleteSkill(getGame(gameId).path, id))
}
