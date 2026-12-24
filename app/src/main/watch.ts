import { readdir, stat } from 'node:fs/promises'
import { readdirSync, realpathSync, statSync, watch, type FSWatcher, type Stats } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { ASSET_EFFECTS_FILE } from '../shared/assetEffects'
import { CHARACTER_SETTINGS_FILE } from '../shared/characterSettings'
import { LIVE_FILE } from '../shared/liveGame'
import { STATUSES_FILE } from '../shared/status/status'
import { WEAPONS_FILE } from '../shared/weapons'
import { EVENTS } from '../shared/ipc'
import type { ChangeScope, GameEntry } from '../shared/types'
import type { MainContext } from './context'
import { directoryExists } from './infra/pathGuard'
import { makeDir } from './productionFiles'
import { readSettings, settingsPath } from './workbench'

// One recursive fs.watch on the open game's folder (spec §3 File watching), kept to <characterDir>, gym/, art/make/,
// .workbench/settings.json and the other targets: debounce 200 ms, then ctx.emit(EVENTS.changed, { gameId, scope }).
// In art/make watch JSON (agents report new room pictures through status.json).
// Not one watch per folder: closing those stopped the whole app, 12 s for 116 folders while macOS was busy (W203).

const DEBOUNCE_MS = 200
/**
 * How often the files themselves are looked at. While macOS is busy it drops signals or sends them late, and the
 * screens stayed as they were until something else changed.
 */
const CHECK_MS = 5000

interface Target {
  path: string
  scope: Exclude<ChangeScope, 'games'>
}

interface GameWatch {
  gameId: string
  root: string
  /** Whether the game folder was there. */
  exists: boolean
  /** Serialized targets; a change re-arms the watch. */
  key: string
  watchers: FSWatcher[]
  watches: (path: string) => boolean
  /** Every watched file and folder as the screens were last told of it. */
  known: Map<string, string>
  /** Announces what changed without a signal. */
  look: () => Promise<void>
}

const closeWatch = (entry: GameWatch | undefined): void => {
  for (const watcher of entry?.watchers ?? []) watcher.close()
}

let context: MainContext | null = null
let currentWatch: GameWatch | undefined
let folderWatcher: FSWatcher | undefined
let checkTimer: NodeJS.Timeout | undefined
const timers = new Map<Target['scope'], NodeJS.Timeout>()

export function startWatchers(ctx: MainContext): void {
  context = ctx
}

/** Told when watching a game starts (opened, switched to, or its folder moved): what changed meanwhile was not seen. */
const watchedListeners = new Set<(gameId: string) => void>()
export function onGameWatched(listener: (gameId: string) => void): () => void {
  watchedListeners.add(listener)
  return () => watchedListeners.delete(listener)
}

function isInside(path: string, dir: string): boolean {
  return path.startsWith(dir + sep)
}

function targets(root: string): { list: Target[]; characterDir: string | null } {
  const list: Target[] = [
    { path: resolve(root, 'gym'), scope: 'gym' },
    { path: settingsPath(root), scope: 'settings' },
    { path: resolve(root, LIVE_FILE), scope: 'liveGame' },
    { path: resolve(root, CHARACTER_SETTINGS_FILE), scope: 'characterSettings' },
    { path: resolve(root, WEAPONS_FILE), scope: 'characterSettings' },
    { path: resolve(root, STATUSES_FILE), scope: 'effects' },
    { path: resolve(makeDir(root), '.paths'), scope: 'effects' },
    { path: makeDir(root), scope: 'maker' },
    // Before the character folder: with characterDir `assets`, these stay effect/skill changes.
    { path: resolve(root, 'assets', 'effects'), scope: 'effects' },
    { path: resolve(root, 'assets', 'skills'), scope: 'effects' },
    { path: resolve(root, 'assets', 'sounds'), scope: 'assets' }
  ]
  let characterDir: string | null = null
  try {
    const configured = readSettings(root).characterDir
    if (configured !== null) characterDir = resolve(root, configured)
  } catch {
    // An unreadable settings.json still gets watched, so fixing it re-arms the character folder.
  }
  if (characterDir !== null) list.push({ path: characterDir, scope: 'assets' })
  return { list, characterDir }
}

function scopeOf(path: string, list: Target[]): Target['scope'] | null {
  return list.find((t) => path === t.path || isInside(path, t.path))?.scope ?? null
}

function schedule(gameId: string, scope: Target['scope'], onFire: () => void): void {
  clearTimeout(timers.get(scope))
  timers.set(
    scope,
    setTimeout(() => {
      timers.delete(scope)
      onFire()
      context?.emit(EVENTS.changed, { gameId, scope })
    }, DEBOUNCE_MS)
  )
}

/** Tells the screens of a request or the game's maker settings saved here, without waiting for the signal. */
export function refreshMakerWatch(gameId: string): void {
  if (currentWatch?.gameId === gameId) schedule(gameId, 'maker', () => undefined)
}

/**
 * Finds what the app just wrote itself without waiting for macOS: a request sent right after 스킬에 반영 took the
 * skill's old values while the signal was late.
 */
export function lookNow(): void {
  void currentWatch?.look()
}

const FOLDER = 'folder:'
const stampOf = (stats: Stats): string | null => {
  if (stats.isDirectory()) return FOLDER + stats.ino
  return stats.isFile() ? `${stats.ino}:${stats.size}:${stats.mtimeMs}:${stats.ctimeMs}` : null
}

/** fs.watch does not follow links: a folder outside the game folder, or reached by a link, needs a watch of its own. */
function reachedFrom(root: string, dir: string): boolean {
  if (!isInside(dir, root)) return false
  try {
    return realpathSync(dir) === join(realpathSync(root), relative(root, dir))
  } catch {
    return true
  }
}

/**
 * Watches the open game folder. A signal only says where to look: a path is announced when it is not as the screens
 * were last told (`known`), so a signal that comes late, twice or not at all changes nothing for them.
 */
function arm(game: GameEntry): void {
  const root = resolve(game.path)
  const exists = directoryExists(root)
  const { list, characterDir } = targets(root)
  const key = JSON.stringify([exists, list])
  const previous = currentWatch
  if (previous?.key === key) return
  closeWatch(previous)

  const make = makeDir(root)
  const ignoredFile = (path: string): boolean =>
    path.endsWith('.import') || path.endsWith('.gd.uid') || basename(path) === '.DS_Store' ||
    (isInside(path, make) && !path.endsWith('.json'))
  const ignored = (path: string): boolean =>
    (isInside(path, make) && /(?:^|[\\/])\.(?:animations|aseprite-bridge|markup|room-doodle)(?:[\\/]|$)/.test(path)) ||
    (path !== root && !list.some((t) => path === t.path || isInside(t.path, path) || isInside(path, t.path)))
  const watches = (path: string): boolean => !ignored(path) && scopeOf(path, list) !== null
  const tops = characterDir === null || reachedFrom(root, characterDir) ? [root] : [root, characterDir]

  /** Every watched path below the tops with its stamp. */
  const scan = (): Map<string, string> => {
    const found = new Map<string, string>()
    const read = (path: string): void => {
      const stamp = stampAt(path)
      if (stamp !== null) found.set(path, stamp)
    }
    const walk = (dir: string): void => {
      if (ignored(dir)) return
      read(dir)
      let entries
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else read(path)
      }
    }
    for (const top of tops) walk(top)
    return found
  }
  const keep = (path: string, stats: Stats): string | null => stats.isFile() && ignoredFile(path) ? null : stampOf(stats)
  const stampAt = (path: string): string | null => {
    if (!watches(path)) return null
    try {
      return keep(path, statSync(path))
    } catch {
      return null
    }
  }
  /** The same without holding up the app. */
  const scanSlowly = async (): Promise<Map<string, string>> => {
    const found = new Map<string, string>()
    const read = async (path: string): Promise<void> => {
      if (!watches(path)) return
      const stamp = await stat(path).then((stats) => keep(path, stats), () => null)
      if (stamp !== null) found.set(path, stamp)
    }
    const walk = async (dir: string): Promise<void> => {
      if (ignored(dir)) return
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      await Promise.all([dir, ...entries.filter((entry) => !entry.isDirectory()).map(({ name }) => join(dir, name))].map(read))
      for (const entry of entries) if (entry.isDirectory()) await walk(join(dir, entry.name))
    }
    for (const top of tops) await walk(top)
    return found
  }

  const announce = (path: string): void => {
    const found = scopeOf(path, list)
    if (found === null || (found === 'maker' && !path.endsWith('.json'))) return
    // Saving effects (asset-effects.json and its temp file) is its own change: the asset screens do not read the pictures again.
    const scope = found === 'assets' && basename(path).startsWith(ASSET_EFFECTS_FILE) ? 'assetEffects' : found
    // settings.json may move characterDir: re-arm once the debounce fires.
    schedule(game.id, scope, () => {
      if (scope === 'settings' && currentWatch?.gameId === game.id) arm(game)
    })
  }
  /** Announces the path if it changed. True when a folder came or went: what it holds may have no signal of its own. */
  const notice = (path: string): boolean => {
    const before = known.get(path) ?? null
    const stamp = stampAt(path)
    if (before === stamp) return false
    if (stamp === null) known.delete(path)
    else known.set(path, stamp)
    announce(path)
    return [before, stamp].some((state) => state?.startsWith(FOLDER))
  }
  let looking = false
  let again = false
  const look = async (): Promise<void> => {
    again = looking
    if (looking) return
    looking = true
    do {
      again = false
      const now = await scanSlowly()
      // A folder moved away is not a game whose files were all removed (checkFolder).
      if (currentWatch !== entry || !directoryExists(root)) break
      for (const path of new Set([...known.keys(), ...now.keys()])) if (known.get(path) !== now.get(path)) notice(path)
    } while (again)
    looking = false
  }
  const signalled = (top: string, name: string | null): void => {
    if (currentWatch !== entry) return
    const path = name === null ? top : join(top, name)
    if (ignored(path)) return
    if (scopeOf(path, list) === null || notice(path)) void look()
  }

  const watchers: FSWatcher[] = []
  for (const top of tops) {
    try {
      const watcher = watch(top, { recursive: true, persistent: false }, (_event, name) => signalled(top, name))
      // An unhandled 'error' event would crash the main process. The looks go on.
      watcher.on('error', () => watcher.close())
      watchers.push(watcher)
    } catch {
      // Not there yet: the looks find it.
    }
  }
  // After the watch is open, so that nothing falls between them.
  const known = scan()
  const entry: GameWatch = { gameId: game.id, root, exists, key, watchers, watches, known, look }
  currentWatch = entry
  if (!previous) return
  // What the previous watch covered stays as the screens were told, and the look finds what changed since.
  for (const path of known.keys()) if (previous.watches(path)) known.delete(path)
  for (const [path, stamp] of previous.known) if (watches(path)) known.set(path, stamp)
  void look()
}

/** Tells the screens when the game folder is moved away or back. */
function checkFolder(game: GameEntry): void {
  if (!currentWatch || currentWatch.exists === directoryExists(currentWatch.root)) return
  arm(game)
  context?.emit(EVENTS.changed, { gameId: game.id, scope: 'games' })
}

/** Watch the parent directory itself so the game folder can be found again after a move. */
function watchFolder(game: GameEntry): FSWatcher | undefined {
  try {
    const watcher = watch(dirname(resolve(game.path)), { persistent: false }, (event) => {
      if (event === 'rename') checkFolder(game)
    })
    watcher.on('error', () => watcher.close())
    return watcher
  } catch {
    // The old parent can also be missing. The game list checks its paths again when opened.
    return undefined
  }
}

/** Drops the previous game's watches and pending changes before arming the selected game. */
export function watchGame(game: GameEntry | null): void {
  if (currentWatch && (game === null || currentWatch.gameId !== game.id || currentWatch.root !== resolve(game.path))) {
    const previous = currentWatch
    currentWatch = undefined
    closeWatch(previous)
    folderWatcher?.close()
    folderWatcher = undefined
    clearInterval(checkTimer)
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
  }
  if (game === null) return
  const starting = currentWatch === undefined
  arm(game)
  if (!starting) return
  folderWatcher = watchFolder(game)
  checkTimer = setInterval(() => {
    checkFolder(game)
    void currentWatch?.look()
  }, CHECK_MS)
  for (const listener of watchedListeners) listener(game.id)
}
