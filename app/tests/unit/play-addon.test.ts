import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readPlayAddon, updatePlayAddon } from '../../src/main/gym/playAddon'

const repo = resolve(__dirname, '../../..')
const source = join(repo, 'godot/addons/workbench_play')
let dir = ''
let game = ''
let addon = ''

/** The first committed version of an add-on file: map.gd then had no LIGHT_API. */
function firstVersion(file: string): string {
  const commits = execFileSync('git', ['-C', source, 'log', '--format=%H', '--', file], { encoding: 'utf8' }).trim().split('\n')
  return execFileSync('git', ['-C', source, 'show', `${commits.at(-1)}:./${file}`], { encoding: 'utf8' })
}
const appFiles = () => readdirSync(source).filter((name) => !name.startsWith('.')).sort()

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wb-play-addon-'))
  game = join(dir, 'game')
  addon = join(game, 'addons/workbench_play')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Copy"\n')
  cpSync(source, addon, { recursive: true })
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('sees nothing to update when the game has the app add-on', () => {
  expect(readPlayAddon(game, source)).toEqual({ installed: true, old: [], edited: [] })
  expect(updatePlayAddon(game, source)).toBeUndefined()
})

it('finds an add-on from an earlier app version and replaces it, keeping the old files in the game', () => {
  const old = firstVersion('map.gd')
  expect(old).not.toMatch(/^const LIGHT_API/m)
  writeFileSync(join(addon, 'map.gd'), old)
  rmSync(join(addon, 'room_preview.gd'))
  writeFileSync(join(addon, 'map.gd.uid'), 'uid://keep\n')
  expect(readPlayAddon(game, source)).toEqual({ installed: true, old: ['map.gd', 'room_preview.gd'], edited: [] })

  const backup = updatePlayAddon(game, source)
  expect(readPlayAddon(game, source).old).toEqual([])
  expect(readFileSync(join(addon, 'map.gd'), 'utf8')).toBe(readFileSync(join(source, 'map.gd'), 'utf8'))
  expect(existsSync(join(addon, 'room_preview.gd'))).toBe(true)
  // Files only the game has (Godot's .uid) stay.
  expect(readFileSync(join(addon, 'map.gd.uid'), 'utf8')).toBe('uid://keep\n')
  // The replaced file stays in a hidden folder Godot does not load, so no script is defined twice.
  expect(backup).toMatch(/^\.workbench\/addon-backups\/workbench_play-[\w-]+$/)
  expect(readdirSync(join(game, backup!))).toEqual(['map.gd'])
  expect(readFileSync(join(game, backup!, 'map.gd'), 'utf8')).toBe(old)
})

it('names add-on files the game edited and still offers the update when one is older', () => {
  const combat = join(addon, 'combat.gd')
  writeFileSync(combat, readFileSync(combat, 'utf8') + '\n# my change\n')
  expect(readPlayAddon(game, source)).toEqual({ installed: true, old: [], edited: ['combat.gd'] })

  // An edited map.gd without the app's LIGHT_API is older too.
  const loader = join(addon, 'map.gd')
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const LIGHT_API := \d+$/m, '').concat('\n# mine\n'))
  expect(readPlayAddon(game, source)).toEqual({ installed: true, old: ['map.gd'], edited: ['combat.gd', 'map.gd'] })

  const backup = updatePlayAddon(game, source)
  expect(readdirSync(join(game, backup!)).sort()).toEqual(['combat.gd', 'map.gd'])
  expect(readFileSync(join(game, backup!, 'combat.gd'), 'utf8')).toContain('# my change')
  expect(readFileSync(combat, 'utf8')).toBe(readFileSync(join(source, 'combat.gd'), 'utf8'))
  expect(readPlayAddon(game, source)).toEqual({ installed: true, old: [], edited: [] })
})

it('puts the whole add-on into a game that has none', () => {
  rmSync(addon, { recursive: true })
  expect(readPlayAddon(game, source)).toEqual({ installed: false, old: appFiles(), edited: [] })
  expect(updatePlayAddon(game, source)).toBeUndefined()
  expect(readPlayAddon(game, source)).toEqual({ installed: true, old: [], edited: [] })
})

it('does not write through a linked add-on file', () => {
  const outside = join(dir, 'outside.gd')
  writeFileSync(outside, 'extends Node\n')
  rmSync(join(addon, 'map.gd'))
  symlinkSync(outside, join(addon, 'map.gd'))
  expect(() => updatePlayAddon(game, source)).toThrow('일반 파일이 아닌 애드온 파일')
  expect(readFileSync(outside, 'utf8')).toBe('extends Node\n')
})
