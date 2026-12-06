// 2026-11-14 review of 할 일: refused commands after progress, registration by this make, plain agent text, 실행 wording.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLineReader } from '../../src/main/agents/activity'
import { createAgentRunner } from '../../src/main/agents/runner'
import { searchRegistration } from '../../src/main/assets/registrationSearch'
import { registerMake } from '../../src/main/assets/transfer'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate, getMake, pickCandidate } from '../../src/main/maker/usecases'
import { assetOverview, productionProgress } from '../../src/main/assets/overview'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { writeSettings } from '../../src/main/workbench'
import { agentTargetKey, plainText, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { newSpec } from '../../src/shared/maker/spec'
import { currentStage, makerStages, stageNote, stageTask } from '../../src/shared/maker/stages'
import { ITEM_STEPS, type StepId } from '../../src/shared/maker/steps'
import { newManifest } from './fixtures/maker/v3'
import { emptyAseprite } from '../fixtures/aseprite'

// 할 일 with the app's kinds of targets, as main/index.ts wires it (WP-2.1).
const { todoList } = createTodo(defaultTargets(), productionProgress)

const NOW = '2026-11-14T09:00:00.000Z'
const OLD = '2026-11-14T08:00:00.000Z'
const sha = (bytes: string): string => createHash('sha256').update(bytes).digest('hex')
let game = ''
const runs = new Map<string, AgentRunView>()
const list = (auto = false) => todoList('g', game, '/repo', (t) => runs.get(agentTargetKey(t)) ?? null, NOW, auto).items
const makerDir = (name: string) => join(game, 'art/make', name)

function run(target: AgentTarget, denied: string[], startedAt = OLD): AgentRunView {
  return { id: 'r', key: agentTargetKey(target), target, agent: 'claude', state: 'succeeded', stopping: false, startedAt, endedAt: NOW, exitCode: 0, activity: '끝', reason: null, denied }
}

/** An item made up to `at` (done before it), as the agent leaves it. */
function maker(name: string, at: StepId, state: StepRecord['state'], updatedAt = OLD): void {
  const spec = newSpec(name, { kind: 'item', item: { size: 24, held: false } }, OLD, [])
  if (!spec.ok) throw new Error('bad fixture')
  spec.value.criteria.description = '빨간 물약'
  spec.value.criteria.palette.colors = ['#304050']
  const dir = makerDir(name)
  mkdirSync(join(dir, 'requests'), { recursive: true })
  const bytes = JSON.stringify(spec.value)
  writeFileSync(join(dir, 'spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), char: name, specSha256: sha(bytes), steps: ITEM_STEPS.map((s) => ({ id: s.id, file: s.file, gate: s.gate !== null, outDir: s.outDir })) })
  writeFileSync(join(dir, 'requests/manifest.json'), manifest)
  const index = ITEM_STEPS.findIndex((s) => s.id === at)
  const status: StatusFile = { version: 1, char: name, updatedAt, manifestSha256: sha(manifest), steps: Object.fromEntries(ITEM_STEPS.map((s, i): [string, StepRecord] => [s.id, {
    state: i < index ? 'done' : i === index ? state : 'pending', attempt: 1,
    startedAt: i > index ? null : updatedAt, endedAt: i > index ? null : updatedAt, handled: [],
    outputs: s.id === '05-item' ? [{ file: `${name}.png`, label: '아이콘' }, { file: 'item.json', label: '정보' }, { file: `${name}.aseprite`, label: '편집본' }] : [],
    candidates: [], checks: [{ id: 'fits', ok: true, detail: '정상' }], message: null
  }])) }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  writeFileSync(join(dir, 'decisions.json'), JSON.stringify({ version: 1, char: name, decisions: [] }))
  const png = new PNG({ width: 24, height: 24 })
  png.data.set([48, 64, 80, 255], 5 * 4)
  writeFileSync(join(dir, `${name}.png`), PNG.sync.write(png))
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 24, grip: null }))
  writeFileSync(join(dir, `${name}.aseprite`), emptyAseprite())
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'todo-review-'))
  runs.clear()
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('refused commands', () => {
  it.each(['claude', 'codex', 'agy'] as const)('shows a wrapper refusal only after %s stops without progress', async (agent) => {
    const char = 'blocked'
    maker(char, '04-touch', 'running', new Date().toISOString())
    const target: AgentTarget = { kind: 'make', gameId: 'g', char }
    const key = agentTargetKey(target)
    const repo = join(__dirname, '../../..')
    const command = 'tools/agent/run python3 tools/make/unavailable.py'
    const refused = spawnSync(join(repo, 'tools/agent/run'), ['python3', 'tools/make/unavailable.py', makerDir(char)], {
      timeout: 10_000, killSignal: 'SIGKILL',
      cwd: repo, encoding: 'utf8', env: { ...process.env, WB_AGENT_SCOPE: JSON.stringify({ dirs: [makerDir(char)] }) }
    })
    expect(refused.status).toBe(126)
    const events = {
      claude: [{ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', is_error: true, content: refused.stderr }] } }],
      codex: [{ type: 'item.completed', item: { type: 'command_execution', command, exit_code: refused.status, aggregated_output: refused.stderr } }],
      agy: [
        { event: 'init', init: { permission_mode: 'request-review' } },
        { event: 'step_update', step_update: { step_type: 'tool', tool_name: 'run_command', state: 'DONE',
          tool_info: { parameters: { CommandLine: command }, output: `Command exited with code 126.\n\nCommand output:\n${refused.stderr}` } } }
      ]
    }
    const gate = join(game, 'agent-exit')
    const script = join(game, 'agent-script.json')
    const result = { event: 'result', result: { status: 'SUCCESS', response: '', denied_actions: [] } }
    writeFileSync(script, JSON.stringify([...events[agent].map((out) => ({ out })), { wait: gate }, ...(agent === 'agy' ? [{ out: result }] : [])]))
    const runner = createAgentRunner({ dir: join(game, 'runs'), stopGraceMs: 50, onUpdate: (update) => runs.set(key, update) })
    const startTime = Date.now()
    try {
      expect(runner.start({ target, agent, executable: join(__dirname, 'fixtures/agents/fake-agent.mjs'), args: [], cwd: game,
        env: { ...process.env, FAKE_AGENT_SCRIPT: script } }).ok).toBe(true)
      await expect.poll(() => list().find((item) => item.key === key), { timeout: 2000 }).toMatchObject({
        group: 'running', task: expect.not.stringMatching(/주의:|unavailable\.py/)
      })
      expect(Date.now() - startTime).toBeLessThan(60_000)
      writeFileSync(gate, '')
      await expect.poll(() => runner.get(key)?.state).toBe('failed')
      expect(list().find((item) => item.key === key)).toMatchObject({ short: '막힘' })
      const restarted = createAgentRunner({ dir: join(game, 'runs'), onUpdate: () => undefined })
      expect(restarted.get(key)?.blockedReason).toContain('unavailable.py')
    } finally {
      await runner.stopAll('test end')
    }
  })

  it('keeps a transient warning off the row and shows the stage’s own design failure', () => {
    const char = 'recovering'
    const target: AgentTarget = { kind: 'make', gameId: 'g', char }
    const blockedAt = '2026-11-14T08:30:00.000Z'
    const blockedRun = { ...run(target, ['거부된 명령']), state: 'running' as const, endedAt: null,
      blockedReason: '허용된 도구가 아닙니다', blockedAt, blockedStep: '04-touch' }
    runs.set(agentTargetKey(target), blockedRun)
    maker(char, '04-touch', 'running')
    const file = join(makerDir(char), 'status.json')
    const writeStatus = (update: (status: StatusFile) => void): void => {
      const status = JSON.parse(readFileSync(file, 'utf8')) as StatusFile
      update(status)
      writeFileSync(file, JSON.stringify(status))
    }
    writeStatus((status) => { status.updatedAt = NOW })
    expect(list().find((item) => item.title === char)).toMatchObject({ group: 'running' })
    writeStatus((status) => { status.steps['04-touch'].startedAt = NOW })
    expect(list().find((item) => item.title === char)).toMatchObject({ group: 'running' })
    writeStatus((status) => {
      status.steps['04-touch'].state = 'failed'
      status.steps['04-touch'].endedAt = NOW
      status.steps['04-touch'].cause = 'design'
      status.steps['04-touch'].message = '픽셀 그림의 검사를 통과하지 못했습니다.'
    })
    runs.set(agentTargetKey(target), { ...blockedRun, state: 'failed', endedAt: NOW })
    const failed = list().find((item) => item.title === char)
    expect(failed?.task).toMatch(/실패: 픽셀 그림의 검사를 통과하지 못했습니다/)
    expect(failed?.blockedReason).toBeUndefined()
  })

  it('shows a reported tool failure and drops an earlier blocker when review is ready', () => {
    maker('missing', '04-touch', 'failed')
    const file = join(makerDir('missing'), 'status.json')
    const status = JSON.parse(readFileSync(file, 'utf8')) as StatusFile
    status.steps['04-touch'].cause = 'tool'
    status.steps['04-touch'].message = 'Aseprite를 찾을 수 없습니다.'
    writeFileSync(file, JSON.stringify(status))
    const missing: AgentTarget = { kind: 'make', gameId: 'g', char: 'missing' }
    runs.set(agentTargetKey(missing), { ...run(missing, []), state: 'running', endedAt: null })
    expect(list().find((item) => item.title === 'missing')).toMatchObject({
      group: 'running', task: expect.not.stringContaining('Aseprite')
    })
    runs.delete(agentTargetKey(missing))
    expect(list().find((item) => item.title === 'missing')).toMatchObject({
      group: 'stopped', short: '막힘', blockedReason: 'Aseprite를 찾을 수 없습니다.'
    })
    maker('recovered', '04-touch', 'needs_review', NOW)
    const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'recovered' }
    runs.set(agentTargetKey(target), { ...run(target, []), state: 'failed', endedAt: '2026-11-14T08:30:00.000Z',
      advanced: false, blockedReason: '허용된 도구가 아닙니다' })
    expect(list().find((item) => item.title === 'recovered')).toMatchObject({ group: 'review' })
  })

  it.each([
    ['Bash', 'Exit code 1\nls: 01-design: No such file or directory', 'ls: 01-design: No such file or directory'],
    ['Bash', 'Exit code 1\n{"checks":[]}', '검사 결과에 실패가 있습니다'],
    ['mcp__check', 'Exit code 1\nmcp__check: {"checks":[]}', '검사 결과에 실패가 있습니다']
  ])('shortens a failed %s call to the useful error', (name, content, warning) => {
    const read = createLineReader('claude')
    read(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'check', name, input: {} }] } }))
    expect(read(JSON.stringify({
      type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'check', is_error: true, content }] }
    }))).toContainEqual(expect.objectContaining({ warning }))
  })

  it.each(['claude', 'codex'] as const)('reports a failed Aseprite preflight from %s', (agent) => {
    const read = createLineReader(agent)
    const command = 'tools/agent/run python3 tools/make/aseprite_io.py check /asset'
    const error = 'Aseprite가 종료 코드 -6으로 끝났습니다.'
    const output = JSON.stringify({ ok: false, error })
    if (agent === 'claude') {
      read(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'preflight', name: 'Bash', input: { command } }] } }))
    }
    const event = agent === 'claude'
      ? { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'preflight', is_error: true, content: [{ type: 'text', text: output }] }] } }
      : { type: 'item.completed', item: { type: 'command_execution', command, exit_code: 1, aggregated_output: output } }
    expect(read(JSON.stringify(event))).toContainEqual(expect.objectContaining({ warning: error, blockCandidate: error }))
  })

  it('keeps review ready for the 42 successful log samples, including the 13 with denials', () => {
    const results = [...Array<number>(29).fill(0), ...Array<number>(12).fill(1), 2]
    const completedAt = '2026-11-14T08:15:00.000Z'
    for (const [index, refusals] of results.entries()) {
      const char = `success_${index}`
      const target: AgentTarget = { kind: 'make', gameId: 'g', char }
      maker(char, '04-touch', 'needs_review', completedAt)
      const completed = run(target, Array<string>(refusals).fill('Bash: ls'))
      runs.set(agentTargetKey(target), refusals ? { ...completed, blockedReason: '거절된 명령',
        blockedAt: '2026-11-14T08:30:00.000Z', blockedStep: '04-touch' } : completed)
    }
    const items = list()
    expect(items.filter((entry) => entry.group === 'review')).toHaveLength(42)
    expect(items.filter((entry) => entry.task.includes('허용되지 않아 건너뛴 명령'))).toHaveLength(0)
  })

  it('omits refusals after the job moved on and blocks when nothing moved', () => {
    maker('moved', '04-touch', 'needs_review', NOW)
    maker('blocked', '04-touch', 'needs_review', OLD)
    for (const char of ['moved', 'blocked']) {
      const target: AgentTarget = { kind: 'make', gameId: 'g', char }
      runs.set(agentTargetKey(target), run(target, ['Bash: tools/agent/run tail -n 25 log.txt'], OLD))
    }
    const items = list()
    expect(items.find((i) => i.title === 'moved')).toMatchObject({ group: 'review', task: expect.not.stringContaining('건너뛴 명령') })
    expect(items.find((i) => i.title === 'blocked')).toMatchObject({ group: 'stopped', task: expect.stringMatching(/^에이전트가 허락되지 않은 명령을 쓰려다 못 한 작업 1개 · /) })
  })
})

describe('게임에 넣기 by this make', () => {
  it('hides a make once registered, keeps a same-name asset as a stopped collision with what to do', () => {
    maker('mine', '05-item', 'done')
    expect(registerMake(game, 'mine').ok).toBe(true)
    maker('taken', '05-item', 'done')
    mkdirSync(join(game, 'assets/characters/taken'))
    writeFileSync(join(game, 'assets/characters/taken/taken.png'), 'another picture')
    const items = list()
    expect(items.some((i) => i.title === 'mine')).toBe(false)
    expect(items.find((i) => i.title === 'taken')).toMatchObject({ group: 'stopped', task: expect.stringContaining('같은 ID의 에셋이 이미 있습니다') })
  })

  it('preserves an identical installed image when there is no registration record', () => {
    maker('legacy', '05-item', 'done')
    const dest = join(game, 'assets/characters/legacy')
    mkdirSync(dest)
    const icon = join(dest, 'legacy.png')
    const before = readFileSync(join(makerDir('legacy'), 'legacy.png'))
    writeFileSync(icon, before)
    expect(list().find(i => i.title === 'legacy')).toMatchObject({ group: 'stopped' })
    expect(registerMake(game, 'legacy').ok).toBe(false)
    expect(readFileSync(icon)).toEqual(before)
  })

  it('offers 게임에 넣기 again after looking for the missing registration', async () => {
    maker('again', '05-item', 'done')
    expect(registerMake(game, 'again').ok).toBe(true)
    rmSync(join(game, 'assets/characters/again'), { recursive: true })
    expect(list().find((i) => i.title === 'again')).toMatchObject({ group: 'stopped', task: expect.stringContaining('이동한 등록본') })
    await searchRegistration(game, 'again', 'start')
    expect(list().find((i) => i.title === 'again')).toMatchObject({ group: 'review', task: '등록본이 게임에서 빠졌습니다. 다시 넣으세요' })
  })
})

describe('stopped lines carry the reason and the next action', () => {
  it('a failed step', () => {
    maker('broke', '04-touch', 'failed')
    expect(list()[0].task).toMatch(/^픽셀 그림 실패: .+ · .+/)
  })
  it('a copied make whose spec.json cannot be read', () => {
    maker('fine', '04-touch', 'needs_review')
    cpSync(makerDir('fine'), makerDir('torn'), { recursive: true })
    writeFileSync(join(makerDir('torn'), 'spec.json'), '{')
    expect(list().find((i) => i.key.includes('torn'))).toMatchObject({ group: 'stopped', task: expect.stringContaining('spec.json') })
  })
})

describe('실행 wording when 자동 이어서 실행 is on', () => {
  const confirmed = (char: string, step: StepId) => {
    maker(char, step, 'needs_review')
    const store = createMakeStore(game)
    expect(confirmGate(store, char, step, NOW).ok).toBe(true)
    const view = getMake(store, char, NOW)
    if (view === null) throw new Error('missing fixture')
    return currentStage(makerStages(view.job, NOW))
  }
  it('guides both execution settings to 실행 and reserves 게임에 넣기 for the last confirm', () => {
    const touch = confirmed('touch', '04-touch')
    expect(stageTask(touch, null, true)).toBe('확정했습니다. 실행을 눌러 이어서 하세요')
    expect(stageTask(touch)).toBe('확정했습니다. 실행을 눌러 다음 단계를 시작하세요')
    expect(list(false).find((i) => i.title === 'touch')?.task).toBe('확정했습니다. 실행을 눌러 다음 단계를 시작하세요')
    const last = confirmed('last', '05-item')
    const retry = '확정했지만 게임에 넣지 못했습니다. 게임에 넣기를 다시 누르세요'
    expect(stageTask(last, null, true)).toBe(retry)
    expect(stageTask(last)).toBe(retry)
    // Its badge says what it waits for: 게임에 넣기, not an agent.
    expect([stageNote(last), stageNote(touch)]).toEqual(['게임에 넣기 전', '에이전트 차례'])
    expect(list(true).find((i) => i.title === 'touch')?.task).toBe('확정했습니다. 실행을 눌러 이어서 하세요')
    // The confirmed 픽셀 그림 is behind it: 마무리 (itself the last stage) is next, not a failed 게임에 넣기.
    expect(touch).toMatchObject({ id: 'finish', state: 'agent_turn', final: true })
    expect(last).toMatchObject({ id: 'finish', state: 'agent_turn' })
  })

  it('names the next stage while the agent takes a saved confirm up, or while it waits in line', () => {
    confirmed('busy', '04-touch')
    const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'busy' }
    runs.set(agentTargetKey(target), { ...run(target, [], NOW), state: 'running', endedAt: null, exitCode: null, activity: '읽는 중' })
    expect(list(true).find((i) => i.title === 'busy')).toMatchObject({ group: 'running', task: '마무리 · 읽는 중' })
    runs.clear()
    const queued = todoList('g', game, '/repo', () => null, NOW, true, () => ({ game: 1, total: 1 })).items.find((i) => i.title === 'busy')
    expect(queued).toMatchObject({ group: 'running', task: '마무리 · 대기 · 이 게임에서 1번째 · 전체 1번째', queued: { game: 1, total: 1 } })
    expect(assetOverview('g', game, () => null, NOW, true).makes.find((r) => r.char === 'busy')?.stage).toBe('마무리')
  })
})

describe('batching the next maker step', () => {
  const char = 'potion'
  const target: AgentTarget = { kind: 'make', gameId: 'g', char }
  const key = agentTargetKey(target)
  const runOf = () => runs.get(key) ?? null
  const row = (auto = false) => list(auto).find((item) => item.key === key)

  function updateStatus(edit: (steps: StatusFile['steps']) => void): void {
    const path = join(makerDir(char), 'status.json')
    const status = JSON.parse(readFileSync(path, 'utf8')) as StatusFile
    edit(status.steps)
    writeFileSync(path, JSON.stringify(status))
  }

  function pick(failed = false): void {
    maker(char, failed ? '02-pixel' : '01-design', failed ? 'failed' : 'needs_review')
    const candidate = '01-design/choice.png'
    mkdirSync(join(makerDir(char), '01-design'), { recursive: true })
    cpSync(join(makerDir(char), `${char}.png`), join(makerDir(char), candidate))
    updateStatus((steps) => { steps['01-design'].candidates = [candidate] })
    expect(pickCandidate(createMakeStore(game), char, '01-design', candidate, NOW).ok).toBe(true)
  }

  it('offers a saved pick with an untouched conversion step', () => {
    pick()
    expect(row()).toMatchObject({ group: 'idle', enqueueable: true })
  })

  it('offers a confirmed step even when the next step is the last or the previous successful run is still recorded', () => {
    maker(char, '04-touch', 'needs_review')
    expect(confirmGate(createMakeStore(game), char, '04-touch', NOW).ok).toBe(true)
    runs.set(key, { ...run(target, []), endedAt: OLD })
    expect(row()).toMatchObject({ group: 'idle', enqueueable: true })
    expect(row(true)?.enqueueable).toBeUndefined()
    for (const items of [
      todoList('g', game, '/repo', runOf, NOW, false, () => ({ game: 1, total: 1 })).items,
      todoList('g', game, '/repo', runOf, NOW, false, () => null, () => true).items
    ]) {
      expect(items.find((item) => item.key === key)).toMatchObject({ group: 'running' })
      expect(items.find((item) => item.key === key)?.enqueueable).toBeUndefined()
    }
  })

  it.each(['succeeded', 'failed', 'stopped'] as const)('omits a saved pick whose own run ended %s', (state) => {
    pick()
    runs.set(key, { ...run(target, [], NOW), state, decision: { id: 'd1', at: NOW } })
    expect(row()?.enqueueable).toBeUndefined()
  })

  it('omits a retry of a failed conversion and a pending step with a start record', () => {
    pick(true)
    expect(row()?.enqueueable).toBeUndefined()
    pick()
    updateStatus((steps) => { steps['02-pixel'].startedAt = OLD })
    expect(row()?.enqueueable).toBeUndefined()
  })

  it('omits the last confirm and a confirm that its checks now refuse', () => {
    maker(char, '05-item', 'needs_review')
    expect(confirmGate(createMakeStore(game), char, '05-item', NOW).ok).toBe(true)
    expect(row()?.enqueueable).toBeUndefined()
    maker(char, '04-touch', 'needs_review')
    expect(confirmGate(createMakeStore(game), char, '04-touch', NOW).ok).toBe(true)
    updateStatus((steps) => { steps['04-touch'].checks = [{ id: 'inputs', ok: false, detail: '입력이 바뀜' }] })
    expect(row()?.enqueueable).toBeUndefined()
  })
})

describe('agent text', () => {
  it('drops Markdown marks from summaries and messages', () => {
    expect(plainText('> **완료**: `status.py`를 [기록](https://x.y)했습니다\n## 다음')).toBe('완료: status.py를 기록했습니다\n다음')
    const read = createLineReader('codex')
    expect(read(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: '**디자인 후보 2장**을 저장했습니다.\n> 확인 지점' } }))[0].activity)
      .toBe('에이전트: 디자인 후보 2장을 저장했습니다. 확인 지점')
  })
})

describe('에셋 목록 reads made assets with 할 일\'s rules', () => {
  it('gives every made asset the same group as 할 일, plus 작성 중, 대기 and the assets in the game', () => {
    maker('look', '04-touch', 'needs_review')
    maker('broke', '04-touch', 'failed')
    maker('busy', '02-pixel', 'running', NOW)
    maker('waits', '01-design', 'pending')
    rmSync(join(makerDir('waits'), 'status.json'))
    maker('done', '05-item', 'done')
    expect(registerMake(game, 'done').ok).toBe(true)
    maker('draft', '01-design', 'pending')
    rmSync(join(makerDir('draft'), 'requests'), { recursive: true })
    rmSync(join(makerDir('draft'), 'status.json'))
    const busy: AgentTarget = { kind: 'make', gameId: 'g', char: 'busy' }
    runs.set(agentTargetKey(busy), { ...run(busy, []), state: 'running', endedAt: null, exitCode: null })
    const queued = (t: AgentTarget) => t.kind === 'make' && t.char === 'waits' ? { game: 1, total: 1 } : null
    const todo = todoList('g', game, '/repo', (t) => runs.get(agentTargetKey(t)) ?? null, NOW, false, queued).items
    const overview = assetOverview('g', game, (t) => runs.get(agentTargetKey(t)) ?? null, NOW, false, queued)
    const state = (char: string) => overview.makes.find((row) => row.char === char)?.state
    for (const item of todo) {
      if (item.target.kind !== 'make') continue
      expect(state(item.target.char), item.target.char).toBe(item.queued !== undefined ? 'queued' : item.group)
    }
    expect(Object.fromEntries(overview.makes.map((row) => [row.char, row.state]))).toEqual({ look: 'review', broke: 'stopped', busy: 'running', waits: 'queued', draft: 'draft' })
    expect(todo.find((i) => i.title === 'waits')).toMatchObject({ group: 'running', queued: { game: 1, total: 1 }, task: expect.stringContaining('대기') })
    expect(overview.registered).toEqual([expect.objectContaining({ name: 'done', kind: 'item', detail: '24×24', reviews: 0 })])
    expect(overview.makes.find((row) => row.char === 'look')).toMatchObject({ kind: 'item', stage: '픽셀 그림' })
  })
})
