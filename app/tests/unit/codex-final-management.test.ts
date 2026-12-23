import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset } from '../../src/main/maker/usecases'

let game = ''
const NOW = '2026-11-15T00:00:00.000Z'
const store = () => createMakeStore(game)
const folder = (char = 'hero') => join(game, 'art/make', char)
const item = () => createAsset(store(), 'hero', { kind: 'map', map: { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '숲길' } }, NOW)
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'codex-final-management-'))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('final asset creation and management boundaries', () => {
  it('refuses a duplicate draft ID without changing its spec', () => {
    expect(item().ok).toBe(true)
    const before = readFileSync(join(folder(), 'spec.json'))
    expect(item().ok).toBe(false)
    expect(readFileSync(join(folder(), 'spec.json'))).toEqual(before)
  })
  it('refuses an unsafe creation ID without writing anything', () => {
    expect(createAsset(store(), '../escape', { kind: 'map', map: { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '숲길' } }, NOW).ok).toBe(false)
    expect(readdirSync(game)).toEqual([])
  })
  it('permits a new make of an already registered ID without touching registered files', () => {
    const registered = join(game, 'assets/characters/hero')
    mkdirSync(registered, { recursive: true }); writeFileSync(join(registered, 'hero.png'), 'registered original')
    expect(item().ok).toBe(true)
    expect(readFileSync(join(registered, 'hero.png'), 'utf8')).toBe('registered original')
  })
})
