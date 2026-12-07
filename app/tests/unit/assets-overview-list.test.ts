import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, saveCriteria, saveGameMake, sendToAgent } from '../../src/main/maker/usecases'
import { assetOverview, productionProgress } from '../../src/main/assets/overview'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { writeSettings } from '../../src/main/workbench'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { roomChecksFileName } from '../../src/shared/maker/roomChecks'
import { KIND_STEPS, type StepId } from '../../src/shared/maker/steps'

// 할 일 with the app's kinds of targets, as main/index.ts wires it (WP-2.1).
const { todoList } = createTodo(defaultTargets(), productionProgress)

// The old 에셋 목록 (listMakes, removed 2026-11-15) had these two checks; they now go through 에셋 목록's own read
// (assetOverview, the assetOverview IPC) with real files.
const T0 = '2026-11-15T00:00:00.000Z'
const at = (minutes: number): string => new Date(Date.parse(T0) + minutes * 60_000).toISOString()
let game = ''
const store = () => createMakeStore(game)
const folder = (char: string) => join(game, 'art/make', char)
const row = (char: string, now = at(1)) => assetOverview('g', game, () => null, now).makes.find((r) => r.char === char)

/** An item whose request is saved, with 기준 description and a two-colour palette. */
function sentItem(char: string): void {
  const s = store()
  expect(createAsset(s, char, { kind: 'item', item: { size: 24, held: false } }, T0).ok).toBe(true)
  const criteria = getMake(s, char, T0)!.spec.criteria
  expect(saveCriteria(s, char, { ...criteria, description: '붉은 물약', palette: { file: null, colors: ['#000000', '#ffffff'] } }).ok).toBe(true)
  expect(sendToAgent(s, char, T0).ok).toBe(true)
}

/** status.json for the saved request: steps before `step` done, `step` in `state`, written at T0. */
function writeStatus(char: string, step: StepId, state: StepRecord['state']): void {
  const manifest = readFileSync(join(folder(char), 'requests/manifest.json'))
  const steps = KIND_STEPS.item
  const index = steps.findIndex((s) => s.id === step)
  const status: StatusFile = { version: 1, char, updatedAt: T0, manifestSha256: createHash('sha256').update(manifest).digest('hex'),
    steps: Object.fromEntries(steps.map((s, i): [string, StepRecord] => [s.id, { state: i < index ? 'done' : i === index ? state : 'pending', attempt: 1,
      startedAt: T0, endedAt: i < index ? T0 : null, handled: [], outputs: [], candidates: [], checks: [], message: null }])) }
  writeFileSync(join(folder(char), 'status.json'), JSON.stringify(status))
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'assets-overview-list-'))
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('에셋 목록 (assetOverview) with real files', () => {
  it('reads the room setup and highest version checked in Godot', () => {
    const setup = { view: 'quarter' as const, size: [16, 12] as [number, number], tileSize: 16,
      description: '동굴 방', tilesets: [], props: [] }
    expect(saveGameMake(store(), 'quarter', 16).ok).toBe(true)
    expect(createAsset(store(), 'cave', { kind: 'map', map: setup }, T0).ok).toBe(true)
    const checks = join(folder('cave'), roomChecksFileName)
    expect(row('cave')?.room).toEqual({ setup: { view: 'quarter', size: [16, 12] }, check: null })
    writeFileSync(checks, JSON.stringify({ schemaVersion: 1, checks: [
      { version: 4 }, { version: 2, tried: { result: 'problem', note: '출구가 막혔어요', at: T0 } },
      { version: 1, sceneOpenedAt: at(1) }, { version: -3, sceneOpenedAt: T0 },
    ] }))
    expect(row('cave')?.room?.check).toEqual({ version: 2, tried: { result: 'problem', note: '출구가 막혔어요', at: T0 } })
    writeFileSync(checks, '{broken')
    expect(row('cave')?.room?.check).toBeNull()
  })

  it('tells a 기준 changed after the request apart from a damaged record', () => {
    sentItem('changed')
    sentItem('damaged')
    const criteria = getMake(store(), 'changed', T0)!.spec.criteria
    expect(saveCriteria(store(), 'changed', { ...criteria, description: '푸른 물약' }).ok).toBe(true)
    writeFileSync(join(folder('damaged'), 'status.json'), '{broken')

    const hint = getMake(store(), 'changed', T0)!.job.hint
    expect(hint).toContain('요청을 다시 저장하세요')
    const changed = row('changed')!
    const damaged = row('damaged')!
    expect(changed).toMatchObject({ state: 'stopped', task: hint })
    expect(changed.task).not.toContain('읽을 수 없습니다')
    expect(damaged.state).toBe('stopped')
    expect(damaged.task).toContain('만든 기록 파일을 읽을 수 없습니다')
    expect(damaged.task).not.toContain('다시 저장')
    // 할 일 says the same for both.
    const todo = todoList('g', game, '/repo', () => null, at(1)).items
    expect(todo.find((i) => i.title === 'changed')?.task).toBe(changed.task)
    expect(todo.find((i) => i.title === 'damaged')?.task).toBe(damaged.task)
  })

  it('carries the injected time into a running step that has gone quiet', () => {
    sentItem('potion')
    writeStatus('potion', '04-touch', 'running')
    expect(row('potion', at(1))).toMatchObject({ state: 'running', stage: '픽셀 그림' })
    expect(row('potion', at(19))?.state).toBe('running')
    // Over 20 minutes without a file change (STALL_MS): stopped, with the stall's own words.
    expect(row('potion', at(21))).toMatchObject({ state: 'stopped', stage: '픽셀 그림', task: '한동안 소식이 없습니다. 오래 걸리는 작업일 수 있습니다. 에이전트 창에서 멈췄는지 보고, 멈췄으면 ‘실행’을 다시 누르세요' })
  })

  it('carries the injected time into a pending step past the grace after the last write', () => {
    sentItem('potion')
    writeStatus('potion', '04-touch', 'pending')
    expect(row('potion', at(1))?.state).toBe('running')
    // Past the 3-minute grace (PENDING_GRACE_MS) nobody is on it: the agent's turn, to be continued.
    expect(row('potion', at(4))).toMatchObject({ state: 'idle', task: '실행을 눌러 다음 단계를 시작하세요' })
  })
})
