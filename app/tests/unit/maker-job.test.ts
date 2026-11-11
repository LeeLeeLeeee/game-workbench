// MakeJob rules per fixture state: mergeJob, confirmGate, requestRedo, pickCandidate, nextHint (§4-3, §6-1).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  emptyDecisions,
  parseDecisions,
  parseManifest,
  parseStatus,
  type DecisionsFile,
  type ManifestFile,
  type StatusFile
} from '../../src/shared/maker/files'
import { appendDecision, confirmGate, mergeJob, pickCandidate, requestRedo, type MakeJob } from '../../src/shared/maker/job'
import type { Result } from '../../src/shared/maker/result'
import type { StepId } from '../../src/shared/maker/steps'

const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')
const AT = '2026-11-03T08:00:00.000Z'

function load<T>(name: string, parse: (v: unknown) => Result<T>): T {
  const r = parse(JSON.parse(readFileSync(join(FIXTURE, name), 'utf8')))
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.problems)}`)
  return r.value
}

const manifest: ManifestFile = load('requests/manifest.json', parseManifest)
const allDecisions: DecisionsFile = load('decisions.json', parseDecisions)
const status = (state: string): StatusFile => load(`status.${state}.json`, parseStatus)
/** decisions.json as it was when the user had saved the first n decisions. */
const decided = (n: number): DecisionsFile => ({ ...allDecisions, decisions: allDecisions.decisions.slice(0, n) })

const job = (s: StatusFile | null, n: number, now = AT): MakeJob => mergeJob(manifest, s, decided(n), now)
const step = (j: MakeJob, id: StepId) => j.steps.find((s) => s.id === id)!
const messages = <T>(r: Result<T>): string[] => (r.ok ? [] : r.problems.map((p) => p.message))
const without = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return r.value
}

describe('mergeJob', () => {
  it('reads every step as waiting before status.json exists', () => {
    const j = job(null, 0)
    expect(j.started).toBe(false)
    expect(j.steps.map((s) => s.state)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending'])
    expect(j.current).toBe('01-design')
    expect(j.hint).toBe('실행하기에서 명령을 복사해 에이전트에게 제작을 시작하거나 이어서 하라고 하세요.')
  })

  it('asks to save before the requests exist', () => {
    const j = mergeJob(null, null, emptyDecisions('goblin_sword'), AT)
    expect([j.sent, j.hint]).toEqual([false, '기준을 정하고 요청을 저장하세요.'])
  })

  it('01 pick waiting: only a pick is possible', () => {
    const j = job(status('01-pick'), 0)
    const s = step(j, '01-design')
    expect([s.state, s.canPick, s.canConfirm, s.canRedo]).toEqual(['needs_review', true, false, true])
    expect(j.hint).toBe('디자인 후보 중 하나를 고르세요.')
  })

  it('gate 1 waiting: 04 can be confirmed', () => {
    const j = job(status('gate1'), 1)
    expect(step(j, '01-design').waiting).toBeNull()
    expect(step(j, '04-touch').canConfirm).toBe(true)
    expect(j.current).toBe('04-touch')
    expect(j.hint).toBe('결과를 확인하고 확정하거나 다시 요청하세요.')
  })

  it('a saved decision waits for the agent and blocks new ones', () => {
    const j = job(status('gate1'), 2)
    const s = step(j, '04-touch')
    expect(s.waiting?.id).toBe('d2')
    expect([s.canConfirm, s.canRedo]).toEqual([false, false])
    expect(j.hint).toBe('실행하기에서 명령을 복사해 에이전트에게 이어서 하라고 하세요.')
  })

  it('after a redo was processed: 04 is waiting again on attempt 2', () => {
    const j = job(status('redo-handled'), 2)
    const s = step(j, '04-touch')
    expect([s.state, s.attempt, s.waiting, j.broken]).toEqual(['pending', 2, null, null])
    expect(j.hint).toBe('실행하기에서 명령을 복사해 에이전트에게 제작을 시작하거나 이어서 하라고 하세요.')
  })

  it('04 failed: redo yes, confirm no, the agent message shows', () => {
    const j = job(status('04-failed'), 2)
    const s = step(j, '04-touch')
    expect([s.state, s.canRedo, s.canConfirm]).toEqual(['failed', true, false])
    expect(s.message).toContain('칼 손잡이')
    expect(j.hint).toBe('제작이 실패했습니다. 이유를 보고 다시 요청하세요.')
  })

  it('gate 2 waiting: 05 can be confirmed', () => {
    const j = job(status('gate2'), 4)
    expect(step(j, '05-split').canConfirm).toBe(true)
    expect(j.current).toBe('05-split')
  })

  it('all done', () => {
    const j = job(status('done'), 5)
    expect(j.current).toBeNull()
    expect(j.steps.every((s) => s.waiting === null)).toBe(true)
    expect(j.hint).toBe('제작이 끝났습니다. 완성한 그림을 확인하세요.')
  })

  it('flags a record that breaks the step order and turns every button off', () => {
    const done = status('done')
    const broken = { ...done, steps: { ...done.steps, '03-clean': { ...done.steps['03-clean'], state: 'pending' as const } } }
    const j = job(broken, 5)
    expect(j.broken).toBe('기록이 이상합니다: 04 손질 단계가 03 자동 정리 단계보다 먼저 진행됐습니다.')
    expect(j.hint).toBe(j.broken)
    expect(j.steps.some((s) => s.canConfirm || s.canRedo || s.canPick)).toBe(false)
  })

  it('says a running step looks stuck after 20 minutes without a status write', () => {
    const gate1 = status('gate1')
    const running = { ...gate1, steps: { ...gate1.steps, '04-touch': { ...gate1.steps['04-touch'], state: 'running' as const } } }
    expect(job(running, 1, '2026-11-03T06:00:00.000Z').hint).toBe('에이전트가 제작하고 있습니다.')
    expect(job(running, 1, '2026-11-03T06:16:00.000Z').hint).toBe('오래 걸리는 작업일 수 있습니다. 에이전트가 멈췄는지 확인하세요.')
  })
})

describe('decisions', () => {
  it('pick: adds the fixture d1, refuses a file that is not a candidate', () => {
    const j = job(status('01-pick'), 0)
    const r = without(pickCandidate(j, '01-design', '01-design/design-v2.png', '2026-11-03T05:31:00.000Z'))
    expect(r).toEqual(decided(1))
    expect(messages(pickCandidate(j, '01-design', '01-design/other.png', AT))).toEqual(['후보 중에서 고릅니다.'])
    expect(messages(confirmGate(j, '01-design', AT))).toEqual(['이 단계는 확정하는 단계가 아닙니다.'])
  })

  it('confirm: refuses a running step', () => {
    const gate1 = status('gate1')
    const running = { ...gate1, steps: { ...gate1.steps, '04-touch': { ...gate1.steps['04-touch'], state: 'running' as const } } }
    expect(messages(confirmGate(job(running, 1), '04-touch', AT))).toEqual(['내 확인 차례일 때만 확정할 수 있습니다.'])
  })

  it('redo: needs a reason of 1–200 characters and makes the fixture d2', () => {
    const j = job(status('gate1'), 1)
    expect(messages(requestRedo(j, '04-touch', '   ', AT))).toEqual(['다시 할 이유를 한 줄 적습니다 (200자 이내).'])
    expect(messages(requestRedo(j, '04-touch', 'x'.repeat(201), AT))).toHaveLength(1)
    const d2 = allDecisions.decisions[1]
    expect(without(requestRedo(j, '04-touch', ` ${d2.reason} `, d2.at))).toEqual(decided(2))
  })

  it('redo: refuses a step that has not run', () => {
    expect(messages(requestRedo(job(status('gate1'), 1), '05-split', '다시', AT))).toEqual(['내 확인 차례·완료·실패일 때만 다시 할 수 있습니다.'])
  })

  it('refuses a new decision while one for that step is unhandled', () => {
    const j = job(status('gate1'), 2)
    expect(messages(confirmGate(j, '04-touch', AT))).toEqual([
      '저장한 결정이 아직 처리되지 않았습니다. 실행하기에서 명령을 복사해 에이전트에게 이어서 하라고 하세요.'
    ])
  })

  it('refuses any new decision while another step has one unhandled (a redo of 02, then a confirm of 04)', () => {
    const redo02 = without(requestRedo(job(status('gate1'), 1), '02-pixel', '격자가 어긋남', AT))
    const j = mergeJob(manifest, status('gate1'), redo02, AT)
    expect(step(j, '04-touch')).toMatchObject({ waiting: null, canConfirm: false, canRedo: false })
    expect(messages(confirmGate(j, '04-touch', AT))).toEqual([
      '저장한 결정이 아직 처리되지 않았습니다. 실행하기에서 명령을 복사해 에이전트에게 이어서 하라고 하세요.'
    ])
  })

  it('confirm on gate 2 makes the fixture d5', () => {
    const gate2 = job(status('gate2'), 4)
    expect(without(confirmGate(gate2, '05-split', allDecisions.decisions[4].at))).toEqual(decided(5))
  })

  it('requires and saves a short reason for a severe connection failure', () => {
    const gate = status('gate2')
    gate.steps['05-split'].checks = [{ id: 'joints', ok: false, severity: 'fail', detail: '큰 틈' }]
    const j = job(gate, 4)
    for (const reason of ['', '   ', 'x'.repeat(201)]) expect(confirmGate(j, '05-split', AT, reason).ok).toBe(false)
    expect(without(confirmGate(j, '05-split', AT, '  그림에 맞춘 위치  ')).decisions.at(-1)).toMatchObject({ kind: 'confirm', reason: '그림에 맞춘 위치' })
  })

  it.each(['warning', 'pass', undefined] as const)('does not block %s or legacy connection checks', (severity) => {
    const gate = status('gate2')
    gate.steps['05-split'].checks = [{ id: 'joints', ok: severity === 'pass', severity, detail: '작은 외곽선 변화' }]
    expect(without(confirmGate(job(gate, 4), '05-split', AT)).decisions.at(-1)?.reason).toBeNull()
  })

  it('appends only, numbering from the count', () => {
    const file = appendDecision(decided(2), { step: '04-touch', kind: 'confirm', reason: null, choice: null, at: AT })
    expect(file.decisions.map((d) => d.id)).toEqual(['d1', 'd2', 'd3'])
    expect(file.decisions.slice(0, 2)).toEqual(decided(2).decisions)
  })
})
