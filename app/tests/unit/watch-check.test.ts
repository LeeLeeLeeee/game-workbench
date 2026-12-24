// What the screens are told, with fs.watch as a stand-in that signals only when told to (W202, W203): while macOS is busy
// FSEvents drops signals or sends them seconds late, and a signal of a change already told must not tell it again.
import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { lookNow, refreshMakerWatch, startWatchers, watchGame } from '../../src/main/watch'
import { writeSettings } from '../../src/main/workbench'
import type { ChangedEvent } from '../../src/shared/types'

interface Watch { dir: string; recursive: boolean; closed: boolean; tell: (event: string, name: string | null) => void }
const h = vi.hoisted(() => ({ watches: [] as Watch[], afterRead: null as (() => void) | null }))
vi.mock('node:fs', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:fs')>(),
  watch: (dir: string, options: { recursive?: boolean }, tell: Watch['tell']) => {
    const entry: Watch = { dir, recursive: options.recursive === true, closed: false, tell }
    h.watches.push(entry)
    return { on: () => undefined, close: () => { entry.closed = true } }
  }
}))
vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>()
  return { ...original, stat: async (path: string) => {
    const read = await original.stat(path)
    if (path.endsWith('walk.png') && h.afterRead) {
      const then = h.afterRead
      h.afterRead = null
      then()
    }
    return read
  } }
})

let game = ''
let events: ChangedEvent[] = []
const at = (path: string): string => join(resolve(game), path)
const put = (path: string, text = '{}'): void => {
  mkdirSync(dirname(at(path)), { recursive: true })
  writeFileSync(at(path), text)
}
const gameWatch = (): Watch => h.watches.filter(({ recursive }) => recursive).at(-1)!
const signal = (path: string): void => gameWatch().tell('rename', path)
const scopes = (): string[] => events.map(({ scope }) => scope).sort()
/** A look reads the disk in real time. */
const looked = () => new Promise((resolve) => setImmediate(function wait(left = 60) { if (left) setImmediate(wait, left - 1); else resolve(null) }))
/** What the screens are told once a signal's look and the debounce are over. */
const soon = async (): Promise<string[]> => {
  await looked()
  vi.advanceTimersByTime(200)
  return scopes()
}
/** What the screens are told without any signal, within the next look. */
const told = async (): Promise<string[]> => {
  events = []
  vi.advanceTimersByTime(5000)
  return soon()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  h.watches.length = 0
  events = []
  game = mkdtempSync(join(tmpdir(), 'wb-watch-check-'))
  writeSettings(game, { characterDir: 'assets/characters', palette: null })
  put('art/make/goblin/status.json')
  put('assets/characters/knight/walk.png')
  startWatchers({ getWindow: () => null, emit: (_channel, payload) => { events.push(payload as ChangedEvent) } })
  watchGame({ id: 'g', path: game, name: 'G', godotPath: null })
})
afterEach(() => {
  watchGame(null)
  vi.useRealTimers()
  rmSync(game, { recursive: true, force: true })
})

it('opens one watch for the game folder however many folders it holds, and closes everything with the game', async () => {
  expect(h.watches.map(({ dir, recursive }) => [dir, recursive])).toEqual([[resolve(game), true], [dirname(resolve(game)), false]])
  put('assets/characters/knight/idle.png')
  signal('assets/characters/knight/idle.png')
  watchGame(null)
  expect(h.watches.every(({ closed }) => closed)).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
  signal('assets/characters/knight/idle.png')
  expect(await told()).toEqual([])
})

it('drops what the previous game had pending when another is opened', async () => {
  const second = mkdtempSync(join(tmpdir(), 'wb-watch-second-'))
  try {
    mkdirSync(join(second, 'gym'))
    const first = gameWatch()
    put('gym/dash.tscn')
    signal('gym/dash.tscn')
    watchGame({ id: 'second', path: second, name: 'Second', godotPath: null })
    expect(first.closed).toBe(true)
    first.tell('rename', 'gym/dash.tscn')
    writeFileSync(join(second, 'gym/scene.tscn'), '')
    signal('gym/scene.tscn')
    await soon()
    expect(events).toEqual([{ gameId: 'second', scope: 'gym' }])
  } finally {
    watchGame(null)
    rmSync(second, { recursive: true, force: true })
  }
})

it('tells a burst of writes once, 200ms after the last, and only for the part that changed', () => {
  put('assets/characters/knight/walk.png', 'a')
  signal('assets/characters/knight/walk.png')
  vi.advanceTimersByTime(150)
  put('assets/characters/knight/walk.png', 'ab')
  signal('assets/characters/knight/walk.png')
  vi.advanceTimersByTime(199)
  expect(events).toEqual([])
  vi.advanceTimersByTime(1)
  expect(events).toEqual([{ gameId: 'g', scope: 'assets' }])
})

it('tells of files and folders no signal came for, once', async () => {
  expect(await told()).toEqual([])
  put('art/make/goblin/status.json', '{"state":"review"}')
  put('art/make/troll/status.json')
  put('assets/characters/bat/fly.png')
  expect(await told()).toEqual(['assets', 'maker'])
  expect(await told()).toEqual([])
  rmSync(at('assets/characters/bat'), { recursive: true })
  expect(await told()).toEqual(['assets'])
  expect(await told()).toEqual([])
})

it('tells of what a new folder holds though only the folder is signalled', async () => {
  put('drafts/troll/01-design/spec.json')
  put('drafts/troll/status.json')
  renameSync(at('drafts/troll'), at('art/make/troll'))
  signal('art/make/troll')
  expect(await soon()).toEqual(['maker'])
  events = []
  renameSync(at('assets'), at('drafts/assets'))
  signal('assets')
  expect(await soon()).toEqual(['assets'])
})

it('says nothing of files no screen reads, nor of a signal without a change', async () => {
  put('assets/characters/knight/idle.png.import')
  put('art/make/goblin/01-design/a.png')
  put('art/make/.animations/key/status.json')
  put('other/notes.json')
  put('.godot/imported/walk.ctex')
  utimesSync(at('assets/characters/knight'), 1, 1)
  for (const path of ['assets/characters/knight/idle.png.import', 'art/make/goblin/01-design/a.png', 'art/make/goblin', 'art/make/.animations/key/status.json',
    'other/notes.json', '.godot/imported/walk.ctex', 'assets', 'assets/characters/knight', 'assets/characters/knight/walk.png']) signal(path)
  expect(await soon()).toEqual([])
  expect(await told()).toEqual([])
})

it('does not repeat a change when its signal comes late or twice, but tells of the next one', async () => {
  put('assets/characters/knight/idle.png')
  expect(await told()).toEqual(['assets'])
  expect(await told()).toEqual([])
  signal('assets/characters/knight/idle.png')
  signal('assets/characters/knight')
  expect(await soon()).toEqual([])
  put('assets/characters/knight/idle.png', 'painted again')
  signal('assets/characters/knight/idle.png')
  expect(await soon()).toEqual(['assets'])
  signal('assets/characters/knight/idle.png')
  expect(await soon()).toEqual(['assets'])
})

it('tells of a file removed, made and removed again', async () => {
  const path = 'assets/characters/knight/walk.png'
  rmSync(at(path))
  expect(await told()).toEqual(['assets'])
  events = []
  put(path)
  signal(path)
  vi.advanceTimersByTime(200)
  rmSync(at(path))
  signal(path)
  vi.advanceTimersByTime(200)
  expect(events).toHaveLength(2)
})

it('is not misled by a file signalled while it looks', async () => {
  // The look has just read walk.png when it is painted.
  h.afterRead = () => { put('assets/characters/knight/walk.png', 'painted'); signal('assets/characters/knight/walk.png') }
  expect(await told()).toEqual(['assets'])
  expect(await told()).toEqual([])
})

it('looks once more when a folder is signalled while it looks', async () => {
  h.afterRead = () => { put('art/make/troll/status.json'); signal('art/make/troll') }
  events = []
  vi.advanceTimersByTime(5000)
  await looked()
  expect(await soon()).toEqual(['maker'])
})

it('follows a character folder chosen in settings, keeping what was not told yet', async () => {
  put('sprites/bat/fly.png')
  writeSettings(game, { characterDir: 'sprites', palette: null })
  signal('.workbench/settings.json')
  put('gym/dash.tscn') // Its signal is lost with the watch that closes.
  vi.advanceTimersByTime(200)
  expect(h.watches.filter(({ recursive, closed }) => recursive && !closed)).toHaveLength(1)
  expect(await soon()).toEqual(['gym', 'settings'])
  put('sprites/bat/idle.png')
  expect(await told()).toEqual(['assets'])
})

it('gives a character folder outside the game a watch of its own', async () => {
  const shared = mkdtempSync(join(tmpdir(), 'wb-watch-shared-'))
  try {
    mkdirSync(join(shared, 'characters/bat'), { recursive: true })
    writeSettings(game, { characterDir: relative(game, join(shared, 'characters')), palette: null })
    signal('.workbench/settings.json')
    await soon()
    events = []
    expect(h.watches.filter(({ recursive, closed }) => recursive && !closed).map(({ dir }) => dir)).toEqual([resolve(game), join(shared, 'characters')])
    writeFileSync(join(shared, 'characters/bat/fly.png'), 'x')
    signal('bat/fly.png')
    expect(await soon()).toEqual(['assets'])
  } finally {
    rmSync(shared, { recursive: true, force: true })
  }
})

it('finds a game folder moved away and back without a signal, and does not call its files removed', async () => {
  const away = game + '-away'
  renameSync(game, away)
  expect(await told()).toEqual(['games'])
  expect(await told()).toEqual([])
  renameSync(away, game)
  expect(await told()).toEqual(['games'])
  expect(h.watches.filter(({ recursive, closed }) => recursive && !closed).map(({ dir }) => dir)).toEqual([resolve(game)])
  put('gym/dash.tscn')
  signal('gym/dash.tscn')
  events = []
  expect(await soon()).toEqual(['gym'])
})

it('finds what the app wrote itself with no signal, also an asset taken out and put back', async () => {
  put('assets/skills/dash/skill.json')
  lookNow()
  expect(await soon()).toEqual(['effects'])
  events = []
  renameSync(at('assets/characters/knight'), at('knight'))
  lookNow()
  await looked()
  renameSync(at('knight'), at('assets/characters/knight'))
  lookNow()
  expect(await soon()).toEqual(['assets'])
  expect(await told()).toEqual([])
})

it('tells of a save made here at once, and not again when its signal comes with it', async () => {
  put('art/make/_game.json')
  refreshMakerWatch('g')
  refreshMakerWatch('other')
  signal('art/make/_game.json')
  expect(await soon()).toEqual(['maker'])
})
