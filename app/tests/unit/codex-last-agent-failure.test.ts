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
  record: vi.fn(),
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
  return { recordFailure: h.record, start: h.start, get: (key: string) => h.runs.get(key) ?? null, stop: () => Promise.resolve({ ok: true }),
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
  h.record.mockImplementation((t: AgentTarget, agent: 'codex', reason: string) => {
    const run: AgentRunView = { id: 'failed', key: agentTargetKey(t), target: t, agent, state: 'failed', stopping: false,
      startedAt: '2026-11-15T00:00:00Z', endedAt: '2026-11-15T00:00:00Z', exitCode: null, activity: '', reason, denied: [] }
    h.runs.set(run.key, run); h.update(run); return run
  })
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

describe('last: auto-start failure bookkeeping', () => {
  it('does not occupy slots or retry automatically; a manual run can retry', async () => {
    h.find.mockResolvedValueOnce({ path: null, problem: 'missing fixture' })
    expect(await continueAgent(target(0))).toMatchObject({ state: 'failed' })
    await settle()
    expect(h.record).toHaveBeenCalledTimes(1)
    expect(agentWaiting(target(0))).toBeNull()
    expect(h.start).not.toHaveBeenCalled()
    for (let n = 1; n <= AUTO_RUN_LIMIT; n++) expect(await continueAgent(target(n))).toMatchObject({ state: 'started' })
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT)
    const result = await h.handles.get('agentRunStart')?.(target(0), 'codex')
    expect(result).toEqual({ ok: true, queued: true })
    expect(queuedOf(target(0))).toEqual({ game: 1, total: 1 })
    const first = h.runs.get(agentTargetKey(target(1)))!
    const done = { ...first, state: 'succeeded' as const, endedAt: '2026-11-15T00:00:00Z' }
    h.runs.set(done.key, done)
    h.update(done)
    await settle()
    expect(h.runs.get(agentTargetKey(target(0)))?.state).toBe('running')
    expect(h.record).toHaveBeenCalledTimes(1)
  })
  it('drains beyond a queued start failure instead of blocking the next target', async () => {
    for (let n = 0; n < AUTO_RUN_LIMIT + 2; n++) await continueAgent(target(n))
    h.find.mockResolvedValueOnce({ path: null, problem: 'missing fixture' })
    const first = h.runs.get(agentTargetKey(target(0)))!
    const done = { ...first, state: 'succeeded' as const, endedAt: '2026-11-15T00:00:00Z' }
    h.runs.set(done.key, done); h.update(done); await settle()
    expect(h.record).toHaveBeenCalledTimes(1)
    expect(h.runs.get(agentTargetKey(target(AUTO_RUN_LIMIT)))?.state).toBe('failed')
    expect(h.runs.get(agentTargetKey(target(AUTO_RUN_LIMIT + 1)))?.state).toBe('running')
    expect(agentWaiting(target(AUTO_RUN_LIMIT + 1))).toBeNull()
  })
  it('does not record a manual preflight failure as an automatic failure', async () => {
    h.find.mockResolvedValueOnce({ path: null, problem: 'missing fixture' })
    expect(await h.handles.get('agentRunStart')?.(target(0), 'codex')).toMatchObject({ ok: false })
    expect(h.record).not.toHaveBeenCalled()
    expect(agentWaiting(target(0))).toBeNull()
  })
})
