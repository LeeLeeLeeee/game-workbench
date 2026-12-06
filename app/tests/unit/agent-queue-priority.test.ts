import { expect, it, vi } from 'vitest'
import { createAgentOrchestrator } from '../../src/main/agents/orchestrator'
import type { RunnerOptions, RunSpec } from '../../src/main/agents/runner'
import { createTargetRegistry } from '../../src/main/agents/targetRegistry'
import { DEFAULT_AGENT_SETTINGS, agentTargetKey, queuePositionLabel, type AgentRunView, type AgentTarget } from '../../src/shared/agents'

const runner = vi.hoisted(() => ({
  runs: new Map<string, AgentRunView>(),
  update: undefined as RunnerOptions['onUpdate'] | undefined,
}))

vi.mock('electron', () => ({}))
vi.mock('../../src/main/config', () => ({
  agentSettings: () => ({ ...DEFAULT_AGENT_SETTINGS, notify: false }),
  getGame: (id: string) => ({ path: `/games/${id}` }),
}))
vi.mock('../../src/main/agents/executable', () => ({
  findAgent: async () => ({ path: '/fake/claude', problem: null }),
  agentEnv: async () => ({}),
}))
vi.mock('../../src/main/agents/runner', () => ({
  createAgentRunner: ({ onUpdate }: RunnerOptions) => {
    runner.update = onUpdate
    return {
      get: (key: string) => runner.runs.get(key),
      running: () => [...runner.runs.values()].filter(run => run.state === 'running'),
      start: ({ target, agent }: RunSpec) => {
        const key = agentTargetKey(target)
        const run: AgentRunView = {
          id: key, key, target, agent, state: 'running', stopping: false,
          startedAt: '2026-11-15T00:00:00Z', endedAt: null, exitCode: null,
          activity: '', reason: null, denied: [],
        }
        runner.runs.set(key, run)
        return { ok: true, run }
      },
    }
  },
}))

const make = (gameId: string, char: string): AgentTarget => ({ kind: 'make', gameId, char })

function makeOrchestrator() {
  runner.runs.clear()
  const targets = createTargetRegistry()
  targets.register({
    kind: 'make',
    buildLaunch: (target, gamePath) => ({
      cwd: `${gamePath}/art/make/${target.char}`, prompt: 'fixture', dirs: [], edit: [], bash: [],
    }),
    wantsAgent: () => true,
    isStillAgentTurn: () => true,
    collectTodoItems: () => [],
  })
  return createAgentOrchestrator({
    ctx: { emit: () => {} }, repoDir: '/repo', userDataDir: '/user', targets,
    assetOverview: () => { throw new Error('Expected to exercise the run queue only') }, productionProgress: () => undefined,
  })
}

function finish(target: AgentTarget) {
  const key = agentTargetKey(target)
  const run = runner.runs.get(key)
  if (!run) throw new Error(`No running fixture for ${key}`)
  const ended: AgentRunView = { ...run, state: 'succeeded', endedAt: '2026-11-15T00:01:00Z', exitCode: 0 }
  runner.runs.set(key, ended)
  runner.update?.(ended)
}

it('queues individual starts after three active runs, and moves a confirmation to the front across games', async () => {
  const agents = makeOrchestrator()
  const active = [make('a', 'archer'), make('b', 'guard'), make('a', 'knight')]
  for (const target of active) {
    expect(await agents.start(target, 'claude')).toMatchObject({ ok: true, run: { state: 'running' } })
  }
  const first = make('a', 'slime')
  const second = make('b', 'beetle')
  const confirmed = make('a', 'bat')
  for (const target of [first, second, confirmed]) {
    expect(await agents.start(target, 'claude')).toEqual({ ok: true, queued: true })
    expect(agents.runOf(target)).toBeNull()
  }
  expect(agents.running()).toBe(3)
  expect(agents.queuedOf(first)).toEqual({ game: 1, total: 1 })
  expect(agents.queuedOf(second)).toEqual({ game: 1, total: 2 })
  expect(agents.queuedOf(confirmed)).toEqual({ game: 2, total: 3 })

  expect(await agents.continueAfterDecision(confirmed, true)).toMatchObject({ state: 'queued' })
  expect(agents.queuedOf(confirmed)).toEqual({ game: 1, total: 1 })
  expect(agents.queuedOf(first)).toEqual({ game: 2, total: 2 })
  const secondPosition = agents.queuedOf(second)
  expect(secondPosition).toEqual({ game: 1, total: 3 })
  if (!secondPosition) throw new Error('Expected the second game to have a waiting job')
  expect(queuePositionLabel(secondPosition)).toBe('이 게임에서 1번째 · 전체 3번째')

  finish(active[0])
  await vi.waitFor(() => expect(agents.runOf(confirmed)?.state).toBe('running'))
  expect(agents.running()).toBe(3)
  expect(agents.queuedOf(confirmed)).toBeNull()
  expect(agents.queuedOf(first)).toEqual({ game: 1, total: 1 })
  expect(agents.queuedOf(second)).toEqual({ game: 1, total: 2 })
})
