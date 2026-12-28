// W289 review: one linked library works as before; several stay apart when one is missing, moved or unlinked.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAixelIpc } from '../../src/main/aixel/ipc'
import { readLibraryView, readNotices } from '../../src/main/aixel/library'
import { aixelRequest } from '../../src/main/aixel/openInAixel'
import type { MainContext } from '../../src/main/context'
import { writeSettings } from '../../src/main/workbench'
import { EVENTS, IPC } from '../../src/shared/ipc'
import type { GameEntry } from '../../src/shared/types'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { fixturePng } from '../fixtures/png'

const mock = vi.hoisted(() => ({ games: [] as GameEntry[], handlers: new Map<string, (...args: unknown[]) => unknown>(), confirm: vi.fn(), pick: vi.fn() }))
vi.mock('electron', () => ({
  app: { getAppPath: () => '/nowhere/app', getPath: () => tmpdir() }, BrowserWindow: { getFocusedWindow: () => null },
  ipcMain: { handle: mock.handlers.set.bind(mock.handlers) }, dialog: { showMessageBox: mock.confirm, showOpenDialog: mock.pick }, shell: {}
}))
vi.mock('../../src/main/config', () => ({
  loadConfig: () => ({ games: mock.games }), getGame: (id: string) => mock.games.find(game => game.id === id),
  godotPathFor: () => null, configuredAixelApp: () => null, setAixelApp: () => undefined,
  setGameAixel: (id: string, patch: Partial<GameEntry>) => {
    mock.games = mock.games.map(game => game.id === id ? { ...game, ...patch } : game)
    return mock.games.find(game => game.id === id)
  }
}))

const PROP = '28900000-0000-4000-8000-000000000001'
const json = (value: object) => Buffer.from(JSON.stringify(value))
let root: string
let path: string
let told: { gameId: string; scope: string }[]
let ctx: MainContext
const game = () => mock.games[0]
const call = async (method: keyof typeof IPC, ...args: unknown[]): Promise<any> => mock.handlers.get(IPC[method])!(null, 'g', ...args)
const profile = (library: string) => JSON.parse(readFileSync(join(library, 'profiles/g.json'), 'utf8'))
function library(name: string, libraryId = name, app?: string) {
  const folder = join(root, name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'library.json'), json({ schemaVersion: 1, libraryId, name, app }))
  return folder
}
function send(folder: string, exportVersion = 1, libraryId = folder.split('/').at(-1)!, assetId = PROP, gameId?: string) {
  const bundle = join(folder, 'exports', assetId)
  publishAixelBundle(bundle, libraryId, { assetId, exportVersion, kind: 'prop', name: '우체통', profile: gameId ? { gameId, version: 1 } : null }, {
    'asset.json': json({ version: 1, kind: 'prop', palette: { file: null, colors: ['#123456', '#ffffff'] } }),
    'prop.json': json({ footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 8, width: 16, height: 8 } }),
    'prop.png': fixturePng(16, 16, data => data.writeUInt32BE(0x123456ff, 4 * (exportVersion * 16 + 2)))
  })
  return bundle
}
async function bring(bundle: string) {
  const plan = await call('aixelPlan', bundle)
  return call('aixelApply', { bundle, planHash: plan.planHash, comparison: plan.comparison, answers: {} })
}
const pick = (folder: string, ...args: unknown[]) => {
  mock.pick.mockResolvedValueOnce({ canceled: false, filePaths: [folder] })
  return call('aixelPickLibrary', ...args)
}
const link = (first: string, ...others: string[]) => {
  mock.games = [{ ...game(), aixelLibrary: first, ...(others.length && { aixelExtraLibraries: others }) }]
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-links-')))
  path = join(root, 'game')
  mkdirSync(path)
  writeFileSync(join(path, 'project.godot'), 'config_version=5\n')
  writeSettings(path, { characterDir: 'assets/characters', palette: null, view: 'side' })
  mock.games = [{ id: 'g', name: 'G', path, godotPath: null }]
  mock.handlers.clear()
  told = []
  ctx = { getWindow: () => null, emit: (_channel, payload) => { told.push(payload as never) } }
  registerAixelIpc(ctx)
})
afterEach(() => { vi.useRealTimers(); rmSync(root, { recursive: true, force: true }) })

it('opens the tab with a first delivery unless another tab was requested', () => {
  const first = library('first'), second = library('second')
  link(first, second)
  send(second)
  expect(readLibraryView(game(), { gameId: 'g' })).toMatchObject({ library: second, links: [{ updates: 0 }, { updates: 1 }] })
  expect(readLibraryView(game(), { gameId: 'g' }, first)).toMatchObject({ library: first })
})

describe('one linked library, as before several could be linked', () => {
  it('lists and imports bundles that carry the ID their library had before library.json was made again', async () => {
    const folder = library('dot')
    const bundle = send(folder, 1, 'dot-before')
    link(folder)
    expect(readLibraryView(game(), { gameId: 'g' })).toMatchObject({ state: 'ready', entries: [{ status: 'new' }] })
    expect(await bring(bundle)).toMatchObject({ status: 'installed' })
    send(folder, 2, 'dot-before')
    expect(readNotices(game()).newVersions).toMatchObject([{ assetId: PROP, latestVersion: 2 }])
  })

  it('still says what the game holds when another library brought the asset', async () => {
    const old = library('old')
    link(old)
    expect(await bring(send(old, 3))).toMatchObject({ status: 'installed' })
    const next = library('next')
    send(next, 4)
    link(next)
    expect(readLibraryView(game(), { gameId: 'g' })).toMatchObject({ entries: [{ status: 'blocked', installed: { exportVersion: 3 } }] })
  })

  it('opens an asset in the linked library, whichever library it was imported from', async () => {
    const old = library('old')
    link(old)
    await bring(send(old))
    const next = library('next')
    link(next)
    expect(aixelRequest(game(), { screen: 'asset', assetId: PROP })).toEqual({ library: next, screen: 'asset', assetId: PROP })
  })

  it('hands aixel a library this app cannot read now, for aixel to say what is wrong', () => {
    link(join(root, 'gone'))
    expect(aixelRequest(game(), { screen: 'path' })).toEqual({ library: join(root, 'gone'), screen: 'path' })
  })
})

describe('several libraries', () => {
  it('keeps the update of the library that sent an asset while another one holds the same ID', async () => {
    const dot = library('dot'), paint = library('paint', 'paint', 'aixel-paint')
    link(dot, paint)
    await bring(send(dot))
    const other = send(paint, 9)
    send(dot, 2)
    expect(readNotices(game()).newVersions).toMatchObject([{ assetId: PROP, latestVersion: 2 }])
    expect((await call('aixelPlan', other)).status).toBe('blocked')
    expect(await bring(join(dot, 'exports', PROP))).toMatchObject({ status: 'updated', to: 2 })
  })

  it('follows a moved library and a copy with the same ID, in the same place of the list', async () => {
    const dot = library('dot'), paint = library('paint')
    link(paint, dot)
    await bring(send(dot))
    const moved = join(root, 'moved')
    renameSync(dot, moved)
    expect(readNotices(game()).newVersions).toEqual([])
    expect(await pick(moved, 'replace', dot)).toMatchObject({ library: moved })
    expect([game().aixelLibrary, game().aixelExtraLibraries]).toEqual([paint, [moved]])
    send(moved, 2, 'dot')
    expect(readNotices(game()).newVersions).toMatchObject([{ latestVersion: 2 }])
    expect(await bring(join(moved, 'exports', PROP))).toMatchObject({ status: 'updated' })
    const copy = library('copy', 'dot')
    expect(await pick(copy, 'add')).toMatchObject({ problem: expect.stringContaining('이미 연결한') })
    expect(await pick(join(moved, '.'), 'add')).toMatchObject({ problem: expect.any(String) })
  })

  it('writes each profile into its own library, one inside another included, and skips a missing one', async () => {
    const dot = library('dot'), inner = library('dot/inner', 'inner')
    link(join(root, 'gone'), dot, inner)
    vi.useFakeTimers()
    ctx.emit(EVENTS.changed, { gameId: 'g', scope: 'settings' })
    await vi.advanceTimersByTimeAsync(2500)
    expect([dot, inner].map(folder => profile(folder).version)).toEqual([1, 1])
    expect(existsSync(join(root, 'gone'))).toBe(false)
    const bundle = send(inner, 1, 'inner')
    expect(await bring(bundle)).toMatchObject({ status: 'installed' })
  })

  it('warns before moving a library to the front and preserves the colours and the other links', async () => {
    const paint = library('paint'), model = library('model'), dot = library('dot')
    const colors = 'GIMP Palette\n0 0 0\n255 255 255\n'
    writeFileSync(join(path, 'p.gpl'), colors)
    writeSettings(path, { characterDir: 'assets/characters', palette: 'p.gpl', view: 'side', aixelPalette: { paletteId: 'dusk', version: 1 } })
    link(paint, model, dot)
    mock.confirm.mockResolvedValueOnce({ response: 1 })
    expect(await call('aixelFirstLibrary', dot)).toBe(false)
    expect(mock.confirm).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining('dusk') }))
    expect(game().aixelLibrary).toBe(paint)
    mock.confirm.mockResolvedValueOnce({ response: 0 })
    expect(await call('aixelFirstLibrary', dot)).toBe(true)
    expect(game()).toMatchObject({ aixelLibrary: dot, aixelExtraLibraries: [paint, model] })
    expect(readFileSync(join(path, 'p.gpl'), 'utf8')).toBe(colors)
    expect(await call('aixelFirstLibrary', dot)).toBe(false)
    expect(await call('aixelFirstLibrary', root)).toBe(false)
    expect(mock.confirm).toHaveBeenCalledTimes(2)
  })

  it('says the game palette is not in the library that takes the first place', async () => {
    const dot = library('dot'), paint = library('paint')
    writeFileSync(join(path, 'p.gpl'), 'GIMP Palette\n0 0 0\n255 255 255\n')
    writeSettings(path, { characterDir: 'assets/characters', palette: 'p.gpl', view: 'side', aixelPalette: { paletteId: 'dusk', version: 1 } })
    link(dot, paint)
    await call('aixelWriteProfile', paint)
    expect(profile(paint)).not.toHaveProperty('paletteRef')
    const left = await call('aixelUnlinkLibrary', dot)
    expect(left).toMatchObject({ palette: expect.any(String) })
  })

  it('says an asset from the 2D app is opened there, not that another library should be picked', async () => {
    const dot = library('dot'), paint = library('paint', 'paint', 'aixel-paint')
    link(dot, paint)
    await bring(send(paint))
    const answer = aixelRequest(game(), { screen: 'asset', assetId: PROP })
    expect(answer).toMatchObject({ status: 'problem', message: expect.stringContaining('2D 앱에서 직접 여세요') })
  })
})
