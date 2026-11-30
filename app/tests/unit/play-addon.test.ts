import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { connectPlay, readPlayConnection } from '../../src/main/gym/playConnection'
import type { GymGame } from '../../src/main/gym/service'

const repo = resolve(__dirname, '../../..')
const source = join(repo, 'godot/addons/workbench_play')
let dir = ''
let game: GymGame
let addon = ''

/** The first committed map.gd: before room lights (no LIGHT_API) and before room_preview.gd existed. */
function firstVersion(file: string): string {
  const commits = execFileSync('git', ['-C', source, 'log', '--format=%H', '--', file], { encoding: 'utf8' }).trim().split('\n')
  return execFileSync('git', ['-C', source, 'show', `${commits.at(-1)}:./${file}`], { encoding: 'utf8' })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wb-play-addon-'))
  game = { id: 'g1', path: join(dir, 'game'), name: 'Copy', godot: null }
  addon = join(game.path, 'addons/workbench_play')
  mkdirSync(game.path)
  writeFileSync(join(game.path, 'project.godot'), '[application]\nconfig/name="Copy"\n')
  cpSync(source, addon, { recursive: true })
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('sees nothing to update when the game has the app add-on', () => {
  expect(readPlayConnection(game, source).runtimeUpdate).toBeUndefined()
})

it('finds an add-on from an earlier app version and replaces it, keeping the old files in the game', async () => {
  const old = firstVersion('map.gd')
  writeFileSync(join(addon, 'map.gd'), old)
  rmSync(join(addon, 'room_preview.gd'))
  writeFileSync(join(addon, 'map.gd.uid'), 'uid://keep\n')
  expect(readPlayConnection(game, source).runtimeUpdate).toEqual({ old: ['map.gd', 'room_preview.gd'], edited: [] })

  const result = await connectPlay(game, repo, 'update-runtime')
  if (!result.ok) throw new Error(result.message)
  expect(result.connection.runtimeUpdate).toBeUndefined()
  expect(readFileSync(join(addon, 'map.gd'), 'utf8')).toBe(readFileSync(join(source, 'map.gd'), 'utf8'))
  expect(existsSync(join(addon, 'room_preview.gd'))).toBe(true)
  expect(readFileSync(join(addon, 'map.gd.uid'), 'utf8')).toBe('uid://keep\n')
  // The replaced file stays in a hidden folder Godot does not load, so no script is defined twice.
  expect(result.backup).toMatch(/^\.workbench\/addon-backups\/workbench_play-[\w-]+$/)
  const backup = join(game.path, result.backup!)
  expect(readdirSync(backup)).toEqual(['map.gd'])
  expect(readFileSync(join(backup, 'map.gd'), 'utf8')).toBe(old)
})

it('names add-on files the game edited and still offers the update when one is older', async () => {
  const combat = join(addon, 'combat.gd')
  writeFileSync(combat, readFileSync(combat, 'utf8') + '\n# my change\n')
  expect(readPlayConnection(game, source).runtimeUpdate).toBeUndefined()

  // An edited map.gd without the app's LIGHT_API is older too.
  const loader = join(addon, 'map.gd')
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const LIGHT_API := \d+$/m, '').concat('\n# mine\n'))
  expect(readPlayConnection(game, source).runtimeUpdate).toEqual({ old: ['map.gd'], edited: ['combat.gd', 'map.gd'] })

  const result = await connectPlay(game, repo, 'update-runtime')
  if (!result.ok) throw new Error(result.message)
  expect(readdirSync(join(game.path, result.backup!)).sort()).toEqual(['combat.gd', 'map.gd'])
  expect(readFileSync(join(game.path, result.backup!, 'combat.gd'), 'utf8')).toContain('# my change')
  expect(readFileSync(combat, 'utf8')).toBe(readFileSync(join(source, 'combat.gd'), 'utf8'))
})

it('refuses to update a game without the add-on folder', async () => {
  rmSync(addon, { recursive: true })
  expect(readPlayConnection(game, source).runtimeUpdate).toBeUndefined()
  expect(await connectPlay(game, repo, 'update-runtime')).toEqual({ ok: false, message: '게임에 실행 애드온이 없습니다. 먼저 넣으세요.' })
})
