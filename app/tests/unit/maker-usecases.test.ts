// Use cases that stay after the old maker was removed (M35c): reading drafts and the game's view. Rooms have their own
// tests (maker-maps, room-*); characters, items, props, materials, tilesets and walls are made in aixel.
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getGameMake, getMake, saveGameMake, type MakeStore } from '../../src/main/maker/usecases'
import type { GameMakeFile } from '../../src/shared/maker/kinds'
import type { SpecStart } from '../../src/shared/maker/spec'

const AT = '2026-11-03T08:00:00.000Z'

let game: string
let store: MakeStore
const makeDir = (): string => join(game, 'art', 'make')

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-maker-usecases-'))
  store = createMakeStore(game)
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('getMake', () => {
  it('returns null for a missing draft', () => {
    expect(getMake(store, 'nobody', AT)).toBeNull()
  })
})

describe('createAsset', () => {
  it('starts rooms only; other kinds are made in aixel and nothing is written', () => {
    const starts: SpecStart[] = [{ kind: 'prop', prop: { footprint: [1, 1], tileSize: 16, heightAllowance: 2, shadow: false } }, { kind: 'material', material: { tileSize: 16, repeat: 'both', variants: 1 } }]
    for (const start of starts) {
      expect(createAsset(store, 'old_kind', start, AT)).toEqual({ ok: false, problems: [{ field: 'kind', message: '이 앱에서는 방을 만듭니다.' }] })
    }
    expect(existsSync(join(makeDir(), 'old_kind'))).toBe(false)
  })
})

describe('game view (이 게임의 시점)', () => {
  it('reads game settings with only the readGame port', () => {
    const saved: GameMakeFile = { version: 1, view: 'quarter', tileSize: 32 }
    expect(getGameMake({ readGame: () => saved })).toEqual(saved)
  })

  it('is the side view until set, then what was saved', () => {
    expect(getGameMake(store)).toEqual({ version: 1, view: 'side' })
    expect(saveGameMake(store, 'quarter')).toEqual({ ok: true })
    expect(getGameMake(store)).toEqual({ version: 1, view: 'quarter' })
    expect(readdirSync(makeDir())).toEqual(['_game.json'])
  })

  it('refuses a view it does not know', () => {
    expect(saveGameMake(store, 'fisheye' as unknown as 'side').ok).toBe(false)
    expect(existsSync(join(makeDir(), '_game.json'))).toBe(false)
  })

  it('rejects odd quarter tile sizes on save and still opens legacy settings', () => {
    expect(saveGameMake(store, 'side', 15).ok).toBe(true)
    expect(saveGameMake(store, 'quarter').ok).toBe(false)
    expect(saveGameMake(store, 'quarter', 17).ok).toBe(false)
    expect(getGameMake(store)).toEqual({ version: 1, view: 'side', tileSize: 15 })
    store.writeGame({ version: 1, view: 'quarter', tileSize: 15 })
    expect(getGameMake(store)).toEqual({ version: 1, view: 'quarter', tileSize: 15 })
    expect(saveGameMake(store, 'quarter', 24).ok).toBe(true)
  })
})
