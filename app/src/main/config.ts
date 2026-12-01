import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { app, dialog, shell, type OpenDialogOptions } from 'electron'
import { AGENT_IDS, DEFAULT_AGENT_SETTINGS, modelChoiceOf, readEffort, readModel, type AgentId, type AgentSettings } from '../shared/agents'
import { EVENTS } from '../shared/ipc'
import type { ActionResult, AppConfig, GameEntry, GameView } from '../shared/types'
import { PROGRAM_DEFAULT, type ModelChoice } from './agents/launch'
import type { AgentOrchestrator } from './agents/orchestrator'
import { readPalette } from './assets/scan'
import type { MainContext } from './context'
import { handle } from './context'
import { readAddonInfo } from './gym/item'
import { openEditor } from './gym/runner'
import { normalizeSettings, readSettings, writeJsonAtomic } from './workbench'
import { saveRegistrationSettings } from './assets/registrationTransaction'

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
    last: { gameId: null, tab: 'todo', item: null }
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

function saveConfig(next = loadConfig()): void {
  writeJsonAtomic(configFile(), next)
  config = next
}

export function getGame(gameId: string): GameEntry {
  const game = loadConfig().games.find((g) => g.id === gameId)
  if (!game) throw new Error(`Unknown game: ${gameId}`)
  return game
}

/** A model as config.json has it (hand-edited, any JSON value): a string, else none. */
const savedModel = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** App-wide agent runner settings; missing fields (an older config.json) take the defaults, a model not text none. */
export function agentSettings(): AgentSettings {
  const settings = { ...DEFAULT_AGENT_SETTINGS, ...loadConfig().agents }
  return { ...settings, claudeModel: savedModel(settings.claudeModel), codexModel: savedModel(settings.codexModel) }
}

/**
 * 설정's model and thinking depth of one agent for the copied commands (agents/launch); the programs' defaults until
 * config.json is read, as before the app loads it.
 */
export const modelChoice = (agent: AgentId): ModelChoice => (config === null ? PROGRAM_DEFAULT : modelChoiceOf(agentSettings(), agent))

export function setAgentSettings(settings: AgentSettings): void {
  const before = agentSettings()
  // A model the screen would refuse (spaces, a leading -) keeps the saved one: it would be a second argument.
  const model = (text: string | null | undefined, saved: string | null | undefined): string | null => { const read = readModel(text); return 'model' in read ? read.model : saved ?? null }
  loadConfig().agents = {
    defaultAgent: AGENT_IDS.includes(settings.defaultAgent) ? settings.defaultAgent : DEFAULT_AGENT_SETTINGS.defaultAgent,
    claudePath: settings.claudePath?.trim() || null,
    codexPath: settings.codexPath?.trim() || null,
    claudeAccount: settings.claudeAccount || null,
    codexAccount: settings.codexAccount || null,
    autoContinue: settings.autoContinue !== false,
    notify: settings.notify !== false,
    claudeModel: model(settings.claudeModel, before.claudeModel),
    claudeEffort: readEffort('claude', settings.claudeEffort),
    codexModel: model(settings.codexModel, before.codexModel),
    codexEffort: readEffort('codex', settings.codexEffort)
  }
  saveConfig()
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

/** The game list's 확인 count is 할 일's own (`reviews`, agents/ipc reviewCount), so the two numbers never differ. */
function attentionCount(game: GameEntry, reviews: (gameId: string) => number): number {
  try {
    return reviews(game.id)
  } catch {
    // Unreadable game files (e.g. a merge conflict in judgments.json) must not break the sidebar.
    return 0
  }
}

type GameAgents = Pick<AgentOrchestrator, 'reviewCount' | 'activeTargets'>

async function gameView(game: GameEntry, agents: GameAgents): Promise<GameView> {
  const addon = await readAddonInfo(game.path)
  return {
    id: game.id,
    name: game.displayName ?? game.name,
    path: game.path,
    pathExists: existsSync(game.path),
    attention: attentionCount(game, agents.reviewCount),
    activeAgentTargets: agents.activeTargets(game.id),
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
 * getState, addGame, renameGame, removeGame, setLast, pickGodotPath, setGodotPath, pickGamePath,
 * getSettings, saveSettings, openGodotEditor, revealInFinder, revealAddon.
 */
/** `gamesChanged` gets the game list at start and after every add, move or remove (main/index.ts arms watchers with it). */
export function registerConfigIpc(ctx: MainContext, agents: GameAgents, gamesChanged: (games: GameEntry[]) => void): void {
  const view = (game: GameEntry): Promise<GameView> => gameView(game, agents)
  const pick = async (options: OpenDialogOptions): Promise<string | null> => {
    const win = ctx.getWindow()
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled) return null
    return result.filePaths[0] ?? null
  }
  const changed = (): void => {
    gamesChanged(loadConfig().games)
    ctx.emit(EVENTS.changed, { gameId: null, scope: 'games' })
  }

  handle('getState', async () => {
    const { games, godotPath, last } = loadConfig()
    return {
      games: await Promise.all(games.map(view)),
      godotPath,
      godotPathExists: godotPath !== null && existsSync(godotPath),
      last
    }
  })

  handle('addGame', async () => {
    const folder = await pick({
      title: '게임 폴더 추가',
      message: '기존 Godot 게임 폴더나 새 게임을 만들 빈 폴더를 고르세요.',
      properties: ['openDirectory', 'createDirectory']
    })
    if (folder === null) return null
    const project = readProject(folder)
    if (project === null) {
      const occupied = readdirSync(folder, { withFileTypes: true })
        .some((entry) => !entry.isFile() || (entry.name !== '.DS_Store' && !entry.name.startsWith('._')))
      if (occupied) return { problem: 'Godot 게임 폴더나 새 게임을 만들 빈 폴더를 고르세요.' }
      const name = JSON.stringify(basename(folder))
      writeFileSync(join(folder, 'project.godot'),
        `config_version=5\n\n[application]\nconfig/name=${name}\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n`,
        { flag: 'wx' })
    }
    const current = loadConfig()
    const existing = current.games.find((g) => g.path === folder)
    if (existing) return { game: await view(existing) }
    const game: GameEntry = { id: randomUUID(), path: folder, name: project === null ? basename(folder) : gameName(folder, project), godotPath: null }
    saveConfig({ ...current, games: [...current.games, game] })
    changed()
    return { game: await view(game) }
  })

  handle('renameGame', (gameId, name) => {
    const displayName = name.trim()
    if (!displayName) throw new Error('목록에 표시할 이름을 적으세요.')
    const game = getGame(gameId)
    const current = loadConfig()
    saveConfig({ ...current, games: current.games.map((entry) => entry === game ? { ...entry, displayName } : entry) })
    ctx.emit(EVENTS.changed, { gameId: null, scope: 'games' })
  })

  handle('removeGame', (gameId) => {
    if (agents.activeTargets(gameId).length > 0) throw new Error('이 게임의 에이전트 작업을 멈추거나 끝날 때까지 기다린 뒤 목록에서 빼세요.')
    const current = loadConfig()
    const last = current.last.gameId === gameId ? { ...current.last, gameId: null, item: null } : current.last
    saveConfig({ ...current, games: current.games.filter((g) => g.id !== gameId), last })
    changed()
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
    changed()
    return path
  })

  handle('setGodotPath', (gameId, path) => {
    setGodotPath(gameId, path)
    changed()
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
    changed()
    return view(game)
  })

  handle('getSettings', async (gameId) => {
    const game = getGame(gameId)
    const godotPath = godotPathFor(game)
    const settings = readSettings(game.path)
    const palette = readPalette(game.path, settings.palette)
    return {
      gameId,
      name: game.displayName ?? game.name,
      path: game.path,
      godotPath,
      godotPathExists: godotPath !== null && existsSync(godotPath),
      addonVersion: (await readAddonInfo(game.path)).version,
      settings,
      paletteSwatches: palette.palette ?? [],
      paletteIssue: palette.paletteIssue
    }
  })

  handle('saveSettings', (gameId, settings) => {
    const path = getGame(gameId).path
    const paletteChanged = saveRegistrationSettings(path, settings)
    // A new game's .workbench folder may not have been picked up by the watcher yet.
    if (paletteChanged) ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
  })

  handle('openGodotEditor', (gameId, resPath) => openGodotEditor(getGame(gameId), resPath))

  handle('revealInFinder', (gameId, relPath) => shell.showItemInFolder(resolve(getGame(gameId).path, relPath)))

  // The add-on source bundled with the app: <repo>/godot/addons/gym next to app/.
  handle('revealAddon', () => shell.showItemInFolder(resolve(app.getAppPath(), '..', 'godot', 'addons', 'gym')))

  gamesChanged(loadConfig().games)
}
