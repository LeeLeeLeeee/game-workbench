import { duplicateGameLabels } from '../shared/gameLabels'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { app, dialog, shell, type MessageBoxOptions, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { AGENT_IDS, DEFAULT_AGENT_SETTINGS, modelChoiceOf, readEffort, readModel, type AgentId, type AgentSettings } from '../shared/agents'
import { combatViewOf, GAME_GENRES, isGameGenre, type GameScreen } from '../shared/gameGenre'
import { GAME_SCREEN_FILE } from '../shared/gameScreen'
import { EVENTS } from '../shared/ipc'
import { isScreenSize, newGameProblem, PLAN_VIEWS } from '../shared/openRequest'
import type { ActionResult, AddGameResult, AppConfig, GameEntry, GameView, SettingsView } from '../shared/types'
import { playAddonDir } from './gym/addonFiles'
import { projectValue } from './infra/projectGodot'
import { installedAixelProfileCandidate } from './aixel/library'
import { canonicalFolder, GAME_IDENTITY, identityBelongsHere, readGameIdentity } from './gameIdentity'
import { registrationPath } from './assets/registrationOutput'
import { PROGRAM_DEFAULT, type ModelChoice } from './agents/launch'
import type { AgentOrchestrator } from './agents/orchestrator'
import { readPalette } from './assets/scan'
import type { MainContext } from './context'
import { handle } from './context'
import { cancelGameExport, exportMacGame, getGameExportState, startGameExport } from './gameExport'
import { readAddonInfo } from './gym/item'
import { needsSmoothScreenUpdate, readPlayAddon, updatePlayAddon } from './gym/playAddon'
import type { enableGym } from './gym/playConnection'
import { checkEditor, writeGymProject } from './gym/projectFile'
import { openEditor, openGamePid, playGodotScene } from './infra/godotRunner'
import { directoryExists, resolveInside } from './infra/pathGuard'
import { liveGameView } from './liveGame'
import { newGameFolderTaken, writePlanned } from './planned'
import { heroHeights, nearestHeroHeight, plannedTileSize } from '../shared/plannedHero'
import { FIRST_CHARACTER_PALETTE, readPaletteFile } from './maker/palette'
import { ownScreen } from './maker/projectScreen'
import { assertRoomPixelScreenCompatible, refreshInstalledRoomRuntime } from './maker/roomRuntime'
import { productionSettings, saveGameMake } from './productionFiles'
import { PLAY_ADDON_MAPS, writeMapCompatibility } from './maker/mapCompatibility'
import { isRecord, readSettings, writeJsonAtomic } from './workbench'
import { saveRegistrationSettings } from './assets/registrationTransaction'

// App config in app.getPath('userData')/config.json (spec §2) and the app-shell IPC methods.

const DEFAULT_GODOT = '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const pixelDisplayOf = ([width, height]: readonly [number, number], times: number): string =>
  `[display]\nwindow/size/viewport_width=${width}\nwindow/size/viewport_height=${height}\n` +
  `window/size/window_width_override=${width * times}\nwindow/size/window_height_override=${height * times}\n\n` +
  '[workbench_pixel_screen]\nenabled=true\n'
const pixelDisplay = pixelDisplayOf([480, 270], 3)
/** The largest whole scale at which this screen still fits the first window. */
const windowTimes = ([width, height]: readonly [number, number]): number => Math.max(1, Math.floor(Math.min(1440 / width, 810 / height)))
const ownDisplayOf = (size: readonly [number, number]): string => pixelDisplayOf(size, windowTimes(size)) + 'own_size=true\n'

/** project.godot with these two values in `[display]`, and marked as the game's own size where the pixel screen is on (pixel_screen.gd reads it); every other line kept. */
export function withScreenSize(text: string, [width, height]: readonly [number, number]): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  let start = lines.findIndex((line) => /^\s*\[display\]\s*(?:;.*)?$/.test(line))
  if (start < 0) {
    while (lines.at(-1) === '') lines.pop()
    start = lines.push('', '[display]', '') - 2
  }
  const next = lines.findIndex((line, index) => index > start && /^\s*\[/.test(line))
  let end = next < 0 ? lines.length : next
  while (end > start + 1 && lines[end - 1].trim() === '') end--
  for (const [key, value] of [['width', width], ['height', height]] as const) {
    const at = lines.findIndex((line, index) => index > start && index < end && new RegExp(`^\\s*window/size/viewport_${key}\\s*=`).test(line))
    if (at >= 0) lines[at] = lines[at].replace(/=\s*\d+/, `=${value}`)
    else lines.splice(end++, 0, `window/size/viewport_${key}=${value}`)
  }
  if (projectValue(text, 'workbench_pixel_screen', 'own_size') === 'true') return lines.join(eol)
  const pixel = lines.findIndex((line) => /^\s*\[workbench_pixel_screen\]\s*(?:;.*)?$/.test(line))
  const on = lines.findIndex((line, index) => index > pixel && /^\s*enabled\s*=\s*true\s*(?:;.*)?$/.test(line))
  if (pixelScreenStatus(text) === 'enabled') lines.splice(on + 1, 0, 'own_size=true')
  return lines.join(eol)
}

// project.godot for a new game made in an empty folder. ETC2/ASTC import stays on so a macOS
// universal or arm64 export works without changing project settings first.
export function newGameProject(name: string, size: readonly [number, number] = [960, 540], smooth = false, quarterWalk = true): string {
  return `config_version=5\n\n[application]\nconfig/name=${JSON.stringify(name)}\n\n${ownDisplayOf(size)}hud_size=2\nhide_controls=true\n${smooth ? 'smooth=true\n' : ''}\n[rendering]\n` +
    'renderer/rendering_method="gl_compatibility"\ntextures/vram_compression/import_etc2_astc=true\n' +
    (quarterWalk ? '\n[workbench_movement]\nquarter_walk=true\n' : '')
}

let config: AppConfig | null = null
let loadWarning: string | null = null
let preserveFile = false

function configFile(): string {
  return join(app.getPath('userData'), 'config.json')
}

function saveGameIdentity(folder: string, id: string): void {
  writeJsonAtomic(registrationPath(folder, GAME_IDENTITY).path, { version: 1, id, folder: canonicalFolder(folder) })
}

function availableGameId(id: string | undefined, games: GameEntry[]): id is string {
  return id !== undefined && !games.some(game => game.id === id)
}

function defaultConfig(): AppConfig {
  return {
    games: [],
    godotPath: existsSync(DEFAULT_GODOT) ? DEFAULT_GODOT : null,
    last: { gameId: null, tab: 'todo', item: null }
  }
}

function readScreen(value: unknown): GameScreen | undefined {
  if (!isRecord(value)) return undefined
  const { width, height, scale } = value
  const positiveInteger = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
  if (!positiveInteger(width) || !positiveInteger(height) || !positiveInteger(scale)) return undefined
  return { width, height, scale }
}

function readSavedConfig(file: string, defaults: AppConfig): AppConfig {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (!isRecord(error) || error.code !== 'ENOENT') {
      preserveFile = true
      loadWarning = `설정 파일을 읽지 못했습니다. 파일을 확인한 뒤 앱을 다시 여세요.\n${file}\n${String(error)}`
    }
    return defaults
  }

  let raw: unknown
  try { raw = JSON.parse(text) } catch { /* Preserve malformed JSON using the same backup as invalid fields. */ }
  const { games, godotPath, last, agents, ...extra } = isRecord(raw) ? raw : {}
  const repaired: AppConfig = { ...extra, ...defaults }
  const invalid = isRecord(raw) ? [] : ['config.json']
  const nullableText = (field: string, value: unknown, fallback: string | null): string | null => {
    if (value === undefined) return fallback
    if (value === null || (typeof value === 'string' && !value.includes('\0'))) return value
    invalid.push(field)
    return fallback
  }
  if (Array.isArray(games)) {
    const reservedIds = new Set(games.filter(isRecord).map((game) => game.id))
    const seenIds = new Set<string>()
    for (const [index, game] of games.entries()) {
      const field = `games[${index}]`
      if (!isRecord(game) || typeof game.id !== 'string' || game.id.length === 0 ||
          typeof game.path !== 'string' || !isAbsolute(game.path) || game.path.includes('\0') || typeof game.name !== 'string') {
        invalid.push(field)
        continue
      }
      const { id, path, name, godotPath: rawGodotPath, displayName: rawDisplayName, genre: rawGenre, screen: rawScreen, suggestFirstPalette, ...extraGame } = game
      let uniqueId = id
      if (seenIds.has(id)) {
        invalid.push(`${field}.id`)
        do { uniqueId = randomUUID() } while (reservedIds.has(uniqueId))
        reservedIds.add(uniqueId)
      }
      seenIds.add(uniqueId)
      const godotPath = nullableText(`${field}.godotPath`, rawGodotPath, null)
      const displayName = typeof rawDisplayName === 'string' ? rawDisplayName : undefined
      if (rawDisplayName !== undefined && displayName === undefined) invalid.push(`${field}.displayName`)
      const genre = isGameGenre(rawGenre) ? rawGenre : undefined
      const screen = readScreen(rawScreen)
      if (rawGenre !== undefined && genre === undefined) invalid.push(`${field}.genre`)
      if (rawScreen !== undefined && screen === undefined) invalid.push(`${field}.screen`)
      repaired.games.push({ ...extraGame, id: uniqueId, path, name, godotPath, displayName, genre, screen,
        suggestFirstPalette: suggestFirstPalette === true ? true : undefined })
    }
  } else if (games !== undefined) invalid.push('games')
  repaired.godotPath = nullableText('godotPath', godotPath, defaults.godotPath)
  if (isRecord(last)) {
    const { tab } = last
    if (tab !== undefined && tab !== 'todo' && tab !== 'assets' && tab !== 'skills' && tab !== 'logic' && tab !== 'gym' && tab !== 'cleanup') invalid.push('last.tab')
    repaired.last = {
      ...last,
      gameId: nullableText('last.gameId', last.gameId, null),
      tab: tab === 'assets' || tab === 'skills' || tab === 'logic' || tab === 'gym' || tab === 'cleanup' ? tab : 'todo',
      item: nullableText('last.item', last.item, null)
    }
  } else if (last !== undefined) invalid.push('last')
  if (isRecord(agents)) {
    const { defaultAgent, autoContinue, notify, claudeAccount, codexAccount, agyAccount } = agents
    if (autoContinue !== undefined && typeof autoContinue !== 'boolean') invalid.push('agents.autoContinue')
    if (notify !== undefined && typeof notify !== 'boolean') invalid.push('agents.notify')
    const knownAgent = AGENT_IDS.find((id) => id === defaultAgent)
    if (defaultAgent !== undefined && knownAgent === undefined) invalid.push('agents.defaultAgent')
    repaired.agents = {
      ...agents,
      defaultAgent: knownAgent ?? DEFAULT_AGENT_SETTINGS.defaultAgent,
      autoContinue: typeof autoContinue === 'boolean' ? autoContinue : DEFAULT_AGENT_SETTINGS.autoContinue,
      notify: typeof notify === 'boolean' ? notify : DEFAULT_AGENT_SETTINGS.notify,
      claudePath: nullableText('agents.claudePath', agents.claudePath, null),
      codexPath: nullableText('agents.codexPath', agents.codexPath, null),
      agyPath: nullableText('agents.agyPath', agents.agyPath, null),
      ...(claudeAccount === undefined ? {} : { claudeAccount: nullableText('agents.claudeAccount', claudeAccount, null) }),
      ...(codexAccount === undefined ? {} : { codexAccount: nullableText('agents.codexAccount', codexAccount, null) }),
      ...(agyAccount === undefined ? {} : { agyAccount: nullableText('agents.agyAccount', agyAccount, null) }),
      agyModel: nullableText('agents.agyModel', agents.agyModel, null),
      agyEffort: nullableText('agents.agyEffort', agents.agyEffort, null),
      claudeModel: nullableText('agents.claudeModel', agents.claudeModel, null),
      codexModel: nullableText('agents.codexModel', agents.codexModel, null),
      claudeEffort: nullableText('agents.claudeEffort', agents.claudeEffort, null),
      codexEffort: nullableText('agents.codexEffort', agents.codexEffort, null)
    }
  } else if (agents !== undefined) invalid.push('agents')
  if (invalid.length === 0) return repaired

  const affected = `확인이 필요한 항목은 ${invalid.join(', ')}입니다.`

  const backup = `${file}.broken-${randomUUID()}`
  try {
    renameSync(file, backup)
  } catch (error) {
    preserveFile = true
    loadWarning = `설정 파일에 잘못된 값이 있지만 원본을 보관하지 못해 저장을 멈췄습니다. 파일을 확인한 뒤 앱을 다시 여세요.\n${affected}\n${file}\n${String(error)}`
    return repaired
  }
  // The macOS warning elides long path segments. Put short lines in the detail text.
  const backupDetail = backup.replace(/([\s\S]{24})(?=[\s\S])/gu, '$1\n')
  loadWarning = `설정 파일에 잘못된 값이 있어 읽을 수 있는 설정만 복구했습니다.\n${affected}\n원본은 아래에 보관했습니다.\n${backupDetail}`
  if (isRecord(raw)) {
    try { writeJsonAtomic(file, repaired) } catch (error) {
      loadWarning += `\n복구한 설정을 저장하지 못했습니다.\n${String(error)}`
    }
  }
  return repaired
}

/** The cached config; read from disk on first use. */
export function loadConfig(): AppConfig {
  config ??= readSavedConfig(configFile(), defaultConfig())
  return config
}

export function configLoadWarning(): string | null {
  return loadWarning
}

function saveConfig(next: AppConfig): void {
  if (preserveFile) throw new Error(loadWarning ?? '원본 설정 파일을 보관할 수 없습니다.')
  writeJsonAtomic(configFile(), next)
  config = next
}

/** aixel library settings of one game (설정 › aixel). */
export function setGameAixel(gameId: string, patch: Pick<GameEntry, 'aixelLibrary' | 'aixelExtraLibraries' | 'aixelProfileAuto'>): GameEntry {
  const current = loadConfig()
  const game = getGame(gameId)
  const next = { ...game, ...patch }
  saveConfig({ ...current, games: current.games.map((entry) => entry === game ? next : entry) })
  return next
}

/** The aixel app folder set in 설정 › aixel (app-wide), else null. */
export function configuredAixelApp(): string | null {
  const value: unknown = loadConfig().aixelApp
  return typeof value === 'string' && value ? value : null
}

export function setAixelApp(folder: string): void {
  saveConfig({ ...loadConfig(), aixelApp: folder })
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
  return { ...settings, claudeModel: savedModel(settings.claudeModel), codexModel: savedModel(settings.codexModel), agyModel: savedModel(settings.agyModel) }
}

/**
 * 설정's model and thinking depth of one agent for the copied commands (agents/launch); the programs' defaults until
 * config.json is read, as before the app loads it.
 */
export const modelChoice = (agent: AgentId): ModelChoice => (config === null ? PROGRAM_DEFAULT : modelChoiceOf(agentSettings(), agent))

export function setAgentSettings(settings: AgentSettings): void {
  const current = loadConfig()
  const before = agentSettings()
  // A model the screen would refuse (spaces, a leading -) keeps the saved one: it would be a second argument.
  const model = (text: string | null | undefined, saved: string | null | undefined): string | null => { const read = readModel(text); return 'model' in read ? read.model : saved ?? null }
  const agents: AgentSettings = {
    ...current.agents,
    defaultAgent: AGENT_IDS.includes(settings.defaultAgent) ? settings.defaultAgent : DEFAULT_AGENT_SETTINGS.defaultAgent,
    claudePath: settings.claudePath?.trim() || null,
    codexPath: settings.codexPath?.trim() || null,
    agyPath: settings.agyPath?.trim() || null,
    claudeAccount: settings.claudeAccount || null,
    codexAccount: settings.codexAccount || null,
    agyAccount: settings.agyAccount || null,
    autoContinue: settings.autoContinue !== false,
    notify: settings.notify !== false,
    claudeModel: model(settings.claudeModel, before.claudeModel),
    claudeEffort: readEffort('claude', settings.claudeEffort),
    codexModel: model(settings.codexModel, before.codexModel),
    codexEffort: readEffort('codex', settings.codexEffort),
    agyModel: model(settings.agyModel, before.agyModel),
    agyEffort: readEffort('agy', settings.agyEffort)
  }
  saveConfig({ ...current, agents })
}

/** Effective Godot executable for a game: the per-game override, else the global path. */
export function godotPathFor(game: GameEntry): string | null {
  return game.godotPath ?? loadConfig().godotPath
}

function readProject(gamePath: string): string | null {
  const file = join(gamePath, 'project.godot')
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

function pixelScreenStatus(project: string | null): SettingsView['pixelScreen'] {
  if (project === null) return undefined
  if (projectValue(project, 'workbench_pixel_screen', 'enabled') === 'true') return 'enabled'
  return /^\s*\[(?:display|workbench_pixel_screen)\]\s*(?:;[^\r\n]*)?$/m.test(project) ? 'custom' : 'available'
}

/** `config/name` from project.godot, else the folder name. */
function gameName(gamePath: string, project: string): string {
  const name = /^"(.*)"$/.exec(projectValue(project, 'application', 'config/name') ?? '')
  return name ? name[1].replace(/\\(.)/g, '$1') : basename(gamePath)
}

type GameAgents = Pick<AgentOrchestrator, 'activeTargets' | 'waiting'>

async function gameView(game: GameEntry, agents: GameAgents): Promise<GameView> {
  const pathExists = directoryExists(game.path)
  const addon = pathExists ? await readAddonInfo(game.path) : null
  const activeAgentTargets = agents.activeTargets(game.id)
  return {
    id: game.id,
    name: game.displayName ?? game.name,
    path: game.path,
    pathExists,
    genre: game.genre,
    screen: game.screen,
    activeAgentTargets,
    runningAgentCount: activeAgentTargets.filter((target) => agents.waiting(target) === null).length,
    addonPresent: addon?.present ?? false,
    addonVersion: addon?.version ?? null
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
  const godotPath = path?.trim() || null
  const current = loadConfig()
  if (gameId === null) {
    saveConfig({ ...current, godotPath })
    return
  }
  const game = getGame(gameId)
  saveConfig({ ...current, games: current.games.map((entry) => entry === game ? { ...entry, godotPath } : entry) })
}

const roomScripts = () => playAddonDir(resolve(app.getAppPath(), '..'))

async function launchGodot(game: GameEntry, launch: (godot: string, gamePath: string) => Promise<void>): Promise<ActionResult> {
  const godot = godotPathFor(game)
  if (godot === null || !existsSync(godot)) {
    return { ok: false, message: 'Godot 실행 파일을 찾을 수 없습니다. 게임 설정에서 고릅니다.' }
  }
  if (!existsSync(game.path)) return { ok: false, message: '게임 폴더를 찾을 수 없습니다. 게임 설정에서 고릅니다.' }
  try {
    refreshInstalledRoomRuntime(game.path, roomScripts())
    await launch(godot, game.path)
  } catch (err) {
    return { ok: false, message: `Godot을 실행하지 못했습니다: ${err instanceof Error ? err.message : String(err)}` }
  }
  return { ok: true }
}

/**
 * `gamesChanged` gets the game list at start and after every add, move or remove (main/index.ts arms watchers with it).
 * `installGym` is gym/playConnection's enableGym, handed over by main/index.ts so config.ts does not import the gym.
 */
export function registerConfigIpc(
  ctx: MainContext, agents: GameAgents, gamesChanged: (games: GameEntry[]) => void, installGym: typeof enableGym,
  gameOpened?: (gameId: string | null) => void
): void {
  const view = (game: GameEntry): Promise<GameView> => gameView(game, agents)
  const pick = async (options: OpenDialogOptions): Promise<string | null> => {
    const win = ctx.getWindow()
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled) return null
    return result.filePaths[0] ?? null
  }
  const confirmInstalledProfile = (name: string, safeChoice: string): boolean => {
    const options: MessageBoxOptions = {
      type: 'question',
      message: `${name}에 이전 aixel 프로필을 쓸까요?`,
      detail: '설치한 묶음의 제작 프로필입니다. 이 게임에서 쓰던 프로필일 때만 선택하세요.',
      buttons: [safeChoice, '이전 프로필 쓰기'],
      defaultId: 0,
      cancelId: 0
    }
    const win = ctx.getWindow()
    return (win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options)) === 1
  }
  const changed = (gameId: string | null = null): void => {
    gamesChanged(loadConfig().games)
    ctx.emit(EVENTS.changed, { gameId, scope: 'games' })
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

  /** Puts a folder with a project.godot in the game list with the two add-ons. `made`: this app just made the game. */
  const putInList = async (folder: string, name: string, made: boolean, preset?: Pick<GameEntry, 'genre' | 'screen'>): Promise<Exclude<AddGameResult, null>> => {
    const current = loadConfig()
    const canonical = canonicalFolder(folder)
    const existing = current.games.find((g) => canonicalFolder(g.path) === canonical)
    if (existing) return { game: await view(existing) }
    const identity = readGameIdentity(folder)
    const candidate = identity ? identity.id : installedAixelProfileCandidate(folder)
    const reuse = availableGameId(candidate, current.games) && (identity
      ? identityBelongsHere(identity.folder, folder)
      : confirmInstalledProfile(name, '새 프로필로 추가'))
    const game: GameEntry = {
      id: reuse ? candidate : randomUUID(), path: folder, name,
      godotPath: null, suggestFirstPalette: made ? true : undefined, ...preset
    }
    if (made) writeFileSync(join(folder, GAME_SCREEN_FILE), JSON.stringify({ version: 1, pause: true, hideHealthInTalk: true }) + '\n', { flag: 'wx' })
    saveGameIdentity(folder, game.id)
    saveConfig({ ...current, games: [...current.games, game] })
    const addonProblems: string[] = []
    let playAddonAdded = false
    const entries = [
      { id: 'workbench_play', label: '실행 애드온', area: '스킬' },
      { id: 'gym', label: '로직 검사 애드온', area: '로직 검사' }
    ] as const
    for (const addon of entries) {
      const source = resolve(app.getAppPath(), '..', 'godot', 'addons', addon.id)
      try {
        const state = readPlayAddon(folder, source, addon.id)
        if (state.interrupted) throw new Error(state.interrupted.problem ?? '설치를 먼저 복구하세요.')
        if (state.installed) continue
        if (addon.id === 'gym') {
          // Write the files and enable the plugin without launching Godot while adding a folder.
          const result = await installGym({ ...game, godot: null, view: readSettings(folder).view }, source, state.token)
          if (!result.ok) throw new Error(('problem' in result ? result.problem : '게임의 검사 애드온 파일이 바뀌었습니다.'))
        } else {
          const result = updatePlayAddon(folder, source, state.token)
          if (!result.ok) throw new Error(result.message)
          playAddonAdded = true
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        addonProblems.push(`${addon.label}을 넣지 못했습니다. ${addon.area}에서 다시 시도하세요. ${reason}`)
      }
    }
    // Only a game the app made opens the app's rooms for sure; an existing one keeps the code handoff.
    if (playAddonAdded) writeMapCompatibility(folder, made ? PLAY_ADDON_MAPS : [])
    changed()
    return { game: await view(game), warning: addonProblems.length ? addonProblems.join(' ') : undefined }
  }

  let addRetryFolder: string | undefined
  handle('addGame', async () => {
    const folder = await pick({
      title: '게임 폴더 추가',
      message: '기존 Godot 게임 폴더나 새 게임을 만들 빈 폴더를 고르세요.',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: addRetryFolder
    })
    addRetryFolder = undefined
    if (folder === null) return null
    const project = readProject(folder)
    if (project === null) {
      const occupied = readdirSync(folder, { withFileTypes: true })
        .some((entry) => !entry.isFile() || (entry.name !== '.DS_Store' && !entry.name.startsWith('._')))
      if (occupied) {
        addRetryFolder = folder
        return { problem: `${basename(folder) || folder} · Godot 게임 폴더 또는 빈 폴더 필요` }
      }
      writeFileSync(join(folder, 'project.godot'), newGameProject(basename(folder)), { flag: 'wx' })
    }
    return project === null ? putInList(folder, basename(folder), true) : putInList(folder, gameName(folder, project), false)
  })

  handle('makePlannedGame', async (request, heroRatio, smooth) => {
    const problem = newGameProblem({ ...request }) ?? newGameFolderTaken(request.folder)?.problem
    if (problem) return { problem }
    const { folder, name, size, view, genre, heroHeight, plan } = request
    const preset = genre && GAME_GENRES[genre]
    const fit = size[1] >= 720 && smooth === true
    const ratio = heroHeight === undefined ? preset?.characterHeightRatio
      : heroRatio ?? nearestHeroHeight(heroHeights(plannedTileSize(request)), heroHeight).ratio
    mkdirSync(dirname(folder), { recursive: true })
    mkdirSync(folder)
    try {
      writeFileSync(join(folder, 'project.godot'), newGameProject(name, size, fit, PLAN_VIEWS[view] === 'quarter'), { flag: 'wx' })
      const saved = saveGameMake(productionSettings(folder), PLAN_VIEWS[view], preset?.tileSize, ratio, undefined, fit ? heroHeight : undefined)
      if (!saved.ok) throw new Error(saved.problems.map((entry) => entry.message).join(' '))
      saveRegistrationSettings(folder, { view: combatViewOf(PLAN_VIEWS[view]) })
      writePlanned(folder, { version: 1, plan: plan.id, rooms: {} })
    } catch (error) {
      // Only what was made here a moment ago: mkdirSync above fails on a folder that was there.
      rmSync(folder, { recursive: true, force: true })
      throw error
    }
    return putInList(folder, name, true, genre && { genre, screen: { width: size[0], height: size[1], scale: windowTimes(size) } })
  })

  handle('renameGame', (gameId, name) => {
    const displayName = name.trim()
    if (!displayName) throw new Error('목록에 표시할 이름을 적으세요.')
    const game = getGame(gameId)
    const current = loadConfig()
    saveConfig({ ...current, games: current.games.map((entry) => entry === game ? { ...entry, displayName } : entry) })
    changed(gameId)
  })

  handle('removeGame', (gameId, listOnly) => {
    if (agents.activeTargets(gameId).length > 0) throw new Error('이 게임의 에이전트 작업을 멈추거나 끝날 때까지 기다린 뒤 목록에서 빼세요.')
    if (listOnly) {
      const game = getGame(gameId)
      const options: MessageBoxOptions = {
        type: 'question',
        message: `“${duplicateGameLabels(loadConfig().games).get(game.id) ?? game.displayName ?? game.name}”을 Workbench 목록에서 뺄까요?`,
        detail: '게임 폴더와 파일은 그대로 남습니다.',
        buttons: ['취소', '목록에서 빼기'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      }
      const win = ctx.getWindow()
      const answer = win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options)
      if (answer !== 1) return false
    }
    const current = loadConfig()
    const last = current.last.gameId === gameId ? { ...current.last, gameId: null, item: null } : current.last
    const games = current.games.filter((g) => g.id !== gameId)
    const game = current.games.find((entry) => entry.id === gameId)
    if (!listOnly && game && existsSync(join(game.path, 'project.godot')) && !readGameIdentity(game.path)) {
      const candidate = installedAixelProfileCandidate(game.path)
      const restore = candidate !== game.id && availableGameId(candidate, games) &&
        confirmInstalledProfile(game.displayName ?? game.name, '현재 프로필 유지')
      saveGameIdentity(game.path, restore ? candidate : game.id)
    }
    saveConfig({ ...current, games, last })
    changed()
  })

  handle('setLast', (last) => {
    const current = loadConfig()
    saveConfig({ ...current, last: { ...current.last, ...last } })
  })

  handle('setOpenGame', (gameId) => { gameOpened?.(gameId) })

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
    const currentPath = getGame(gameId).path
    const folder = await pick({
      title: '게임 폴더 고르기',
      message: 'project.godot가 있는 게임 폴더를 고르세요.',
      properties: ['openDirectory'],
      defaultPath: directoryExists(currentPath) ? currentPath : dirname(currentPath)
    })
    if (folder === null) return null
    const project = readProject(folder)
    if (project === null) return { problem: `${folder} · project.godot를 찾을 수 없습니다.` }
    const current = loadConfig()
    const game = getGame(gameId)
    const canonical = canonicalFolder(folder)
    if (current.games.some((entry) => entry !== game && canonicalFolder(entry.path) === canonical)) return { problem: `${basename(folder)} · 이미 추가한 게임의 폴더` }
    const next = { ...game, path: folder, name: gameName(folder, project),
      suggestFirstPalette: folder === game.path ? game.suggestFirstPalette : undefined }
    saveConfig({ ...current, games: current.games.map((entry) => entry === game ? next : entry) })
    changed()
    return view(next)
  })

  handle('getSettings', async (gameId): Promise<SettingsView> => {
    const game = getGame(gameId)
    const godotPath = godotPathFor(game)
    const settings = readSettings(game.path)
    const palette = readPalette(game.path, settings.palette)
    const project = readProject(game.path)
    const smoothScreen = !!project && projectValue(project, 'workbench_pixel_screen', 'smooth') === 'true'
    const size = project && Number(projectValue(project, 'workbench_pixel_screen', 'hud_size'))
    const hudSize = size === 1 || size === 2 || size === 3 ? size : undefined
    const hideControls = !!project && projectValue(project, 'workbench_pixel_screen', 'hide_controls') === 'true'
    const suggestFirstPalette = game.suggestFirstPalette === true && settings.palette === null
    const suggestion = suggestFirstPalette ? readPaletteFile(game.path, FIRST_CHARACTER_PALETTE) : null
    return {
      gameId,
      name: game.displayName ?? game.name,
      path: game.path,
      godotPath,
      godotPathExists: godotPath !== null && existsSync(godotPath),
      addonVersion: (await readAddonInfo(game.path)).version,
      settings,
      genre: game.genre,
      screen: game.screen,
      pixelScreen: pixelScreenStatus(project),
      quarterWalk: !!project && projectValue(project, 'workbench_movement', 'quarter_walk') === 'true',
      smoothScreen,
      hudSize, hideControls,
      smoothAddonOld: (smoothScreen || !!hudSize || hideControls) && needsSmoothScreenUpdate(game.path, hudSize || hideControls ? 2 : 1),
      ownScreen: ownScreen(game.path),
      paletteSwatches: palette.palette ?? [],
      paletteIssue: palette.paletteIssue,
      suggestFirstPalette,
      paletteSuggestion: suggestion?.ok && suggestion.colors.length >= 2 ? suggestion.colors : undefined
    }
  })

  handle('setQuarterWalk', async (gameId, expectedPath, enabled) => {
    const game = getGame(gameId)
    if (game.path !== expectedPath) throw new Error('게임 폴더가 바뀌었습니다.')
    if (typeof enabled !== 'boolean') throw new Error('바닥 선 따라가기 설정을 확인하세요.')
    const original = readFileSync(resolveInside(game.path, 'project.godot'))
    const text = original.toString('utf8')
    if ((projectValue(text, 'workbench_movement', 'quarter_walk') === 'true') === enabled) return
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    const lines = text.split(/(?<=\n)/)
    const start = lines.findIndex(line => /^\s*\[workbench_movement\]/.test(line))
    const end = lines.findIndex((line, i) => i > start && /^\s*\[/.test(line))
    const at = lines.findIndex((line, i) => i > start && (end < 0 || i < end) && /^\s*quarter_walk\s*=/.test(line))
    if (start < 0) lines.push(eol + '[workbench_movement]' + eol + 'quarter_walk=true' + eol)
    else if (at < 0) lines.splice(start + 1, 0, (lines[start].endsWith('\n') ? '' : eol) + 'quarter_walk=true' + eol)
    else lines[at] = lines[at].replace(/(=\s*)[^;\s]+/, '$1' + enabled)
    checkEditor(game.path)
    writeGymProject(game.path, original, lines.join(''))
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
  })

  function screenSetting(gameId: string, expectedPath: string, key: 'smooth' | 'hide_controls' | 'hud_size', next: boolean | number) {
    const game = getGame(gameId)
    if (game.path !== expectedPath) throw new Error('게임 폴더가 바뀌었습니다.')
    const original = readFileSync(resolveInside(game.path, 'project.godot'))
    const text = original.toString('utf8')
    if (pixelScreenStatus(text) !== 'enabled') throw new Error('게임 화면 배율을 먼저 맞추세요.')
    const value = projectValue(text, 'workbench_pixel_screen', key)
    if ((key === 'hud_size' ? Number(value) : value === 'true') === next) return
    // Each line keeps its own ending, so a file that mixes them changes in this one line only.
    const lines = text.split(/(?<=\n)/)
    const start = lines.findIndex(line => /^\s*\[workbench_pixel_screen\]/.test(line))
    const end = lines.findIndex((line, i) => i > start && /^\s*\[/.test(line))
    const at = lines.findIndex((line, i) => i > start && (end < 0 || i < end) && line.split('=', 1)[0].trim() === key)
    if (at < 0) lines.splice(start + 1, 0, `${key}=${next}${lines[start].endsWith('\r\n') ? '\r\n' : '\n'}`)
    else lines[at] = lines[at].replace(/=\s*[^;\s]+/, `=${next}`)
    checkEditor(game.path)
    assertRoomPixelScreenCompatible(game.path)
    refreshInstalledRoomRuntime(game.path, roomScripts())
    writeGymProject(game.path, original, lines.join(''))
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
  }

  handle('setSmoothScreen', async (id, path, smooth) => {
    if (typeof smooth !== 'boolean') throw new Error('화면 배율을 확인하세요.')
    screenSetting(id, path, 'smooth', smooth)
  })
  handle('setHudSize', async (id, path, size) => {
    if (![1, 2, 3].includes(size)) throw new Error('글씨와 하트 크기를 확인하세요.')
    screenSetting(id, path, 'hud_size', size)
  })
  handle('setHideControls', async (id, path, hide) => {
    if (typeof hide !== 'boolean') throw new Error('조작 안내 설정을 확인하세요.')
    screenSetting(id, path, 'hide_controls', hide)
  })

  handle('alignPixelScreen', async (gameId, expectedPath) => {
    const game = getGame(gameId)
    if (game.path !== expectedPath) throw new Error('게임 폴더가 바뀌었습니다.')
    const file = resolveInside(game.path, 'project.godot')
    const original = readFileSync(file)
    if (pixelScreenStatus(original.toString('utf8')) !== 'available') return
    assertRoomPixelScreenCompatible(game.path)
    const options: MessageBoxOptions = {
      type: 'question', buttons: ['취소', '배율 적용'], defaultId: 0, cancelId: 0,
      message: '게임 화면 배율을 맞출까요?',
      detail: '기준 화면 480 × 270px를 창 1440 × 810px에 3배로 표시합니다. 창 크기가 바뀌면 들어가는 정수 배율로 가운데에 표시합니다. 기존 project.godot는 보관합니다.'
    }
    const win = ctx.getWindow()
    const answer = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
    if (answer.response !== 1) return
    if (getGame(gameId).path !== expectedPath) throw new Error('게임 폴더가 바뀌었습니다.')
    checkEditor(game.path)
    if (!original.equals(readFileSync(file))) throw new Error('project.godot가 바뀌었습니다. 다시 누르세요.')
    assertRoomPixelScreenCompatible(game.path)
    refreshInstalledRoomRuntime(game.path, roomScripts())
    const text = original.toString('utf8')
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    writeGymProject(game.path, original, text + (text.endsWith('\n') ? eol : eol + eol) + pixelDisplay.replaceAll('\n', eol))
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
  })

  handle('setGameScreen', async (gameId, size) => {
    if (!isScreenSize(size)) throw new Error('화면 크기를 읽을 수 없습니다.')
    const game = getGame(gameId)
    const file = resolveInside(game.path, 'project.godot')
    const original = readFileSync(file)
    const text = original.toString('utf8')
    const status = pixelScreenStatus(text)
    if (status === 'available') {
      assertRoomPixelScreenCompatible(game.path)
      const [width, height] = size
      const times = windowTimes(size)
      const options: MessageBoxOptions = {
        type: 'question', buttons: ['취소', '배율 적용'], defaultId: 0, cancelId: 0,
        message: `게임 화면을 ${width} × ${height}px로 정할까요?`,
        detail: `기준 화면 ${width} × ${height}px를 창 ${width * times} × ${height * times}px에 ${times}배로 표시합니다. 창 크기가 바뀌면 들어가는 정수 배율로 가운데에 표시합니다. 기존 project.godot는 보관합니다.`
      }
      const win = ctx.getWindow()
      const answer = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
      if (answer.response !== 1) return { changed: false }
      assertRoomPixelScreenCompatible(game.path)
      refreshInstalledRoomRuntime(game.path, roomScripts())
      const eol = text.includes('\r\n') ? '\r\n' : '\n'
      writeGymProject(game.path, original, text + (text.endsWith('\n') ? eol : eol + eol) + ownDisplayOf(size).replaceAll('\n', eol))
    } else {
      const next = withScreenSize(text, size)
      if (next === text) return { changed: false }
      writeGymProject(game.path, original, next)
    }
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
    return { changed: true, ...(status === 'custom' && { note: '이 게임에는 배율 설정이 없어 창만 이 크기로 열리고 그림은 커지지 않습니다.' }) }
  })

  handle('setGameGenre', (gameId, genre) => {
    if (genre !== null && !isGameGenre(genre)) throw new Error('알 수 없는 장르입니다.')
    const game = getGame(gameId)
    const preset = genre === null ? null : GAME_GENRES[genre]
    if (preset) {
      const result = saveGameMake(productionSettings(game.path), preset.view, preset.tileSize, preset.characterHeightRatio)
      if (!result.ok) throw new Error(result.problems.map((problem) => problem.message).join(' '))
      saveRegistrationSettings(game.path, { view: preset.combat })
    }
    const current = loadConfig()
    const next = { ...game, genre: genre ?? undefined, screen: preset?.screen ?? game.screen }
    saveConfig({ ...current, games: current.games.map((entry) => entry === game ? next : entry) })
    ctx.emit(EVENTS.changed, { gameId: null, scope: 'games' })
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
  })

  handle('saveSettings', (gameId, settings, acceptFirstPalette) => {
    const game = getGame(gameId)
    if (acceptFirstPalette) {
      const suggestion = game.suggestFirstPalette ? readPaletteFile(game.path, FIRST_CHARACTER_PALETTE) : null
      if (!suggestion?.ok || suggestion.colors.length < 2) throw new Error('제안 팔레트를 읽을 수 없습니다.')
    }
    const patch = acceptFirstPalette ? { palette: FIRST_CHARACTER_PALETTE } : settings
    const paletteChanged = saveRegistrationSettings(game.path, patch, acceptFirstPalette)
    // A new game's .workbench folder may not have been picked up by the watcher yet.
    if (paletteChanged) ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
  })

  const importWait = (gameId: string) => (waiting: boolean) => ctx.emit(EVENTS.godotImportWait, { gameId, waiting })
  handle('openGodotEditor', (gameId, resPath) => launchGodot(getGame(gameId), (godot, path) => openEditor(godot, path, resPath, importWait(gameId))))
  handle('getGameExportState', getGameExportState)
  handle('cancelGameExport', cancelGameExport)
  handle('exportGame', (gameId, approval) => startGameExport(gameId, async (progress, signal) => {
    if (process.platform !== 'darwin') return { kind: 'error', message: '실행 파일 내보내기는 macOS에서 사용할 수 있습니다.' }
    const game = getGame(gameId)
    return exportMacGame({ ...game, godot: godotPathFor(game), roomScripts: roomScripts() }, approval, async (defaultPath) => {
      const options: SaveDialogOptions = {
        title: '실행 파일로 내보내기',
        defaultPath,
        buttonLabel: '내보내기',
        filters: [{ name: 'macOS 실행 파일', extensions: ['app'] }],
        properties: ['createDirectory']
      }
      const win = ctx.getWindow()
      const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
      return result.canceled ? undefined : result.filePath
    }, progress, signal)
  }, (update) => ctx.emit(EVENTS.gameExportChanged, update)))
  handle('playGodotScene', (gameId, scene, start) => launchGodot(getGame(gameId), (godot, path) => playGodotScene(godot, path, scene, importWait(gameId),
    () => ctx.emit(EVENTS.changed, { gameId, scope: 'liveGame' }), start)))
  handle('liveGame', (gameId, of) => { const { path } = getGame(gameId); return liveGameView(path, openGamePid(path), of) })

  handle('saveGif', async (name, bytes) => {
    const options: SaveDialogOptions = {
      title: 'GIF로 저장',
      defaultPath: join(app.getPath('downloads'), `${name.replace(/[/\\:]/g, '-')}.gif`),
      buttonLabel: '저장',
      filters: [{ name: 'GIF', extensions: ['gif'] }],
      properties: ['createDirectory']
    }
    const win = ctx.getWindow()
    const { filePath } = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (!filePath) return false
    writeFileSync(filePath, bytes)
    return true
  })
  handle('revealInFinder', (gameId, relPath) => shell.showItemInFolder(resolve(getGame(gameId).path, relPath)))

  // The add-on source bundled with the app: <repo>/godot/addons/gym next to app/.
  handle('revealAddon', () => shell.showItemInFolder(resolve(app.getAppPath(), '..', 'godot', 'addons', 'gym')))

  gamesChanged(loadConfig().games)
}
