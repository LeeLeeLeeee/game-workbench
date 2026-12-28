import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { pickupEffects, readCharacterGame, saveCharacterSettings, savePickupEffect } from '../../src/main/characterSettings'

let game: string
let file: string

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-character-settings-'))
  file = join(game, 'workbench-characters.json')
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('makes no file for a game where nothing is set', () => {
  expect(readCharacterGame(game, 'hunter')).toMatchObject({ settings: {}, problem: null, codeStart: null })
  expect(saveCharacterSettings(game, 'hunter', {})).toEqual({ ok: true })
  expect(existsSync(file)).toBe(false)
})

it('writes only the changed values of one character and takes them back out', () => {
  writeFileSync(file, JSON.stringify({ version: 1, note: 'mine', characters: { giant: { hp: 20, later: 1 } } }))
  expect(saveCharacterSettings(game, 'hunter', { hp: 7, keys: { Shift: 'roll' } })).toEqual({ ok: true })
  expect(readCharacterGame(game, 'hunter').settings).toEqual({ hp: 7, keys: { Shift: 'roll' } })
  expect(saveCharacterSettings(game, 'giant', {})).toEqual({ ok: true })
  expect(saveCharacterSettings(game, 'hunter', {})).toEqual({ ok: true })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, note: 'mine', characters: { giant: { later: 1 } } })
})

it('keeps the hands of a boss, and leaves the list out when one is wrong', () => {
  const parts = [{ character: 'fist', at: [-40, -8] as [number, number] }, { character: 'fist', at: [40, -8] as [number, number], facing: 'left' as const }]
  expect(saveCharacterSettings(game, 'giant', { hp: 20, parts })).toEqual({ ok: true })
  expect(readCharacterGame(game, 'giant').settings).toEqual({ hp: 20, parts })
  expect(saveCharacterSettings(game, 'giant', { parts: [...parts, { character: 'fist', at: [0.5, 0] }] })).toMatchObject({ ok: false })
  expect(readCharacterGame(game, 'giant').settings).toEqual({ hp: 20, parts })
})

it('says why and keeps the file when it cannot be read', () => {
  for (const text of ['{"version":2,"characters":{}}', '{broken']) {
    writeFileSync(file, text)
    expect(readCharacterGame(game, 'hunter')).toMatchObject({ settings: {}, problem: expect.any(String) })
    expect(saveCharacterSettings(game, 'hunter', { hp: 7 })).toMatchObject({ ok: false })
    expect(readFileSync(file, 'utf8')).toBe(text)
  }
})

it('refuses a value the game would not read', () => {
  expect(saveCharacterSettings(game, 'hunter', { hp: 0 })).toMatchObject({ ok: false })
  expect(saveCharacterSettings(game, 'hunter', { drops: [{ item: 'coin', chance: 0 }] })).toMatchObject({ ok: false })
  expect(existsSync(file)).toBe(false)
})

it('names the start scene only when the game starts in one this app did not make', () => {
  const start = (scene: string) => writeFileSync(join(game, 'project.godot'), `[application]\nrun/main_scene="${scene}"\n`)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="new"\n')
  expect(readCharacterGame(game, 'hunter').codeStart).toBeNull()
  start('res://generated/rooms/lake/published.tscn')
  expect(readCharacterGame(game, 'hunter').codeStart).toBeNull()
  start('res://scenes/main.tscn')
  expect(readCharacterGame(game, 'hunter').codeStart).toBe('res://scenes/main.tscn')
})

it('gives the game-wide motion names written earlier', () => {
  mkdirSync(game, { recursive: true })
  writeFileSync(join(game, 'workbench-character-motions.json'), JSON.stringify({ version: 1, names: { hit: '비틀림' } }))
  expect(readCharacterGame(game, 'hunter').motionNames).toMatchObject({ move: '걷기', hit: '비틀림' })
})

it('keeps a value this version does not know through a save', () => {
  writeFileSync(file, JSON.stringify({ version: 1, characters: { hunter: { hp: 5, newer: 'pick' } } }))
  expect(readCharacterGame(game, 'hunter')).toMatchObject({ settings: { hp: 5 }, problem: null })
  expect(saveCharacterSettings(game, 'hunter', { hp: 7 })).toEqual({ ok: true })
  expect(JSON.parse(readFileSync(file, 'utf8')).characters.hunter).toEqual({ hp: 7, newer: 'pick' })
})

it('keeps what an enemy leaves, and a chance nobody wrote stays unwritten', () => {
  const drops = [{ item: 'coin' }, { item: 'pistol', chance: 5 }]
  writeFileSync(file, JSON.stringify({ version: 1, characters: { slime: { drops } } }))
  expect(readCharacterGame(game, 'slime').settings).toEqual({ drops })
  expect(saveCharacterSettings(game, 'slime', { drops, hp: 7 })).toEqual({ ok: true })
  expect(JSON.parse(readFileSync(file, 'utf8')).characters.slime).toEqual({ drops, hp: 7 })
})

it('skips a pickup effect it cannot read, as the game does, and keeps it in the file', () => {
  const file = join(game, 'workbench-characters.json')
  const wrong = { gem: 5, coin: '../bad' }
  writeFileSync(file, JSON.stringify({ version: 1, characters: { hunter: { hp: 7 } }, pickupEffects: { ...wrong, acorn: 'burst', key: null } }))
  expect(pickupEffects(game)).toEqual({ acorn: 'burst', key: null })
  expect(savePickupEffect(game, 'acorn', undefined)).toEqual({ key: null })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, characters: { hunter: { hp: 7 } }, pickupEffects: { ...wrong, key: null } })
  expect(savePickupEffect(game, 'gem', 'star')).toEqual({ gem: 'star', key: null })
  expect(saveCharacterSettings(game, 'hunter', { hp: 7, landEffect: 'burst' })).toEqual({ ok: true })
  expect(pickupEffects(game)).toEqual({ gem: 'star', key: null })
})
