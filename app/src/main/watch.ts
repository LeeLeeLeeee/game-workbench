import { watch, type FSWatcher } from 'chokidar'
import { resolve, sep } from 'node:path'
import { EVENTS } from '../shared/ipc'
import type { ChangeScope, GameEntry } from '../shared/types'
import type { MainContext } from './context'
import { makeDir } from './maker/store'
import { syncAsepriteHosts } from './maker/asepriteBridge'
import { readSettings, settingsPath } from './workbench'

// chokidar on each game's <characterDir>, gym/, art/make/ and .workbench/settings.json (spec §3 File watching):
// debounce 200 ms, then ctx.emit(EVENTS.changed, { gameId, scope }). In art/make only .json changes signal: the agent
// writes status.json after a step's pictures (character-maker-architecture §4-3).

const DEBOUNCE_MS = 200

interface Target {
  path: string
  scope: Exclude<ChangeScope, 'games'>
}

interface GameWatch {
  /** Serialized targets; a change re-arms the watcher. */
  key: string
  watcher: FSWatcher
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

function targets(game: GameEntry): Target[] {
  const root = resolve(game.path)
  const list: Target[] = [
    { path: resolve(root, 'gym'), scope: 'gym' },
    { path: settingsPath(root), scope: 'settings' },
    { path: makeDir(root), scope: 'maker' },
    // Before the character folder: with characterDir `assets`, these stay effect/skill changes.
    { path: resolve(root, 'assets', 'effects'), scope: 'effects' },
    { path: resolve(root, 'assets', 'skills'), scope: 'effects' }
  ]
  let characterDir: string | null = null
  try {
    characterDir = readSettings(root).characterDir
  } catch {
    // An unreadable settings.json still gets watched, so fixing it re-arms the character folder.
  }
  if (characterDir !== null) list.push({ path: resolve(root, characterDir), scope: 'assets' })
  return list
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

/**
 * One watcher per game on its folder, descending only into the targets and their parent folders.
 * A target outside the folder (characterDir `../shared-art/characters`) is watched as its own path.
 */
function arm(game: GameEntry): void {
  const root = resolve(game.path)
  const list = targets(game)
  const key = JSON.stringify(list)
  const current = watches.get(game.id)
  if (current?.key === key) return
  void current?.watcher.close()

  const bridge = resolve(makeDir(root), '.aseprite-bridge')
  const ignored = (path: string): boolean =>
    path === bridge || isInside(path, bridge) ||
    (path !== root && !list.some((t) => path === t.path || isInside(t.path, path) || isInside(path, t.path)))
  const outside = list.filter((t) => !isInside(t.path, root)).map((t) => t.path)
  const watcher = watch([root, ...outside], { ignoreInitial: true, ignored })
  watcher.on('all', (_event, path) => {
    const scope = scopeOf(resolve(path), list)
    if (scope === null) return
    if (scope === 'maker' && !path.endsWith('.json')) return
    // settings.json may move characterDir: re-arm once the debounce fires.
    schedule(game.id, scope, () => {
      if (scope === 'settings' && watches.has(game.id)) arm(game)
    })
  })
  // chokidar reports errors as events; an unhandled 'error' event would crash the main process.
  watcher.on('error', () => undefined)
  watches.set(game.id, { key, watcher })
}

/** Arms watchers for the current games, closes the ones of removed games, re-arms moved folders. */
export function syncWatchers(games: GameEntry[]): void {
  syncAsepriteHosts(games)
  const ids = new Set(games.map((g) => g.id))
  for (const [id, current] of watches) {
    if (ids.has(id)) continue
    void current.watcher.close()
    watches.delete(id)
  }
  for (const game of games) arm(game)
}
