import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { app, dialog, shell, type OpenDialogOptions } from 'electron'
import { EVENTS } from '../shared/ipc'
import { gameAttentionCount } from '../shared/status'
import type { ActionResult, AppConfig, GameEntry, GameView } from '../shared/types'
import { assetMotionFacts, readPalette } from './assets/scan'
import type { MainContext } from './context'
import { handle } from './context'
import { readAddonInfo } from './gym/item'
import { openEditor } from './gym/runner'
import { gymListKinds } from './gym/view'
import { syncWatchers } from './watch'
import { readSettings, writeJsonAtomic, writeSettings } from './workbench'

// App config in app.getPath('userData')/config.json (spec §2) and the app-shell IPC methods.

const DEFAULT_GODOT = '/Applications/Godot_mono.app/Contents/MacOS/Godot'

let config: AppConfig | null = null

function configFile(): string {
  return join(app.getPath('userData'), 'config.json')
}

function defaultConfig(): AppConfig {
  return {
    games: [],
    godotPath: existsSync(DEFAULT_GODOT) ? DEFAULT_GODOT : null,
    last: { gameId: null, tab: 'assets', item: null }
  }
}

/** Saved config; {} when missing. Invalid JSON is moved aside (never overwritten) and the app starts fresh. */
function readSavedConfig(file: string): Partial<AppConfig> {
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Partial<AppConfig>
  } catch {
    renameSync(file, `${file}.broken-${Date.now()}`)
    return {}
  }
}

/** The cached config; read from disk on first use. */
export function loadConfig(): AppConfig {
  if (config) return config
  config = { ...defaultConfig(), ...readSavedConfig(configFile()) }
  return config
}

function saveConfig(): void {
  writeJsonAtomic(configFile(), loadConfig())
}

export function getGame(gameId: string): GameEntry {
  const game = loadConfig().games.find((g) => g.id === gameId)
  if (!game) throw new Error(`Unknown game: ${gameId}`)
  return game
}

/** Effective Godot executable for a game: the per-game override, else the global path. */
export function godotPathFor(game: GameEntry): string | null {
  return game.godotPath ?? loadConfig().godotPath
}

/** Lines of one `[section]` of project.godot. */
function iniSection(text: string, section: string): string[] {
  const lines: string[] = []
  let inside = false
  for (const line of text.split(/\r?\n/)) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line)
    if (header) inside = header[1] === section
    else if (inside) lines.push(line.trim())
  }
  return lines
}

function readProject(gamePath: string): string | null {
  const file = join(gamePath, 'project.godot')
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

/** `config/name` from project.godot, else the folder name. */
function gameName(gamePath: string, project: string): string {
  for (const line of iniSection(project, 'application')) {
    const match = /^config\/name\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(line)
    if (match) return match[1].replace(/\\(.)/g, '$1')
  }
  return basename(gamePath)
}

async function attentionCount(game: GameEntry): Promise<number> {
  try {
    return gameAttentionCount(assetMotionFacts(game.path), await gymListKinds(game.path))
  } catch {
    // Unreadable game files (e.g. a merge conflict in judgments.json) must not break the sidebar.
    return 0
  }
}

async function gameView(game: GameEntry): Promise<GameView> {
  const addon = await readAddonInfo(game.path)
  return {
    id: game.id,
    name: game.name,
    path: game.path,
    pathExists: existsSync(game.path),
    attention: await attentionCount(game),
    addonPresent: addon.present,
    addonVersion: addon.version
  }
}

/** A picked macOS `.app` bundle → its executable (Info.plist CFBundleExecutable). */
function bundleExecutable(path: string): string {
  if (!path.endsWith('.app')) return path
  const plist = join(path, 'Contents', 'Info.plist')
  if (!existsSync(plist)) return path
  const exe = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/.exec(readFileSync(plist, 'utf8'))?.[1]
  return exe ? join(path, 'Contents', 'MacOS', exe) : path
}

function setGodotPath(gameId: string | null, path: string | null): void {
  const value = path?.trim() || null
  if (gameId === null) loadConfig().godotPath = value
  else getGame(gameId).godotPath = value
  saveConfig()
}

/** `godot --path <game> -e [resPath]`, detached from the app. */
async function openGodotEditor(game: GameEntry, resPath?: string): Promise<ActionResult> {
  const godot = godotPathFor(game)
  if (godot === null || !existsSync(godot)) {
    return { ok: false, message: 'Godot 실행 파일을 찾을 수 없습니다. 게임 설정에서 고릅니다.' }
  }
  if (!existsSync(game.path)) return { ok: false, message: '게임 폴더를 찾을 수 없습니다. 게임 설정에서 고릅니다.' }
  try {
    await openEditor(godot, game.path, resPath)
  } catch (err) {
    return { ok: false, message: `Godot을 실행하지 못했습니다: ${err instanceof Error ? err.message : String(err)}` }
  }
  return { ok: true }
}

/**
 * getState, addGame, removeGame, setLast, pickGodotPath, setGodotPath, pickGamePath,
 * getSettings, saveSettings, openGodotEditor, revealInFinder, revealAddon.
 */
export function registerConfigIpc(ctx: MainContext): void {
  const pick = async (options: OpenDialogOptions): Promise<string | null> => {
    const win = ctx.getWindow()
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled) return null
    return result.filePaths[0] ?? null
  }
  const gamesChanged = (): void => {
    syncWatchers(loadConfig().games)
    ctx.emit(EVENTS.changed, { gameId: null, scope: 'games' })
  }

  handle('getState', async () => {
    const { games, godotPath, last } = loadConfig()
    return {
      games: await Promise.all(games.map(gameView)),
      godotPath,
      godotPathExists: godotPath !== null && existsSync(godotPath),
      last
    }
  })

  handle('addGame', async () => {
    const folder = await pick({ properties: ['openDirectory'] })
    if (folder === null) return null
    const project = readProject(folder)
    if (project === null) return { problem: 'Godot 게임 폴더가 아닙니다 (project.godot 없음).' }
    const existing = loadConfig().games.find((g) => g.path === folder)
    if (existing) return { game: await gameView(existing) }
    const game: GameEntry = { id: randomUUID(), path: folder, name: gameName(folder, project), godotPath: null }
    loadConfig().games.push(game)
    saveConfig()
    gamesChanged()
    return { game: await gameView(game) }
  })

  handle('removeGame', (gameId) => {
    const current = loadConfig()
    current.games = current.games.filter((g) => g.id !== gameId)
    if (current.last.gameId === gameId) current.last = { ...current.last, gameId: null, item: null }
    saveConfig()
    gamesChanged()
  })

  handle('setLast', (last) => {
    loadConfig().last = last
    saveConfig()
  })

  handle('pickGodotPath', async (gameId) => {
    const picked = await pick({ properties: ['openFile'], defaultPath: '/Applications' })
    if (picked === null) return null
    const path = bundleExecutable(picked)
    setGodotPath(gameId, path)
    gamesChanged()
    return path
  })

  handle('setGodotPath', (gameId, path) => {
    setGodotPath(gameId, path)
    gamesChanged()
  })

  handle('pickGamePath', async (gameId) => {
    const game = getGame(gameId)
    const folder = await pick({ properties: ['openDirectory'], defaultPath: game.path })
    if (folder === null) return null
    const project = readProject(folder)
    if (project === null) return null
    game.path = folder
    game.name = gameName(folder, project)
    saveConfig()
    gamesChanged()
    return gameView(game)
  })

  handle('getSettings', async (gameId) => {
    const game = getGame(gameId)
    const godotPath = godotPathFor(game)
    const settings = readSettings(game.path)
    const palette = readPalette(game.path, settings.palette)
    return {
      gameId,
      name: game.name,
      path: game.path,
      godotPath,
      godotPathExists: godotPath !== null && existsSync(godotPath),
      addonVersion: (await readAddonInfo(game.path)).version,
      settings,
      paletteSwatches: palette.palette ?? [],
      paletteIssue: palette.paletteIssue
    }
  })

  // The settings.json watcher emits the 'settings' change and re-arms the character folder watch.
  handle('saveSettings', (gameId, settings) => writeSettings(getGame(gameId).path, settings))

  handle('openGodotEditor', (gameId, resPath) => openGodotEditor(getGame(gameId), resPath))

  handle('revealInFinder', (gameId, relPath) => shell.showItemInFolder(resolve(getGame(gameId).path, relPath)))

  // The add-on source bundled with the app: <repo>/godot/addons/gym next to app/.
  handle('revealAddon', () => shell.showItemInFolder(resolve(app.getAppPath(), '..', 'godot', 'addons', 'gym')))

  syncWatchers(loadConfig().games)
}
