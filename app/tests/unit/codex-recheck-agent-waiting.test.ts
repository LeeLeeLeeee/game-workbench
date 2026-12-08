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
  find: vi.fn(), emitted: [] as unknown[]
}))
vi.mock('electron', () => ({ app: { getAppPath: () => '/repo/app', getPath: () => '/user', on: vi.fn(), quit: vi.fn() }, BrowserWindow: { getAllWindows: () => [] }, Notification: { isSupported: () => false } }))
vi.mock('node:fs', async (original) => ({ ...await original<typeof import('node:fs')>(), existsSync: () => true }))
vi.mock('../../src/main/context', () => ({ handle: (name: string, fn: (...args: unknown[]) => unknown) => h.handles.set(name, fn) }))
vi.mock('../../src/main/config', () => ({ agentSettings: () => h.settings, getGame: () => ({ path: '/game' }), setAgentSettings: vi.fn() }))
vi.mock('../../src/main/agents/executable', () => ({ findAgent: h.find, agentEnv: () => Promise.resolve({}), toolEnv: () => Promise.resolve({}) }))
vi.mock('../../src/main/agents/runner', () => ({ createAgentRunner: (opts: RunnerOptions) => {
  h.update = opts.onUpdate ?? (() => undefined)
  return { start: h.start, get: (key: string) => h.runs.get(key) ?? null, stop: () => Promise.resolve({ ok: true }),
    running: () => [...h.runs.values()].filter((r) => r.state === 'running'), log: () => null, stopAll: async () => undefined, killAll: () => undefined }
} }))
vi.mock('../../src/main/aixel/migrationFiles', async original => ({ ...await original<typeof import('../../src/main/aixel/migrationFiles')>(), assertMakerWritable: () => undefined }))
vi.mock('../../src/main/maker/commands', () => ({ makeLaunch: () => ({ cwd: '/repo', prompt: 'fixture', dirs: [], edit: [], bash: [] }) }))
vi.mock('../../src/main/maker/store', () => ({ makeDir: (game: string) => `${game}/art/make`, createMakeStore: () => ({ readSpec: () => ({ kind: 'map' }) }) }))
// A saved request no agent has started yet: the agent's turn.
vi.mock('../../src/main/maker/usecases', () => ({ getMake: () => ({ spec: { kind: 'map' }, stale: false, job: { sent: true, started: false, steps: [] } }) }))
vi.mock('../../src/main/gym/experiments', () => ({ attemptRunLaunch: vi.fn() }))
vi.mock('../../src/main/assets/transfer', () => ({ registerMake: vi.fn() }))
vi.mock('../../src/main/todo', () => ({ createTodo: () => ({ todoList: () => ({ items: [] }) }) }))
type Ipc = AgentOrchestrator
// The line lives in the module: each test loads it fresh.
let continueAgent: Ipc['continueAfterDecision']
let queuedOf: Ipc['queuedOf']
let agentWaiting: Ipc['waiting']

const target = (n: number): AgentTarget => ({ kind: 'make', gameId: 'g', char: `item_${n}` })
const settle = async () => { for (let n = 0; n < 20; n++) await Promise.resolve() }
let exitListeners: ReturnType<typeof process.listeners>

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  const { createAgentOrchestrator } = await import('../../src/main/agents/orchestrator')
  const { registerAgentIpc } = await import('../../src/main/agents/ipc')
  const ctx: MainContext = { emit: (_channel, payload) => { h.emitted.push(payload) }, getWindow: () => null }
  const ipc = createAgentOrchestrator({ ctx, repoDir: '/repo', userDataDir: '/user', targets: (await import('../../src/main/targets')).defaultTargets(), assetOverview: () => { throw new Error('not used') }, productionProgress: () => undefined })
  continueAgent = ipc.continueAfterDecision
  queuedOf = ipc.queuedOf
  agentWaiting = ipc.waiting
  h.find.mockResolvedValue({ path: '/fake/agent', problem: null })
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

describe('recheck 3: actual waiting bookkeeping', () => {
  it('tracks queued targets separately and releases them immediately on cancellation', async () => {
    for (let n = 0; n < AUTO_RUN_LIMIT + 1; n++) await continueAgent(target(n))
    expect(agentWaiting(target(AUTO_RUN_LIMIT))).toBe('queued')
    expect(agentWaiting(target(20))).toBeNull()
    await h.handles.get('agentRunStop')?.(target(AUTO_RUN_LIMIT))
    expect(agentWaiting(target(AUTO_RUN_LIMIT))).toBeNull()
  })
  it.each(['succeeded', 'failed'] as const)('has no stale waiting state immediately after %s', async (state) => {
    await continueAgent(target(0))
    const run = h.runs.get(agentTargetKey(target(0)))!
    const done = { ...run, state, endedAt: '2026-11-15T00:00:00Z' }
    h.runs.set(run.key, done); h.update(done)
    expect(agentWaiting(target(0))).toBeNull()
    expect(agentWaiting(target(1))).toBeNull()
    await settle()
    expect(agentWaiting(target(0))).toBeNull()
  })
  it('protects an executable lookup, then releases it once cancellation settles', async () => {
    let resolve!: (value: { path: string; problem: null }) => void
    h.find.mockReturnValueOnce(new Promise((r) => { resolve = r }))
    const run = continueAgent(target(0))
    expect(agentWaiting(target(0))).toBe('starting')
    await h.handles.get('agentRunStop')?.(target(0))
    // Lookup still owns the target until its pending work finishes.
    expect(agentWaiting(target(0))).toBe('starting')
    resolve({ path: '/fake/agent', problem: null }); await run
    expect(agentWaiting(target(0))).toBeNull()
    expect(h.start).not.toHaveBeenCalled()
  })
})
