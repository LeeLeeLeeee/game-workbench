import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAnimation, listAnimations, publishAnimation, retryAnimation } from '../../src/main/assets/animation'
import { registerMake } from '../../src/main/assets/transfer'
import { createExperiment, getExperiment, saveRequest } from '../../src/main/gym/experiments'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate, requestRedo } from '../../src/main/maker/usecases'
import { productionProgress } from '../../src/main/assets/overview'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { writeSettings } from '../../src/main/workbench'
import { agentTargetKey, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import type { AnimationRequest } from '../../src/shared/animation'
import type { AttemptInput, ExperimentFile } from '../../src/shared/experiments'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { newSpec } from '../../src/shared/maker/spec'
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
  writeFileSync(join(dir, `${name}.aseprite`), emptyAseprite())
  return status
}

const base: AnimationRequest = { motion: 'attack', sourceMotion: 'base', sourceFrame: 0, frameCount: 2, durationMs: 100, loop: false, route: 'sheet', direction: '기준 방향', brief: '칼을 휘둘러 회수' }
function animation(motion = 'attack') {
  const made = createAnimation(game, 'hero', { ...base, motion })
  if (!made.ok) throw new Error(made.message)
  const job = listAnimations(game, 'hero', '/repo').find((j) => j.spec.id === made.id)
  if (!job) throw new Error('missing animation fixture')
  return { ...job, dir: join(game, job.dir) }
}
function reviewAnimation(motion = 'attack') {
  const job = animation(motion)
  const png = new PNG({ width: 8, height: 4 })
  png.data.set([48, 64, 80, 255], 4)
  png.data.set([48, 64, 80, 255], 6 * 4)
  writeFileSync(join(job.dir, 'sheet.png'), PNG.sync.write(png))
  writeFileSync(join(job.dir, 'draft.aseprite'), 'hash fixture')
  writeFileSync(join(job.dir, 'result.json'), JSON.stringify({ version: 1, requestSha256: sha(readFileSync(join(job.dir, 'request.json'))), pngSha256: sha(readFileSync(join(job.dir, 'sheet.png'))), asepriteSha256: sha(readFileSync(join(job.dir, 'draft.aseprite'))), durations: [80, 160], review: '두 프레임의 얼굴, 손과 접지를 실제로 확인했습니다.' }))
  writeFileSync(join(job.dir, 'status.json'), JSON.stringify({ version: 1, state: 'review', updatedAt: OLD }))
  return job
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
  it('groups maker review, live, failed and malformed status once each, oldest first', () => {
    maker('review', '04-touch'); maker('live', '02-pixel', 'running'); maker('failed', '01-design', 'failed'); maker('broken')
    writeFileSync(join(makerDir('broken'), 'status.json'), '{broken')
    const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'live' }; runs.set(agentTargetKey(target), run(target, 'running'))
    const items = list()
    expect(items.map((i) => [i.target.kind === 'make' && i.target.char, i.group])).toEqual([['review', 'review'], ['live', 'running'], ['broken', 'stopped'], ['failed', 'stopped']])
    expect(new Set(items.map((i) => i.key)).size).toBe(4)
  })
  it('keeps an asset with malformed spec visible as stopped', () => {
    maker('broken'); writeFileSync(join(makerDir('broken'), 'spec.json'), '{broken')
    expect(list()).toHaveLength(1)
    expect(list()[0].group).toBe('stopped')
  })
  it('classifies successful runs with permission denials as stopped', () => {
    maker('denied'); const t: AgentTarget = { kind: 'make', gameId: 'g', char: 'denied' }
    runs.set(agentTargetKey(t), run(t, 'succeeded', ['Bash: denied']))
    expect(list()[0]).toMatchObject({ group: 'stopped', task: expect.stringContaining('허락되지 않은 명령') })
  })
  it('counts all three target kinds together without duplicate keys', () => {
    maker('review'); animation('waiting'); const e = experiment()
    writeFileSync(join(e.dir, 'result.json'), JSON.stringify({ version: 1, experiment: e.id, attempt: 'a1', inputHash: e.input.inputHash, summary: '완료', files: [], savedAt: NOW }))
    const items = list()
    expect(items.filter((i) => i.group === 'review')).toHaveLength(2)
    expect(items.filter((i) => i.group === 'idle')).toHaveLength(1)
    expect(new Set(items.map((i) => i.target.kind))).toEqual(new Set(['make', 'animation', 'experiment']))
    expect(new Set(items.map((i) => i.key)).size).toBe(3)
  })
  it('shows review/requested/failed animations and removes published/superseded ones', () => {
    const published = reviewAnimation('published'); expect(publishAnimation(game, 'hero', published.spec.id, '/repo').ok).toBe(true)
    const superseded = reviewAnimation('superseded'); expect(retryAnimation(game, 'hero', superseded.spec.id, '손 위치를 고쳐 주세요').ok).toBe(true)
    const review = reviewAnimation('review'); const failed = animation('failed')
    writeFileSync(join(failed.dir, 'status.json'), JSON.stringify({ version: 1, state: 'failed', message: '실패 이유' }))
    const items = list()
    expect(items.find((i) => i.target.kind === 'animation' && i.target.id === review.spec.id)?.group).toBe('review')
    expect(items.find((i) => i.target.kind === 'animation' && i.target.id === failed.spec.id)?.group).toBe('stopped')
    expect(items).toHaveLength(3)
    expect(new Set(items.map((i) => i.key)).size).toBe(3)
  })
  it('isolates a malformed animation status rather than hiding all good siblings', () => {
    const good = reviewAnimation('good'); const bad = animation('bad')
    writeFileSync(join(bad.dir, 'status.json'), '{broken')
    expect(list().find((i) => i.target.kind === 'animation' && i.target.id === good.spec.id)?.group).toBe('review')
  })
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
  it.each(['waiting', 'failed', 'review', 'invalid', 'adopted', 'rejected'] as const)('maps experiment %s without executing Godot', (state) => {
    const e = experiment()
    if (state === 'failed') writeFileSync(join(e.dir, 'agent.json'), JSON.stringify({ status: 'failed', reason: '실패' }))
    if (state === 'invalid') writeFileSync(join(e.dir, 'result.json'), '{bad')
    if (state === 'review' || state === 'adopted') writeFileSync(join(e.dir, 'result.json'), JSON.stringify({ version: 1, experiment: e.id, attempt: 'a1', inputHash: e.input.inputHash, summary: '검사 결과', files: [], savedAt: NOW }))
    if (state === 'adopted' || state === 'rejected') {
      const file = join(dirname(dirname(e.dir)), 'experiment.json'); const data = JSON.parse(readFileSync(file, 'utf8')) as ExperimentFile
      if (state === 'adopted') data.adopted = 'a1'
      else data.attempts[0].rejected = { reason: '사용 안 함', at: NOW }
      writeFileSync(file, JSON.stringify(data))
    }
    expect(list().map((i) => i.group)).toEqual(state === 'adopted' || state === 'rejected' ? [] : [state === 'review' ? 'review' : state === 'waiting' ? 'idle' : 'stopped'])
  })
  it('keeps corrupt experiment records visible as stopped', () => {
    const e = experiment(); writeFileSync(join(dirname(dirname(e.dir)), 'experiment.json'), '{bad')
    expect(list()).toHaveLength(1)
    expect(list()[0].group).toBe('stopped')
  })
  // Changed in the 2026-11-14 review: 할 일 lists an experiment by its latest attempt, the same basis as the experiment's
  // own state (shared/experiments.ts experimentState). A new attempt made from a1 replaces it; a1 stays in the 실험 screen.
  it.each(['review', 'rejected', 'adopted'] as const)('lists the latest attempt with the previous attempt in state %s', (state) => {
    const e = experiment()
    writeFileSync(join(e.dir, 'result.json'), JSON.stringify({ version: 1, experiment: e.id, attempt: 'a1', inputHash: e.input.inputHash, summary: '늦게 완성된 결과', files: [], savedAt: NOW }))
    expect(saveRequest(game, '/repo', e.id, { want: '다른 시도', problem: '', keep: '' }, 'a1').ok).toBe(true)
    if (state !== 'review') {
      const file = join(dirname(dirname(e.dir)), 'experiment.json')
      const data = JSON.parse(readFileSync(file, 'utf8')) as ExperimentFile
      if (state === 'adopted') data.adopted = 'a1'
      else data.attempts[0].rejected = { reason: '사용 안 함', at: NOW }
      writeFileSync(file, JSON.stringify(data))
    }
    expect(list()).toHaveLength(1)
    expect(list()[0]).toMatchObject({ group: 'idle', target: { attempt: 'a2' }, previousAttempt: { n: 1, state } })
  })
  it('keeps a completed maker visible after a name collision', () => {
    maker('collision', '05-item', 'done')
    mkdirSync(join(game, 'assets/characters/collision'))
    writeFileSync(join(game, 'assets/characters/collision/existing.png'), 'user picture')
    expect(registerMake(game, 'collision')).toMatchObject({ ok: false, message: expect.stringContaining('이미') })
    expect(list().some((i) => i.target.kind === 'make' && i.target.char === 'collision')).toBe(true)
  })
  it('blocks an incomplete contract and makes registration of the same generation idempotent', () => {
    maker('broken_copy', '05-item', 'done'); rmSync(join(makerDir('broken_copy'), 'item.json'))
    expect(registerMake(game, 'broken_copy').ok).toBe(false)
    expect(readdirSync(join(game, 'assets/characters')).sort()).toEqual(['hero'])
    maker('double', '05-item', 'done'); expect(registerMake(game, 'double').ok).toBe(true)
    const before = readFileSync(join(game, 'assets/characters/double/double.png'))
    expect(registerMake(game, 'double')).toEqual({ ok: true })
    expect(readFileSync(join(game, 'assets/characters/double/double.png'))).toEqual(before)
    expect(readdirSync(join(game, 'assets/characters')).some((n) => n.startsWith('.register-'))).toBe(false)
  })
  it('exposes the unhandled final confirmation after an app interruption, without pretending it is complete', () => {
    maker('interrupted', '05-item')
    expect(confirmGate(createMakeStore(game), 'interrupted', '05-item', NOW).ok).toBe(true)
    expect(registerMake(game, 'interrupted').ok).toBe(false)
    // Changed in the 2026-11-14 review: the recorded last confirm needs no agent; it offers 게임에 넣기 again.
    expect(list()[0]).toMatchObject({ group: 'stopped', task: expect.stringContaining('게임에 넣기') })
    expect(existsSync(join(game, 'assets/characters/interrupted'))).toBe(false)
  })
  it('rejects a rapid redo after confirmation without overwriting the first decision', () => {
    maker('rapid'); const store = createMakeStore(game)
    expect(confirmGate(store, 'rapid', '04-touch', NOW).ok).toBe(true)
    const before = readFileSync(join(makerDir('rapid'), 'decisions.json'))
    expect(requestRedo(store, 'rapid', '04-touch', '손잡이를 바꿔 주세요', NOW).ok).toBe(false)
    expect(readFileSync(join(makerDir('rapid'), 'decisions.json'))).toEqual(before)
  })
  it.each(['../outside', '../../outside', 'bad/name', 'bad\\name'])('rejects invalid target %s at the confirmation boundary', (char) => {
    const store = createMakeStore(game)
    expect(confirmGate(store, char, '05-item', NOW).ok).toBe(false)
    expect(registerMake(game, char).ok).toBe(false)
  })
  it('rejects a symlink while registering and cleans its temporary folder', () => {
    maker('symlink', '05-item', 'done'); rmSync(join(makerDir('symlink'), 'item.json'))
    symlinkSync(join(game, 'assets/characters/hero/asset.json'), join(makerDir('symlink'), 'item.json'))
    expect(registerMake(game, 'symlink').ok).toBe(false)
    expect(readdirSync(join(game, 'assets/characters')).sort()).toEqual(['hero'])
  })
  it('measures 200 maker assets + 500 animation requests with real files, checks counts/order and duplicate keys', () => {
    const source = new PNG({ width: 64, height: 64 })
    source.data.set([48, 64, 80, 255], 16)
    writeFileSync(join(game, 'assets/characters/hero/base.png'), PNG.sync.write(source))
    writeFileSync(join(game, 'assets/characters/hero/asset.json'), JSON.stringify({ version: 1, motions: { base: { frameWidth: 64, frameHeight: 64, frameCount: 1 } } }))
    for (let n = 0; n < 200; n++) maker(`item_${n.toString().padStart(3, '0')}`, '04-touch', 'needs_review', new Date(Date.parse(OLD) + n).toISOString())
    const first = animation('motion_000'); const parent = dirname(first.dir)
    for (let n = 1; n < 500; n++) {
      const id = `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`; const dir = join(parent, id)
      cpSync(first.dir, dir, { recursive: true })
      writeFileSync(join(dir, 'request.json'), JSON.stringify({ ...first.spec, id, motion: `motion_${n}`, createdAt: new Date(Date.parse(OLD) + n).toISOString() }))
    }
    const samples: number[] = []
    for (let n = 0; n < 5; n++) {
      const start = performance.now(); const items = list(); samples.push(performance.now() - start)
      expect(items.filter((i) => i.group === 'review')).toHaveLength(200)
      expect(items.filter((i) => i.group === 'idle')).toHaveLength(500)
      expect(new Set(items.map((i) => i.key)).size).toBe(700)
      for (const group of ['review', 'idle']) {
        const dates = items.filter((i) => i.group === group).map((i) => i.updatedAt)
        expect(dates).toEqual([...dates].sort())
      }
    }
    writeFileSync('/tmp/codex-todo-benchmark.json', JSON.stringify({ makerAssets: 200, animationRequests: 500, sourceFrame: '64x64', milliseconds: samples.map((n) => Math.round(n)) }))
  }, 30_000)
})
