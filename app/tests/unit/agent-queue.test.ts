// 2026-11-14: at most AUTO_RUN_LIMIT agents start automatically at once (새 에셋 여러 개); later ones wait as 대기 and
// start in order as runs end. No CLI process is started: the runner is a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../src/main/context'
import type { RunSpec, RunnerOptions } from '../../src/main/agents/runner'
import { AUTO_RUN_LIMIT, agentTargetKey, DEFAULT_AGENT_SETTINGS, type AgentRunView, type AgentSettings, type AgentStartResult, type AgentTarget } from '../../src/shared/agents'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'

const h = vi.hoisted(() => ({
  settings: {} as AgentSettings,
  runs: new Map<string, AgentRunView>(),
  update: (() => undefined) as NonNullable<RunnerOptions['onUpdate']>,
  start: vi.fn<(spec: RunSpec) => AgentStartResult>(),
  handles: new Map<string, (...args: unknown[]) => unknown>(),
  emitted: [] as unknown[]
}))
vi.mock('electron', () => ({ app: { getAppPath: () => '/repo/app', getPath: () => '/user', on: vi.fn(), quit: vi.fn() }, BrowserWindow: { getAllWindows: () => [] }, Notification: { isSupported: () => false } }))
vi.mock('node:fs', async (original) => ({ ...await original<typeof import('node:fs')>(), existsSync: () => true }))
vi.mock('../../src/main/context', () => ({ handle: (name: string, fn: (...args: unknown[]) => unknown) => h.handles.set(name, fn) }))
vi.mock('../../src/main/config', () => ({ agentSettings: () => h.settings, getGame: () => ({ path: '/game' }), setAgentSettings: vi.fn() }))
vi.mock('../../src/main/agents/executable', () => ({ findAgent: () => Promise.resolve({ path: '/fake/agent', problem: null }), agentEnv: () => Promise.resolve({}), toolEnv: () => Promise.resolve({}) }))
vi.mock('../../src/main/agents/runner', () => ({ createAgentRunner: (opts: RunnerOptions) => {
  h.update = opts.onUpdate ?? (() => undefined)
  return { start: h.start, get: (key: string) => h.runs.get(key) ?? null, stop: () => Promise.resolve({ ok: true }),
    running: () => [...h.runs.values()].filter((r) => r.state === 'running'), log: () => null, stopAll: async () => undefined, killAll: () => undefined }
} }))
vi.mock('../../src/main/maker/commands', () => ({ makeLaunch: () => ({ cwd: '/repo', prompt: 'fixture', dirs: [], edit: [], bash: [] }) }))
vi.mock('../../src/main/maker/store', () => ({ makeDir: (game: string) => `${game}/art/make`, createMakeStore: () => ({}) }))
// A saved request no agent has started yet: the agent's turn.
vi.mock('../../src/main/maker/usecases', () => ({ getMake: () => ({ stale: false, job: { sent: true, started: false, steps: [] } }) }))
vi.mock('../../src/main/assets/animation', () => ({ animationRunLaunch: vi.fn() }))
vi.mock('../../src/main/gym/experiments', () => ({ attemptRunLaunch: vi.fn() }))
vi.mock('../../src/main/assets/transfer', () => ({ registerMake: vi.fn() }))
vi.mock('../../src/main/todo', () => ({ createTodo: () => ({ todoList: () => ({ items: [] }) }) }))
type Ipc = AgentOrchestrator
// The line lives in the module: each test loads it fresh.
let continueAgent: Ipc['continueAfterDecision']
let queuedOf: Ipc['queuedOf']

const target = (n: number): AgentTarget => ({ kind: 'make', gameId: 'g', char: `item_${n}` })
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
  const { registerAgentIpc } = await import('../../src/main/agents/ipc')
  const ctx: MainContext = { emit: (_channel, payload) => { h.emitted.push(payload) }, getWindow: () => null }
  const ipc = createAgentOrchestrator({ ctx, repoDir: '/repo', userDataDir: '/user', targets: (await import('../../src/main/targets')).defaultTargets(), assetOverview: () => { throw new Error('not used') } })
  continueAgent = ipc.continueAfterDecision
  queuedOf = ipc.queuedOf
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
    expect(queuedOf(target(AUTO_RUN_LIMIT + 1))).toBe(1)
    // The screens are told: a target joining the line changes no file.
    expect(h.emitted).toContainEqual({ gameId: 'g', scope: 'maker' })
    end(target(0))
    await settle()
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT + 1)
    expect(h.start.mock.calls.at(-1)?.[0].target).toEqual(target(AUTO_RUN_LIMIT))
    expect(queuedOf(target(AUTO_RUN_LIMIT + 1))).toBe(0)
  })

  it('멈추기 on a waiting target takes it out of line; 자동 이어서 실행 turned off drops the line', async () => {
    for (let n = 0; n < AUTO_RUN_LIMIT + 2; n++) await continueAgent(target(n))
    const otherGame = { ...target(AUTO_RUN_LIMIT + 1), gameId: 'other' }
    await continueAgent(otherGame)
    h.emitted = []
    expect(await h.handles.get('agentRunStop')?.(target(AUTO_RUN_LIMIT))).toEqual({ ok: true })
    expect(queuedOf(target(AUTO_RUN_LIMIT))).toBeNull()
    expect(queuedOf(target(AUTO_RUN_LIMIT + 1))).toBe(0)
    expect(queuedOf(otherGame)).toBe(1)
    expect(h.emitted).toContainEqual({ gameId: 'other', scope: 'maker' })
    h.settings = { ...h.settings, autoContinue: false }
    end(target(0))
    await settle()
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT)
    expect(queuedOf(target(AUTO_RUN_LIMIT + 1))).toBeNull()
  })
})
