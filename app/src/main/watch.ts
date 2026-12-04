import { watch, type FSWatcher } from 'chokidar'
import { readdirSync, statSync, type Dirent, type Stats } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { ASSET_EFFECTS_FILE } from '../shared/assetEffects'
import { EVENTS } from '../shared/ipc'
import type { ChangeScope, GameEntry } from '../shared/types'
import type { MainContext } from './context'
import { makeDir } from './maker/store'
import { readSettings, settingsPath } from './workbench'

// chokidar on each game's <characterDir>, gym/, art/make/ and .workbench/settings.json (spec §3 File watching):
// debounce 200 ms, then ctx.emit(EVENTS.changed, { gameId, scope }). In art/make watch JSON (agents report new
// pictures through status.json) and the live 04 base.aseprite (saves can come from outside the app).

const DEBOUNCE_MS = 200
/**
 * How long after arming a scan that saw folders change is followed by a fresh one: assets made one after another at
 * launch span several scans, while an agent writing all the time must not keep the watcher rescanning for good.
 */
const RESCAN_WINDOW_MS = 30_000
/** The second look after 'ready'. */
const RESCAN_SETTLE_MS = 1000

interface Target {
  path: string
  scope: Exclude<ChangeScope, 'games'>
}

interface GameWatch {
  /** Serialized targets; a change re-arms the watcher. */
  key: string
  watcher: FSWatcher
  watchMissedMakerFolders: () => void
  /** The watcher this one replaces after a rescan: it keeps reporting until this one is ready, then closes. */
  retiring: FSWatcher | null
  /** File states already announced by either watcher while the current one is starting. */
  seenFiles: Map<string, string | null> | null
}

const closeWatch = (entry: GameWatch | undefined): void => {
  void entry?.watcher.close()
  void entry?.retiring?.close()
}

let context: MainContext | null = null
const watches = new Map<string, GameWatch>()
const timers = new Map<string, NodeJS.Timeout>()

export function startWatchers(ctx: MainContext): void {
  context = ctx
}

function isInside(path: string, dir: string): boolean {
  return path.startsWith(dir + sep)
}

function targets(root: string): { list: Target[]; characterDir: string | null } {
  const list: Target[] = [
    { path: resolve(root, 'gym'), scope: 'gym' },
    { path: settingsPath(root), scope: 'settings' },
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
  const key = `${gameId}:${scope}`
  clearTimeout(timers.get(key))
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key)
      onFire()
      context?.emit(EVENTS.changed, { gameId, scope })
    }, DEBOUNCE_MS)
  )
}

/** A saved request can be the first write in a folder chokidar missed entirely. */
export function refreshMakerWatch(gameId: string): void {
  if (!watches.has(gameId)) return
  schedule(gameId, 'maker', () => watches.get(gameId)?.watchMissedMakerFolders())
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

const fileStamp = (file: string): string | null => {
  try {
    const stats = statSync(file)
    return stats.isFile() ? `${stats.ino}:${stats.size}:${stats.mtimeMs}:${stats.ctimeMs}` : null
  } catch {
    return null
  }
}

/**
 * One watcher per game on its folder, descending only into the targets and their parent folders.
 * A target outside the folder (characterDir `../shared-art/characters`) is watched as its own path.
 */
function arm(game: GameEntry, firstArmed = Date.now(), retiring: FSWatcher | null = null): void {
  const root = resolve(game.path)
  const { list, characterDir } = targets(root)
  const key = JSON.stringify(list)
  const current = watches.get(game.id)
  if (current?.key === key) return
  closeWatch(current)

  const make = makeDir(root)
  const animations = resolve(make, '.animations')
  const bridge = resolve(make, '.aseprite-bridge')
  // Keep the file count low so Aseprite can start (spawn EBADF, 2026-11-24).
  // Saves of the current editor files change their review notices.
  const isMakerEditor = (path: string): boolean => {
    const step = dirname(path)
    if (dirname(dirname(step)) !== make) return false
    const file = basename(path)
    if (basename(step) === '04-touch') return file === 'base.aseprite'
    if (basename(step) === '06-poses') return file === `${basename(dirname(step))}-poses.aseprite`
    if (basename(step) === '07-directions') return /^(e|s|n|ne)\.aseprite$/.test(file)
    return false
  }
  const isAnimationEditor = (path: string): boolean =>
    basename(path) === 'draft.aseprite' && dirname(dirname(dirname(path))) === animations
  const isMakerNotice = (path: string): boolean =>
    path.endsWith('.json') || isMakerEditor(path) || isAnimationEditor(path)
  const ignoredFile = (path: string): boolean =>
    path.endsWith('.import') || (isInside(path, make) && !isMakerNotice(path))
  const ignored = (path: string, stats?: Stats): boolean =>
    path === bridge || isInside(path, bridge) || (isInside(path, make) && /(?:^|[\\/])\.(?:markup|room-doodle)(?:[\\/]|$)/.test(path)) ||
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
    const makerStep = grandparent === make && ['01-design', '04-touch', '06-poses', '07-directions'].includes(basename(dir))
    const makerAsset = dirname(dir) === make && !basename(dir).startsWith('.')
    if (!makerAsset && !makerStep && grandparent !== animations) return
    const watchedEntries = entries.flatMap(entry => {
      const path = join(dir, entry.name)
      if (ignored(path)) return []
      if (entry.isDirectory()) return [entry.name]
      if (ignoredFile(path)) return []
      return [JSON.stringify([entry.name, fileStamp(path)])]
    })
    snapshot.set(dir, JSON.stringify(watchedEntries.sort()))
  }
  const before = folders(scanRoots, ignored, (file) => {
    if (ignored(file) || ignoredFile(file) || scopeOf(file, list) === null) return
    const stamp = fileStamp(file)
    if (stamp !== null) initialFiles.set(file, stamp)
  }, rememberPrivateDrawingParentEntries(privateDrawingParentEntriesBefore))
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
      if (isMakerNotice(path)) refreshMakerWatch(game.id)
      return
    }
    // Saving effects (asset-effects.json and its temp file) is its own change: the asset screens do not read the pictures again.
    const scope = found === 'assets' && basename(path).startsWith(ASSET_EFFECTS_FILE) ? 'assetEffects' : found
    // settings.json may move characterDir: re-arm once the debounce fires.
    schedule(game.id, scope, () => {
      if (scope === 'settings' && watches.has(game.id)) arm(game)
    })
  }
  const announceFile = (path: string, stamp: string | null, reported: Map<string, string | null>): void => {
    if (reported.get(path) === stamp) return
    reported.set(path, stamp)
    announce(path)
  }
  watcher.on('all', (event, path) => {
    const entry = watches.get(game.id)
    if (!entry || (entry.watcher !== watcher && entry.retiring !== watcher)) return
    const absolute = resolve(path)
    if (checking) {
      const dir = dirname(absolute)
      const mtime = mtimeOf(dir)
      if (mtime !== null) seen.set(dir, mtime)
    }
    if (entry.seenFiles && (event === 'add' || event === 'change' || event === 'unlink')) {
      announceFile(absolute, fileStamp(absolute), entry.seenFiles)
      return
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
    if (watches.get(game.id)?.watcher !== watcher || Date.now() - firstArmed >= RESCAN_WINDOW_MS) return
    const privateDrawingParentEntriesNow = new Map<string, string>()
    const changed = [...folders(scanRoots, ignored, undefined, rememberPrivateDrawingParentEntries(privateDrawingParentEntriesNow))]
      .filter(([dir, mtime]) => before.get(dir) !== mtime && seen.get(dir) !== mtime &&
        (!privateDrawingParentEntriesBefore.has(dir) || privateDrawingParentEntriesBefore.get(dir) !== privateDrawingParentEntriesNow.get(dir)))
      .map(([dir]) => dir)
    if (changed.length === 0) return
    // Every part that changed is told (gym and art/make together, not only the first found).
    for (const scope of new Set(changed.map((dir) => scopeOf(dir, list)))) if (scope !== null) schedule(game.id, scope, () => undefined)
    // This watcher keeps reporting until the new one is ready: closing it first lost writes made during that scan.
    watches.delete(game.id)
    arm(game, firstArmed, watcher)
  }
  watcher.on('ready', () => {
    void retiring?.close()
    const entry = watches.get(game.id)
    if (entry?.watcher !== watcher) return
    entry.retiring = null
    for (const [file, before] of initialFiles) {
      const current = fileStamp(file)
      if (current !== before) announceFile(file, current, seenFiles)
    }
    initialFiles.clear()
    entry.seenFiles = null
    seenFiles.clear()
    rescanIfChanged(false)
    setTimeout(() => rescanIfChanged(true), RESCAN_SETTLE_MS)
  })
  watches.set(game.id, { key, watcher, watchMissedMakerFolders, retiring, seenFiles })
}

/** Arms watchers for the current games, closes the ones of removed games, re-arms moved folders. */
export function syncWatchers(games: GameEntry[]): void {
  const ids = new Set(games.map((g) => g.id))
  for (const [id, current] of watches) {
    if (ids.has(id)) continue
    closeWatch(current)
    watches.delete(id)
    // A change noticed just before the game was removed is not announced after it.
    for (const [key, timer] of timers) {
      if (!key.startsWith(`${id}:`)) continue
      clearTimeout(timer)
      timers.delete(key)
    }
  }
  for (const game of games) arm(game)
}
