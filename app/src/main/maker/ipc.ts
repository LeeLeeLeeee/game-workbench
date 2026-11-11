import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, dialog, shell, type OpenDialogOptions } from 'electron'
import { getGame } from '../config'
import { handle } from '../context'
import { makeRunCommands } from './commands'
import { importPaletteFile, readPaletteFile } from './palette'
import { createMakeStore } from './store'
import { registerMake } from '../assets/transfer'
import { deleteMake, makeDisplayName, renameMake } from './management'
import {
  confirmGate,
  createAsset,
  getGameMake,
  getMake,
  listMakes,
  listFinishedMaterials,
  listMapAssets,
  listPoses,
  listPresets,
  pickCandidate,
  previewRequests,
  readImage,
  readJson,
  requestFix,
  requestRedo,
  saveGameMake,
  saveCriteria,
  savePose,
  savePreset,
  saveSkeleton,
  saveItem,
  saveSetup,
  sendToAgent
} from './usecases'

const store = (gameId: string) => createMakeStore(getGame(gameId).path)
const now = (): string => new Date().toISOString()

/**
 * Character maker methods: makerList, makerGet, makerCreate, makerSaveSkeleton, makerSaveCriteria, makerPreviewRequests,
 * makerSend, makerConfirm, makerRedo, makerPick, makerPresets, makerSavePreset, makerPoses, makerSavePose, makerImage,
 * makerReadPalette, makerPickPalette, makerGameSettings, makerSaveGameSettings.
 */
export function registerMakerIpc(): void {
  handle('makerMapAssets', (gameId) => listMapAssets(store(gameId)))
  handle('makerMaterials', (gameId) => listFinishedMaterials(store(gameId)))
  handle('makerList', (gameId) => listMakes(store(gameId), now()).map((row) => ({ ...row, displayName: makeDisplayName(getGame(gameId).path, row.char) })))
  handle('makerGet', (gameId, char) => {
    const view = getMake(store(gameId), char, now())
    if (view === null) return null
    return { ...view, displayName: makeDisplayName(getGame(gameId).path, char), runCommands: makeRunCommands(dirname(app.getAppPath()), join(getGame(gameId).path, view.dir), char) }
  })
  handle('makerCreate', (gameId, char, start) => createAsset(store(gameId), char, start, now()))
  handle('makerRename', (gameId, char, name) => renameMake(getGame(gameId).path, char, name))
  handle('makerDelete', (gameId, char) => deleteMake(getGame(gameId).path, char, (path) => shell.trashItem(path)))
  handle('makerRegister', (gameId, char) => registerMake(getGame(gameId).path, char))
  handle('makerSaveSetup', (gameId, char, setup) => saveSetup(store(gameId), char, setup))
  handle('makerSaveSkeleton', (gameId, char, skeleton) => saveSkeleton(store(gameId), char, skeleton))
  handle('makerSaveItem', (gameId, char, item) => saveItem(store(gameId), char, item))
  handle('makerSaveCriteria', (gameId, char, criteria) => saveCriteria(store(gameId), char, criteria))
  handle('makerPreviewRequests', (gameId, char) => previewRequests(store(gameId), char))
  handle('makerSend', (gameId, char) => sendToAgent(store(gameId), char, now()))
  handle('makerConfirm', (gameId, char, step, reason) => confirmGate(store(gameId), char, step, now(), reason))
  handle('makerRedo', (gameId, char, step, reason) => requestRedo(store(gameId), char, step, reason, now()))
  handle('makerFix', (gameId, char, step, edits, reason) => requestFix(store(gameId), char, step, edits, reason, now()))
  handle('makerPick', (gameId, char, step, choice) => pickCandidate(store(gameId), char, step, choice, now()))
  handle('makerPresets', (gameId) => listPresets(store(gameId)))
  handle('makerSavePreset', (gameId, preset) => savePreset(store(gameId), preset))
  handle('makerGameSettings', (gameId) => getGameMake(store(gameId)))
  handle('makerSaveGameSettings', (gameId, view, tileSize) => saveGameMake(store(gameId), view, tileSize))
  handle('makerPoses', (gameId) => listPoses(store(gameId)))
  handle('makerSavePose', (gameId, pose) => savePose(store(gameId), pose))
  handle('makerImage', (gameId, char, relPath) => readImage(store(gameId), char, relPath))
  handle('makerJson', (gameId, char, relPath) => readJson(store(gameId), char, relPath))
  handle('makerReadPalette', (gameId, file) => readPaletteFile(getGame(gameId).path, file))
  handle('makerPickPalette', async (gameId) => {
    const game = getGame(gameId).path
    const palettes = join(game, 'palettes')
    const options: OpenDialogOptions = {
      title: '팔레트 파일 고르기',
      defaultPath: existsSync(palettes) ? palettes : game,
      filters: [{ name: '팔레트 (.gpl, .hex, .txt)', extensions: ['gpl', 'hex', 'txt'] }],
      properties: ['openFile']
    }
    // Modal on the app window, so the form cannot change while the dialog is open.
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const picked = result.canceled ? undefined : result.filePaths[0]
    return picked === undefined ? null : importPaletteFile(game, picked)
  })
}
