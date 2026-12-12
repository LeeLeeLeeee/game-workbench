import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainContext } from '../../src/main/context'
import type { RunSpec, RunnerOptions } from '../../src/main/agents/runner'
import { agentTargetKey, DEFAULT_AGENT_SETTINGS, type AgentLocation, type AgentRunView, type AgentSettings, type AgentStartResult, type AgentTarget } from '../../src/shared/agents'

const h = vi.hoisted(() => ({
  settings: {} as AgentSettings,
  current: null as AgentRunView | null,
  update: (() => undefined) as NonNullable<RunnerOptions['onUpdate']>,
  start: vi.fn<(spec: RunSpec) => AgentStartResult>(),
  stop: vi.fn<(key: string) => Promise<void>>(),
  get: vi.fn<(key: string) => AgentRunView | null>(),
  find: vi.fn<() => Promise<AgentLocation>>(),
  env: vi.fn<() => Promise<NodeJS.ProcessEnv>>(),
  getMake: vi.fn(),
  handles: new Map<string, (...args: unknown[]) => unknown>(),
  exec: vi.fn<(exe: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; timeout: number }, callback: (error: Error | null, stdout: string, stderr: string) => void) => void>(),
  register: vi.fn(),
  game: '/test/game with space;$(touch INJECTION)',
}))
vi.mock('electron', () => ({ app: { getAppPath: () => '/repo/app', getPath: () => '/user', on: vi.fn(), quit: vi.fn() }, BrowserWindow: { getAllWindows: () => [] }, Notification: { isSupported: () => false } }))
vi.mock('node:child_process', () => ({ execFile: h.exec }))
vi.mock('node:fs', async (original) => ({ ...await original<typeof import('node:fs')>(), existsSync: () => true }))
vi.mock('../../src/main/context', () => ({ handle: (name: string, fn: (...args: unknown[]) => unknown) => h.handles.set(name, fn) }))
vi.mock('../../src/main/config', () => ({ agentSettings: () => h.settings, getGame: () => ({ path: h.game }), setAgentSettings: vi.fn() }))
vi.mock('../../src/main/agents/executable', async (original) => ({
  pythonToolProblem: (await original<typeof import('../../src/main/agents/executable')>()).pythonToolProblem,
  findAgent: h.find, agentEnv: h.env, toolEnv: () => Promise.resolve({})
}))
vi.mock('../../src/main/agents/runner', () => ({ createAgentRunner: (opts: RunnerOptions) => {
  h.update = opts.onUpdate ?? (() => undefined)
  // 2026-11-15: recordFailure keeps an automatic start that failed as a failed run (keepAutoFailure); this fake keeps nothing.
  return { start: h.start, get: h.get, stop: h.stop, running: () => [], log: () => null, stopAll: async () => undefined, killAll: () => undefined, recordFailure: () => null }
} }))
vi.mock('../../src/main/aixel/migrationFiles', async original => ({ ...await original<typeof import('../../src/main/aixel/migrationFiles')>(), assertMakerWritable: () => undefined }))
vi.mock('../../src/main/maker/commands', () => ({ makeLaunch: () => ({ cwd: '/repo', prompt: 'fixture', dirs: [], edit: [], bash: [] }) }))
vi.mock('../../src/main/maker/store', () => ({ makeDir: (game: string) => `${game}/art/make`, createMakeStore: () => ({ readSpec: () => ({ kind: 'map' }) }) }))
vi.mock('../../src/main/maker/usecases', () => ({ getMake: h.getMake }))
vi.mock('../../src/main/gym/experiments', () => ({ attemptRunLaunch: vi.fn() }))
vi.mock('../../src/main/productionFiles', () => ({ makeDir: (game: string) => `${game}/art/make`, readSpec: () => null }))
vi.mock('../../src/main/assets/transfer', () => ({ registerMake: h.register }))
vi.mock('../../src/main/todo', () => ({ createTodo: () => ({ todoList: () => ({ items: [] }) }) }))
import { registerAgentIpc } from '../../src/main/agents/ipc'
import { createAgentOrchestrator, type AgentOrchestrator } from '../../src/main/agents/orchestrator'
import { finishMake } from '../../src/main/maker/finish'
import { defaultTargets } from '../../src/main/targets'

let serial = 0
let continueAgent: AgentOrchestrator['continueAfterDecision']
let target: AgentTarget
let exitListeners: ReturnType<typeof process.listeners>
const settle = async () => { for (let n = 0; n < 10; n++) await Promise.resolve() }
function view(state: AgentRunView['state']): AgentRunView {
  return { id: `r${serial}`, key: agentTargetKey(target), target, agent: 'codex', state, stopping: false, startedAt: '2026-11-14T08:00:00Z', endedAt: state === 'running' ? null : '2026-11-14T09:00:00Z', exitCode: 0, activity: '', reason: null, denied: [] }
}
function end(state: AgentRunView['state']) { h.current = view(state); h.update(h.current) }

beforeEach(() => {
  vi.clearAllMocks(); h.settings = { ...DEFAULT_AGENT_SETTINGS, defaultAgent: 'codex', notify: false }; h.current = null
  target = { kind: 'make', gameId: 'g', char: `item_${++serial}` }
  h.get.mockImplementation(() => h.current)
  h.start.mockImplementation(() => {
    if (h.current?.state === 'running') return { ok: false, message: '이미 실행 중입니다.' }
    h.current = view('running'); return { ok: true, run: h.current }
  })
  h.stop.mockImplementation(async () => { if (h.current?.state === 'running') end('stopped') })
  h.find.mockResolvedValue({ path: '/fake/never-executed-codex', problem: null }); h.env.mockResolvedValue({})
  h.getMake.mockReturnValue({ spec: { kind: 'map' }, job: { steps: [{ waiting: { id: 'd1', kind: 'confirm' } }] } })
  h.register.mockReturnValue({ ok: true })
  h.exec.mockImplementation((_exe, _args, _opts, callback) => callback(null, '{"stop":"모두 끝났습니다"}', ''))
  exitListeners = process.listeners('exit')
  const ctx: MainContext = { emit: () => undefined, getWindow: () => null }
  const agents = createAgentOrchestrator({ ctx, repoDir: '/repo', userDataDir: '/user', targets: defaultTargets(), assetOverview: () => { throw new Error('not used') }, productionProgress: () => undefined })
  continueAgent = agents.continueAfterDecision
  registerAgentIpc(agents)
})
afterEach(() => { for (const listener of process.listeners('exit')) if (!exitListeners.includes(listener)) process.removeListener('exit', listener) })

describe('independent automatic continuation with no CLI processes', () => {
  it('does nothing when disabled', async () => {
    h.settings.autoContinue = false; expect(await continueAgent(target)).toEqual({ state: 'off' })
    expect(h.find).not.toHaveBeenCalled(); expect(h.start).not.toHaveBeenCalled()
  })
  it('reports missing CLI and never starts a process', async () => {
    h.find.mockResolvedValue({ path: null, problem: 'CLI 없음' })
    expect(await continueAgent(target)).toEqual({ state: 'failed', message: 'CLI 없음' }); expect(h.start).not.toHaveBeenCalled()
  })
  it('coalesces decisions during a live run and restarts at most once when the decision is unhandled', async () => {
    h.current = view('running')
    expect(await continueAgent(target)).toEqual({ state: 'pending' }); expect(await continueAgent(target)).toEqual({ state: 'pending' })
    end('succeeded'); await settle(); expect(h.start).toHaveBeenCalledTimes(1)
    end('succeeded'); await settle(); expect(h.start).toHaveBeenCalledTimes(1)
  })
  it('does not restart after a live run was stopped by the user', async () => {
    h.current = view('running'); await continueAgent(target); end('stopped'); await settle(); expect(h.start).not.toHaveBeenCalled()
  })
  it('does not restart if the decision has already been consumed', async () => {
    h.current = view('running'); await continueAgent(target); h.getMake.mockReturnValue({ spec: { kind: 'map' }, job: { steps: [{ waiting: null }] } })
    end('succeeded'); await settle(); expect(h.start).not.toHaveBeenCalled()
  })
  it('rechecks automatic continuation after asynchronous executable discovery', async () => {
    let release!: (location: AgentLocation) => void
    h.find.mockImplementation(() => new Promise((resolve) => { release = resolve }))
    const pending = continueAgent(target); h.settings.autoContinue = false
    release({ path: '/fake/codex', problem: null }); await pending
    expect(h.start).not.toHaveBeenCalled()
  })
  it('honors Stop pressed while executable discovery is still pending', async () => {
    let release!: (location: AgentLocation) => void
    h.find.mockImplementation(() => new Promise((resolve) => { release = resolve }))
    const pending = continueAgent(target)
    await h.handles.get('agentRunStop')?.(target)
    release({ path: '/fake/codex', problem: null }); await pending
    expect(h.start).not.toHaveBeenCalled()
  })
  it('coalesces rapid confirm/redo calls even before the first run has started', async () => {
    const results = await Promise.all([continueAgent(target), continueAgent(target)])
    expect.soft(results.map((r) => r.state).sort()).toEqual(['pending', 'started'])
    end('succeeded'); await settle()
    expect(h.start.mock.results.filter((r) => r.type === 'return' && r.value.ok)).toHaveLength(2)
  })
})

describe('independent direct prepare orchestration', () => {
  it('uses execFile argv with a single literal path including shell metacharacters', async () => {
    expect(await finishMake('g', 'item')).toEqual({ ok: true })
    expect(h.exec).toHaveBeenCalledWith('python3', ['/repo/tools/map/status.py', 'prepare', `${h.game}/art/make/item`], expect.objectContaining({ cwd: '/repo', timeout: 60_000 }), expect.any(Function))
    expect(h.exec.mock.calls[0][2]).not.toHaveProperty('shell')
  })
  it('does not register stale completed output when prepare exits with an error', async () => {
    h.exec.mockImplementation((_exe, _args, _opts, callback) => callback(new Error('prepare failed'), '', 'Python traceback'))
    expect(await finishMake('g', 'item')).toMatchObject({ ok: false })
    expect(h.register).not.toHaveBeenCalled()
  })
  it('says in plain words when the map tool\'s Python has no Pillow (walk check G3)', async () => {
    h.exec.mockImplementation((_exe, _args, _opts, callback) => callback(new Error('exit 1'), '',
      'Traceback (most recent call last):\n  File "map_terrain.py", line 13, in <module>\n    from PIL import Image\nModuleNotFoundError: No module named \'PIL\''))
    const result = await finishMake('g', 'item')
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('맵 도구를 돌릴 Python에 Pillow가 없습니다') })
    expect(JSON.stringify(result)).not.toContain('ModuleNotFoundError')
  })
  it('preserves registration collision details when prepare succeeded', async () => {
    h.register.mockReturnValue({ ok: false, message: '같은 이름의 에셋이 이미 게임에 들어 있습니다.' })
    expect(await finishMake('g', 'item')).toMatchObject({ ok: false, message: expect.stringContaining('이미') })
  })
})
