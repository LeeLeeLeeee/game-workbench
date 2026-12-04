import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, type Stats } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { configureAsepriteBridge, syncAsepriteHosts } from '../../src/main/maker/asepriteBridge'
import { startWatchers, watchGame } from '../../src/main/watch'
import { writeSettings } from '../../src/main/workbench'

type Ignore = (path: string, stats?: Stats) => boolean
const armed = vi.hoisted(() => [] as { paths: unknown; ignored: unknown }[])
vi.mock('chokidar', async (real) => {
  const chokidar = await real<typeof import('chokidar')>()
  return {
    ...chokidar,
    watch: (paths: Parameters<typeof chokidar.watch>[0], options: Parameters<typeof chokidar.watch>[1]) => {
      armed.push({ paths, ignored: options?.ignored })
      return chokidar.watch(paths, options)
    }
  }
})

let game = ''
afterEach(() => {
  syncAsepriteHosts([])
  watchGame(null)
  rmSync(game, { recursive: true, force: true })
})

it.each(['new', 'existing'])('adds a .gitignore when syncing a %s Aseprite bridge folder', (folder) => {
  game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-bridge-ignore-')))
  const bridge = join(game, 'art/make/.aseprite-bridge')
  if (folder === 'existing') mkdirSync(bridge, { recursive: true })
  configureAsepriteBridge(game)

  syncAsepriteHosts([{ id: 'g1', path: game, name: 'Game', godotPath: null }])

  expect(readFileSync(join(bridge, '.gitignore'), 'utf8')).toBe('*\n!.gitignore\n')
})

it('warns and continues syncing when the Aseprite bridge folder is read-only', () => {
  game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-bridge-ignore-')))
  const bridge = join(game, 'art/make/.aseprite-bridge')
  mkdirSync(bridge, { recursive: true })
  configureAsepriteBridge(game)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

  chmodSync(bridge, 0o555)
  try {
    expect(() => syncAsepriteHosts([{ id: 'g1', path: game, name: 'Game', godotPath: null }])).not.toThrow()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('.gitignore'), expect.objectContaining({
      code: 'EACCES',
      path: join(bridge, '.gitignore')
    }))
  } finally {
    warn.mockRestore()
    chmodSync(bridge, 0o755)
  }
})

it('preserves an existing Aseprite bridge .gitignore without a warning', () => {
  game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-bridge-ignore-')))
  const bridge = join(game, 'art/make/.aseprite-bridge')
  mkdirSync(bridge, { recursive: true })
  const ignore = join(bridge, '.gitignore')
  writeFileSync(ignore, 'custom\n')
  configureAsepriteBridge(game)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

  try {
    syncAsepriteHosts([{ id: 'g1', path: game, name: 'Game', godotPath: null }])

    expect(readFileSync(ignore, 'utf8')).toBe('custom\n')
    expect(warn).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
  }
})

it('watches live maker Aseprite saves and keeps other art/make watches limited to JSON', () => {
  // chokidar keeps one file open per watched file; the pictures, Aseprite files and finished bridge jobs filled the
  // app's file table, so starting Aseprite failed with spawn EBADF (2026-11-24 spider).
  game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-open-files-')))
  const part = join(game, 'art/make/spider/06-parts')
  const touch = join(game, 'art/make/spider/04-touch')
  const poses = join(game, 'art/make/spider/06-poses')
  const directions = join(game, 'art/make/spider/07-directions')
  const job = join(game, 'art/make/.aseprite-bridge/job-1')
  const markup = join(game, 'art/make/spider/01-design/.markup/drafts/rev-1')
  for (const dir of [part, join(touch, '_attempt-1'), join(poses, '_attempt-1'), join(directions, '_attempt-1'), job, markup, join(game, 'assets/characters/spider'), join(game, 'gym')]) mkdirSync(dir, { recursive: true })
  for (const file of [join(part, 'look.png'), join(part, 'status.json'), join(touch, 'base.aseprite'), join(touch, '_attempt-1/base.aseprite'),
    join(poses, 'spider-poses.aseprite'), join(poses, '_attempt-1/spider-poses.aseprite'),
    join(directions, 'n.aseprite'), join(directions, 'n.png'), join(directions, '_attempt-1/n.aseprite'),
    join(markup, 'markup.json'), join(job, 'request.json'), join(job, 'frame-0.png'),
    join(game, 'assets/characters/spider/walk.png'), join(game, 'assets/characters/.DS_Store'),
    join(game, 'gym/runtime.gd'), join(game, 'gym/runtime.gd.uid')]) writeFileSync(file, '{}')
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: null })
  configureAsepriteBridge(game)
  startWatchers({ getWindow: (): BrowserWindow | null => null, emit: () => undefined })
  // What main/index.ts does with the game list: the bridge hosts, then the watchers.
  const games = [{ id: 'g1', path: game, name: 'Game', godotPath: null }]
  syncAsepriteHosts(games)
  watchGame(games[0])

  const of = (found: { ignored: unknown } | undefined): ((path: string) => boolean) => {
    const ignore = found?.ignored as Ignore
    return (path) => ignore(path, statSync(path))
  }
  const main = of(armed.find((a) => Array.isArray(a.paths) && a.paths.includes(game)))
  const bridge = of(armed.find((a) => a.paths === join(game, 'art/make/.aseprite-bridge')))

  expect(main(join(part, 'look.png'))).toBe(true)
  expect(main(join(part, 'status.json'))).toBe(false)
  expect(main(join(touch, 'base.aseprite'))).toBe(false)
  expect(main(join(touch, '_attempt-1/base.aseprite'))).toBe(true)
  expect(main(join(poses, 'spider-poses.aseprite'))).toBe(false)
  expect(main(join(poses, '_attempt-1/spider-poses.aseprite'))).toBe(true)
  expect(main(join(directions, 'n.aseprite'))).toBe(false)
  expect(main(join(directions, 'n.png'))).toBe(true)
  expect(main(join(directions, '_attempt-1/n.aseprite'))).toBe(true)
  expect(main(part)).toBe(false)
  expect(main(join(game, 'art/make/spider/01-design/.markup'))).toBe(true)
  expect(main(join(markup, 'markup.json'))).toBe(true)
  expect(main(join(game, 'assets/characters/spider/walk.png'))).toBe(false)
  expect(main(join(game, 'assets/characters/.DS_Store'))).toBe(true)
  expect(main(join(game, 'gym/runtime.gd'))).toBe(false)
  expect(main(join(game, 'gym/runtime.gd.uid'))).toBe(true)
  expect(bridge(join(job, 'frame-0.png'))).toBe(true)
  expect(bridge(join(job, 'request.json'))).toBe(false)
  expect(bridge(job)).toBe(false)
})
