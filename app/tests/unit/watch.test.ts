import { mkdirSync, mkdtempSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../src/main/context'
import { startWatchers, watchGame } from '../../src/main/watch'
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
  watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
})

afterEach(() => {
  watchGame(null)
  rmSync(game, { recursive: true, force: true })
})

describe('watchers', () => {
  it.each([
    ['cave/01-design', '.markup/drafts/id/rev-1/markup.json'],
    ['doodle-map', '.room-doodle/rev-1.json']
  ])('keeps a first private drawing save in %s out of maker notifications during startup', async (folder, file) => {
    watchGame(null)
    const step = join(game, 'art/make', folder)
    mkdirSync(step, { recursive: true })
    watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
    const path = join(step, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '{}')
    await new Promise(resolve => setTimeout(resolve, 1500))
    expect(events).toEqual([])

    writeFileSync(join(step, 'status.json'), '{}')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'maker' }]))
  })

  it('ignores old animation work while refreshing room status', async () => {
    const animation = join(game, 'art/make/.animations/asset-key/job-id')
    const room = join(game, 'art/make/cave')
    mkdirSync(animation, { recursive: true })
    mkdirSync(room, { recursive: true })
    await settle()
    events = []
    writeFileSync(join(animation, 'status.json'), '{}')
    await settle()
    expect(events).toEqual([])
    writeFileSync(join(room, 'status.json'), '{}')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'maker' }]))
  })

  it('reports path revisions as effects and keeps ordinary maker JSON in maker', async () => {
    const dir = join(game, 'art/make/.paths/crescent')
    mkdirSync(dir, { recursive: true })
    await settle()
    await vi.waitFor(() => expect(events.some(({ scope }) => scope === 'effects')).toBe(true))
    await settle()
    events = []
    writeFileSync(join(dir, 'v1.json'), '{}')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'effects' }))
    await settle()
    expect(events).toEqual([{ gameId: 'g1', scope: 'effects' }])
    events = []
    writeFileSync(join(game, 'art/make/status.json'), '{}')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'maker' }))
  })

  it('emits one debounced assets change for PNG writes and ignores unrelated folders', async () => {
    await settle()
    writeFileSync(join(game, 'other/x.png'), 'x')
    writeFileSync(join(game, 'assets/characters/knight/walk.png'), 'a')
    writeFileSync(join(game, 'assets/characters/knight/walk.png'), 'b')
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'assets' }), { timeout: 3000 })
    await settle()
    expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }])
  })

  it('emits an assets change when only a normal map (_n.png) changes', async () => {
    await settle()
    writeFileSync(join(game, 'assets/characters/knight/walk_n.png'), 'n')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }]), { timeout: 3000 })
  })

  it('ignores Godot sidecar file events after the watcher is ready', async () => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const sidecar = join(game, 'assets/characters/knight/walk.png.import')
    writeFileSync(sidecar, 'added by Godot')
    await settle()
    expect(events).toEqual([])
    writeFileSync(sidecar, 'changed by Godot')
    await settle()
    expect(events).toEqual([])
    rmSync(sidecar)
    await settle()
    expect(events).toEqual([])
    writeFileSync(join(game, 'assets/characters/knight/walk.png'), 'new picture')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }]), { timeout: 3000 })
  })

  it('watches PNG changes inside a characterDir whose name ends in .import', async () => {
    await settle()
    mkdirSync(join(game, 'assets/portraits.import/knight'), { recursive: true })
    writeSettings(game, settings('assets/portraits.import'))
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'settings' }), { timeout: 3000 })
    await new Promise((resolve) => setTimeout(resolve, 1500))
    events = []
    writeFileSync(join(game, 'assets/portraits.import/knight/walk.png'), 'new picture')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }]), { timeout: 3000 })
  })

  it('emits an assets change when only the asset frame metadata changes', async () => {
    await settle()
    writeFileSync(join(game, 'assets/characters/knight/asset.json'), JSON.stringify({
      version: 1,
      motions: { idle: { frameWidth: 96, frameHeight: 84, frameCount: 1 } }
    }))
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'assets' }]), { timeout: 3000 })
  })

  it.each(['a directory', 'a symlink'])('reports existing files overwritten during the first scan with characterDir as %s', async (kind) => {
    watchGame(null)
    const maker = join(game, 'art/make/goblin')
    const characters = join(game, 'assets/characters')
    if (kind === 'a symlink') {
      mkdirSync(join(game, 'shared'))
      const shared = join(game, 'shared/characters')
      renameSync(characters, shared)
      symlinkSync(shared, characters, 'dir')
    }
    const assets = join(characters, 'knight')
    mkdirSync(maker, { recursive: true })
    const changes = [
      [join(maker, 'status.json'), '{"state":"requested"}', '{"state":"review"}'],
      [join(assets, 'asset.json'), '{}', '{"version":1}']
    ] as const
    for (const [file, before] of changes) writeFileSync(file, before)
    const before = [maker, assets].map((dir) => statSync(dir).mtimeMs)
    watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
    for (const [file, , after] of changes) writeFileSync(file, after)
    expect([maker, assets].map((dir) => statSync(dir).mtimeMs)).toEqual(before)
    await vi.waitFor(() => expect(events).toContainEqual({ gameId: 'g1', scope: 'assets' }), { timeout: 2000 })
    await settle()
    expect(events).toHaveLength(2)
    expect(events).toEqual(expect.arrayContaining([
      { gameId: 'g1', scope: 'maker' }, { gameId: 'g1', scope: 'assets' }
    ]))
  })

  it('keeps watching a folder made while the first scan still runs (an asset created right after launch)', async () => {
    // Another game, large enough that its first scan takes a while.
    const big = mkdtempSync(join(tmpdir(), 'wb-watch-big-'))
    for (let n = 0; n < 300; n++) {
      mkdirSync(join(big, `art/make/item_${n}/01-design`), { recursive: true })
      for (const file of ['spec.json', 'status.json', '01-design/a.png']) writeFileSync(join(big, `art/make/item_${n}`, file), '{}')
    }
    try {
      watchGame({ id: 'g2', path: big, name: 'Big', godotPath: null })
      // New folders over the first moments, so some appear while that scan runs.
      const made: string[] = []
      for (let n = 0; n < 6; n++) {
        await new Promise((r) => setTimeout(r, 20))
        const dir = join(big, `art/make/potion_${n}/requests`)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'manifest.json'), '{}')
        made.push(dir)
      }
      // Each folder's writes reach the screens once the watcher has caught up (a rescan under load takes seconds).
      for (const [n, dir] of made.entries()) {
        events = []
        await vi.waitFor(() => {
          writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ n, at: Date.now() }))
          expect(events, dir).toContainEqual({ gameId: 'g2', scope: 'maker' })
        }, { timeout: 12_000, interval: 500 })
      }
    } finally {
      watchGame(null)
      rmSync(big, { recursive: true, force: true })
    }
  }, 90_000)

  it('emits a maker change for art/make/<char>/status.json and ignores its pictures', async () => {
    watchGame(null)
    mkdirSync(join(game, 'art/make/goblin/01-design'), { recursive: true })
    watchGame({ id: 'g1', path: game, name: 'Game', godotPath: null })
    writeFileSync(join(game, 'art/make/goblin/01-design/design-v1.png'), 'x')
    await new Promise(resolve => setTimeout(resolve, 1500))
    expect(events).toEqual([])
    writeFileSync(join(game, 'art/make/goblin/status.json'), '{}')
    await vi.waitFor(() => expect(events).toEqual([{ gameId: 'g1', scope: 'maker' }]), { timeout: 3000 })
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
