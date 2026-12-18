import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readCharacterMotions, saveCharacterMotions } from '../../src/main/characterMotions'
import { CHARACTER_MOTION_DEFAULTS } from '../../src/shared/characterMotions'

let game: string
let file: string

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-character-motion-names-'))
  file = join(game, 'workbench-character-motions.json')
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('uses defaults without writing a file, and keeps extra keys when updating game overrides', () => {
  expect(readCharacterMotions(game)).toEqual(CHARACTER_MOTION_DEFAULTS)
  expect(saveCharacterMotions(game, CHARACTER_MOTION_DEFAULTS)).toEqual(CHARACTER_MOTION_DEFAULTS)
  expect(existsSync(file)).toBe(false)

  writeFileSync(file, JSON.stringify({ version: 1, note: 'game data', names: { extra: 'value', move: '달리기' } }))
  expect(readCharacterMotions(game)).toEqual({ ...CHARACTER_MOTION_DEFAULTS, move: '달리기' })
  const saved = saveCharacterMotions(game, { move: '  ', attack: ' 화살 ', hit: '맞음', defeat: '누움' })
  expect(saved).toEqual({ move: '걷기', attack: '화살', hit: '맞음', defeat: '누움' })
  expect(readCharacterMotions(game)).toEqual(saved)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
    version: 1, note: 'game data', names: { extra: 'value', attack: '화살', defeat: '누움' }
  })
})

it('leaves the file intact on an invalid name or an unsupported version', () => {
  const original = '{"version":2,"names":{"attack":"fire"}}'
  writeFileSync(file, original)
  expect(() => saveCharacterMotions(game, { ...CHARACTER_MOTION_DEFAULTS, attack: '../fire' })).toThrow('경로 문자')
  expect(() => saveCharacterMotions(game, CHARACTER_MOTION_DEFAULTS)).toThrow('동작 이름 설정')
  expect(readFileSync(file, 'utf8')).toBe(original)
})
