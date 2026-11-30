import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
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
import { IPC } from '../../src/shared/ipc'
import { copyRoomExample, legacyRoom, prepareRevisedRoom, registeredRoomPath, roomTiles } from '../fixtures/rooms'

const appDir = fileURLToPath(new URL('../../', import.meta.url))
const mock = vi.hoisted(() => ({ game: '', handlers: new Map<string, (...args: unknown[]) => unknown>() }))
vi.mock('electron', () => ({ app: { getAppPath: () => appDir }, ipcMain: { handle: mock.handlers.set.bind(mock.handlers) } }))
vi.mock('../../src/main/config', () => ({ getGame: () => ({ path: mock.game }), modelChoice: () => ({}) }))
vi.mock('../../src/main/agents/executable', () => ({ toolEnv: async () => process.env }))

const notice = '제작본이 게임보다 새로움 · 다시 넣기는 아직 지원하지 않음'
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
  registerMakerIpc({ runOf: () => null, waiting: () => null, continueAfterDecision: vi.fn() } as unknown as AgentOrchestrator)
})

afterEach(() => rmSync(mock.game, { recursive: true, force: true }))

it.each([false, true])('keeps the room refusal code with the prepare message (finish handler: %s)', async (finish) => {
  prepareRevisedRoom(appDir, mock.game)
  const before = registeredFiles()
  if (finish) expect(confirmGate(createMakeStore(mock.game), legacyRoom, '05-map', new Date().toISOString())).toMatchObject({ ok: true })
  const result = finish ? await call(IPC.makerFinish) : await call(IPC.makerConfirm, '05-map')
  expect(registeredFiles()).toEqual(before)
  expect(result).toMatchObject({ ok: true, register: { ok: false, code: 'room-already-registered',
    message: expect.stringContaining('모든 단계가 끝났습니다.') } })
})

it('reports a confirmed revision in the maker, registered card and Todo notice', async () => {
  prepareRevisedRoom(appDir, mock.game)
  expect(todos()).toEqual([expect.objectContaining({ group: 'review' })])
  await call(IPC.makerConfirm, '05-map')
  expect(call(IPC.makerGet)).toMatchObject({ roomUpdatePending: true })
  expect(overview()).toMatchObject({ makes: [], registered: expect.arrayContaining([
    expect.objectContaining({ name: legacyRoom, made: true, roomUpdatePending: true })
  ]) })
  expect(todos()).toEqual([expect.objectContaining({ group: 'notice', task: notice })])
  expect(todos()[0]).not.toHaveProperty('blockedReason')
})

it('keeps an unchanged export out of the notices after confirmation', async () => {
  prepareRevisedRoom(appDir, mock.game, false)
  const result = await call(IPC.makerConfirm, '05-map')
  expect(result).toMatchObject({ ok: true, register: { ok: false } })
  expect(todos()).toEqual([])
  expect(overview().registered.find((row) => row.name === legacyRoom)?.made).toBe(true)
})

it.each(['missing', 'unreadable'])('refuses confirmation if the registered-only tileset atlas is %s', async (problem) => {
  prepareRevisedRoom(appDir, mock.game)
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
