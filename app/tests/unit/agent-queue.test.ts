// 2026-11-14: at most AUTO_RUN_LIMIT agents start automatically at once (새 에셋 여러 개); later ones wait as 대기 and
// start in order as runs end. No CLI process is started: the runner is a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../src/main/context'
import type { RunSpec, RunnerOptions } from '../../src/main/agents/runner'
import { AUTO_RUN_LIMIT, agentTargetKey, DEFAULT_AGENT_SETTINGS, type AgentRunView, type AgentSettings, type AgentStartResult, type AgentTarget } from '../../src/shared/agents'
import type { TodoItem } from '../../src/shared/todo'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'
import type { QueuedMakeDecision } from '../../src/main/agents/targetRegistry'

const h = vi.hoisted(() => ({
  settings: {} as AgentSettings,
  todo: [] as TodoItem[],
  decisions: new Map<string, QueuedMakeDecision | null>(),
  lastDecision: vi.fn(),
  findAgent: vi.fn<() => Promise<{ path: string | null; problem: string | null }>>(),
  recordFailure: vi.fn(),
  runs: new Map<string, AgentRunView>(),
  update: (() => undefined) as NonNullable<RunnerOptions['onUpdate']>,
  start: vi.fn<(spec: RunSpec) => AgentStartResult>(),
  handles: new Map<string, (...args: unknown[]) => unknown>(),
  emitted: [] as unknown[]
}))
vi.mock('electron', () => ({ app: { getAppPath: () => '/repo/app', getPath: () => '/user', on: vi.fn(), quit: vi.fn() }, BrowserWindow: { getAllWindows: () => [] }, Notification: { isSupported: () => false } }))
vi.mock('node:fs', async (original) => ({ ...await original<typeof import('node:fs')>(), existsSync: () => true }))
vi.mock('../../src/main/context', () => ({ handle: (name: string, fn: (...args: unknown[]) => unknown) => h.handles.set(name, fn) }))
vi.mock('../../src/main/config', () => ({ agentSettings: () => h.settings, getGame: () => ({ path: '/game' }), setAgentSettings: (settings: AgentSettings) => { h.settings = settings } }))
vi.mock('../../src/main/agents/executable', () => ({ findAgent: h.findAgent, agentEnv: () => Promise.resolve({}), toolEnv: () => Promise.resolve({}) }))
vi.mock('../../src/main/agents/runner', () => ({ createAgentRunner: (opts: RunnerOptions) => {
  h.update = opts.onUpdate ?? (() => undefined)
  return { start: h.start, recordFailure: h.recordFailure, get: (key: string) => h.runs.get(key) ?? null, stop: () => Promise.resolve({ ok: true }),
    running: () => [...h.runs.values()].filter((r) => r.state === 'running'), log: () => null, stopAll: async () => undefined, killAll: () => undefined }
} }))
vi.mock('../../src/main/aixel/migrationFiles', async original => ({ ...await original<typeof import('../../src/main/aixel/migrationFiles')>(), assertMakerWritable: () => undefined }))
vi.mock('../../src/main/maker/commands', () => ({ makeLaunch: () => ({ cwd: '/repo', prompt: 'fixture', dirs: [], edit: [], bash: [] }) }))
vi.mock('../../src/main/maker/store', () => ({ makeDir: (game: string) => `${game}/art/make`, createMakeStore: () => ({ readSpec: () => ({ kind: 'map' }) }) }))
// A saved request no agent has started yet: the agent's turn.
vi.mock('../../src/main/maker/usecases', () => ({ getMake: () => ({ spec: { kind: 'map' }, stale: false, job: { sent: true, started: false, steps: [] } }) }))
vi.mock('../../src/main/gym/experiments', () => ({ attemptRunLaunch: () => ({ cwd: '/repo', prompt: 'fixture', dirs: [], edit: [], bash: [] }) }))
vi.mock('../../src/main/assets/transfer', () => ({ registerMake: vi.fn() }))
vi.mock('../../src/main/todo', () => ({ createTodo: () => ({ todoList: (gameId: string) => ({ items: h.todo.filter((item) => item.target.gameId === gameId) }) }) }))
type Ipc = AgentOrchestrator
// The line lives in the module: each test loads it fresh.
let continueAgent: Ipc['continueAfterDecision']
let queuedOf: Ipc['queuedOf']
let shutdown: Ipc['shutdown']

const target = (n: number): AgentTarget => ({ kind: 'make', gameId: 'g', char: `room_${n}` })
const settle = async () => { for (let n = 0; n < 20; n++) await Promise.resolve() }
function end(t: AgentTarget): void {
  const run = h.runs.get(agentTargetKey(t))!
  const ended = { ...run, state: 'succeeded' as const, endedAt: '2026-11-14T09:00:00Z' }
  h.runs.set(run.key, ended)
  h.update(ended)
}
let exitListeners: ReturnType<typeof process.listeners>

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  const { createAgentOrchestrator } = await import('../../src/main/agents/orchestrator')
  const { makeTarget } = await import('../../src/main/maker/agentTarget')
  h.lastDecision.mockImplementation((t: AgentTarget) => {
    const decision = h.decisions.get(agentTargetKey(t))
    return decision ? { id: decision.decisionId, at: decision.decisionAt } : undefined
  })
  vi.spyOn(makeTarget, 'lastDecision').mockImplementation(h.lastDecision)
  vi.spyOn(makeTarget, 'isStillAgentTurn').mockImplementation((target) => Boolean(h.decisions.get(agentTargetKey(target))))
  vi.spyOn(makeTarget, 'manualMakeRun').mockImplementation((target) => {
    const key = agentTargetKey(target)
    return h.decisions.has(key) ? h.decisions.get(key)! : h.todo.some((item) => item.key === key && item.enqueueable) ? 'first' : null
  })
  const { registerAgentIpc } = await import('../../src/main/agents/ipc')
  const ctx: MainContext = { emit: (_channel, payload) => { h.emitted.push(payload) }, getWindow: () => null }
  const ipc = createAgentOrchestrator({ ctx, repoDir: '/repo', userDataDir: '/user', targets: (await import('../../src/main/targets')).defaultTargets(), assetOverview: () => { throw new Error('not used') }, productionProgress: () => undefined })
  continueAgent = ipc.continueAfterDecision
  queuedOf = ipc.queuedOf
  shutdown = ipc.shutdown
  h.todo = []
  h.decisions.clear()
  h.findAgent.mockReset().mockResolvedValue({ path: '/fake/agent', problem: null })
  h.runs.clear()
  h.emitted = []
  h.settings = { ...DEFAULT_AGENT_SETTINGS, defaultAgent: 'codex', notify: false }
  h.start.mockImplementation((spec) => {
    const run: AgentRunView = { id: `r-${spec.target.kind === 'make' ? spec.target.char : ''}`, key: agentTargetKey(spec.target), target: spec.target, agent: 'codex', state: 'running', stopping: false,
      startedAt: '2026-11-14T08:00:00Z', endedAt: null, exitCode: null, activity: '', reason: null, denied: [] }
    h.runs.set(run.key, run)
    return { ok: true, run }
  })
  exitListeners = process.listeners('exit')
  registerAgentIpc(ipc)
})
afterEach(() => { for (const listener of process.listeners('exit')) if (!exitListeners.includes(listener)) process.removeListener('exit', listener) })

it('refreshes maker todo as soon as a running agent reports a new warning', async () => {
  const make = target(0)
  expect(await continueAgent(make)).toEqual({ state: 'started' })
  const active = h.runs.get(agentTargetKey(make))!
  h.emitted = []
  const warning = { ...active, warning: '허용된 도구가 아닙니다' }
  h.update(warning)
  h.update({ ...warning, activity: '실행 기록 읽는 중' })
  expect(h.emitted).toContainEqual(warning)
  expect(h.emitted.filter((event) => (event as { scope?: string }).scope === 'maker'))
    .toEqual([{ gameId: 'g', scope: 'maker' }])
  h.emitted = []
  h.update({ ...warning, denied: ['Bash: ls'] })
  expect(h.emitted).toContainEqual({ gameId: 'g', scope: 'maker' })
})

describe('automatic runs over the limit wait in line', () => {
  it('starts the first AUTO_RUN_LIMIT, queues the rest in order and starts them as runs end', async () => {
    const results = []
    for (let n = 0; n < AUTO_RUN_LIMIT + 2; n++) results.push(await continueAgent(target(n)))
    expect(results.slice(0, AUTO_RUN_LIMIT)).toEqual(Array(AUTO_RUN_LIMIT).fill({ state: 'started' }))
    expect(results.slice(AUTO_RUN_LIMIT)).toEqual([{ state: 'queued', ahead: 0 }, { state: 'queued', ahead: 1 }])
    expect(queuedOf(target(AUTO_RUN_LIMIT + 1))).toEqual({ game: 2, total: 2 })
    // The screens are told: a target joining the line changes no file.
    expect(h.emitted).toContainEqual({ gameId: 'g', scope: 'maker' })
    // A later maker stage can get its automatic turn even though it cannot be batched by hand.
    h.todo = [{ ...idle(target(AUTO_RUN_LIMIT)), enqueueable: false }]
    end(target(0))
    await settle()
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT + 1)
    expect(h.start.mock.calls.at(-1)?.[0].target).toEqual(target(AUTO_RUN_LIMIT))
    expect(queuedOf(target(AUTO_RUN_LIMIT + 1))).toEqual({ game: 1, total: 1 })
  })

  it('starts nothing more once the app is quitting', async () => {
    for (let n = 0; n < AUTO_RUN_LIMIT + 1; n++) await continueAgent(target(n))
    h.todo = [idle(target(AUTO_RUN_LIMIT))]
    await continueAgent(target(0)) // decided again while it runs
    h.decisions.set(agentTargetKey(target(0)), { decisionId: 'd2', decisionAt: '2026-11-14T08:30:00Z', stepId: '01-design', nextStepId: '02-pixel' })
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT)
    await shutdown()
    end(target(0))
    end(target(1))
    await settle()
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT)
  })

  it('멈추기 on a waiting target takes it out of line; 자동 이어서 실행 turned off drops the line', async () => {
    for (let n = 0; n < AUTO_RUN_LIMIT + 2; n++) await continueAgent(target(n))
    const otherGame = { ...target(AUTO_RUN_LIMIT + 1), gameId: 'other' }
    await continueAgent(otherGame)
    h.emitted = []
    expect(await h.handles.get('agentRunStop')?.(target(AUTO_RUN_LIMIT))).toEqual({ ok: true })
    expect(queuedOf(target(AUTO_RUN_LIMIT))).toBeNull()
    expect(queuedOf(target(AUTO_RUN_LIMIT + 1))).toEqual({ game: 1, total: 1 })
    expect(queuedOf(otherGame)).toEqual({ game: 1, total: 2 })
    expect(h.emitted).toContainEqual({ gameId: 'other', scope: 'maker' })
    h.settings = { ...h.settings, autoContinue: false }
    end(target(0))
    await settle()
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT)
    expect(queuedOf(target(AUTO_RUN_LIMIT + 1))).toBeNull()
  })
})

const anotherRoom = (n: number, gameId = 'g'): AgentTarget => ({ kind: 'make', gameId, char: `other_room_${n}` })
const idle = (target: AgentTarget): TodoItem => ({ key: agentTargetKey(target), target, group: 'idle', enqueueable: true, title: '', task: '', run: null, updatedAt: '' })
const enqueue = (gameId: string, targets: AgentTarget[]) => h.handles.get('agentRunEnqueue')?.(gameId, targets)
const startedTargets = () => h.start.mock.calls.map(([spec]) => spec.target)

describe('first runs queued by hand', () => {
  it('starts up to three with auto-run off and refills in order as runs end', async () => {
    h.settings = { ...h.settings, autoContinue: false }
    const experiment: AgentTarget = { kind: 'experiment', gameId: 'g', experiment: 'fx', attempt: 'first' }
    const motions = [anotherRoom(1), target(0), anotherRoom(2), experiment, anotherRoom(3)]
    h.todo = motions.map(idle)
    expect(enqueue('g', motions)).toEqual({ ok: true, accepted: 5 })
    expect(enqueue('g', motions)).toMatchObject({ ok: false })
    await settle()
    expect(startedTargets()).toEqual(motions.slice(0, 3))
    expect(queuedOf(motions[3])).toEqual({ game: 1, total: 1 })
    expect(queuedOf(motions[4])).toEqual({ game: 2, total: 2 })
    expect(h.emitted).toContainEqual({ gameId: 'g', scope: 'gym' })
    expect(await h.handles.get('agentRunStart')?.(experiment, 'codex')).toMatchObject({ ok: false })
    h.emitted = []
    for (let n = 0; n < 2; n++) {
      end(motions[n])
      await settle()
      expect(startedTargets()).toEqual(motions.slice(0, 4 + n))
      expect(queuedOf(motions[4])).toEqual(n === 0 ? { game: 1, total: 1 } : null)
    }
    expect(h.emitted).toContainEqual({ gameId: 'g', scope: 'gym' })
  })

  it('keeps manual waits and tells their games when turning off auto-run changes their positions', async () => {
    const running = [0, 1, 2].map(target)
    for (const make of running) await continueAgent(make)
    const automatic = target(3)
    expect(await continueAgent(automatic)).toEqual({ state: 'queued', ahead: 0 })
    const motions = [anotherRoom(1, 'other'), anotherRoom(2, 'other')]
    h.todo = motions.map(idle)
    expect(enqueue('other', motions)).toEqual({ ok: true, accepted: 2 })
    expect(queuedOf(motions[0])).toEqual({ game: 1, total: 2 })
    h.emitted = []
    await h.handles.get('saveAgentSettings')?.({ ...h.settings, autoContinue: false })
    expect(queuedOf(automatic)).toBeNull()
    expect(queuedOf(motions[0])).toEqual({ game: 1, total: 1 })
    expect(queuedOf(motions[1])).toEqual({ game: 2, total: 2 })
    expect(h.emitted).toContainEqual({ gameId: 'other', scope: 'maker' })
    expect(await h.handles.get('agentRunStart')?.(motions[0], 'codex')).toMatchObject({ ok: false })
    end(running[0])
    await settle()
    expect(startedTargets()).toEqual([...running, motions[0]])
    expect(queuedOf(motions[1])).toEqual({ game: 1, total: 1 })
  })

  it('skips a now-ineligible manual entry when its turn comes and starts the following one', async () => {
    h.settings = { ...h.settings, autoContinue: false }
    const running = [anotherRoom(0), target(1), target(2)]
    const changed = anotherRoom(3)
    const next = target(4)
    const items = [...running, changed, next]
    h.todo = items.map(idle)
    expect(enqueue('g', items)).toEqual({ ok: true, accepted: items.length })
    await settle()
    expect(startedTargets()).toEqual(running)
    h.todo = h.todo.map((row) => row.key === agentTargetKey(changed) ? { ...row, group: 'stopped', enqueueable: false } : row)
    end(running[0])
    await settle()
    expect(startedTargets()).toEqual([...running, next])
    expect(queuedOf(changed)).toBeNull()
    expect(h.recordFailure).not.toHaveBeenCalled()
  })

  it('lets an individual maker start replace its automatic wait in line', async () => {
    for (let n = 0; n < AUTO_RUN_LIMIT; n++) await continueAgent(target(n))
    const automatic = target(AUTO_RUN_LIMIT)
    h.todo = [{ ...idle(automatic), enqueueable: false }]
    expect(await continueAgent(automatic)).toEqual({ state: 'queued', ahead: 0 })
    expect(await h.handles.get('agentRunStart')?.(automatic, 'codex')).toEqual({ ok: true, queued: true })
    expect(queuedOf(automatic)).toEqual({ game: 1, total: 1 })
    expect(startedTargets()).toHaveLength(AUTO_RUN_LIMIT)
    end(target(0))
    await settle()
    expect(queuedOf(automatic)).toBeNull()
    expect(startedTargets().at(-1)).toEqual(automatic)
  })

  it('rechecks todo and records a failed deferred start but not a cancelled start', async () => {
    h.settings = { ...h.settings, autoContinue: false }
    const [first, second] = [anotherRoom(1), anotherRoom(2)]
    const foreign = anotherRoom(3, 'other')
    const stopped = anotherRoom(4)
    h.todo = [idle(first), idle(second), idle(foreign), { ...idle(stopped), group: 'stopped', enqueueable: false }, { ...idle(target(0)), enqueueable: false }]
    let respond: (result: { path: null; problem: string }) => void = () => undefined
    h.findAgent.mockImplementationOnce(() => new Promise((resolve) => { respond = resolve }))
      .mockResolvedValueOnce({ path: null, problem: '실행 파일 없음' })
    expect(enqueue('g', [first, first, second, foreign, stopped, target(0), anotherRoom(5)])).toEqual({ ok: true, accepted: 2 })
    expect(await h.handles.get('agentRunStop')?.(first)).toEqual({ ok: true })
    respond({ path: null, problem: '실행 파일 없음' })
    await settle()
    expect(h.findAgent).toHaveBeenCalledTimes(2)
    expect(h.recordFailure).toHaveBeenCalledExactlyOnceWith(second, 'codex', '에이전트를 시작하지 못했습니다: 실행 파일 없음', undefined)
  })
})

const continuation = (id = 'd1'): QueuedMakeDecision => ({
  decisionId: id, decisionAt: '2026-11-14T09:00:00Z', stepId: '01-design', nextStepId: '02-pixel'
})

async function queueContinuation() {
  h.settings = { ...h.settings, autoContinue: false }
  const running = [anotherRoom(0), anotherRoom(1), anotherRoom(2)]
  const make = target(3)
  const next = anotherRoom(4)
  h.decisions.set(agentTargetKey(make), continuation())
  h.todo = [...running, make, next].map(idle)
  expect(enqueue('g', [...running, make, next])).toEqual({ ok: true, accepted: 5 })
  await settle()
  expect(startedTargets()).toEqual(running)
  expect(queuedOf(make)).toEqual({ game: 1, total: 1 })
  return { running, make, next }
}

describe('maker continuations queued by hand', () => {
  it('skips an entry with a different decision at the front even if the new decision qualifies', async () => {
    const { running, make, next } = await queueContinuation()
    h.decisions.set(agentTargetKey(make), continuation('d2'))
    end(running[0])
    await settle()
    expect(startedTargets()).toEqual([...running, next])
    expect(h.recordFailure).not.toHaveBeenCalled()
  })

  it.each([true, false])('skips a changed decision during preparation (executable found: %s)', async (found) => {
    const { running, make, next } = await queueContinuation()
    let respond: (result: { path: string | null; problem: string | null }) => void = () => undefined
    h.findAgent.mockImplementationOnce(() => new Promise((resolve) => { respond = resolve }))
    end(running[0])
    expect(await h.handles.get('agentWaiting')?.(make)).toBe('starting')
    h.decisions.set(agentTargetKey(make), continuation('d2'))
    respond(found ? { path: '/fake/agent', problem: null } : { path: null, problem: '실행 파일 없음' })
    await settle()
    expect(startedTargets()).toEqual([...running, next])
    expect(h.recordFailure).not.toHaveBeenCalled()
  })

  it('records a preparation failure against the unchanged saved decision', async () => {
    const { running, make, next } = await queueContinuation()
    h.findAgent.mockResolvedValueOnce({ path: null, problem: '실행 파일 없음' })
    end(running[0])
    await settle()
    expect(startedTargets()).toEqual([...running, next])
    const { decisionId: id, decisionAt: at } = continuation()
    expect(h.recordFailure).toHaveBeenCalledExactlyOnceWith(make, 'codex', '에이전트를 시작하지 못했습니다: 실행 파일 없음', { id, at })
  })
})


describe('automatic continuation with a manual maker entry', () => {
  it('honors a valid manual entry once even after auto-run is turned on', async () => {
    const { running, make, next } = await queueContinuation()
    await h.handles.get('saveAgentSettings')?.({ ...h.settings, autoContinue: true })
    expect(await continueAgent(make)).toEqual({ state: 'queued', ahead: 0 })
    expect(queuedOf(next)).toEqual({ game: 2, total: 2 })
    end(running[0])
    await settle()
    expect(startedTargets()).toEqual([...running, make])
    expect(h.start.mock.calls.at(-1)?.[0].decision?.id).toBe('d1')
    expect(queuedOf(next)).toEqual({ game: 1, total: 1 })
    end(running[1])
    await settle()
    expect(startedTargets()).toEqual([...running, make, next])
  })

  it('replaces a stale manual wait with the later decision at the end of the automatic line', async () => {
    const { running, make, next } = await queueContinuation()
    await h.handles.get('saveAgentSettings')?.({ ...h.settings, autoContinue: true })
    h.decisions.set(agentTargetKey(make), continuation('d2'))
    expect(await continueAgent(make)).toEqual({ state: 'queued', ahead: 1 })
    expect(queuedOf(next)).toEqual({ game: 1, total: 1 })
    end(running[0])
    await settle()
    expect(startedTargets()).toEqual([...running, next])
    end(running[1])
    await settle()
    expect(startedTargets()).toEqual([...running, next, make])
    expect(h.start.mock.calls.at(-1)?.[0].decision?.id).toBe('d2')
  })

  it('gives a decision saved during preparation a new automatic turn', async () => {
    const { running, make, next } = await queueContinuation()
    let respond: (result: { path: string; problem: null }) => void = () => undefined
    h.findAgent.mockImplementationOnce(() => new Promise((resolve) => { respond = resolve }))
    end(running[0])
    await h.handles.get('saveAgentSettings')?.({ ...h.settings, autoContinue: true })
    h.decisions.set(agentTargetKey(make), continuation('d2'))
    expect(await continueAgent(make)).toEqual({ state: 'pending' })
    respond({ path: '/fake/agent', problem: null })
    await settle()
    expect(startedTargets()).toEqual([...running, next])
    expect(queuedOf(make)).toEqual({ game: 1, total: 1 })
    expect(h.recordFailure).not.toHaveBeenCalled()
    end(running[1])
    await settle()
    expect(startedTargets()).toEqual([...running, next, make])
    expect(h.start.mock.calls.at(-1)?.[0].decision?.id).toBe('d2')
  })
})
