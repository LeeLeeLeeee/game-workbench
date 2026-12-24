import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { CHARACTER_SETTINGS_FILE } from '../shared/characterSettings'
import { LIVE_FILE, type LiveGame } from '../shared/liveGame'
import type { LiveGameOf, LiveGameView } from '../shared/liveGameView'
import { STATUSES_FILE } from '../shared/status/status'
import { WEAPONS_FILE } from '../shared/weapons'
import { registeredDirectory } from './assets/registeredDirectory'
import { sha256 } from './infra/jsonStore'
import { isRecord } from './workbench'

// What the game window the app opened plays with, against the files as they are now (W203).

const at = (value: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((inner, key) => isRecord(inner) ? inner[key] : undefined, value)

function readLive(game: string, pid: number): LiveGame | null {
  try {
    const live: unknown = JSON.parse(readFileSync(join(game, LIVE_FILE), 'utf8'))
    // Another pid: left from a game that is closed.
    if (!isRecord(live) || live.version !== 1 || live.pid !== pid || typeof live.at !== 'string' || !isRecord(live.files) || !Array.isArray(live.reopen)) return null
    return live as unknown as LiveGame // written by live_game.gd of the same version
  } catch { return null }
}

function parsed(game: string, path: string): unknown {
  try { return JSON.parse(readFileSync(join(game, path), 'utf8')) } catch { return undefined }
}

/** Null when no open game has said what it plays with. */
export function liveGameView(game: string, pid: number | undefined, of: LiveGameOf): LiveGameView | null {
  const live = pid === undefined ? null : readLive(game, pid)
  if (!live) return null
  /** A shared file counts only by the part this screen shows. */
  const same = (path: string, ...part: string[]): boolean => {
    const used = live.files[path], file = join(game, path)
    if (!existsSync(file)) return !used
    if (!used) return part.length > 0 && at(parsed(game, path), ...part) === undefined
    return sha256(readFileSync(file)) === used.sha256 || part.length > 0 && isDeepStrictEqual(at(parsed(game, path), ...part), at(used.data, ...part))
  }
  /** Read once a room needs it: one the game has not used yet is not behind. */
  const sameAsset = (path: string): boolean => !live.files[path] || same(path)
  const assetOf = (character: string): string => relative(game, join(registeredDirectory(game, character), 'asset.json')).split(sep).join('/')
  const skillPath = (id: string): string => `assets/skills/${id}/skill.json`
  const sameSkill = (id: string): boolean => {
    const status = [parsed(game, skillPath(id)), live.files[skillPath(id)]?.data].map((skill) => at(skill, 'combat', 'status')).find((one) => typeof one === 'string')
    return same(skillPath(id)) && (typeof status !== 'string' || same(STATUSES_FILE, 'statuses', status))
  }

  let current: boolean, asset: string | null = null, damage: LiveGameView['damage']
  if ('skill' in of) {
    current = sameSkill(of.skill)
    const now = parsed(game, skillPath(of.skill)), was = at(live.files[skillPath(of.skill)]?.data, 'damage'), next = at(now, 'damage')
    const character = at(now, 'character')
    if (typeof character === 'string') asset = assetOf(character)
    // A broken file has no new damage to tell.
    if (typeof was === 'number') damage = { game: was, now: typeof next === 'number' ? next : was }
  } else {
    const { character } = of, folder = join(game, 'assets/skills')
    const own = existsSync(folder) ? readdirSync(folder).filter((id) => at(parsed(game, skillPath(id)), 'character') === character) : []
    const weapon = at(parsed(game, CHARACTER_SETTINGS_FILE), 'characters', character, 'weapon')
    asset = assetOf(character)
    current = same(CHARACTER_SETTINGS_FILE, 'characters', character) && own.every(sameSkill) && (typeof weapon !== 'string' || same(WEAPONS_FILE, 'weapons', weapon))
  }
  const failed = live.failed?.files.map(({ path, why }) => {
    const name = at(live.files[path]?.data, 'name')
    return { name: typeof name === 'string' ? `「${name}」` : path, why }
  }) ?? []
  const state = failed.length ? 'failed' : asset !== null && live.reopen.includes(asset) ? 'reopen' : current && (asset === null || sameAsset(asset)) ? 'same' : 'old'
  return { at: live.at, state, failed, ...(damage && { damage }) }
}
