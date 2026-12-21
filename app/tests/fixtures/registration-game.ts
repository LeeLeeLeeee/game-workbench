import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { registrationPath } from '../../src/main/assets/registrationOutput'
import { copyPreparedFixture } from './fixture-tree'

export const registrationGameMaterials = [
  ['ink-archive', 'archive_floor'],
  ['ember-miner', 'mine_rock']
] as const

const commits = {
  'ink-archive': '45b0e2be648a215130dff985ac481e7f730435d6',
  'ember-miner': '3db87fe1738372e4d1e58e16cda5a73878c7d557'
}
export type RegistrationGame = keyof typeof commits

const availability = new Map<string, string | null>()
/** The checkout that holds the game's pinned commit, if any. */
export function registrationGameRepository(name: RegistrationGame) {
  const configured = process.env.WB_REGISTRATION_GAMES
  const paths = [
    ...(configured ? [join(configured, name)] : []),
    join(homedir(), 'agent-lab/_lead/w69/kit/games', name),
    join(homedir(), 'agent-lab/games', name)
  ]
  const key = JSON.stringify(paths)
  if (availability.has(key)) return availability.get(key) ?? undefined
  for (const path of paths) {
    const result = spawnSync('git', ['-C', path, 'cat-file', '-e', commits[name] + '^{commit}'], { timeout: 60_000, killSignal: 'SIGKILL' })
    if (result.error && 'code' in result.error && result.error.code === 'ETIMEDOUT') throw result.error
    if (result.status !== 0) continue
    availability.set(key, path)
    return path
  }
  availability.set(key, null)
  return undefined
}

export function missingRegistrationGame(...games: RegistrationGame[]) {
  for (const name of games) {
    if (registrationGameRepository(name)) continue
    const configured = process.env.WB_REGISTRATION_GAMES
      ? join(process.env.WB_REGISTRATION_GAMES, name) : `$WB_REGISTRATION_GAMES/${name} (not set)`
    return `Requires Git commit ${commits[name]} in one of: ${configured}, ${join(homedir(), 'agent-lab/_lead/w69/kit/games', name)}, ${join(homedir(), 'agent-lab/games', name)}`
  }
  return undefined
}

function unpackRegistrationSnapshot(name: RegistrationGame, copy: string, paths: string[]) {
  const git = ['-C', registrationGameRepository(name)!]
  const full = paths.includes('.')
  const archive = execFileSync('git', [...git, 'archive', commits[name], '--', ...(full ? [] : paths)],
    { timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 })
  mkdirSync(copy, { recursive: true })
  execFileSync('tar', ['-xf', '-', '-C', copy], { timeout: 60_000, killSignal: 'SIGKILL', input: archive })

  // Ink Archive committed the installed tileset, but omitted these matching maker exports.
  const maker = 'art/make/archive_tiles'
  if (name !== 'ink-archive' || !(full || paths.includes('art/make') || paths.includes(maker))) return
  for (const file of [
    'lower.png', 'tiles.aseprite', 'tiles.png', 'tileset.json',
    '05-tileset/checks.json', '05-tileset/harmonize.json', '05-tileset/lower.png', '05-tileset/tiles.png'
  ]) {
    const bytes = execFileSync('git', [...git, 'show', `${commits[name]}:assets/characters/archive_tiles/${file}`], { timeout: 60_000, killSignal: 'SIGKILL' })
    writeFileSync(join(copy, maker, file), bytes)
  }
  cpSync(join(__dirname, 'registration-game/archive-tiles-registered.json'), join(copy, maker, 'registered.json'))
}

export function copyRegistrationSnapshot(
  name: RegistrationGame, copy: string, paths = ['art/make', 'assets/characters']
) {
  const reason = missingRegistrationGame(name)
  if (reason) throw new Error(reason)
  const selected = paths.includes('.') ? ['.'] : [...paths].sort()
  copyPreparedFixture(['registration', name, commits[name], selected], copy,
    path => unpackRegistrationSnapshot(name, path, paths))
}

export function copyV1RegistrationGame(
  name: RegistrationGame, copy: string, asset: string, paths?: string[]
) {
  copyRegistrationSnapshot(name, copy, paths)
  assertV1Record(copy, asset)
}

export function copyAsV1RegistrationGame(source: string, copy: string, asset: string) {
  cpSync(source, copy, { recursive: true })

  // Migration preserves registered.json and existing game files (ownership §3.2, item 5).
  for (const [root, name] of [
    ['art/make', 'registered-v2.json'],
    ['assets/characters', '.workbench-registration']
  ]) {
    const folder = registrationPath(copy, root).path
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const { path } = registrationPath(copy, `${root}/${entry.name}/${name}`)
      rmSync(path, { force: true })
      assert(!lstatSync(path, { throwIfNoEntry: false }), `Unexpected v2 metadata in fixture: ${path}`)
    }
  }
  for (const relative of ['.workbench/registration', '.workbench/registration-locks']) {
    const { path } = registrationPath(copy, relative)
    rmSync(path, { recursive: true, force: true })
    assert(!lstatSync(path, { throwIfNoEntry: false }), `Unexpected v2 metadata in fixture: ${path}`)
  }
  assertV1Record(copy, asset)
}

function assertV1Record(copy: string, asset: string) {
  const v1 = registrationPath(copy, `art/make/${asset}/registered.json`)
  assert(v1.stat?.isFile(), `Missing v1 registration in fixture: ${v1.path}`)
}
