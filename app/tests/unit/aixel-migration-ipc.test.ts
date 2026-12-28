import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { saveMigrationPlan } from '../../src/main/aixel/migrationFiles'
import { registerMigrationIpc } from '../../src/main/aixel/migrationIpc'
import type { GameEntry } from '../../src/shared/contracts/shell'
import { IPC, type InvokeArgs, type InvokeMethod, type InvokeResult } from '../../src/shared/ipc'
import type { MigrationBatchCommand, MigrationPrepareRequest, MigrationSource, MigrationSurveyResult } from '../../src/shared/migration'

const mock = vi.hoisted(() => ({
  userData: '', games: [] as GameEntry[], handlers: new Map<string, (...args: unknown[]) => unknown>(),
  message: vi.fn(), open: vi.fn(), openPath: vi.fn(), cli: vi.fn()
}))
vi.mock('electron', () => ({
  app: { getPath: () => mock.userData }, BrowserWindow: { getFocusedWindow: () => null },
  ipcMain: { handle: mock.handlers.set.bind(mock.handlers) },
  dialog: { showMessageBox: mock.message, showOpenDialog: mock.open }, shell: { openPath: mock.openPath }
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
const profileFile = (libraryRoot: string, gameId: string) => join(libraryRoot, 'profiles', `${gameId}.json`)
const singleDraft: MigrationSurveyResult = {
  entries: [{
    source: { name: 'draft', kind: 'character', originalPath: 'art/make/draft', files: {}, absentPaths: [], references: [],
      basis: { checks: [], evidence: [], inputs: [] }, destination: { mode: 'draft', makerDir: 'art/make/draft' } },
    status: { state: 'pending' }
  }],
  retained: []
}

beforeEach(() => {
  mock.userData = realpathSync(mkdtempSync(join(tmpdir(), 'wb-migration-ipc-')))
  mock.games = ['first', 'second'].map(id => ({ id, name: id, path: folder(id, true), godotPath: null }))
  mock.handlers.clear()
  mock.message.mockReset().mockResolvedValue({ response: 1 })
  mock.open.mockReset()
  mock.openPath.mockReset().mockResolvedValue('')
  mock.cli.mockReset().mockResolvedValue({ ok: true, value: { entries: [], retained: [] } })
  registerMigrationIpc({ getWindow: () => null, emit: () => {} })
})

afterEach(() => rmSync(mock.userData, { recursive: true, force: true }))

it('leaves no approval record when the confirmation dialog is canceled', async () => {
  mock.message.mockResolvedValueOnce({ response: 0 })
  expect(await call('migrationConfirmOriginal', 'first')).toBeNull()
  expect(mock.message).toHaveBeenCalledWith(expect.objectContaining({
    message: mock.games[0].path, detail: '이전을 시작하면 원본의 등록 폴더와 .workbench에 씁니다.',
    buttons: ['취소', '백업했음', '원본 폴더 열기'], defaultId: 0, cancelId: 0
  }))
  expect(existsSync(approvalFile())).toBe(false)
})

it('opens the original folder without recording approval until backup is confirmed', async () => {
  mock.message.mockResolvedValueOnce({ response: 2 }).mockResolvedValueOnce({ response: 0 })
  expect(await call('migrationConfirmOriginal', 'first')).toBeNull()
  expect(mock.openPath).toHaveBeenCalledWith(mock.games[0].path)
  expect(mock.message).toHaveBeenCalledTimes(2)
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
  expect(copy).toEqual({ source: { mode: 'original', root, gameId: game.id, confirmedAt: expect.any(String) }, library: target, backupConfirmed: true })
  mock.cli.mockResolvedValueOnce({ ok: true, value: singleDraft })
  expect(await call('migrationBatch', game.id, survey(copy.source))).toEqual([{ root, why: null }])
  expect(mock.cli).toHaveBeenCalledWith('survey', target.root, {
    source: { mode: 'game', root, gameId: game.id }, library: target, reservedElsewhere: []
  })
  const { plans: [{ plan }] } = await call('migrationList', game.id)
  expect(plan.source).toEqual(copy.source)
  expect(JSON.parse(readFileSync(profileFile(target.root, game.id), 'utf8'))).toMatchObject({ gameId: game.id, version: 1 })
  expect(await call('migrationConfirmOriginal', game.id)).toBe(root)
  expect(readFileSync(approvalFile(), 'utf8')).toBe(JSON.stringify([copy], null, 2) + '\n')
  const execute: MigrationBatchCommand = { action: 'execute', plans: [{ root, planId: plan.planId }] }
  mock.cli.mockResolvedValueOnce({ ok: false, failed: 'stop after prepare' })
  expect(await call('migrationBatch', game.id, execute)).toEqual([{ root, why: null }])
  expect(mock.cli).toHaveBeenLastCalledWith('prepare', target.root, expect.objectContaining({ gameId: game.id, sourceRoot: root }))
  saveMigrationPlan({ ...plan, source: { mode: 'game', root, gameId: game.id } })
  expect(await call('migrationBatch', game.id, execute)).toMatchObject([
    { root, why: expect.stringContaining('승인된 이전 대상') }
  ])
})

it('keeps an old original plan visible but blocks writes until its backup is confirmed', async () => {
  const game = mock.games[0]
  const root = game.path
  const target = library('legacy-library')
  await call('migrationConfirmOriginal', game.id)
  pick(target.root)
  await call('migrationPickLibrary', game.id, root)
  const { copies: [{ source }] } = await call('migrationList', game.id)
  mock.cli.mockResolvedValueOnce({ ok: true, value: singleDraft })
  await call('migrationBatch', game.id, survey(source))
  const { plans: [{ plan }] } = await call('migrationList', game.id)
  const legacy = { source, library: target }
  writeFileSync(approvalFile(), JSON.stringify([legacy]))
  mock.cli.mockClear()

  const pending = await call('migrationList', game.id)
  expect(pending.copies).toEqual([legacy])
  expect(pending.plans[0].plan).toEqual(plan)
  const execute: MigrationBatchCommand = { action: 'execute', plans: [{ root, planId: plan.planId }] }
  expect(await call('migrationBatch', game.id, survey(source))).toEqual([{ root, why: '게임 원본의 백업을 먼저 확인하세요.' }])
  expect(await call('migrationBatch', game.id, execute)).toEqual([{ root, why: '게임 원본의 백업을 먼저 확인하세요.' }])
  expect(mock.cli).not.toHaveBeenCalled()

  mock.message.mockResolvedValueOnce({ response: 0 })
  expect(await call('migrationConfirmOriginal', game.id)).toBeNull()
  expect((await call('migrationList', game.id)).copies).toEqual([legacy])
  expect(await call('migrationConfirmOriginal', game.id)).toBe(root)
  const confirmed = await call('migrationList', game.id)
  expect(confirmed.copies).toEqual([{ ...legacy, backupConfirmed: true }])
  expect(confirmed.plans[0].plan).toEqual(plan)
  mock.cli.mockResolvedValueOnce({ ok: false, failed: 'stop after prepare' })
  expect(await call('migrationBatch', game.id, execute)).toEqual([{ root, why: null }])
  expect(mock.cli).toHaveBeenCalledWith('prepare', target.root, expect.objectContaining({ sourceRoot: root }))
})

it('writes profiles from each approved copy before survey and before execute in a shared library', async () => {
  const target = library('shared-library')
  for (const [game, view] of [[mock.games[0], 'top'], [mock.games[1], 'side']] as const) {
    const root = folder(`${game.id}-copy`, true)
    const workbench = join(root, '.workbench')
    mkdirSync(workbench)
    mkdirSync(join(root, 'art', 'make', 'draft'), { recursive: true })
    writeFileSync(join(workbench, 'settings.json'), JSON.stringify({ view }))
    const source = { mode: 'game', root, gameId: game.id } as const
    pick(root)
    await call('migrationPickCopy', game.id, false)
    pick(target.root)
    await call('migrationPickLibrary', game.id, root)
    const path = profileFile(target.root, game.id)
    mock.cli.mockImplementationOnce(async (command: string) => {
      expect(command).toBe('survey')
      expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ gameId: game.id, view })
      return { ok: true, value: singleDraft }
    })
    expect(await call('migrationBatch', game.id, survey(source))).toEqual([{ root, why: null }])
    const { plans: [{ plan }] } = await call('migrationList', game.id)
    rmSync(path)
    mock.cli.mockImplementationOnce(async (command: string, libraryRoot: string, request: MigrationPrepareRequest) => {
      expect(command).toBe('prepare')
      expect(libraryRoot).toBe(target.root)
      expect(request).toMatchObject({ gameId: game.id, sourceRoot: root })
      expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ gameId: game.id, view })
      return { ok: true, value: { preparedAt: '', heads: [], bundle: null } }
    })
    mock.cli.mockResolvedValueOnce({ ok: true, value: { prepared: { heads: [], bundleFiles: null }, results: [] } })
    expect(await call('migrationBatch', game.id, { action: 'execute', plans: [{ root, planId: plan.planId }] })).toEqual([{ root, why: null }])
    expect((await call('migrationList', game.id)).plans[0].plan.entries[0].status).toMatchObject({ state: 'complete' })
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ gameId: game.id, view, version: 1 })
  }
  expect(JSON.parse(readFileSync(profileFile(target.root, 'first'), 'utf8'))).toMatchObject({ gameId: 'first', view: 'top' })
})

it('carries the approved copy’s no-style choice through survey and execution', async () => {
  const game = mock.games[0]
  const root = folder('styled-copy', true)
  const target = library('library-without-styles')
  const settingsPath = join(root, '.workbench', 'settings.json')
  const ref = { styleId: 'ink', version: 1, name: '먹선' }
  mkdirSync(join(root, '.workbench'))
  mkdirSync(join(root, 'art', 'make', 'draft'), { recursive: true })
  writeFileSync(settingsPath, JSON.stringify({ aixelStyle: ref }))
  pick(root)
  await call('migrationPickCopy', game.id, false)
  pick(target.root)
  await call('migrationPickLibrary', game.id, root)
  const { copies: [{ source }] } = await call('migrationList', game.id)
  expect(await call('migrationBatch', game.id, survey(source))).toMatchObject([
    { root, why: expect.stringContaining('화풍 없이 이전') }
  ])
  mock.cli.mockResolvedValueOnce({ ok: true, value: singleDraft })
  expect(await call('migrationBatch', game.id, {
    action: 'survey', copies: [{ source, library: target, withoutStyle: true }]
  })).toEqual([{ root, why: null }])
  const { plans: [{ plan }] } = await call('migrationList', game.id)
  expect(plan.withoutStyle).toBe(true)
  const profile = profileFile(target.root, game.id)
  expect(JSON.parse(readFileSync(profile, 'utf8'))).toHaveProperty('styleRef', null)
  rmSync(profile)
  mock.cli.mockResolvedValueOnce({ ok: false, failed: 'stop after prepare' })
  expect(await call('migrationBatch', game.id, { action: 'execute', plans: [{ root, planId: plan.planId }] })).toEqual([{ root, why: null }])
  expect(JSON.parse(readFileSync(profile, 'utf8'))).toHaveProperty('styleRef', null)
  expect(JSON.parse(readFileSync(settingsPath, 'utf8')).aixelStyle).toEqual(ref)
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
    expect(existsSync(profileFile(target.root, game.id))).toBe(mode === 'game')
  }
  expect((await call('migrationList', other.id)).copies.map(({ source }) => source)).toEqual([{ mode: 'rehearsal', root: rehearsal }])
})

it('lets a confirmed original move into any library linked to its game, not only the first', async () => {
  const game = mock.games[0]
  const first = library('first-library'), second = library('second-library')
  game.aixelLibrary = first.root
  game.aixelExtraLibraries = [second.root]
  await call('migrationConfirmOriginal', game.id)
  pick(second.root)
  await call('migrationPickLibrary', game.id, game.path)
  expect((await call('migrationList', game.id)).copies[0].library).toEqual(second)
})
