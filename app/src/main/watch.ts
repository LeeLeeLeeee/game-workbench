import { watch, type FSWatcher } from 'chokidar'
import { readdir, stat } from 'node:fs/promises'
import { readdirSync, statSync, watch as watchFs, type Dirent, type FSWatcher as FolderWatcher, type Stats } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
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

// chokidar on the open game's <characterDir>, gym/, art/make/ and .workbench/settings.json (spec §3 File watching):
// debounce 200 ms, then ctx.emit(EVENTS.changed, { gameId, scope }). In art/make watch JSON (agents report new
// room pictures through status.json).

const DEBOUNCE_MS = 200
/**
 * How long after arming a scan that saw folders change is followed by a fresh one: assets made one after another at
 * launch span several scans, while an agent writing all the time must not keep the watcher rescanning for good.
 */
const RESCAN_WINDOW_MS = 30_000
/** The second look after 'ready'. */
const RESCAN_SETTLE_MS = 1000
/**
 * How often the files themselves are looked at (checkMissed). While macOS is busy it drops signals of files and folders
 * made or removed, and the screens stayed as they were until something else changed.
 */
const CHECK_MS = 5000

interface Target {
  path: string
  scope: Exclude<ChangeScope, 'games'>
}

interface GameWatch {
  gameId: string
  root: string
  /** Serialized targets; a change re-arms the watcher. */
  key: string
  watcher: FSWatcher
  watchMissedMakerFolders: () => void
  /** The watcher this one replaces after a rescan: it keeps reporting until this one is ready, then closes. */
  retiring: FSWatcher | null
  /** File states already announced by either watcher while the current one is starting. */
  seenFiles: Map<string, string | null> | null
  /** Every watched file as the screens were last told of it. */
  known: Map<string, string>
  /** Files announced without their signal (a look, the startup rescan), null once removed: a signal that comes late says nothing new. */
  found: Map<string, string | null>
  /** Files the watcher reported while a look was under way, which may have read them before; null between looks. */
  heard: Map<string, string | null> | null
  /** Announces what changed without the watcher reporting it. */
  checkMissed: () => Promise<void>
}

const closeWatch = (entry: GameWatch | undefined): void => {
  void entry?.watcher.close()
  void entry?.retiring?.close()
}

let context: MainContext | null = null
let currentWatch: GameWatch | undefined
let folderWatcher: FolderWatcher | undefined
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

/** A saved request or the game's maker settings can be the first write in a folder chokidar missed entirely. */
export function refreshMakerWatch(gameId: string): void {
  if (currentWatch?.gameId !== gameId) return
  schedule(gameId, 'maker', () => currentWatch?.watchMissedMakerFolders())
}

/** Every watched folder with its mtime, walking only what `ignored` keeps. */
function folders(
  tops: readonly string[],
  ignored: (path: string) => boolean,
  onFile?: (path: string) => void,
  onDirectory?: (dir: string, entries: Dirent[]) => void
): Map<string, number> {
  const found = new Map<string, number>()
  const walk = (dir: string): void => {
    if (found.has(dir) || ignored(dir)) return
    let entries
    try {
      found.set(dir, statSync(dir).mtimeMs)
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    onDirectory?.(dir, entries)
    for (const entry of entries) {
      if (entry.isDirectory()) walk(join(dir, entry.name))
      else if (onFile && entry.isFile()) onFile(join(dir, entry.name))
    }
  }
  for (const top of tops) walk(top)
  return found
}

const mtimeOf = (dir: string): number | null => {
  try {
    return statSync(dir).mtimeMs
  } catch {
    return null
  }
}

const stampOf = (stats: Stats): string | null => stats.isFile() ? `${stats.ino}:${stats.size}:${stats.mtimeMs}:${stats.ctimeMs}` : null
const fileStamp = (file: string): string | null => {
  try {
    return stampOf(statSync(file))
  } catch {
    return null
  }
}

/** Each file below these folders that `wanted` keeps, with its stamp. Read without holding up the app. */
async function filesBelow(tops: readonly string[], ignored: (path: string) => boolean, wanted: (file: string) => boolean): Promise<Map<string, string>> {
  const found = new Map<string, string>(), read = new Set<string>()
  const walk = async (dir: string): Promise<void> => {
    if (read.has(dir) || ignored(dir)) return
    read.add(dir)
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    await Promise.all(entries.filter((entry) => entry.isFile()).map(async ({ name }) => {
      const file = join(dir, name)
      if (!wanted(file)) return
      const stamp = await stat(file).then(stampOf, () => null)
      if (stamp !== null) found.set(file, stamp)
    }))
    for (const entry of entries) if (entry.isDirectory()) await walk(join(dir, entry.name))
  }
  for (const top of tops) await walk(top)
  return found
}

/**
 * One watcher on the open game folder, descending only into the targets and their parent folders.
 * A target outside the folder (characterDir `../shared-art/characters`) is watched as its own path.
 */
function arm(game: GameEntry, firstArmed = Date.now(), retiring: FSWatcher | null = null, told: Map<string, string> | null = null): void {
  const root = resolve(game.path)
  const { list, characterDir } = targets(root)
  const key = JSON.stringify([directoryExists(root), list])
  const current = currentWatch
  if (current?.key === key) return
  closeWatch(current)

  const make = makeDir(root)
  const ignoredFile = (path: string): boolean =>
    path.endsWith('.import') || path.endsWith('.gd.uid') || basename(path) === '.DS_Store' ||
    (isInside(path, make) && !path.endsWith('.json'))
  const ignored = (path: string, stats?: Stats): boolean =>
    (isInside(path, make) && /(?:^|[\\/])\.(?:animations|aseprite-bridge|markup|room-doodle)(?:[\\/]|$)/.test(path)) ||
    (stats?.isFile() === true && ignoredFile(path)) ||
    (path !== root && !list.some((t) => path === t.path || isInside(t.path, path) || isInside(path, t.path)))
  const outside = list.filter((t) => !isInside(t.path, root)).map((t) => t.path)
  // A configured character folder can be a symlink the walk from the game root skips.
  const scanRoots = characterDir === null ? [root, ...outside] : [root, ...outside, characterDir]
  // The folders as they were before the first scan: what differs later changed meanwhile (no clock comparison, whose
  // whole milliseconds against fractional mtimes reported untouched folders).
  // In-place writes can leave the containing folder's mtime unchanged.
  const initialFiles = new Map<string, string>()
  const privateDrawingParentEntriesBefore = new Map<string, string>()
  // Creating a private drawing folder also changes its parent's mtime. Compare the watched entries in that parent during startup.
  const rememberPrivateDrawingParentEntries = (snapshot: Map<string, string>) => (dir: string, entries: Dirent[]): void => {
    const grandparent = dirname(dirname(dir))
    const makerStep = grandparent === make && basename(dir) === '01-design'
    const makerAsset = dirname(dir) === make && !basename(dir).startsWith('.')
    if (!makerAsset && !makerStep) return
    const watchedEntries = entries.flatMap(entry => {
      const path = join(dir, entry.name)
      if (ignored(path)) return []
      if (entry.isDirectory()) return [entry.name]
      if (ignoredFile(path)) return []
      return [JSON.stringify([entry.name, fileStamp(path)])]
    })
    snapshot.set(dir, JSON.stringify(watchedEntries.sort()))
  }
  const wanted = (file: string): boolean => !ignored(file) && !ignoredFile(file) && scopeOf(file, list) !== null
  const before = folders(scanRoots, ignored, (file) => {
    if (!wanted(file)) return
    const stamp = fileStamp(file)
    if (stamp !== null) initialFiles.set(file, stamp)
  }, rememberPrivateDrawingParentEntries(privateDrawingParentEntriesBefore))
  const known = new Map(initialFiles)
  const found = new Map<string, string | null>()
  // Folders whose change this watcher reported itself, with the mtime it saw then: not announced again by a rescan.
  const seen = new Map<string, number>()
  const seenFiles = new Map<string, string | null>()
  let checking = true
  const watcher = watch([root, ...outside], { ignoreInitial: true, ignored })
  /**
   * chokidar 4 can skip a folder made a few milliseconds after a sibling (assets made one after another, 여러 개
   * 한꺼번에): nothing written in it was reported again, so its status.json and decisions.json never reached the screens.
   * After art/make changes, its folders that are not watched are added; the change event that follows has the screens
   * read what was written there meanwhile.
   */
  const watchMissedMakerFolders = (): void => {
    const watched = new Set(Object.keys(watcher.getWatched()))
    const missed = [...folders([make], ignored).keys()].filter((dir) => !watched.has(dir))
    if (missed.length > 0) watcher.add(missed)
  }
  const announce = (path: string): void => {
    const found = scopeOf(path, list)
    if (found === null) return
    if (found === 'maker') {
      if (path.endsWith('.json')) refreshMakerWatch(game.id)
      return
    }
    // Saving effects (asset-effects.json and its temp file) is its own change: the asset screens do not read the pictures again.
    const scope = found === 'assets' && basename(path).startsWith(ASSET_EFFECTS_FILE) ? 'assetEffects' : found
    // settings.json may move characterDir: re-arm once the debounce fires.
    schedule(game.id, scope, () => {
      if (scope === 'settings' && currentWatch?.gameId === game.id) arm(game)
    })
  }
  const announceFile = (path: string, stamp: string | null, reported: Map<string, string | null>): void => {
    if (reported.get(path) === stamp) return
    reported.set(path, stamp)
    announce(path)
  }
  /** Announces each file that is not as the screens were last told. */
  const announceChanged = (before: Map<string, string>, now: Map<string, string>): void => {
    for (const file of new Set([...before.keys(), ...now.keys()])) {
      const stamp = now.get(file)
      if (before.get(file) === stamp) continue
      found.set(file, stamp ?? null)
      announce(file)
    }
  }
  watcher.on('all', (event, path) => {
    const entry = currentWatch
    if (!entry || (entry.watcher !== watcher && entry.retiring !== watcher)) return
    const absolute = resolve(path)
    if (checking) {
      const dir = dirname(absolute)
      const mtime = mtimeOf(dir)
      if (mtime !== null) seen.set(dir, mtime)
    }
    if (event === 'add' || event === 'change' || event === 'unlink') {
      const stamp = fileStamp(absolute)
      if (!ignoredFile(absolute)) {
        if (stamp === null) entry.known.delete(absolute)
        else entry.known.set(absolute, stamp)
        entry.heard?.set(absolute, stamp)
      }
      if (entry.found.get(absolute) === stamp) return
      entry.found.delete(absolute)
      if (entry.seenFiles) {
        announceFile(absolute, stamp, entry.seenFiles)
        return
      }
    }
    announce(absolute)
  })
  // chokidar reports errors as events; an unhandled 'error' event would crash the main process.
  watcher.on('error', () => undefined)
  // chokidar 4 never watches what is made while it first scans (a folder created right after launch: a new asset,
  // request or experiment), so later writes there never reached the screens. If a folder changed meanwhile, scan again.
  // Checked at 'ready' and once more shortly after: under load a folder made just as it is ready was missed as well.
  const rescanIfChanged = (last: boolean): void => {
    if (last) checking = false
    if (currentWatch?.watcher !== watcher || Date.now() - firstArmed >= RESCAN_WINDOW_MS) return
    const privateDrawingParentEntriesNow = new Map<string, string>()
    const changed = [...folders(scanRoots, ignored, undefined, rememberPrivateDrawingParentEntries(privateDrawingParentEntriesNow))]
      .filter(([dir, mtime]) => before.get(dir) !== mtime && seen.get(dir) !== mtime &&
        (!privateDrawingParentEntriesBefore.has(dir) || privateDrawingParentEntriesBefore.get(dir) !== privateDrawingParentEntriesNow.get(dir)))
      .map(([dir]) => dir)
    if (changed.length === 0) return
    // Every part that changed is told (gym and art/make together, not only the first found).
    for (const scope of new Set(changed.map((dir) => scopeOf(dir, list)))) if (scope !== null) schedule(game.id, scope, () => undefined)
    // This watcher keeps reporting until the new one is ready: closing it first lost writes made during that scan.
    const told = currentWatch.known
    currentWatch = undefined
    arm(game, firstArmed, watcher, told)
  }
  watcher.on('ready', () => {
    void retiring?.close()
    const entry = currentWatch
    if (entry?.watcher !== watcher) return
    entry.retiring = null
    for (const [file, before] of initialFiles) {
      const current = fileStamp(file)
      if (current === before) continue
      if (current === null) entry.known.delete(file)
      else entry.known.set(file, current)
      announceFile(file, current, seenFiles)
    }
    initialFiles.clear()
    entry.seenFiles = null
    for (const [file, stamp] of seenFiles) found.set(file, stamp)
    seenFiles.clear()
    rescanIfChanged(false)
    setTimeout(() => rescanIfChanged(true), RESCAN_SETTLE_MS)
  })
  const checkMissed = async (): Promise<void> => {
    const entry = currentWatch
    // Until the first scan is done, 'ready' and the rescan look for what changed meanwhile.
    if (entry?.watcher !== watcher || entry.seenFiles || entry.heard) return
    entry.heard = new Map()
    const now = await filesBelow(scanRoots, ignored, wanted)
    for (const [file, stamp] of entry.heard) {
      if (stamp === null) now.delete(file)
      else now.set(file, stamp)
    }
    entry.heard = null
    if (currentWatch !== entry) return
    const told = entry.known
    entry.known = now
    announceChanged(told, now)
  }
  currentWatch = { gameId: game.id, root, key, watcher, watchMissedMakerFolders, retiring, seenFiles, known, found, heard: null, checkMissed }
  if (told) announceChanged(told, known)
}

/** Watch the parent directory itself so the game folder can be found again after a move. */
function watchFolder(game: GameEntry): FolderWatcher | undefined {
  const root = resolve(game.path)
  let exists = directoryExists(root)
  try {
    const watcher = watchFs(dirname(root), { persistent: false }, (event) => {
      if (event !== 'rename' || currentWatch?.root !== root || currentWatch.gameId !== game.id) return
      const next = directoryExists(root)
      if (exists === next) return
      exists = next
      arm(game)
      context?.emit(EVENTS.changed, { gameId: game.id, scope: 'games' })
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
  checkTimer = setInterval(() => void currentWatch?.checkMissed(), CHECK_MS)
  for (const listener of watchedListeners) listener(game.id)
}
