import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { paths } from '../../src/main/gym/store'
import {
  attemptRows,
  gymItemView,
  gymListKinds,
  gymListRow,
  IDLE,
  latestPair,
  loadItemData,
  pairRepro,
  shortMemo
} from '../../src/main/gym/view'
import { judgmentsPath, writeJsonAtomic } from '../../src/main/workbench'
import { runAllLabel, type RunAllFacts } from '../../src/shared/gymStatus'
import type { Attempt, GymItemView, RunMeta, RunOutcome, RunResult, SavedInput } from '../../src/shared/types'

const fixtures = join(__dirname, 'fixtures', 'gym')
const local = (h: number, m: number) => new Date(2026, 9, 31, h, m).toISOString()
const SESSION = '20261031-140200'
let game = ''

function put(rel: string, text: string): void {
  mkdirSync(join(game, rel, '..'), { recursive: true })
  writeFileSync(join(game, rel), text)
}

function meta(runId: string, at: string, outcome: RunOutcome, judgeFrame: number | null, extra: Partial<RunMeta> = {}): RunMeta {
  return { version: 1, runId, item: 'coyote_time', input: 'coyote_time-1', kind: 'save_check', at, outcome, judgeFrame, error: null, log: ['l1'], pairId: null, fingerprint: '', ...extra }
}

async function writeRun(m: RunMeta, result: RunResult | null): Promise<void> {
  await writeJsonAtomic(paths.runMeta(game, 'coyote_time', m.runId), m)
  if (result) await writeJsonAtomic(paths.runResult(game, 'coyote_time', m.runId), result)
}

function attempt(n: number, verdict: Attempt['verdict'], judgeFrame: number | null, lengthSec: number): Attempt {
  const base = JSON.parse(readFileSync(join(fixtures, 'attempt-2.json'), 'utf8')) as Attempt
  return { ...base, attempt: n, verdict, judgeFrame, lengthSec }
}

async function writeSession(): Promise<void> {
  const list = [attempt(1, 'pass', 99, 2.4), attempt(2, 'fail', 101, 1.8), attempt(3, 'not_triggered', null, 3.1)]
  for (const a of list) {
    const file = paths.attempt(game, 'coyote_time', SESSION, a.attempt)
    await writeJsonAtomic(file, a)
    utimesSync(file, new Date(2026, 9, 31, 14, 3), new Date(2026, 9, 31, 14, 3))
  }
}

async function fingerprintNow(): Promise<string> {
  return (await loadItemData(game, 'coyote_time'))?.def.fingerprint ?? ''
}

async function saveInput(fp: string): Promise<void> {
  const a = attempt(2, 'fail', 101, 1.8)
  const input: SavedInput = {
    version: 1, item: 'coyote_time', fps: 60, seed: 1234, frames: 108, actions: a.actions, presses: a.presses,
    name: 'coyote_time-1', savedFrom: { session: SESSION, attempt: 2 }, fingerprint: fp, savedAt: local(14, 4)
  }
  await writeJsonAtomic(paths.input(game, 'coyote_time-1'), input)
}

const failResult = JSON.parse(readFileSync(join(fixtures, 'run-fail.json'), 'utf8')) as RunResult

async function view(runId: string | null = null, live = IDLE): Promise<GymItemView> {
  const data = await loadItemData(game, 'coyote_time')
  if (!data) throw new Error('missing item')
  return gymItemView(game, 'Pixel Knights', data, live, runId)
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-gymview-'))
  put('gym/coyote_time.tscn', readFileSync(join(fixtures, 'coyote_time.tscn'), 'utf8'))
  put('gym/coyote_time.gd', readFileSync(join(fixtures, 'coyote_time.gd'), 'utf8'))
  put('maps/ledge_small.tscn', readFileSync(join(fixtures, 'ledge_small.tscn'), 'utf8'))
})

afterEach(() => {
  rmSync(game, { recursive: true, force: true })
})

describe('helpers', () => {
  it('finds the newest reproduction pair, oldest first', () => {
    const metas = [
      meta('c', local(14, 20), 'pass', 99, { kind: 'auto' }),
      meta('b2', local(14, 6), 'fail', 101, { pairId: 'p2' }),
      meta('b1', local(14, 5), 'pass', 99, { pairId: 'p2' }),
      meta('a2', local(13, 0), 'fail', 101, { pairId: 'p1' })
    ]
    expect(latestPair(metas).map((m) => m.runId)).toEqual(['b1', 'b2'])
    expect(pairRepro(latestPair(metas))).toBe('not_reproduced')
    expect(pairRepro([metas[1], metas[1]])).toBe('reproduced')
    expect(pairRepro([metas[1]])).toBe('unknown')
  })

  it('shortens a memo like the artboard', () => {
    expect(shortMemo('떨어지고 5프레임 뒤 점프하면 뜨지 않음')).toBe('떨어지고 5프레임 뒤…')
    expect(shortMemo('짧음')).toBe('짧음')
  })

  it('labels Shift+R progress and summary', () => {
    const s: RunAllFacts = {
      running: true, done: 2, total: 4, counts: { pass: 2, pass_with_warnings: 0, fail: 1, error: 0, not_triggered: 0, no_judge: 0 },
      skipped: 1, cancelled: false, finishedAt: null
    }
    expect(runAllLabel(s)).toBe('모두 자동 확인 중 · 2 / 4')
    expect(runAllLabel({ ...s, running: false, finishedAt: local(14, 20) })).toBe('14:20 · 통과 2 · 실패 1 · 건너뜀 1')
    expect(runAllLabel({ ...s, running: false, finishedAt: local(14, 20), counts: { ...s.counts, error: 1 }, cancelled: true })).toBe(
      '14:20 · 통과 2 · 실패 1 · 오류 1 · 건너뜀 1 · 취소함'
    )
  })
})

describe('item page', () => {
  it('first open: play is primary, R waits for a saved input, config expanded', async () => {
    const v = await view()
    expect(v.statusLine.primary).toBe('play')
    expect(v.statusLine.sentence).toBe('직접 해 보고, 실패한 시도를 저장합니다.')
    expect(v.statusLine.runDisabledReason).toBe('시도를 저장하면 켜집니다')
    expect(v.headerLine.map((p) => p.text).join('')).toBe('gym/coyote_time.tscn · 맵 ledge_small · 입력 직접 해 본 시도')
    expect(v.showCards).toBe(true)
    expect(v.session).toBeNull()
    expect(v.result).toBeNull()
    expect(v.history).toEqual([])
    expect(v.config.expanded).toBe(true)
    const rows = Object.fromEntries(v.config.rows.map((r) => [r.id, r]))
    expect(rows.map.content.map((p) => p.text).join('')).toBe('ledge_small · 발판 끝이 있는 작은 맵')
    expect(rows.placement.content.map((p) => p.text).join('')).toBe('hero.tscn → 마커 hero_start')
    expect(rows.input.statusText).toBe('기본값')
    expect(rows.values.status?.text).toBe('비어 있음')
    expect(rows.values.content[0].text).toBe("func gym_state(): return {'velocity_y': velocity.y}")
    expect(rows.judge.content.map((p) => p.text).join('')).toBe('gym/coyote_time.gd · judge()에서 expect_within을 씁니다')
    expect((await gymListRow(game, 'coyote_time', IDLE))?.sub).toEqual([{ text: '저장한 입력 없음' }])
  })

  it('after the window closed: attempt table with the first failing attempt as primary', async () => {
    await writeSession()
    const v = await view()
    expect(v.session?.title).toBe('직접 해 본 시도 · 14:02 · 3개')
    expect(v.session?.attempts).toEqual([
      { n: 1, length: '2.4초', judgeBadge: null, judgeText: '통과 1', savedAs: null, primary: false },
      { n: 2, length: '1.8초', judgeBadge: { text: '실패 1', tier: 'attention' }, judgeText: null, savedAs: null, primary: true },
      { n: 3, length: '3.1초', judgeBadge: null, judgeText: '판정 없음', savedAs: null, primary: false }
    ])
    expect(v.statusLine.primary).toBe('save')
    expect(v.history.map((h) => [h.time, h.kindLabel, h.detail.map((p) => p.text).join('')])).toEqual([['14:02', '직접 해 보기', '시도 3개']])
  })

  it('after save: reproduced failure, result card, history and collapsed config', async () => {
    await writeSession()
    const fp = await fingerprintNow()
    await saveInput(fp)
    await writeRun(meta('r1', local(14, 5), 'fail', 101, { pairId: 'p', fingerprint: fp }), failResult)
    await writeRun(meta('r2', new Date(2026, 9, 31, 14, 5, 1).toISOString(), 'fail', 101, { pairId: 'p', fingerprint: fp }), failResult)
    await writeJsonAtomic(judgmentsPath(game), {
      version: 1, assets: {}, fps: {},
      gym: { coyote_time: [{ at: local(14, 2), session: SESSION, verdict: 'fix', memo: '떨어지고 5프레임 뒤 점프하면 뜨지 않음' }] }
    })
    const v = await view()
    expect(v.savedInputs).toEqual([
      {
        name: 'coyote_time-1', meta: '14:02 시도 2 · 1.8초', repro: 'reproduced', reproBadge: null,
        result: { text: '실패', tier: 'attention' }, resultDetail: '프레임 101', mapBadge: null, note: null, latestRunId: 'r2'
      }
    ])
    expect(v.session?.attempts[1].savedAs).toBe('coyote_time-1')
    expect(v.session?.attempts.some((a) => a.primary)).toBe(false)
    expect(v.session?.judgment).toEqual({ verdict: 'fix', memo: '떨어지고 5프레임 뒤 점프하면 뜨지 않음' })
    expect(v.statusLine.sentence).toBe('실패를 재현했습니다. 화면 머리의 ‘에이전트에게 맡기기’로 맡기고, 결과가 오면 R로 다시 검사합니다.')
    expect(v.statusLine.primary).toBe('run')
    expect(v.result?.runId).toBe('r2')
    expect(v.result?.judgeLabel).toBe('판정 프레임 101 (0부터)')
    expect(v.result?.source.map((p) => p.text).join('')).toBe('coyote_time-1 · 14:05 저장할 때 확인')
    expect(v.result?.runLabel).toBe('14:05 저장할 때 확인')
    expect(v.result?.cited).toEqual(['velocity_y'])
    expect(v.result?.extraBadges).toEqual([])
    expect(v.result?.graph?.values.map((r) => r.name)).toEqual(['is_on_floor', 'velocity_y', 'frames_since_floor'])
    expect(v.result?.graph?.whenFrame).toBe(98)
    expect(v.result?.graph?.within).toBe(3)
    // The save-check pair is one row, like the Attempts artboard.
    expect(v.history.map((h) => [h.time, h.kindLabel, h.detail.map((p) => p.text).join(''), h.badge?.text ?? null])).toEqual([
      ['14:05', '저장할 때 확인', 'coyote_time-1', '실패'],
      ['14:02', '직접 해 보기', '시도 3개 · 1개 저장 · 떨어지고 5프레임 뒤…', '수정 필요']
    ])
    expect(v.config.expanded).toBe(false)
    expect(v.config.summary.map((p) => p.text).join('')).toBe('맵 ledge_small · 배치 hero.tscn → hero_start · 확인 값 3 · 판정 코드 있음')
    expect(v.config.rows.find((r) => r.id === 'values')?.chips).toEqual(['is_on_floor', 'velocity_y', 'frames_since_floor'])
    expect((await view('r1')).result?.runId).toBe('r1')
    expect(await gymListKinds(game)).toEqual(['fail'])
  })

  it('a pair that disagrees is not reproduced', async () => {
    const fp = await fingerprintNow()
    await saveInput(fp)
    await writeRun(meta('r1', local(14, 5), 'fail', 101, { pairId: 'p', fingerprint: fp }), failResult)
    await writeRun(meta('r2', local(14, 6), 'pass', 99, { pairId: 'p', fingerprint: fp }), null)
    const v = await view()
    expect(v.savedInputs[0].repro).toBe('not_reproduced')
    expect(v.savedInputs[0].reproBadge).toEqual({ text: '재현 안 됨', tier: 'attention' })
    expect(v.savedInputs[0].note).toBe('두 번 돌린 결과가 달랐습니다: 실패(프레임 101) / 통과(프레임 99)')
    expect((await gymListRow(game, 'coyote_time', IDLE))?.kind).toBe('not_reproduced')
  })

  it('a changed map marks the input and later runs', async () => {
    const fp = await fingerprintNow()
    await saveInput(fp)
    put('maps/ledge_small.tscn', '[gd_scene format=3]\n\n[node name="ledge_small" type="Node2D"]\n')
    const fpNew = await fingerprintNow()
    await writeRun(meta('r3', local(14, 30), 'pass', 99, { kind: 'auto', fingerprint: fpNew }), null)
    const v = await view()
    expect(v.savedInputs[0].mapBadge).toEqual({ text: '맵 바뀜', tier: 'review' })
    expect(v.savedInputs[0].note).toBe('저장한 뒤 맵이나 배치가 바뀌었습니다.')
    expect(v.savedInputs[0].result).toEqual({ text: '통과', tier: 'done' })
    expect(v.result?.extraBadges).toEqual([{ text: '맵 바뀜', tier: 'review' }])
    expect((await gymListRow(game, 'coyote_time', IDLE))?.kind).toBe('map_changed')
  })

  it('without a failing input shows a current input\'s run, not a deleted input\'s newer one', async () => {
    const fp = await fingerprintNow()
    await saveInput(fp)
    await writeRun(meta('r5', local(14, 10), 'pass', 99, { kind: 'auto', fingerprint: fp }), null)
    // coyote_time-2 was deleted; its run sidecar stays in .workbench/runs.
    await writeRun(meta('r6', local(14, 11), 'not_triggered', null, { kind: 'auto', input: 'coyote_time-2', fingerprint: fp }), null)
    const v = await view()
    expect(v.result?.runId).toBe('r5')
    expect(v.statusLine.sentence).toBe('저장한 입력 1개가 모두 통과합니다.')
  })

  it('error runs show the stop note and log flag', async () => {
    const fp = await fingerprintNow()
    await saveInput(fp)
    await writeRun(
      meta('r4', local(14, 40), 'error', null, { kind: 'auto', fingerprint: fp, error: { line: 'res://actors/hero.gd:42 · Invalid get index', frame: 12 } }),
      null
    )
    const v = await view()
    expect(v.result?.hasLog).toBe(true)
    expect(v.result?.stoppedNote).toBe('프레임 12에서 멈췄습니다.')
    expect(v.result?.reason).toEqual([{ text: 'res://actors/hero.gd:42 · Invalid get index', mono: true }])
    expect(v.result?.graph).toBeNull()
  })

  it('shows a failing input ahead of an earlier input that passed with warnings', async () => {
    const fingerprint = await fingerprintNow()
    await saveInput(fingerprint)
    const saved = JSON.parse(readFileSync(paths.input(game, 'coyote_time-1'), 'utf8')) as SavedInput
    const second = 'coyote_time-2'
    await writeJsonAtomic(paths.input(game, second), { ...saved, name: second, savedAt: local(14, 3) })
    await writeRun(meta('r1', local(14, 11), 'pass_with_warnings', 99, { fingerprint }), null)
    await writeRun(meta('r2', local(14, 10), 'fail', 101, { input: second, fingerprint }), failResult)
    const v = await view()
    expect(v.savedInputs.map((input) => input.name)).toEqual(['coyote_time-1', second])
    expect(v.savedInputs[0].result?.text).toBe('경고와 함께 통과')
    expect(v.result?.runId).toBe('r2')
  })

  it('another open window disables play here', async () => {
    const v = await view(null, { running: null, lastPlayEmpty: false, otherWindowOpen: true })
    expect(v.statusLine.playDisabledReason).toBe('Godot 창이 열려 있습니다. 창을 닫으면 켜집니다')
    expect(v.statusLine.primary).toBeNull()
  })

  it('shows a running R with its input step', async () => {
    const fp = await fingerprintNow()
    await saveInput(fp)
    const v = await view(null, { running: { activity: 'auto', done: 0, total: 1, checkingInput: null }, lastPlayEmpty: false, otherWindowOpen: false })
    expect(v.running).toEqual({ activity: 'auto', done: 0, total: 1, label: '입력 1/1' })
    expect(v.statusLine.runDisabledReason).toBe('확인하는 중입니다')
  })
})

describe('attemptRows', () => {
  it('counts verdicts within the session and gives primary only when asked', () => {
    const session = { session: SESSION, startedAt: local(14, 2), at: local(14, 3), attempts: [attempt(1, 'fail', 101, 1), attempt(2, 'fail', 90, 1)] }
    expect(attemptRows(session, [], true).map((r) => [r.judgeBadge?.text, r.primary])).toEqual([['실패 1', true], ['실패 2', false]])
    expect(attemptRows(session, [], false).some((r) => r.primary)).toBe(false)
  })
})
