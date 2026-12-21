import { mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'
import { assetOverview } from '../../src/main/assets/overview'
import { makeTarget } from '../../src/main/maker/agentTarget'
import { registerMakerIpc } from '../../src/main/maker/ipc'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate } from '../../src/main/maker/usecases'
import type { MakerView } from '../../src/shared/contracts/maker'
import { IPC } from '../../src/shared/ipc'
import { copyFinishedRoomTiles, copyLegacyRoomMake, copyRoomExample, legacyRoom, prepareRevisedRoom, registeredRoomPath, roomTiles } from '../fixtures/rooms'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const appDir = fileURLToPath(new URL('../../', import.meta.url))
const mock = vi.hoisted(() => ({ game: '', handlers: new Map<string, (...args: unknown[]) => unknown>() }))
vi.mock('electron', () => ({ app: { getAppPath: () => appDir }, ipcMain: { handle: mock.handlers.set.bind(mock.handlers) } }))
vi.mock('../../src/main/config', () => ({ getGame: () => ({ path: mock.game }), modelChoice: () => ({}) }))
vi.mock('../../src/main/agents/executable', () => ({ toolEnv: async () => process.env }))

const notice = '제작본이 게임보다 새로움 · 게임에 다시 넣으세요'
const call = (channel: string, ...args: unknown[]) => mock.handlers.get(channel)!(null, 'game', legacyRoom, ...args)
const todos = () => makeTarget.collectTodoItems!('game', mock.game, {
  repo: join(appDir, '..'), now: new Date().toISOString(), runOf: () => null, queued: () => null, auto: false
})
const overview = () => assetOverview('game', mock.game, () => null)
const registeredFiles = () => {
  const folder = registeredRoomPath(mock.game, legacyRoom)
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => [join(entry.parentPath, entry.name), readFileSync(join(entry.parentPath, entry.name))])
}

beforeEach(() => {
  mock.game = mkdtempSync(join(tmpdir(), 'wb-map-notice-'))
  copyRoomExample(appDir, mock.game)
  copyLegacyRoomMake(appDir, mock.game)
  registerMakerIpc({ runOf: () => null, waiting: () => null, continueAfterDecision: vi.fn() } as unknown as AgentOrchestrator)
})

afterEach(() => rmSync(mock.game, { recursive: true, force: true }))

const registration = () => (call(IPC.makerGet) as MakerView).registration
const migrate = () => {
  expect(registration()).toMatchObject({ state: 'migrate', approval: expect.any(String) })
  expect(call(IPC.makerRegister, registration()?.approval)).toEqual({ ok: true })
}

it('asks for migration approval and leaves the legacy map exports intact', () => {
  const before = registeredFiles()
  expect(todos()).toEqual([expect.objectContaining({ group: 'review', task: expect.stringContaining('이전') })])
  expect(call(IPC.makerRegister)).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
  expect(registeredFiles()).toEqual(before)
  migrate()
  expect(registeredFiles().filter(([path]) => !String(path).endsWith('/.workbench-registration'))).toEqual(before)
  expect(todos()).toEqual([])
})

function prepareReviewedRevision(state: 'done' | 'needs_review' = 'done') {
  prepareRevisedRoom(mock.game, state)
  const maker = join(mock.game, 'art/make', legacyRoom)
  const map = JSON.parse(readFileSync(join(maker, 'map.json'), 'utf8'))
  writeFileSync(join(maker, '05-map/placement.json'), JSON.stringify({ ...map, terrainEdits: [] }))
}

it.each([false, true])('publishes an approved revision through the finish flow (finish handler: %s)', async (finish) => {
  migrate()
  copyFinishedRoomTiles(appDir, mock.game)
  prepareReviewedRevision('needs_review')
  const before = registeredFiles()
  if (finish) expect(confirmGate(createMakeStore(mock.game), legacyRoom, '05-map', new Date().toISOString())).toMatchObject({ ok: true })
  const result = finish ? await call(IPC.makerFinish) : await call(IPC.makerConfirm, '05-map')
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, register: { ok: true } })
  expect(registeredFiles()).not.toEqual(before)
  expect(registration()?.state).toBe('current')
  expect(todos()).toEqual([])
})

it('puts an unapplied revision in the maker, asset list and Todo until it is registered', () => {
  migrate()
  prepareReviewedRevision()
  expect(registration()?.state).toBe('update')
  expect(overview()).toMatchObject({ makes: expect.arrayContaining([
    expect.objectContaining({ char: legacyRoom, inGame: true })
  ]) })
  expect(todos()).toEqual([expect.objectContaining({ group: 'review', task: notice })])
  expect(call(IPC.makerRegister)).toEqual({ ok: true })
  expect(todos()).toEqual([])
  expect(overview()).toMatchObject({ makes: [], registered: expect.arrayContaining([
    expect.objectContaining({ name: legacyRoom, made: true })
  ]) })
})

it.each(['missing', 'unreadable'])('refuses confirmation if the registered-only tileset atlas is %s', async (problem) => {
  prepareReviewedRevision('needs_review')
  const store = createMakeStore(mock.game)
  const before = store.readDecisions(legacyRoom)
  const atlas = join(registeredRoomPath(mock.game, roomTiles), 'tiles.png')
  if (problem === 'missing') rmSync(atlas)
  else writeFileSync(atlas, 'not a PNG')
  expect(await call(IPC.makerConfirm, '05-map')).toMatchObject({
    ok: false, problems: [{ field: '05-map', message: `타일셋 ${roomTiles}을 다시 완성한 뒤 맵을 확정하세요.` }]
  })
  expect(store.readDecisions(legacyRoom)).toEqual(before)
})
