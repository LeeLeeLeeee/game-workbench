import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { characterMotionsForPlay } from '../../src/main/characterMotions'
import { CHARACTER_MOTION_DEFAULTS } from '../../src/shared/characterMotions'

let game: string
let file: string

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-character-motion-names-'))
  file = join(game, 'workbench-character-motions.json')
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('reads the names an older app wrote, and defaults for the rest', () => {
  expect(characterMotionsForPlay(game)).toEqual(CHARACTER_MOTION_DEFAULTS)
  writeFileSync(file, JSON.stringify({ version: 1, names: { extra: 'value', move: ' 달리기 ', hit: '../맞음' } }))
  expect(characterMotionsForPlay(game)).toEqual({ ...CHARACTER_MOTION_DEFAULTS, move: '달리기' })
})

it('uses the defaults for an unsupported version', () => {
  writeFileSync(file, '{"version":2,"names":{"attack":"fire"}}')
  expect(characterMotionsForPlay(game)).toEqual(CHARACTER_MOTION_DEFAULTS)
})
