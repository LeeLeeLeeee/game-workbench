import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { assetOverview, productionProgress } from '../../src/main/assets/overview'
import { createMakeStore } from '../../src/main/maker/store'
import { pickCandidate } from '../../src/main/maker/usecases'
import { defaultTargets } from '../../src/main/targets'
import { createTodo } from '../../src/main/todo'
import { agentTargetKey, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { newSpec } from '../../src/shared/maker/spec'
import { MAP_STEPS, type StepId } from '../../src/shared/maker/steps'
import { newManifest } from './fixtures/maker/v3'

const OLD = '2026-11-14T08:00:00.000Z'
const END = '2026-11-14T08:30:00.000Z'
const NOW = '2026-11-14T09:00:00.000Z'
const CHAR = 'arena'
const target: AgentTarget = { kind: 'make', gameId: 'g', char: CHAR }
const key = agentTargetKey(target)
const candidate = '01-design/choice.png'
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const { todoList } = createTodo(defaultTargets(), productionProgress)
let game = ''

beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'todo-map-review-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

function maker(step: StepId, state: StepRecord['state'], at = OLD, change?: (record: StepRecord) => void) {
  const spec = newSpec(CHAR, { kind: 'map', map: {
    size: [8, 8], tileSize: 16, view: 'side', tilesets: [], props: [], description: 'Cave'
  } }, OLD, [])
  if (!spec.ok) throw new Error(JSON.stringify(spec.problems))
  spec.value.criteria.description = 'Cave'
  spec.value.criteria.palette.colors = ['#304050']
  const folder = join(game, 'art/make', CHAR)
  mkdirSync(join(folder, 'requests'), { recursive: true })
  mkdirSync(join(folder, '01-design'), { recursive: true })
  const png = new PNG({ width: 16, height: 16 })
  png.data.set([48, 64, 80, 255])
  writeFileSync(join(folder, candidate), PNG.sync.write(png))
  const bytes = JSON.stringify(spec.value)
  writeFileSync(join(folder, 'spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), char: CHAR, specSha256: digest(bytes),
    steps: MAP_STEPS.map(({ id, file, gate, outDir }) => ({ id, file, gate: gate !== null, outDir })) })
  writeFileSync(join(folder, 'requests/manifest.json'), manifest)
  const index = MAP_STEPS.findIndex((definition) => definition.id === step)
  const status: StatusFile = { version: 1, char: CHAR, updatedAt: at, manifestSha256: digest(manifest),
    steps: Object.fromEntries(MAP_STEPS.map(({ id }, i): [string, StepRecord] => [id, {
      state: i < index ? 'done' : i === index ? state : 'pending', attempt: 1,
      startedAt: i <= index ? at : null, endedAt: i < index || (i === index && state !== 'running') ? at : null,
      handled: [], outputs: [], candidates: id === '01-design' ? [candidate] : [],
      checks: [{ id: 'fits', ok: true, detail: '정상' }], message: null
    }])) }
  change?.(status.steps[step])
  writeFileSync(join(folder, 'status.json'), JSON.stringify(status))
  writeFileSync(join(folder, 'decisions.json'), JSON.stringify({ version: 1, char: CHAR, decisions: [] }))
}

function run(overrides: Partial<AgentRunView> = {}): AgentRunView {
  return { id: 'r', key, target, agent: 'codex', state: 'failed', stopping: false, startedAt: OLD,
    endedAt: END, exitCode: 126, activity: '기록 읽는 중', reason: null, denied: [], ...overrides }
}

const row = (last: AgentRunView | null = null, auto = false, queued = false) =>
  todoList('g', game, '/repo', (t) => agentTargetKey(t) === key ? last : null, NOW, auto,
    () => queued ? { game: 1, total: 2 } : null).items.find((item) => item.key === key)

it('shows a rejected map command once the run ends without progress', () => {
  maker('01-design', 'needs_review')
  const blocked = run({ blockedReason: '허용된 도구가 아닙니다', blockedAt: END, blockedStep: '01-design' })
  const active = row({ ...blocked, state: 'running', endedAt: null, exitCode: null })
  expect(active).toMatchObject({ task: expect.not.stringContaining('허용된 도구가 아닙니다') })
  expect(row(blocked)).toMatchObject({ group: 'stopped', short: '막힘', blockedReason: '허용된 도구가 아닙니다',
    task: expect.stringContaining('실행 기록에서 명령과 이유를 확인하세요') })
  maker('01-design', 'needs_review', NOW)
  expect(row(blocked)).toMatchObject({ group: 'review', task: '후보가 하나입니다. 확인하고 고르세요' })
})

it('shows the map step’s own tool failure and next action', () => {
  maker('02-pixel', 'failed', NOW, (record) => {
    record.cause = 'tool'
    record.message = 'Aseprite를 찾을 수 없습니다.'
  })
  expect(row()).toMatchObject({ group: 'stopped', short: '막힘', blockedReason: 'Aseprite를 찾을 수 없습니다.',
    task: 'Aseprite를 찾을 수 없습니다 · 칸 색상표 변환 도구가 실패했습니다. 진단을 보고 같은 디자인으로 다시 요청하세요' })
})

it('offers a saved map candidate for a batch and gives the same stage in the asset list', () => {
  maker('01-design', 'needs_review')
  expect(pickCandidate(createMakeStore(game), CHAR, '01-design', candidate, NOW).ok).toBe(true)
  expect(row()).toMatchObject({ group: 'idle', enqueueable: true,
    task: '후보를 골랐습니다. 실행을 눌러 다음 단계를 시작하세요' })
  expect(row(null, true)?.task).toBe('후보를 골랐습니다. 실행을 눌러 이어서 하세요')
  expect(row(null, true)?.enqueueable).toBeUndefined()
  expect(row(null, false, true)).toMatchObject({ group: 'running', queued: { game: 1, total: 2 },
    task: '칸 색상표 · 대기 · 이 게임에서 1번째 · 전체 2번째' })
  expect(assetOverview('g', game, () => null, NOW).makes.find((make) => make.char === CHAR))
    .toMatchObject({ kind: 'map', stage: '칸 색상표', state: 'idle' })
  expect(row(run({ decision: { id: 'd1', at: NOW }, startedAt: NOW, endedAt: NOW }))?.enqueueable).toBeUndefined()
})
