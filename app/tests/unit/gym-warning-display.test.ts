import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { BugMemoEntry } from '../../src/shared/bugMemos'
import type { LogicAgentReport } from '../../src/shared/gymAgent'
import type { GymInputResult, GymInputRunResult } from '../../src/shared/gymInput'
import type { ExperimentView, GymItemView } from '../../src/shared/types'
import { BugMemoPanel } from '../../src/renderer/gym/BugMemoPanel'
import { InputTable } from '../../src/renderer/gym/InputTable'
import { LogicAgentCard } from '../../src/renderer/gym/item/LogicAgentCard'
import { ResultCard } from '../../src/renderer/gym/item/ResultCard'
import { ExperimentSheet } from '../../src/renderer/skills/ExperimentSheet'

// Seed the state that would arrive over IPC before rendering without a window.
const { initialStates, query } = vi.hoisted(() => ({ initialStates: [] as unknown[], query: vi.fn() }))
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => {
    const state = initialStates.shift()
    return react.useState(state === undefined ? initial : state)
  } }
})
vi.mock('../../src/renderer/wb/useWorkbenchQuery', () => ({ useWorkbenchQuery: query }))
vi.mock('../../src/renderer/ui/ReviewLayout', () => ({ ReviewLayout: ({ stage }: { stage: ReactNode }) => stage }))

const gameId = 'game'
const item = 'jump'
const name = 'jump-1'
const at = '2026-11-27T00:00:00Z'
const outcome = 'pass_with_warnings'
const label = '경고와 함께 통과'
const counts = '로그 오류 0 · 경고 1'
const logCounts = { errors: 0, warnings: 1 }
const view: GymItemView = {
  name: item, displayName: item, gameName: 'Test game', expect: null, scenePath: 'gym/jump.tscn', headerLine: [], usesInput: true,
  hasJudge: true, showCards: true, savedInputs: [], session: null, result: null, history: [],
  config: { expanded: false, summary: [], rows: [] }, running: null,
  statusLine: { badge: null, sentence: '', sub: null, primary: null, playDisabledReason: null, runDisabledReason: null }
}
const noop = () => undefined

beforeEach(() => { initialStates.length = 0 })

it.each(['open', 'verified'] as const)('keeps the %s bug memo state and displays the pass with warnings', (state) => {
  const entry: BugMemoEntry = {
    id: 'bug-1', latestOutcome: outcome, problem: null, verifyBlock: null,
    memo: { version: 1, id: 'bug-1', item, input: name, state, expected: 'jump', actual: 'fall', createdAt: at, updatedAt: at }
  }
  initialStates.push([entry])
  const html = renderToStaticMarkup(createElement(BugMemoPanel, { gameId, view, start: null, onSelect: noop, onReplay: noop }))
  expect(html).toContain(state === 'verified' ? '고침 확인' : '안 고침')
  expect(html).not.toContain('다시 실패')
  expect(html).toContain(label)
})

it('shows a warned agent run in the review count with its diagnostic counts', () => {
  initialStates.push({
    runs: [{ runId: 'r1', input: name, verdict: outcome, logCounts, judgeFrame: 0, reason: null }]
  } satisfies LogicAgentReport)
  const html = renderToStaticMarkup(createElement(LogicAgentCard, { gameId, item, gymRevision: 0, canOpen: () => true, onOpen: noop }))
  expect(html).toContain('1건 확인 필요')
  expect(html).toContain(label)
  expect(html).toContain(counts)
})

it('shows diagnostic counts beside the saved run result', () => {
  const result: GymItemView['result'] = {
    runId: 'r1', failure: null, captureDisabled: null, badge: { text: label, tier: 'review' }, extraBadges: [], source: [], reason: [], hasLog: true, logCounts,
    judgeLabel: null, stoppedNote: null, runLabel: '', cited: [], graph: null
  }
  const resultView = { ...view, result }
  const html = renderToStaticMarkup(createElement(ResultCard, { gameId, view: resultView, selectRun: noop, onCheck: noop, refresh: noop, resultNotice: null }))
  expect(html).toContain(counts)
  expect(html).toContain('로그 보기')
})

it('shows the app outcome and diagnostic counts when running from the input table', () => {
  const source: GymInputResult = { ok: true, sourceHash: 'hash', sceneChanged: false, maxFrames: 1,
    input: { version: 1, item, name, fps: 60, seed: 1, frames: 1, actions: ['jump'], presses: [],
      savedFrom: { session: 'session', attempt: 1 }, fingerprint: 'fp', savedAt: at } }
  const run: GymInputRunResult = { ok: true, outcome, logCounts,
    result: { version: 1, item, input: name, seed: 1, frames: 1, verdict: 'pass', judgeFrame: 0, reason: null,
      series: { values: {}, presses: [] } } }
  initialStates.push(source, undefined, undefined, undefined, run)
  const html = renderToStaticMarkup(createElement(InputTable, { gameId, item, name, onFork: noop }))
  expect(html).toContain(`aria-label="게임 프레임 0 · ${label}"`)
  expect(html).toContain(counts)
})

it('shows the Korean outcome name in the actual Godot check record', () => {
  query.mockReturnValue({ data: {
    experiment: { id: 'exp', kind: 'logic', name: 'fix', target: { scene: item } },
    attempts: [{ record: { id: 'a1' }, state: 'review', result: null, runsAfter: [
      { runId: 'r1', at, outcome, input: name }
    ] }]
  } as ExperimentView })
  initialStates.push({ skills: [], effects: [] })
  const html = renderToStaticMarkup(createElement(ExperimentSheet, {
    gameId, experimentId: 'exp', attemptId: 'a1', onLogic: noop, onOpenSkill: noop, onOpenSettings: noop
  }))
  expect(html).toContain(label)
  expect(html).not.toContain(outcome)
})
