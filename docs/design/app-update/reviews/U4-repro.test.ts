// 2026-11-14 review of 할 일: refused commands after progress, registration by this make, plain agent text, 실행 wording.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLineReader, plainText } from '../../src/main/agents/activity'
import { createAgentRunner } from '../../src/main/agents/runner'
import { registerMake } from '../../src/main/assets/transfer'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate, getMake } from '../../src/main/maker/usecases'
import { assetOverview } from '../../src/main/assets/overview'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { writeSettings } from '../../src/main/workbench'
import { agentTargetKey, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { newSpec } from '../../src/shared/maker/spec'
import { currentStage, makerStages, stageNote, stageTask } from '../../src/shared/maker/stages'
import { ITEM_STEPS, type StepId } from '../../src/shared/maker/steps'
import { newManifest } from './fixtures/maker/v3'

// 할 일 with the app's kinds of targets, as main/index.ts wires it (WP-2.1).
const { todoList } = createTodo(defaultTargets())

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
    state: i < index ? 'done' : i === index ? state : 'pending', attempt: 1, startedAt: updatedAt, endedAt: updatedAt, handled: [],
    outputs: s.id === '05-item' ? [{ file: `${name}.png`, label: '아이콘' }, { file: 'item.json', label: '정보' }] : [],
    candidates: [], checks: [{ id: 'fits', ok: true, detail: '정상' }], message: null
  }])) }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  writeFileSync(join(dir, 'decisions.json'), JSON.stringify({ version: 1, char: name, decisions: [] }))
  const png = new PNG({ width: 24, height: 24 })
  png.data.set([48, 64, 80, 255], 5 * 4)
  writeFileSync(join(dir, `${name}.png`), PNG.sync.write(png))
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 24, grip: null }))
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'todo-review-'))
  runs.clear()
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
})
afterEach(() => rmSync(game, { recursive: true, force: true }))


const show = (label: string, title: string): void => {
  const item = list().find((i) => i.title === title) as Record<string, unknown> | undefined
  console.log(`@@ ${label}: ` + JSON.stringify(item ? { group: item.group, short: item.short ?? null, task: item.task, blockedReason: item.blockedReason ?? null } : null))
}
const DENIED = "Permission to use Bash has been denied. You haven't granted it yet."

describe('U4 review: one refused call, then the agent goes on', () => {
  it('claude: refused once, then works on (step still running)', async () => {
    const char = 'working'
    maker(char, '04-touch', 'running', new Date().toISOString())
    const target: AgentTarget = { kind: 'make', gameId: 'g', char }
    const key = agentTargetKey(target)
    const gate = join(game, 'agent-exit')
    const script = join(game, 'agent-script.json')
    const use = (id: string, command: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })
    const result = (id: string, content: string, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content }] } })
    writeFileSync(script, JSON.stringify([
      { out: use('a', 'ls art/make') }, { out: result('a', DENIED, true) },
      { out: use('b', 'tools/agent/run python3 tools/make/touch.py D --read 3,4') }, { out: result('b', '3,4 #304050') },
      { out: use('c', 'tools/agent/run python3 tools/make/touch.py D') }, { out: result('c', 'ok') },
      { wait: gate }
    ]))
    const runner = createAgentRunner({ dir: join(game, 'runs'), stopGraceMs: 50, onUpdate: (update) => runs.set(key, update) })
    try {
      expect(runner.start({ target, agent: 'claude', executable: join(__dirname, 'fixtures/agents/fake-agent.mjs'), args: [], cwd: game, env: { ...process.env, FAKE_AGENT_SCRIPT: script } }).ok).toBe(true)
      await expect.poll(() => runs.get(key)?.activity ?? '', { timeout: 3000 }).toContain('touch.py D')
      await new Promise((r) => setTimeout(r, 300))
      console.log('@@ run record: ' + JSON.stringify({ state: runs.get(key)?.state, activity: runs.get(key)?.activity, denied: runs.get(key)?.denied, blockedReason: (runs.get(key) as { blockedReason?: string }).blockedReason ?? null }))
      show('1 while the agent is still working after one refused ls', char)
      console.log('@@ 1 blockedAt/blockedStep: ' + JSON.stringify([(runs.get(key) as { blockedAt?: string }).blockedAt, (runs.get(key) as { blockedStep?: string }).blockedStep]))
      maker(char, '04-touch', 'needs_review', new Date(Date.now() + 1000).toISOString())
      show('1c after the same run finished the step (needs_review)', char)
    } finally {
      writeFileSync(gate, '')
      await runner.stopAll('test end')
    }
  })

  it('the run ended after finishing its step; the next step waits', () => {
    maker('nextstep', '04-touch', 'pending', NOW)
    const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'nextstep' }
    runs.set(agentTargetKey(target), { ...run(target, ['Bash: ls art/make']), blockedReason: '허용되지 않은 도구입니다. Bash: ls art/make', blockedAt: '2026-11-14T08:30:00.000Z', blockedStep: '03-clean' } as AgentRunView)
    show('2 step done by the run, next step pending, run had one refused ls', 'nextstep')
    runs.set(agentTargetKey(target), run(target, []))
    show('2b same without any refusal', 'nextstep')
  })

  it('a step failed for a design reason while the run had one refused ls', () => {
    maker('failed', '02-pixel', 'failed', NOW)
    const file = join(makerDir('failed'), 'status.json')
    const status = JSON.parse(readFileSync(file, 'utf8')) as StatusFile
    status.steps['02-pixel'].cause = 'design'
    status.steps['02-pixel'].message = '격자를 읽지 못했습니다. 디자인을 다시 요청하세요.'
    writeFileSync(file, JSON.stringify(status))
    const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'failed' }
    runs.set(agentTargetKey(target), { ...run(target, ['Bash: ls art/make']), blockedReason: '허용되지 않은 도구입니다. Bash: ls art/make', blockedAt: '2026-11-14T08:30:00.000Z', blockedStep: '03-clean' } as AgentRunView)
    show('3 failed step (design) with one refused ls in the run', 'failed')
    runs.set(agentTargetKey(target), run(target, []))
    show('3b same without any refusal', 'failed')
  })
})

describe('U4 review (636cf5d): later cases', () => {
  it('an ordinary MCP tool error', () => {
    for (const agent of ['claude', 'codex'] as const) {
      const read = createLineReader(agent)
      if (agent === 'claude') read(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'm', name: 'mcp__partrig__part_move', input: { part: 'arm', dx: 1 } }] } }))
      const event = agent === 'claude'
        ? { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'm', is_error: true, content: [{ type: 'text', text: 'base_sha256 does not match: call rig_read first' }] }] } }
        : { type: 'item.completed', item: { type: 'mcp_tool_call', server: 'partrig', tool: 'part_move', status: 'failed', error: { message: 'base_sha256 does not match: call rig_read first' } } }
      console.log(`@@ 4 ${agent} MCP validation error -> ` + JSON.stringify(read(JSON.stringify(event))))
    }
  })

  it('claude: finishes the step, then one refused call, then ends normally', async () => {
    const char = 'finished'
    maker(char, '04-touch', 'running', new Date().toISOString())
    const target: AgentTarget = { kind: 'make', gameId: 'g', char }
    const key = agentTargetKey(target)
    const gate = join(game, 'step-written')
    const script = join(game, 'agent-script.json')
    const use = (id: string, command: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })
    const result = (id: string, content: string, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content }] } })
    writeFileSync(script, JSON.stringify([
      { out: use('a', 'tools/agent/run python3 tools/make/status.py finish D 04-touch needs_review') }, { out: result('a', 'ok') },
      { wait: gate }, { sleep: 50 },
      { out: use('b', 'ls art/make/finished/04-touch') }, { out: result('b', DENIED, true) },
      { out: { type: 'result', subtype: 'success', is_error: false, result: '픽셀 그림을 손질했고 확인을 기다립니다.' } }
    ]))
    const stepTime = (): string | null => {
      const steps = (JSON.parse(readFileSync(join(makerDir(char), 'status.json'), 'utf8')) as StatusFile).steps
      return Object.values(steps).flatMap((s) => [s.startedAt, s.endedAt]).filter((at): at is string => !!at).sort().at(-1) ?? null
    }
    const runner = createAgentRunner({ dir: join(game, 'runs'), stopGraceMs: 50, onUpdate: (update) => runs.set(key, update) })
    try {
      expect(runner.start({ target, agent: 'claude', executable: join(__dirname, 'fixtures/agents/fake-agent.mjs'), args: [], cwd: game,
        env: { ...process.env, FAKE_AGENT_SCRIPT: script }, progress: () => ({ step: '04-touch', at: stepTime() }) } as Parameters<typeof runner.start>[0]).ok).toBe(true)
      await expect.poll(() => runs.get(key)?.activity ?? '', { timeout: 3000 }).toContain('status.py finish')
      maker(char, '04-touch', 'needs_review', new Date().toISOString())
      writeFileSync(gate, '')
      await expect.poll(() => runs.get(key)?.state, { timeout: 3000 }).not.toBe('running')
      const r = runs.get(key) as AgentRunView & { blockedReason?: string }
      console.log('@@ 5 run after the agent ended: ' + JSON.stringify({ state: r.state, exitCode: r.exitCode, reason: r.reason, activity: r.activity, blockedReason: r.blockedReason ?? null }))
      show('5 step waits for review; the refused ls came after the step was written', char)
    } finally {
      await runner.stopAll('test end')
    }
  })
})

describe('U4 recheck: the run ends without progress after a refusal', () => {
  it('claude: refused, then gives up and ends (exit 0), step never written', async () => {
    const char = 'gaveup'
    maker(char, '04-touch', 'running', new Date(Date.now() - 5000).toISOString())
    const target: AgentTarget = { kind: 'make', gameId: 'g', char }
    const key = agentTargetKey(target)
    const script = join(game, 'agent-script.json')
    const use = (id: string, command: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })
    const result = (id: string, content: string, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content }] } })
    writeFileSync(script, JSON.stringify([
      { out: use('a', 'python3 -c "edit tiles.png"') }, { out: result('a', DENIED, true) },
      { out: { type: 'result', subtype: 'success', is_error: false, result: '타일 그림을 고칠 허용 도구가 없어 여기서 멈춥니다.' } }
    ]))
    const stepTime = (): string | null => {
      const steps = (JSON.parse(readFileSync(join(makerDir(char), 'status.json'), 'utf8')) as StatusFile).steps
      return Object.values(steps).flatMap((s) => [s.startedAt, s.endedAt]).filter((at): at is string => !!at).sort().at(-1) ?? null
    }
    const runner = createAgentRunner({ dir: join(game, 'runs'), stopGraceMs: 50, onUpdate: (update) => runs.set(key, update) })
    const started = Date.now()
    try {
      expect(runner.start({ target, agent: 'claude', executable: join(__dirname, 'fixtures/agents/fake-agent.mjs'), args: [], cwd: game,
        env: { ...process.env, FAKE_AGENT_SCRIPT: script }, progress: () => ({ step: '04-touch', at: stepTime() }) } as Parameters<typeof runner.start>[0]).ok).toBe(true)
      await expect.poll(() => runs.get(key)?.state, { timeout: 3000 }).not.toBe('running')
      const r = runs.get(key) as AgentRunView & { blockedReason?: string }
      console.log('@@ 6 run: ' + JSON.stringify({ state: r.state, exitCode: r.exitCode, reason: r.reason, blockedReason: r.blockedReason ?? null, ms: Date.now() - started }))
      show('6 refused, ended without writing the step', char)
    } finally {
      await runner.stopAll('test end')
    }
  })
})
