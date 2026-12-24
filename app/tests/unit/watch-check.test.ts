// W202: FSEvents drops signals while macOS is busy (12 s later nothing had come): 6 of 9 new files, 11 of 24 removed folders.
// Files that were already there were never missed. chokidar is a stand-in that reports nothing unless told to.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startWatchers, watchGame } from '../../src/main/watch'
import { writeSettings } from '../../src/main/workbench'
import type { ChangedEvent } from '../../src/shared/types'

const h = vi.hoisted(() => ({ listeners: new Map<string, (...args: unknown[]) => void>(), afterRead: null as (() => void) | null }))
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
vi.mock('chokidar', () => ({
  watch: () => {
    const watcher = { on: (name: string, fn: (...args: unknown[]) => void) => { h.listeners.set(name, fn); return watcher }, add: () => undefined, close: async () => undefined, getWatched: () => ({}) }
    return watcher
  }
}))

let game = ''
let events: ChangedEvent[] = []
const put = (path: string, text = '{}'): string => {
  const file = join(resolve(game), path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  return file
}
/** What the screens are told within the next check and its debounce. */
const told = async (): Promise<string[]> => {
  events = []
  vi.advanceTimersByTime(5000)
  await looked()
  vi.advanceTimersByTime(200)
  return events.map(({ scope }) => scope).sort()
}
/** The look reads the disk in real time. */
const looked = () => new Promise((resolve) => setImmediate(function wait(left = 60) { if (left) setImmediate(wait, left - 1); else resolve(null) }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  game = mkdtempSync(join(tmpdir(), 'wb-watch-check-'))
  writeSettings(game, { characterDir: 'assets/characters', palette: null })
  put('art/make/goblin/status.json')
  put('assets/characters/knight/walk.png')
  startWatchers({ getWindow: () => null, emit: (_channel, payload) => { events.push(payload as ChangedEvent) } })
  watchGame({ id: 'g', path: game, name: 'G', godotPath: null })
  h.listeners.get('ready')!()
  vi.advanceTimersByTime(1300)
})
afterEach(() => {
  watchGame(null)
  vi.useRealTimers()
  rmSync(game, { recursive: true, force: true })
})

it('tells the screens of files and folders the watcher never reported, once', async () => {
  expect(await told()).toEqual([])
  put('art/make/goblin/decisions.json')
  put('art/make/troll/status.json')
  put('assets/characters/bat/fly.png')
  expect(await told()).toEqual(['assets', 'maker'])
  expect(await told()).toEqual([])
  rmSync(join(game, 'assets/characters/bat'), { recursive: true })
  expect(await told()).toEqual(['assets'])
  expect(await told()).toEqual([])
})

it('says nothing more of what the watcher did report, nor of files no screen reads', async () => {
  const file = put('assets/characters/knight/idle.png')
  h.listeners.get('all')!('add', file)
  vi.advanceTimersByTime(200)
  put('assets/characters/knight/idle.png.import')
  put('art/make/goblin/01-design/a.png')
  put('other/notes.json')
  expect(await told()).toEqual([])
})

it('does not repeat what a look found when its signal comes late, but tells of the next change', async () => {
  const file = put('assets/characters/knight/idle.png')
  expect(await told()).toEqual(['assets'])
  events = []
  h.listeners.get('all')!('add', file)
  vi.advanceTimersByTime(300)
  expect(events).toEqual([])
  put('assets/characters/knight/idle.png', 'painted again')
  h.listeners.get('all')!('change', file)
  vi.advanceTimersByTime(300)
  expect(events).toEqual([{ gameId: 'g', scope: 'assets' }])
})

it('does not repeat it either when another look came before the signal', async () => {
  const file = put('assets/characters/knight/idle.png')
  expect(await told()).toEqual(['assets'])
  expect(await told()).toEqual([])
  h.listeners.get('all')!('add', file)
  vi.advanceTimersByTime(300)
  expect(events).toEqual([])
})

it('tells of a file removed, made and removed again', async () => {
  const file = join(resolve(game), 'assets/characters/knight/walk.png')
  rmSync(file)
  expect(await told()).toEqual(['assets'])
  events = []
  put('assets/characters/knight/walk.png')
  h.listeners.get('all')!('add', file)
  vi.advanceTimersByTime(300)
  rmSync(file)
  h.listeners.get('all')!('unlink', file)
  vi.advanceTimersByTime(300)
  expect(events).toHaveLength(2)
})

it('is not misled by a file the watcher reports while it looks', async () => {
  // The look has just read walk.png when it is painted.
  h.afterRead = () => h.listeners.get('all')!('change', put('assets/characters/knight/walk.png', 'painted'))
  expect(await told()).toEqual(['assets'])
  expect(await told()).toEqual([])
})

it('stops looking when the game is closed', async () => {
  watchGame(null)
  expect(vi.getTimerCount()).toBe(0)
  put('assets/characters/knight/idle.png')
  expect(await told()).toEqual([])
})

it('follows a character folder chosen in a settings file the watcher missed', async () => {
  put('sprites/bat/fly.png')
  writeSettings(game, { characterDir: 'sprites', palette: null })
  expect(await told()).toEqual(['settings'])
  h.listeners.get('ready')!()
  vi.advanceTimersByTime(1300)
  put('sprites/bat/idle.png')
  expect(await told()).toEqual(['assets'])
})
