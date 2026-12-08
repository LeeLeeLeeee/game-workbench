import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../src/main/context'
import type { RunSpec, RunnerOptions } from '../../src/main/agents/runner'
import { AUTO_RUN_LIMIT, DEFAULT_AGENT_SETTINGS, agentTargetKey, type AgentRunView, type AgentSettings, type AgentStartResult, type AgentTarget } from '../../src/shared/agents'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'

// All launches are in-memory doubles. No executable or real agent is called.
const h = vi.hoisted(() => ({
  settings: {} as AgentSettings,
  runs: new Map<string, AgentRunView>(),
  update: (() => undefined) as NonNullable<RunnerOptions['onUpdate']>,
  start: vi.fn<(spec: RunSpec) => AgentStartResult>(),
  find: vi.fn<() => Promise<{ path: string | null; problem: string | null }>>(),
  handles: new Map<string, (...args: unknown[]) => unknown>(),
  deleted: new Set<string>(), removedGames: new Set<string>(), paths: [] as string[], emitted: [] as unknown[]
}))
vi.mock('electron', () => ({ app: { getAppPath: () => '/repo/app', getPath: () => '/user', on: vi.fn(), quit: vi.fn() }, BrowserWindow: { getAllWindows: () => [] }, Notification: { isSupported: () => false } }))
vi.mock('node:fs', async (original) => ({ ...await original<typeof import('node:fs')>(), existsSync: () => true }))
vi.mock('../../src/main/context', () => ({ handle: (name: string, fn: (...args: unknown[]) => unknown) => h.handles.set(name, fn) }))
vi.mock('../../src/main/config', () => ({
  agentSettings: () => h.settings,
  getGame: (id: string) => { if (h.removedGames.has(id)) throw new Error('없는 게임입니다.'); h.paths.push(id); return { path: `/game/${id}` } },
  setAgentSettings: (settings: AgentSettings) => { h.settings = settings }
}))
vi.mock('../../src/main/agents/executable', () => ({ findAgent: () => h.find(), agentEnv: async () => ({}), toolEnv: async () => ({}) }))
vi.mock('../../src/main/agents/runner', () => ({ createAgentRunner: (opts: RunnerOptions) => {
  h.update = opts.onUpdate ?? (() => undefined)
  return { start: h.start, get: (key: string) => h.runs.get(key) ?? null,
    stop: async (key: string) => { const run = h.runs.get(key); if (run) finish(run.target, 'stopped'); return { ok: true } },
    running: () => [...h.runs.values()].filter((r) => r.state === 'running'), log: () => null, stopAll: async () => undefined, killAll: () => undefined,
    // 2026-11-15: an automatic start that fails is kept as a failed run (keepAutoFailure); this fake keeps nothing.
    recordFailure: () => null }
} }))
vi.mock('../../src/main/aixel/migrationFiles', async original => ({ ...await original<typeof import('../../src/main/aixel/migrationFiles')>(), assertMakerWritable: () => undefined }))
vi.mock('../../src/main/maker/commands', () => ({ makeLaunch: (_repo: string, dir: string) => ({ cwd: dir, prompt: 'fixture', dirs: [], edit: [], bash: [] }) }))
vi.mock('../../src/main/maker/store', () => ({ makeDir: (game: string) => `${game}/art/make`, createMakeStore: () => ({ readSpec: () => ({ kind: 'map' }) }) }))
vi.mock('../../src/main/maker/usecases', () => ({ getMake: (_store: unknown, char: string) => h.deleted.has(char) ? null : { spec: { kind: 'map' }, stale: false, job: { sent: true, started: false, steps: [] } } }))
vi.mock('../../src/main/gym/experiments', () => ({ attemptRunLaunch: vi.fn() }))
vi.mock('../../src/main/assets/transfer', () => ({ registerMake: vi.fn() }))
vi.mock('../../src/main/todo', () => ({ createTodo: () => ({ todoList: () => ({ items: [] }) }) }))

let ipc: AgentOrchestrator
let exitListeners: ReturnType<typeof process.listeners>
const target = (n: number, gameId = 'g'): AgentTarget => ({ kind: 'make', gameId, char: `item_${n}` })
const settle = async () => { for (let n = 0; n < 40; n++) await Promise.resolve() }
const call = (name: string, ...args: unknown[]) => h.handles.get(name)?.(...args)
function finish(t: AgentTarget, state: AgentRunView['state'] = 'succeeded'): void {
  const run = h.runs.get(agentTargetKey(t))!
  const ended = { ...run, state, endedAt: '2026-11-15T00:00:00Z' }
  h.runs.set(run.key, ended)
  h.update(ended)
}
/** A fresh main: the orchestrator and its IPC, as main/index.ts makes them. */
async function register(): Promise<void> {
  const { createAgentOrchestrator } = await import('../../src/main/agents/orchestrator')
  const { registerAgentIpc } = await import('../../src/main/agents/ipc')
  const ctx: MainContext = { emit: (_channel, payload) => { h.emitted.push(payload) }, getWindow: () => null }
  ipc = createAgentOrchestrator({ ctx, repoDir: '/repo', userDataDir: '/user', targets: (await import('../../src/main/targets')).defaultTargets(), assetOverview: () => { throw new Error('not used') }, productionProgress: () => undefined })
  registerAgentIpc(ipc)
}
async function fill(total = 6): Promise<void> {
  for (let n = 0; n < total; n++) await ipc.continueAfterDecision(target(n))
}

beforeEach(async () => {
  vi.clearAllMocks(); vi.resetModules()
  h.runs.clear(); h.handles.clear(); h.deleted.clear(); h.removedGames.clear(); h.paths = []; h.emitted = []
  h.settings = { ...DEFAULT_AGENT_SETTINGS, defaultAgent: 'codex', notify: false }
  h.find.mockResolvedValue({ path: '/fake/never-executed', problem: null })
  h.start.mockImplementation((spec) => {
    const run: AgentRunView = { id: `r-${h.start.mock.calls.length}`, key: agentTargetKey(spec.target), target: spec.target,
      agent: 'codex', state: 'running', stopping: false, startedAt: '2026-11-15T00:00:00Z', endedAt: null,
      exitCode: null, activity: '', reason: null, denied: [] }
    h.runs.set(run.key, run)
    return { ok: true, run }
  })
  exitListeners = process.listeners('exit')
  await register()
})
afterEach(() => { for (const listener of process.listeners('exit')) if (!exitListeners.includes(listener)) process.removeListener('exit', listener) })

describe('independent asset queue boundaries', () => {
  it.each(['succeeded', 'failed', 'stopped'] as const)('preserves FIFO after a running target becomes %s', async (state) => {
    await fill()
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT)
    for (let n = 0; n < 3; n++) { finish(target(n), state); await settle() }
    expect(h.start.mock.calls.map(([s]) => s.target)).toEqual(Array.from({ length: 6 }, (_, n) => target(n)))
  })
  it('deduplicates waiting requests and removes stopped or deleted targets without blocking later ones', async () => {
    await fill()
    expect(await ipc.continueAfterDecision(target(4))).toEqual({ state: 'queued', ahead: 1 })
    expect(await call('agentRunStop', target(3))).toEqual({ ok: true })
    h.deleted.add('item_4')
    finish(target(0)); await settle()
    expect(h.start.mock.calls.at(-1)?.[0].target).toEqual(target(5))
    expect(ipc.queuedOf(target(4))).toBeNull()
    expect(h.start).toHaveBeenCalledTimes(4)
  })
  it('frees the next slot when a queued launch fails before a process exists', async () => {
    await fill()
    h.find.mockResolvedValueOnce({ path: null, problem: '실행 파일이 없어졌습니다.' })
    finish(target(0)); await settle()
    expect(h.runs.get(agentTargetKey(target(3)))).toBeUndefined()
    expect(h.start.mock.calls.at(-1)?.[0].target).toEqual(target(4))
  })
  it('does not let a later automatic request overtake an older wait after launch failure', async () => {
    await fill()
    h.find.mockResolvedValueOnce({ path: null, problem: '일시적 실행 실패' })
    finish(target(0)); await settle()
    await ipc.continueAfterDecision(target(6)); await settle()
    expect(h.start.mock.calls.at(-1)?.[0].target).toEqual(target(4))
  })
  it('drops the waiting line immediately when automatic execution is switched off', async () => {
    await fill()
    await call('saveAgentSettings', { ...h.settings, autoContinue: false })
    expect(await ipc.continueAfterDecision(target(9))).toEqual({ state: 'off' })
    expect(ipc.queuedOf(target(3))).toBeNull()
  })
  it('queues repeated manual starts at the concurrency limit', async () => {
    await fill(AUTO_RUN_LIMIT)
    for (let n = AUTO_RUN_LIMIT; n < 20; n++) {
      expect(await call('agentRunStart', target(n), 'codex')).toEqual({ ok: true, queued: true })
    }
    expect(h.start).toHaveBeenCalledTimes(AUTO_RUN_LIMIT)
    for (let n = 0; n < 20 - AUTO_RUN_LIMIT; n++) {
      finish(target(n))
      await settle()
      expect(h.start.mock.calls.at(-1)?.[0].target).toEqual(target(n + AUTO_RUN_LIMIT))
    }
  })
  it('keeps queued targets tied to their game even if another game starts a request', async () => {
    await fill(4)
    await ipc.continueAfterDecision(target(4, 'other'))
    finish(target(0)); await settle()
    expect(h.start.mock.calls.at(-1)?.[0].cwd).toBe('/game/g/art/make/item_3')
    finish(target(1)); await settle()
    expect(h.start.mock.calls.at(-1)?.[0].cwd).toBe('/game/other/art/make/item_4')
  })
  it('skips a removed game without throwing or blocking the next queued game', async () => {
    await fill(4)
    await ipc.continueAfterDecision(target(4, 'other'))
    h.removedGames.add('g')
    expect(() => finish(target(0))).not.toThrow()
    await settle()
    expect(h.start.mock.calls.at(-1)?.[0].target).toEqual(target(4, 'other'))
  })
  it('records that reloading main loses queued targets even while their saved request remains', async () => {
    await fill(4)
    expect(ipc.queuedOf(target(3))).toEqual({ game: 1, total: 1 })
    vi.resetModules()
    await register()
    expect(ipc.queuedOf(target(3))).toBeNull()
    expect(h.deleted.has('item_3')).toBe(false)
  })
})
