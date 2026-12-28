// W63a: maker settings (art/make/_game.json) are game rules the aixel profile and 전투 시점 follow.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'
import { registerAixelIpc } from '../../src/main/aixel/ipc'
import { buildProfile, writeProfile } from '../../src/main/aixel/profile'
import type { MainContext } from '../../src/main/context'
import { registerMakerIpc } from '../../src/main/maker/ipc'
import { productionSettings, saveGameMake } from '../../src/main/productionFiles'
import { startWatchers, watchGame } from '../../src/main/watch'
import { readSettings, writeSettings } from '../../src/main/workbench'
import { EVENTS, IPC } from '../../src/shared/ipc'
import type { GameEntry } from '../../src/shared/types'

const appDir = fileURLToPath(new URL('../../', import.meta.url))
const mock = vi.hoisted(() => ({ games: [] as GameEntry[], handlers: new Map<string, (...args: unknown[]) => unknown>() }))
vi.mock('electron', () => ({
  app: { getAppPath: () => appDir, getPath: () => tmpdir() }, BrowserWindow: { getFocusedWindow: () => null },
  ipcMain: { handle: mock.handlers.set.bind(mock.handlers) }, dialog: {}, shell: {}
}))
vi.mock('../../src/main/config', () => ({
  loadConfig: () => ({ games: mock.games }), getGame: (id: string) => mock.games.find(game => game.id === id),
  godotPathFor: () => null, configuredAixelApp: () => null, setAixelApp: () => undefined, setGameAixel: () => undefined,
  modelChoice: () => ({}), agentSettings: () => ({})
}))
vi.mock('../../src/main/agents/executable', () => ({ toolEnv: async () => process.env }))

let root: string
let game: GameEntry
let library: string
const ctx: MainContext = { getWindow: () => null, emit: () => undefined }
const profile = () => JSON.parse(readFileSync(join(library, 'profiles', 'g.json'), 'utf8')) as Record<string, unknown>
const tileOf = () => (profile().tileSize as { width: number }).width
/** What the watcher sends after a write under art/make, then the profile debounce. */
const makerChanged = () => {
  ctx.emit(EVENTS.changed, { gameId: 'g', scope: 'maker' })
  vi.advanceTimersByTime(2500)
}
const saveMake = (...args: unknown[]) => mock.handlers.get(IPC.makerSaveGameSettings)!(null, 'g', ...args)

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-make-follow-')))
  library = join(root, 'library')
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'lib', name: 'lib' }))
  const path = join(root, 'game')
  mkdirSync(path)
  writeFileSync(join(path, 'project.godot'), 'config_version=5\n')
  writeSettings(path, { characterDir: 'assets/characters', palette: null, view: 'side' })
  game = { id: 'g', name: 'G', path, godotPath: null, aixelLibrary: library }
  mock.games = [game]
  mock.handlers.clear()
  ctx.emit = () => undefined
  registerAixelIpc(ctx)
  registerMakerIpc({ runOf: () => null, waiting: () => null, continueAfterDecision: vi.fn() } as unknown as AgentOrchestrator, ctx)
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

it('rewrites the aixel profile when the tile size is saved, and only for _game.json among maker changes', () => {
  expect(saveMake('side', 16)).toEqual({ ok: true })
  makerChanged()
  expect(tileOf()).toBe(16)
  expect(saveMake('side', 32)).toEqual({ ok: true })
  makerChanged()
  expect(tileOf()).toBe(32)

  // Another art/make write (a request, a status): the profile is not rewritten, even though settings.json changed meanwhile.
  writeSettings(game.path, { characterDir: 'assets/characters', palette: null, view: 'top' })
  mkdirSync(join(game.path, 'art/make/knight'), { recursive: true })
  writeFileSync(join(game.path, 'art/make/knight/status.json'), '{}')
  makerChanged()
  expect(profile().view).toBe('side')

  // A hand edit of _game.json is picked up too.
  writeFileSync(join(game.path, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 24 }))
  makerChanged()
  expect(tileOf()).toBe(24)
})

it('rewrites the profile and tells the screens when a tile size is saved, though the watcher sees nothing', () => {
  // The first save makes art/make, and the watcher can miss a file written into a folder just made.
  const told: unknown[] = []
  ctx.emit = (_channel, payload) => { told.push(payload) }
  registerAixelIpc(ctx)
  startWatchers(ctx)
  watchGame(game)
  try {
    vi.advanceTimersByTime(2500) // Opening the game writes the profile once.
    told.length = 0
    // The clock is moved without giving the watcher a turn.
    expect(saveMake('side', 24)).toEqual({ ok: true })
    vi.advanceTimersByTime(5000)
    expect(tileOf()).toBe(24)
    expect(told).toContainEqual({ gameId: 'g', scope: 'maker' })
  } finally {
    watchGame(null)
  }
})

it('catches up on a tile size changed while the game was not open, once watching it starts', async () => {
  vi.useRealTimers()
  startWatchers(ctx)
  expect(saveMake('side', 16)).toEqual({ ok: true })
  writeProfile(game.path, 'g', library)
  expect(tileOf()).toBe(16)
  // Edited while the app was closed or another game was open: no watcher saw it.
  writeFileSync(join(game.path, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  try {
    watchGame(game)
    await vi.waitFor(() => expect(tileOf()).toBe(32), { timeout: 10_000 })
  } finally {
    watchGame(null)
  }
})

it('leaves the profile alone when the game turned automatic refresh off', () => {
  expect(saveMake('side', 16)).toEqual({ ok: true })
  makerChanged()
  game.aixelProfileAuto = false
  expect(saveMake('side', 32)).toEqual({ ok: true })
  makerChanged()
  expect(tileOf()).toBe(16)
})

it('moves 전투 시점 with the production view when the user changes the view, and keeps a differing one until then', () => {
  writeSettings(game.path, { characterDir: 'assets/characters', palette: null, view: 'top' })
  // The production view stays side (no _game.json yet means side): the saved 전투 시점 is kept.
  expect(saveMake('side', 16)).toEqual({ ok: true })
  expect(readSettings(game.path).view).toBe('top')
  expect(saveMake('quarter', 32)).toEqual({ ok: true })
  expect(readSettings(game.path).view).toBe('top')
  expect(saveMake('side', 16)).toEqual({ ok: true })
  expect(readSettings(game.path).view).toBe('side')
  expect(saveMake('top-down', 16)).toEqual({ ok: true })
  expect(readSettings(game.path).view).toBe('top')
  // A failed save changes neither.
  expect(saveMake('quarter', 31)).toMatchObject({ ok: false })
  expect(readSettings(game.path).view).toBe('top')
})

it('hands aixel the 사람 기준 키 the settings show: 64px by default, the even tile × ratio otherwise', () => {
  expect(buildProfile(game.path, 'g').profile.referenceHeight).toBe(64)
  expect(saveGameMake(productionSettings(game.path), 'side', 18, 2.25)).toEqual({ ok: true })
  // 18 × 2.25 = 40.5: the settings and the room editor show 40px.
  expect(buildProfile(game.path, 'g').profile.referenceHeight).toBe(40)
})

it('keeps the smooth height through other changes, and goes back to the dot height once it is cleared', () => {
  const height = (smooth: boolean) => buildProfile(game.path, 'g', undefined, smooth).profile.referenceHeight
  expect(saveMake('side', 32, 2)).toEqual({ ok: true })
  expect(saveMake('side', 32, 2, undefined, 384)).toEqual({ ok: true })
  expect(saveMake('top-down', 16, 2)).toEqual({ ok: true })
  expect([height(true), height(false)]).toEqual([384, 32])
  expect(saveMake('top-down', 16, 2, undefined, null)).toEqual({ ok: true })
  expect(height(true)).toBe(32)
  expect(JSON.parse(readFileSync(join(game.path, 'art/make/_game.json'), 'utf8'))).not.toHaveProperty('smoothHeight')
})
