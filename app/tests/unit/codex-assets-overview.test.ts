import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerMake } from '../../src/main/assets/transfer'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, saveGameMake } from '../../src/main/maker/usecases'
import { assetOverview } from '../../src/main/assets/overview'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { writeSettings } from '../../src/main/workbench'
import { agentTargetKey, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { READY_ASSET_KINDS, type ReadyAssetKind } from '../../src/shared/maker/kinds'
import { newSpec, type SpecStart } from '../../src/shared/maker/spec'
import { KIND_STEPS, STEP_STATES, type StepId } from '../../src/shared/maker/steps'
import { emptyAseprite } from '../fixtures/aseprite'
import { newManifest } from './fixtures/maker/v3'

const directoryReads = vi.hoisted(() => ({ path: '', count: 0 }))
vi.mock('node:fs', async (load) => {
  const fs = await load<typeof import('node:fs')>()
  return { ...fs, readdirSync: (path: string, options?: { withFileTypes: true }) => {
    if (path === directoryReads.path) directoryReads.count++
    return options ? fs.readdirSync(path, options) : fs.readdirSync(path)
  } }
})

// 할 일 with the app's kinds of targets, as main/index.ts wires it (WP-2.1).
const { todoList } = createTodo(defaultTargets())

const NOW = '2026-11-15T00:00:00Z', OLD = '2026-11-14T23:59:00Z'
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const starts: Record<ReadyAssetKind, SpecStart> = {
  character: { kind: 'character', start: { kind: 'template', template: 'human' } },
  item: { kind: 'item', item: { size: 24, held: false } },
  prop: { kind: 'prop', prop: { footprint: [1, 1], tileSize: 16, heightAllowance: 2, shadow: false } },
  material: { kind: 'material', material: { tileSize: 16, repeat: 'both', variants: 1 } },
  tileset: { kind: 'tileset', tileset: { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: '풀' }, lower: { source: 'words', description: '흙' } } },
  wall: { kind: 'wall', wall: { tileSize: 32, view: 'quarter', height: 2, layout: 6 } },
  map: { kind: 'map', map: { size: [8, 8], tileSize: 16, view: 'side', tilesets: [], props: [], description: '마을' } }
}
let game = ''
const dir = (name: string) => join(game, 'art/make', name)
function fixture(name: string, kind: ReadyAssetKind = 'item', at: StepId = '04-touch', state: StepRecord['state'] = 'needs_review'): void {
  const result = newSpec(name, starts[kind], OLD, [])
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  result.value.criteria.description = '물약'; result.value.criteria.palette.colors = ['#304050']
  mkdirSync(join(dir(name), 'requests'), { recursive: true })
  const spec = JSON.stringify(result.value), steps = KIND_STEPS[kind]
  const manifest = JSON.stringify({ ...newManifest(), char: name, specSha256: sha(spec), steps: steps.map((s) => ({ id: s.id, file: s.file, gate: s.gate !== null, outDir: s.outDir })) })
  const index = steps.findIndex((s) => s.id === at)
  const status: StatusFile = { version: 1, char: name, updatedAt: OLD, manifestSha256: sha(manifest), steps: Object.fromEntries(steps.map((s, i): [string, StepRecord] => [s.id, {
    state: i < index ? 'done' : i === index ? state : 'pending', attempt: 1, startedAt: OLD, endedAt: OLD, handled: [],
    outputs: s.id === '05-item' ? [{ file: `${name}.png`, label: '그림' }, { file: `${name}.aseprite`, label: '편집본' }, { file: 'item.json', label: '정보' }] : [],
    candidates: s.id === '01-design' && state === 'needs_review' ? ['01-design/design-v1.png'] : [], checks: [{ id: 'fits', ok: true, detail: '정상' }], message: null
  }])) }
  writeFileSync(join(dir(name), 'spec.json'), spec)
  writeFileSync(join(dir(name), 'requests/manifest.json'), manifest)
  writeFileSync(join(dir(name), 'status.json'), JSON.stringify(status))
  writeFileSync(join(dir(name), 'decisions.json'), JSON.stringify({ version: 1, char: name, decisions: [] }))
  const png = new PNG({ width: 24, height: 24 }); png.data.set([48, 64, 80, 255], 20)
  writeFileSync(join(dir(name), `${name}.png`), PNG.sync.write(png))
  writeFileSync(join(dir(name), 'item.json'), JSON.stringify({ size: 24, grip: null }))
  if (kind === 'item' && at === '05-item' && state === 'done') writeFileSync(join(dir(name), `${name}.aseprite`), emptyAseprite())
}
function run(target: AgentTarget, state: AgentRunView['state'], denied = false): AgentRunView {
  return { id: 'r', key: agentTargetKey(target), target, agent: 'codex', state, startedAt: OLD, endedAt: state === 'running' ? null : NOW,
    stopping: false, exitCode: state === 'succeeded' ? 0 : null, activity: '작업', reason: '끝남', denied: denied ? ['Bash: denied'] : [] }
}
const overview = () => assetOverview('g', game, () => null, NOW)
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'codex-assets-overview-'))
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('real-file asset overview classification and identity', () => {
  // Keep each kind's real-file matrix in its own game so path checks scan only its siblings.
  it.each(READY_ASSET_KINDS)('agrees with todo for every step, run, queue and auto state of %s', (kind) => {
    const assetCount = KIND_STEPS[kind].length * STEP_STATES.length
    let index = 0
    for (const step of KIND_STEPS[kind]) for (const state of STEP_STATES) {
      fixture(`asset_${index++}`, kind, step.id, state)
    }
    const runCases: (AgentRunView['state'] | null)[] = [null, 'running', 'succeeded', 'failed', 'stopped']
    let checked = 0
    for (const state of runCases) for (const denied of [false, true]) for (const queued of [false, true]) for (const auto of [false, true]) {
      const runOf = (t: AgentTarget) => state === null ? null : run(t, state, denied)
      const queuedOf = () => queued ? 0 : null
      const assets = assetOverview('g', game, runOf, NOW, auto, queuedOf)
      const todos = todoList('g', game, '/repo', runOf, NOW, auto, queuedOf).items
      expect(assets.makes).toHaveLength(assetCount)
      expect(new Set(assets.makes.map((r) => r.char)).size).toBe(assetCount)
      const byName = new Map(todos.flatMap((r) => r.target.kind === 'make' ? [[r.target.char, r] as const] : []))
      for (const row of assets.makes) {
        // 할 일's 멈춘 것 shows in the asset list as 실행 기다림 (idle) or 문제 있음 (stopped), see shared/overview.ts.
        const group = row.state === 'queued' ? 'running' : row.state === 'idle' ? 'stopped' : row.state
        expect(byName.get(row.char)?.group).toBe(group)
        expect(byName.get(row.char)?.task).toBe(row.task); checked++
      }
    }
    expect(checked).toBe(assetCount * runCases.length * 8)
  }, 60_000)
  it('includes unsent assets of all ready kinds only as drafts, not todo', () => {
    const store = createMakeStore(game)
    expect(saveGameMake(store, 'quarter', 32).ok).toBe(true)
    for (const kind of READY_ASSET_KINDS) expect(createAsset(store, `draft_${kind}`, starts[kind], OLD).ok).toBe(true)
    expect(overview().makes.map((r) => r.state)).toEqual(Array(READY_ASSET_KINDS.length).fill('draft'))
    expect(todoList('g', game, '/repo', () => null, NOW).items).toHaveLength(0)
  })
  it.each(['spec.json', 'status.json', 'requests/manifest.json', 'decisions.json'])('isolates broken %s and retains healthy siblings', (file) => {
    fixture('broken'); fixture('healthy'); writeFileSync(join(dir('broken'), file), '{broken')
    expect(overview().makes).toHaveLength(2)
    expect(overview().makes.find((r) => r.char === 'broken')?.state).toBe('stopped')
  })
  it('reads the maker folder once per overview or todo query and sees newly added folders', () => {
    fixture('finished', 'item', '05-item', 'done')
    fixture('ready', 'item', '05-item', 'done')
    expect(registerMake(game, 'finished')).toMatchObject({ ok: true })
    directoryReads.path = realpathSync(join(game, 'art/make'))
    directoryReads.count = 0
    try {
      expect(overview().makes.map(({ char }) => char)).toEqual(['ready'])
      expect(directoryReads.count).toBe(1)
      expect(todoList('g', game, '/repo', () => null, NOW).items).toHaveLength(1)
      expect(directoryReads.count).toBe(2)
      fixture('new_item', 'item', '05-item', 'done')
      expect(overview().makes.map(({ char }) => char).sort()).toEqual(['new_item', 'ready'])
      expect(directoryReads.count).toBe(3)
    } finally {
      directoryReads.path = ''
    }
  })
  it('deduplicates a registered asset while preserving its completed maker folder', () => {
    fixture('finished', 'item', '05-item', 'done')
    expect(registerMake(game, 'finished')).toMatchObject({ ok: true })
    expect(overview().makes).toHaveLength(0)
    expect(overview().registered.map((r) => [r.name, r.made])).toEqual([['finished', true]])   // 제작 화면 열기
  })
  it('keeps one card when registered content and an unfinished maker share an ID', () => {
    fixture('collision')
    mkdirSync(join(game, 'assets/characters/collision'))
    writeFileSync(join(game, 'assets/characters/collision/base.png'), readFileSync(join(dir('collision'), 'collision.png')))
    const value = overview()
    expect(value.makes.length + value.registered.length).toBe(1)
  })
  it('keeps one card after the leftover registered maker status is damaged', () => {
    fixture('finished', 'item', '05-item', 'done')
    expect(registerMake(game, 'finished')).toMatchObject({ ok: true })
    writeFileSync(join(dir('finished'), 'status.json'), '{broken')
    const value = overview()
    expect(value.makes.length + value.registered.length).toBe(1)
  })
  it('does not silently omit a partially created asset whose spec disappeared', () => {
    fixture('partial'); rmSync(join(dir('partial'), 'spec.json'))
    expect(overview().makes).toHaveLength(1)
  })
  it('measures ten synchronous overview reads for 200 real-file assets', () => {
    for (let n = 0; n < 200; n++) fixture(`item_${n}`)
    const samples: number[] = []
    for (let n = 0; n < 10; n++) {
      const start = performance.now(); const value = overview(); samples.push(performance.now() - start)
      expect(value.makes).toHaveLength(200)
    }
    writeFileSync('/tmp/codex-assets-benchmark.json', JSON.stringify({ assets: 200, kind: 'item', stage: '04-touch', png: '24x24', milliseconds: samples, thumbnailsIncluded: false }))
    console.info('codex assets overview 200:', samples.map((ms) => Math.round(ms)))
  }, 30_000)
})
