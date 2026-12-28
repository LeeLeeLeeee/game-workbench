// 2026-11-15 real agent run follow-ups: an automatic start that failed is kept as the asset's failed run (no retry), a
// run older than the decision now waiting no longer blocks 할 일, wording while queued or while the agent takes up a
// decision, the game list's 확인 count is 할 일's, and the kind is not repeated in an asset's header.
// No CLI process is started: the executable lookup fails or is never reached.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { agentTargetKey, DEFAULT_AGENT_SETTINGS, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { newSpec } from '../../src/shared/maker/spec'
import { currentStage, makerStages, stageTask } from '../../src/shared/maker/stages'
import { MAP_STEPS, type StepId } from '../../src/shared/maker/steps'
import { newManifest } from './fixtures/maker/v3'

const h = vi.hoisted(() => ({
  dir: '', handles: new Map<string, (...args: unknown[]) => unknown>(),
  find: vi.fn<() => Promise<{ path: string | null; problem: string | null }>>()
}))
vi.mock('electron', () => ({
  app: { getAppPath: () => join(__dirname, '..', '..'), getPath: () => h.dir, on: vi.fn(), quit: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] }, Notification: { isSupported: () => false }, dialog: {}, shell: {}, ipcMain: { handle: vi.fn() }
}))
vi.mock('../../src/main/context', () => ({ handle: (name: string, fn: (...args: unknown[]) => unknown) => h.handles.set(name, fn) }))
vi.mock('../../src/main/watch', () => ({ syncWatchers: vi.fn() }))
vi.mock('../../src/main/agents/executable', () => ({ findAgent: () => h.find(), agentEnv: async () => ({}), toolEnv: async () => ({}) }))

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
const ago = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString()
let game = ''
const target = (char: string): AgentTarget => ({ kind: 'make', gameId: 'g', char })

/** A room made up to `at` (done before it), as the agent leaves it (todo-review.test.ts). */
function maker(name: string, at: StepId, state: StepRecord['state'], updatedAt: string): void {
  const spec = newSpec(name, { kind: 'map', map: { view: 'side', size: [16, 12], tileSize: 16, description: '동굴', tilesets: [], props: [] } }, updatedAt)
  if (!spec.ok) throw new Error('bad fixture')
  const dir = join(game, 'art/make', name)
  mkdirSync(join(dir, 'requests'), { recursive: true })
  mkdirSync(join(dir, '01-design'), { recursive: true })
  const bytes = JSON.stringify(spec.value)
  writeFileSync(join(dir, 'spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), char: name, specSha256: sha(bytes), steps: MAP_STEPS.map((s) => ({ id: s.id, file: s.file, gate: s.gate !== null, outDir: s.outDir })) })
  writeFileSync(join(dir, 'requests/manifest.json'), manifest)
  const index = MAP_STEPS.findIndex((s) => s.id === at)
  const status: StatusFile = { version: 1, char: name, updatedAt, manifestSha256: sha(manifest), steps: Object.fromEntries(MAP_STEPS.map((s, i): [string, StepRecord] => [s.id, {
    state: i < index ? 'done' : i === index ? state : 'pending', attempt: 1, startedAt: updatedAt, endedAt: updatedAt, handled: [],
    outputs: [], candidates: s.id === '01-design' ? ['01-design/design-v1.png'] : [], checks: [{ id: 'fits', ok: true, detail: '정상' }], message: null
  }])) }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  writeFileSync(join(dir, 'decisions.json'), JSON.stringify({ version: 1, char: name, decisions: [] }))
  writeFileSync(join(dir, '01-design/design-v1.png'), PNG.sync.write(new PNG({ width: 24, height: 24 })))
}

/** A finished run the runner reads back from disk: it ended an hour ago with one refused (not blocking) command. */
function pastRun(char: string): void {
  const key = agentTargetKey(target(char))
  const folder = join(h.dir, 'agent-runs', sha(key).slice(0, 16), '20000101000000000-past0000')
  mkdirSync(folder, { recursive: true })
  const run: AgentRunView & { version: 1 } = { version: 1, id: 'past', key, target: target(char), agent: 'claude', state: 'succeeded', stopping: false,
    startedAt: ago(2), endedAt: ago(1), exitCode: 0, activity: '끝', reason: null, denied: ['Bash: tools/agent/run tail -n 40 log.txt'] }
  writeFileSync(join(folder, 'run.json'), JSON.stringify(run))
}

type Modules = {
  ipc: import('../../src/main/agents/orchestrator').AgentOrchestrator
  config: typeof import('../../src/main/config')
  usecases: typeof import('../../src/main/maker/usecases')
  store: typeof import('../../src/main/maker/store')
  overview: typeof import('../../src/main/assets/overview')
}
let m: Modules
const todoItem = (char: string) => (h.handles.get('todoList')!('g') as { items: { key: string; group: string; task: string }[] }).items.find((i) => i.key === agentTargetKey(target(char)))
const decide = (char: string): void => { expect(m.usecases.pickCandidate(m.store.createMakeStore(game), char, '01-design', '01-design/design-v1.png', new Date().toISOString()).ok).toBe(true) }

beforeAll(async () => {
  h.dir = mkdtempSync(join(tmpdir(), 'real-run-user-'))
  game = mkdtempSync(join(tmpdir(), 'real-run-game-'))
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeFileSync(join(h.dir, 'config.json'), JSON.stringify({ games: [{ id: 'g', path: game, name: 'G', godotPath: null }], godotPath: null,
    agents: { ...DEFAULT_AGENT_SETTINGS, defaultAgent: 'claude', autoContinue: true, notify: false } }))
  m = {
    // The orchestrator as main/index.ts makes it: repository above app/, run records under userData.
    ipc: (await import('../../src/main/agents/orchestrator')).createAgentOrchestrator({ ctx: { emit: () => undefined }, repoDir: join(__dirname, '..', '..', '..'), userDataDir: h.dir,
      targets: (await import('../../src/main/targets')).defaultTargets(), assetOverview: (await import('../../src/main/assets/overview')).assetOverview,
      productionProgress: (await import('../../src/main/assets/overview')).productionProgress }),
    config: await import('../../src/main/config'),
    usecases: await import('../../src/main/maker/usecases'), store: await import('../../src/main/maker/store'), overview: await import('../../src/main/assets/overview')
  }
  const { registerAgentIpc } = await import('../../src/main/agents/ipc')
  registerAgentIpc(m.ipc)
  m.config.registerConfigIpc({ emit: () => undefined, getWindow: () => null }, m.ipc, () => undefined, async () => { throw new Error('No game is added in this test.') })
})
afterAll(() => { rmSync(h.dir, { recursive: true, force: true }); rmSync(game, { recursive: true, force: true }) })

describe('1. an automatic start that fails', () => {
  it('is kept as the failed run with its real reason, not tried again, and an older refusal no longer blocks', async () => {
    maker('potion', '01-design', 'needs_review', ago(3)); pastRun('potion')
    // Before deciding, the old run's refusal still blocks (nothing moved on after it).
    expect(todoItem('potion')).toMatchObject({ group: 'stopped', task: expect.stringMatching(/^에이전트가 허락되지 않은 명령을 쓰려다 못 한 작업 1개/) })
    decide('potion')
    // Decided after that run: neither its refusal nor its end explains the wait any more.
    expect(todoItem('potion')).toMatchObject({ group: 'idle', task: '후보를 골랐습니다. 실행을 눌러 이어서 하세요' })

    h.find.mockResolvedValue({ path: null, problem: 'Claude Code(claude)를 찾지 못했습니다.' })
    expect(await m.ipc.continueAfterDecision(target('potion'))).toEqual({ state: 'failed', message: 'Claude Code(claude)를 찾지 못했습니다.' })
    for (let n = 0; n < 20; n++) await Promise.resolve()
    expect(h.find).toHaveBeenCalledTimes(1)
    expect(m.ipc.runOf(target('potion'))).toMatchObject({ state: 'failed', reason: '에이전트를 시작하지 못했습니다: Claude Code(claude)를 찾지 못했습니다.' })
    expect(todoItem('potion')).toMatchObject({ group: 'stopped', task: expect.stringContaining('에이전트를 시작하지 못했습니다: Claude Code(claude)를 찾지 못했습니다') })
    expect(todoItem('potion')?.task).not.toContain('권한이 없어')
    // The asset list puts this reason under 문제 있음.
    expect(m.overview.assetOverview('g', game, m.ipc.runOf, undefined, true).makes.find((r) => r.char === 'potion'))
      .toMatchObject({ state: 'stopped', task: expect.stringContaining('에이전트를 시작하지 못했습니다') })
  })
})

describe('2–3. wording while queued and while the agent takes up a decision', () => {
  const stageOf = (char: string, agent: 'alive' | null) => {
    const view = m.usecases.getMake(m.store.createMakeStore(game), char, new Date().toISOString())
    if (view === null) throw new Error('missing fixture')
    return currentStage(makerStages(view.job, new Date().toISOString(), agent))
  }
  it('says it waits for its turn instead of asking for 실행 (hidden while queued)', () => {
    maker('queued_item', '01-design', 'needs_review', ago(3)); decide('queued_item')
    expect(stageTask(stageOf('queued_item', null), null, true, true)).toBe('후보를 골랐습니다. 차례를 기다리는 중입니다. 앞 작업이 끝나면 시작합니다')
    expect(stageTask(stageOf('queued_item', null), null, true)).toBe('후보를 골랐습니다. 실행을 눌러 이어서 하세요')
  })
  it('does not name the confirmed stage as being made again while the agent takes the decision up', () => {
    maker('running_item', '01-design', 'needs_review', ago(3)); decide('running_item')
    const stage = stageOf('running_item', 'alive')
    expect(stage.state).toBe('running')
    expect(stageTask(stage, 'alive', true)).toBe('후보를 골랐습니다. 에이전트가 이어서 하고 있습니다')
  })
})

describe('4. the game list count', () => {
  it('is the 할 일 badge number (내가 확인할 것)', async () => {
    maker('review_me', '01-design', 'needs_review', ago(3))
    const reviews = (h.handles.get('todoList')!('g') as { items: { group: string }[] }).items.filter((i) => i.group === 'review').length
    expect(reviews).toBeGreaterThan(0)
    const state = await h.handles.get('getState')!() as { games: { id: string }[] }
    expect(state.games.find((g) => g.id === 'g')).not.toHaveProperty('attention')
    expect(await h.handles.get('attentionCount')!('g')).toBe(reviews)
  })
})

describe('background todo reads', () => {
  it('shares verified results and rechecks edits to either the game or its aixel library', async () => {
    const { createTodoReader } = await import('../../src/main/maker/todoReader')
    const library = join(h.dir, 'library')
    mkdirSync(library)
    m.config.setGameAixel('g', { aixelLibrary: library })
    maker('background_review', '01-design', 'needs_review', ago(3))
    const { makeEntries } = await import('../../src/main/maker/agentTarget')
    const current = makeEntries('g', game, m.ipc.runOf, new Date().toISOString(), false, m.ipc.queuedOf)
    expect(current.some(({ item }) => item?.group === 'review')).toBe(true)
    const collect = vi.fn(async () => current)
    const { readTodo: reader } = createTodoReader(m.ipc, collect)
    const [first, second] = await Promise.all([reader('g'), reader('g')])
    expect(first).toEqual(second)
    expect(await reader('g')).toEqual(first)
    expect(collect).toHaveBeenCalledTimes(1)
    collect.mockResolvedValue([])
    writeFileSync(join(library, 'library.json'), '{}')
    expect((await reader('g')).items).toEqual([])
    expect(collect).toHaveBeenCalledTimes(2)
    collect.mockResolvedValue(current)
    writeFileSync(join(game, 'art', 'make', 'background_review', '_display.json'), '{}')
    expect(await reader('g')).toEqual(first)
    expect(collect).toHaveBeenCalledTimes(3)
  })

  it('still shares results while one of several linked libraries is missing, and rechecks when it comes back', async () => {
    const { createTodoReader } = await import('../../src/main/maker/todoReader')
    const library = join(h.dir, 'library'), gone = join(h.dir, 'gone')
    mkdirSync(library, { recursive: true })
    m.config.setGameAixel('g', { aixelLibrary: library, aixelExtraLibraries: [gone] })
    const collect = vi.fn(async () => [])
    const { readTodo } = createTodoReader(m.ipc, collect)
    await readTodo('g')
    await readTodo('g')
    expect(collect).toHaveBeenCalledTimes(1)
    mkdirSync(gone)
    writeFileSync(join(gone, 'library.json'), '{}')
    await readTodo('g')
    expect(collect).toHaveBeenCalledTimes(2)
  })

  it('shares verified maker decisions with the map and notices same-size external edits with restored mtime', async () => {
    const { createTodoReader } = await import('../../src/main/maker/todoReader')
    const { makeEntries } = await import('../../src/main/maker/agentTarget')
    const char = 'cached_room'
    maker(char, '01-design', 'needs_review', ago(3))
    const file = join(game, 'art', 'make', char, '_display.json')
    const rename = (name: string) => {
      writeFileSync(file, JSON.stringify({ name }))
      utimesSync(file, 100, 100)
    }
    rename('서쪽')
    const collect = vi.fn(async () => makeEntries('g', game, m.ipc.runOf, new Date().toISOString(), false, m.ipc.queuedOf))
    const { readTodo, readOverview } = createTodoReader(m.ipc, collect)
    await Promise.all([readOverview('g'), readTodo('g')])
    const title = async () => (await readOverview('g')).makes.find((row) => row.char === char)?.title
    expect(await title()).toBe('서쪽')
    expect(collect).toHaveBeenCalledTimes(1)
    rename('동쪽')
    expect(await title()).toBe('동쪽')
    expect(collect).toHaveBeenCalledTimes(2)
  })

  it('updates a queued target even when game files have not changed', async () => {
    const { createTodoReader } = await import('../../src/main/maker/todoReader')
    maker('agent_review', '01-design', 'needs_review', ago(3))
    const queuedOf = vi.fn<typeof m.ipc.queuedOf>(() => null)
    const collect = vi.fn(async () => [])
    const { readTodo: reader } = createTodoReader({ ...m.ipc, queuedOf }, collect)
    await reader('g')
    queuedOf.mockReturnValue({ game: 1, total: 2 })
    await reader('g')
    expect(collect).toHaveBeenCalledTimes(2)
  })

  it.each(['start', 'exit'])('logs a worker %s failure and reads on the main thread', async (phase) => {
    const { createTodoReader } = await import('../../src/main/maker/todoReader')
    maker('worker_failure', '01-design', 'needs_review', ago(3))
    const failure = new Error(phase)
    const { readTodo: reader } = createTodoReader(m.ipc, () => {
      if (phase === 'start') throw failure
      return Promise.reject(failure)
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await reader('g')).toEqual(m.ipc.todoOf('g'))
      expect(log).toHaveBeenCalledWith(expect.stringContaining('메인'), 'g', failure)
    } finally {
      log.mockRestore()
    }
  })

  it('discards an answer if a file changed while the worker was reading', async () => {
    const { createTodoReader } = await import('../../src/main/maker/todoReader')
    const { makeEntries } = await import('../../src/main/maker/agentTarget')
    const current = makeEntries('g', game, m.ipc.runOf, new Date().toISOString(), false, m.ipc.queuedOf)
    const collect = vi.fn(async () => current).mockImplementationOnce(async () => {
      writeFileSync(join(game, 'changed.txt'), 'updated')
      return []
    })
    const { readTodo: reader } = createTodoReader(m.ipc, collect)
    const [first, second] = await Promise.all([reader('g'), reader('g')])
    expect(first.items).toHaveLength(current.length)
    expect(second).toEqual(first)
    expect(collect).toHaveBeenCalledTimes(2)
  })
})

describe('5. the asset header', () => {
  it('summarizes the room with its dimensions alone', async () => {
    const { screenOf } = await import('../../src/renderer/assets/maker/kindScreens')
    maker('header_room', '01-design', 'needs_review', ago(3))
    const view = m.usecases.getMake(m.store.createMakeStore(game), 'header_room', new Date().toISOString())
    if (view?.spec.kind !== 'map') throw new Error('missing map fixture')
    const screen = screenOf('map')
    expect(screen.summary({ ...view, spec: view.spec, runCommands: { claude: '', codex: '', agy: '' } })).toBe('16×12칸')
  })
})
