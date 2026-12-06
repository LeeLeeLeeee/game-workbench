import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate } from '../../src/main/maker/usecases'
import { productionProgress } from '../../src/main/assets/overview'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { writeSettings } from '../../src/main/workbench'
import { runSinceDecision, agentTargetKey, START_FAILED, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import type { DecisionsFile, StatusFile, StepRecord } from '../../src/shared/maker/files'
import { newSpec } from '../../src/shared/maker/spec'
import { ITEM_STEPS, type StepId } from '../../src/shared/maker/steps'
import { newManifest } from './fixtures/maker/v3'

// 할 일 with the app's kinds of targets, as main/index.ts wires it (WP-2.1).
const { todoList } = createTodo(defaultTargets(), productionProgress)

const NOW = '2026-11-14T09:00:00.000Z'
const OLD = '2026-11-14T08:00:00.000Z'
const sha = (bytes: string | Buffer): string => createHash('sha256').update(bytes).digest('hex')
let game = ''
const runs = new Map<string, AgentRunView>()
const list = () => todoList('g', game, '/repo', (t) => runs.get(agentTargetKey(t)) ?? null, NOW).items
const makerDir = (name: string) => join(game, 'art/make', name)

function run(target: AgentTarget, state: AgentRunView['state'], denied: string[] = []): AgentRunView {
  return { id: 'r', key: agentTargetKey(target), target, agent: 'codex', state, stopping: false, startedAt: OLD,
    endedAt: state === 'running' ? null : NOW, exitCode: state === 'succeeded' ? 0 : null, activity: '그림 제작', reason: '종료 이유', denied }
}

function maker(name: string, at: StepId = '04-touch', state: StepRecord['state'] = 'needs_review', updatedAt = OLD): StatusFile {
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
    outputs: s.id === '05-item' ? [{ file: `${name}.png`, label: '아이콘' }, { file: 'item.json', label: '정보' }, { file: `${name}.aseprite`, label: '편집본' }] : [],
    candidates: s.id === '01-design' && state === 'needs_review' ? ['01-design/design-v1.png'] : [], checks: [{ id: 'fits', ok: true, detail: '정상' }], message: null
  }])) }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  writeFileSync(join(dir, 'decisions.json'), JSON.stringify({ version: 1, char: name, decisions: [] }))
  const png = new PNG({ width: 24, height: 24 })
  png.data.set([48, 64, 80, 255], 5 * 4)
  writeFileSync(join(dir, `${name}.png`), PNG.sync.write(png))
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 24, grip: null }))
  writeFileSync(join(dir, `${name}.aseprite`), 'single icon layer')
  return status
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'codex-todo-list-'))
  runs.clear()
  mkdirSync(join(game, 'assets/characters/hero'), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
  const png = new PNG({ width: 4, height: 4 }); png.data.set([48, 64, 80, 255], 16)
  writeFileSync(join(game, 'assets/characters/hero/base.png'), PNG.sync.write(png))
  writeFileSync(join(game, 'assets/characters/hero/asset.json'), JSON.stringify({ version: 1, motions: { base: { frameWidth: 4, frameHeight: 4, frameCount: 1 } } }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('last: terminal runs and decision clock boundaries', () => {
  it.each(['equal', 'backward'] as const)('keeps a permission failure after a decision even when its clock is %s', (clock) => {
    maker('clock')
    expect(confirmGate(createMakeStore(game), 'clock', '04-touch', NOW).ok).toBe(true)
    const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'clock' }
    // 2026-11-15: a run started after the decision records it (AgentRunView.decision, written by agents/ipc), and that,
    // not the clocks, says the run came after it. A record without it is an older one and is compared by time.
    const decided = (JSON.parse(readFileSync(join(makerDir('clock'), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
    const failure = { ...run(target, 'failed', ['Bash: denied']), startedAt: NOW,
      endedAt: clock === 'equal' ? NOW : OLD, decision: { id: decided.id, at: decided.at } }
    runs.set(agentTargetKey(target), failure)
    expect(list()[0].group).toBe('stopped')
    expect(list()[0].task).toContain('허락되지 않은 명령')
  })
  it('hides only a definitely older failure and preserves an invalid-date failure', () => {
    const t: AgentTarget = { kind: 'make', gameId: 'g', char: 'clock' }
    const failure = { ...run(t, 'failed'), endedAt: OLD }
    // 2026-11-15: the waiting decision is passed whole (id and time); this older record has no `decision`, so time decides.
    expect(runSinceDecision(failure, { id: 'd1', at: NOW })).toBeNull()
    expect(runSinceDecision(failure, { id: 'd1', at: 'invalid' })).toBe(failure)
    expect(runSinceDecision({ ...failure, state: 'running' }, { id: 'd1', at: NOW })?.state).toBe('running')
  })
  it('a run that started before the waiting decision is hidden whatever its clocks say', () => {
    const t: AgentTarget = { kind: 'make', gameId: 'g', char: 'clock' }
    const later = { ...run(t, 'failed', ['Bash: denied']), startedAt: NOW, endedAt: NOW, decision: { id: 'd1', at: OLD } }
    expect(runSinceDecision(later, { id: 'd2', at: OLD })).toBeNull()
    expect(runSinceDecision({ ...later, decision: null }, { id: 'd1', at: OLD })).toBeNull()
    expect(runSinceDecision(later, { id: 'd1', at: OLD })).toBe(later)
  })
  it('a start that failed after a confirm says to check 설정 before 실행 again', () => {
    maker('nostart')
    expect(confirmGate(createMakeStore(game), 'nostart', '04-touch', NOW).ok).toBe(true)
    const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'nostart' }
    const decided = (JSON.parse(readFileSync(join(makerDir('nostart'), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
    runs.set(agentTargetKey(target), { ...run(target, 'failed'), startedAt: NOW, endedAt: NOW, activity: START_FAILED,
      reason: '에이전트를 시작하지 못했습니다: 설정한 Claude Code 경로에 실행 파일이 없습니다', decision: { id: decided.id, at: decided.at } })
    expect(list()[0].group).toBe('stopped')
    expect(list()[0].task).toContain('에이전트를 실행하지 못했습니다. 설정(⚙)에서 에이전트 실행 방법을 확인한 뒤 ‘실행’을 누르세요')
    expect(list()[0].task).not.toContain('실행을 눌러 이어서 하세요')
  })
  it('without a failed start the next action stays 실행 or the agent', () => {
    maker('plain')
    expect(confirmGate(createMakeStore(game), 'plain', '04-touch', NOW).ok).toBe(true)
    expect(list()[0].task).not.toContain('설정을 확인한')
  })
  it('keeps corrupted decisions visible as stopped, with a reason', () => {
    maker('corrupt'); writeFileSync(join(makerDir('corrupt'), 'decisions.json'), '{bad')
    expect(list()).toHaveLength(1)
    expect(list()[0]).toMatchObject({ group: 'stopped', task: expect.stringContaining('기록') })
  })
})
