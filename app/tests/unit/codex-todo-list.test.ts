import { legacyStaticSpec } from '../fixtures/maker'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { registerMake } from '../../src/main/assets/transfer'
import { createExperiment, getExperiment, saveRequest } from '../../src/main/gym/experiments'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate, requestRedo } from '../../src/main/maker/usecases'
import { productionProgress } from '../../src/main/assets/overview'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { writeSettings } from '../../src/main/workbench'
import { agentTargetKey, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import type { AttemptInput, ExperimentFile } from '../../src/shared/experiments'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { ITEM_STEPS, type StepId } from '../../src/shared/maker/steps'
import { newManifest } from './fixtures/maker/v3'
import { emptyAseprite } from '../fixtures/aseprite'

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
  const spec = legacyStaticSpec(name, { kind: 'item', item: { size: 24, held: false } }, OLD)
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
  writeFileSync(join(dir, `${name}.aseprite`), emptyAseprite())
  return status
}

function experiment() {
  const made = createExperiment(game, { name: 'logic-check', kind: 'logic', targetLabel: '피격', scene: 'hit', staging: null, importedFrom: null })
  if (!made.ok) throw new Error(made.message)
  const saved = saveRequest(game, '/repo', made.id, { want: '피격 검사', problem: '', keep: '' }, null)
  if (!saved.ok) throw new Error(saved.message)
  const dir = join(game, 'gym/experiments', made.id, 'attempts/a1')
  const input = JSON.parse(readFileSync(join(dir, 'input.json'), 'utf8')) as AttemptInput
  const target: AgentTarget = { kind: 'experiment', gameId: 'g', experiment: made.id, attempt: 'a1' }
  return { id: made.id, dir, input, target }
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

describe('independent todo filesystem integration', () => {
  it('moves an experiment working file to stopped when its process has stopped', () => {
    const e = experiment()
    writeFileSync(join(e.dir, 'agent.json'), JSON.stringify({ version: 1, experiment: e.id, attempt: 'a1', inputHash: e.input.inputHash, status: 'working', reason: '', at: OLD }))
    runs.set(agentTargetKey(e.target), run(e.target, 'stopped'))
    expect(getExperiment(game, '/repo', e.id).attempts[0].state).toBe('working')
    expect(list()[0].group).toBe('stopped')
  })
  it('distinguishes an experiment waiting for its first run from a failure before it writes an attempt state', () => {
    const e = experiment()
    expect(list()[0]).toMatchObject({ group: 'idle', task: '결과 1 · 실행 전입니다 · 실행하세요' })
    runs.set(agentTargetKey(e.target), run(e.target, 'failed'))
    expect(getExperiment(game, '/repo', e.id).attempts[0].state).toBe('waiting')
    expect(list()[0]).toMatchObject({ group: 'stopped', task: '결과 1 · 실행 실패: 종료 이유 · 실행하세요' })
  })
  it('keeps corrupt experiment records visible as stopped', () => {
    const e = experiment(); writeFileSync(join(dirname(dirname(e.dir)), 'experiment.json'), '{bad')
    expect(list()).toHaveLength(1)
    expect(list()[0].group).toBe('stopped')
  })
})
