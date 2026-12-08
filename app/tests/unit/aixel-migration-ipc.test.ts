import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { saveMigrationPlan } from '../../src/main/aixel/migrationFiles'
import { registerMigrationIpc } from '../../src/main/aixel/migrationIpc'
import type { GameEntry } from '../../src/shared/contracts/shell'
import { IPC, type InvokeArgs, type InvokeMethod, type InvokeResult } from '../../src/shared/ipc'
import type { MigrationBatchCommand, MigrationSource } from '../../src/shared/migration'

const mock = vi.hoisted(() => ({
  userData: '', games: [] as GameEntry[], handlers: new Map<string, (...args: unknown[]) => unknown>(),
  message: vi.fn(), open: vi.fn(), cli: vi.fn()
}))
vi.mock('electron', () => ({
  app: { getPath: () => mock.userData }, BrowserWindow: { getFocusedWindow: () => null },
  ipcMain: { handle: mock.handlers.set.bind(mock.handlers) },
  dialog: { showMessageBox: mock.message, showOpenDialog: mock.open }
}))
vi.mock('../../src/main/config', () => ({
  loadConfig: () => ({ games: mock.games }), getGame: (id: string) => mock.games.find(game => game.id === id),
  godotPathFor: () => null
}))
vi.mock('../../src/main/aixel/migration', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/main/aixel/migration')>()
  return {
    ...actual,
    createMigration: (options: Parameters<typeof actual.createMigration>[0]) => actual.createMigration({
      ...options, cli: (command, library, request) => mock.cli(command, library, request)
    })
  }
})

const call = async <M extends InvokeMethod>(method: M, ...args: InvokeArgs<M>): Promise<InvokeResult<M>> =>
  mock.handlers.get(IPC[method])!(null, ...args) as InvokeResult<M>
const approvalFile = () => join(mock.userData, 'migration-copies.json')
function folder(name: string, project = false) {
  const path = join(mock.userData, name)
  mkdirSync(path)
  if (project) writeFileSync(join(path, 'project.godot'), 'config_version=5\n')
  return path
}
function library(name: string) {
  const root = folder(name)
  writeFileSync(join(root, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: name, name }))
  return { root, libraryId: name }
}
function pick(path: string) {
  mock.open.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
}
const survey = (source: MigrationSource): MigrationBatchCommand =>
  ({ action: 'survey', copies: [{ source, library: { root: 'renderer-value', libraryId: 'renderer-value' } }] })

beforeEach(() => {
  mock.userData = realpathSync(mkdtempSync(join(tmpdir(), 'wb-migration-ipc-')))
  mock.games = ['first', 'second'].map(id => ({ id, name: id, path: folder(id, true), godotPath: null }))
  mock.handlers.clear()
  mock.message.mockReset().mockResolvedValue({ response: 1 })
  mock.open.mockReset()
  mock.cli.mockReset().mockResolvedValue({ ok: true, value: { entries: [], retained: [] } })
  registerMigrationIpc({ getWindow: () => null, emit: () => {} })
})

afterEach(() => rmSync(mock.userData, { recursive: true, force: true }))

it('leaves no approval record when the confirmation dialog is canceled', async () => {
  mock.message.mockResolvedValueOnce({ response: 0 })
  expect(await call('migrationConfirmOriginal', 'first')).toBeNull()
  expect(mock.message).toHaveBeenCalledWith(expect.objectContaining({
    message: mock.games[0].path, detail: '게임 폴더의 등록 폴더와 .workbench에 씁니다. 백업을 먼저 만드세요.',
    buttons: ['취소', '원본에 옮기기'], defaultId: 0, cancelId: 0
  }))
  expect(existsSync(approvalFile())).toBe(false)
})

it('surveys and runs the confirmed original, with the configured library and the existing CLI game format', async () => {
  const game = mock.games[0]
  const root = game.path
  const alias = join(mock.userData, 'alias')
  symlinkSync(root, alias, 'dir')
  game.path = alias
  const target = library('configured-library')
  game.aixelLibrary = target.root
  expect(await call('migrationConfirmOriginal', game.id)).toBe(root)
  pick(target.root)
  await call('migrationPickLibrary', game.id, root)
  const { copies: [copy] } = await call('migrationList', game.id)
  expect(copy).toEqual({ source: { mode: 'original', root, gameId: game.id, confirmedAt: expect.any(String) }, library: target })
  expect(await call('migrationBatch', game.id, survey(copy.source))).toEqual([{ root, why: null }])
  expect(mock.cli).toHaveBeenCalledWith('survey', target.root, {
    source: { mode: 'game', root, gameId: game.id }, library: target, reservedElsewhere: []
  })
  const { plans: [{ plan }] } = await call('migrationList', game.id)
  expect(plan.source).toEqual(copy.source)
  expect(await call('migrationConfirmOriginal', game.id)).toBe(root)
  expect(readFileSync(approvalFile(), 'utf8')).toBe(JSON.stringify([copy], null, 2) + '\n')
  const execute: MigrationBatchCommand = { action: 'execute', plans: [{ root, planId: plan.planId }] }
  expect(await call('migrationBatch', game.id, execute)).toEqual([{ root, why: null }])
  saveMigrationPlan({ ...plan, source: { mode: 'game', root, gameId: game.id } })
  expect(await call('migrationBatch', game.id, execute)).toMatchObject([
    { root, why: expect.stringContaining('승인된 이전 대상') }
  ])
})

it('rejects another game and a root that is no longer the configured original', async () => {
  const [first, second] = mock.games
  const root = first.path
  await call('migrationConfirmOriginal', first.id)
  const source = { mode: 'original', root, gameId: first.id, confirmedAt: 'renderer-value' } as const
  expect((await call('migrationList', second.id)).copies).toEqual([])
  expect(await call('migrationBatch', second.id, survey(source))).toMatchObject([{ why: expect.stringContaining('현재 게임') }])
  first.path = second.path
  await expect(call('migrationConfirmOriginal', first.id)).rejects.toThrow('다른 게임')
  expect(await call('migrationBatch', first.id, survey(source))).toMatchObject([{ why: expect.stringContaining('원본 경로') }])
  expect(mock.cli).not.toHaveBeenCalled()
})

it('checks the configured path again when the confirmation dialog closes', async () => {
  const game = mock.games[0]
  mock.message.mockImplementationOnce(async () => {
    game.path = folder('moved-original', true)
    return { response: 1 }
  })
  await expect(call('migrationConfirmOriginal', game.id)).rejects.toThrow('원본 경로')
  expect(existsSync(approvalFile())).toBe(false)
})

it('refuses a library that overlaps any approved copy or registered game', async () => {
  const [game, other] = mock.games
  const root = game.path
  const copy = folder('copy', true)
  pick(copy)
  await call('migrationPickCopy', game.id, false)
  await call('migrationConfirmOriginal', game.id)
  for (const path of [other.path, copy]) {
    game.aixelLibrary = path
    pick(path)
    await expect(call('migrationPickLibrary', game.id, root)).rejects.toThrow('떨어진 라이브러리')
  }
})

it('keeps game copies and rehearsal copies selectable and surveys them as before', async () => {
  const [game, other] = mock.games
  pick(game.path)
  await expect(call('migrationPickCopy', game.id, false)).rejects.toThrow('떨어진 사본')
  const copy = folder('copy', true)
  const rehearsal = folder('rehearsal')
  for (const [root, mode] of [[copy, 'game'], [rehearsal, 'rehearsal']] as const) {
    pick(root)
    expect(await call('migrationPickCopy', game.id, mode === 'rehearsal')).toBe(root)
    const target = library(`library-${mode}`)
    pick(target.root)
    await call('migrationPickLibrary', game.id, root)
    const source = mode === 'game' ? { mode, root, gameId: game.id } as const : { mode, root } as const
    expect(await call('migrationBatch', game.id, survey(source))).toEqual([{ root, why: null }])
    expect(mock.cli).toHaveBeenLastCalledWith('survey', target.root, expect.objectContaining({ source, library: target }))
  }
  expect((await call('migrationList', other.id)).copies.map(({ source }) => source)).toEqual([{ mode: 'rehearsal', root: rehearsal }])
})
