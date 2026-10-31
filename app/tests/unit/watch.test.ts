import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../src/main/context'
import { startWatchers, syncWatchers } from '../../src/main/watch'
import { writeSettings } from '../../src/main/workbench'
import type { ChangedEvent } from '../../src/shared/types'

let game: string
let events: ChangedEvent[]

const ctx: MainContext = {
  getWindow: (): BrowserWindow | null => null,
  emit: (_channel, payload) => {
    events.push(payload as ChangedEvent)
  }
}

const settings = (characterDir: string) => ({
  characterDir,
  frameWidth: 32,
  frameHeight: 32,
  frameCounts: {},
  palette: null,
  defaultFps: null
})

/** Lets chokidar finish its initial scan before files change. */
const settle = () => new Promise((r) => setTimeout(r, 300))

beforeEach(() => {
  events = []
  game = mkdtempSync(join(tmpdir(), 'wb-watch-'))
  mkdirSync(join(game, 'assets/characters/knight'), { recursive: true })
  mkdirSync(join(game, 'gym'))
  mkdirSync(join(game, 'other'))
  writeSettings(game, settings('assets/characters'))
  startWatchers(ctx)
  syncWatchers([{ id: 'g1', path: game, name: 'Game', godotPath: null }])
})

afterEach(() => {
  syncWatchers([])
  rmSync(game, { recursive: true, force: true })
})

describe('watchers', () => {
  it('emits one debounced assets change for PNG writes and ignores unrelated folders', async () => {
    await settle()
    writeFileSync(join(game, 'other/x.png'), 'x')
    writeFileSync(join(game, 'assets/characters/knight/walk.png'), 'a')
    writeFileSync(join(game, 'assets/characters/knight/walk.png'), 'b')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'assets' }), { timeout: 3000 })
    await settle()
    expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }])
  })

  it('watches a characterDir outside the game folder', async () => {
    const shared = mkdtempSync(join(tmpdir(), 'wb-watch-shared-'))
    try {
      await settle()
      mkdirSync(join(shared, 'characters/bat'), { recursive: true })
      writeSettings(game, settings(join(shared, 'characters')))
      await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'settings' }), { timeout: 3000 })
      await settle()
      events = []
      writeFileSync(join(shared, 'characters/bat/fly.png'), 'x')
      await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'assets' }), { timeout: 3000 })
    } finally {
      rmSync(shared, { recursive: true, force: true })
    }
  })

  it('emits gym changes and follows a new characterDir after settings change', async () => {
    await settle()
    writeFileSync(join(game, 'gym/coyote_time.tscn'), '[gd_scene]')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'gym' }), { timeout: 3000 })

    mkdirSync(join(game, 'sprites/bat'), { recursive: true })
    writeSettings(game, settings('sprites'))
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'settings' }), { timeout: 3000 })
    await settle()
    events = []
    writeFileSync(join(game, 'sprites/bat/fly.png'), 'x')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'assets' }), { timeout: 3000 })
  })
})
