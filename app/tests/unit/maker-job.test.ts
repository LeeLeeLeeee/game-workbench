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
import { appendDecision, confirmGate, mergeJob, pickCandidate, requestFix, requestRedo, requestSkeletonChange, skeletonChangeRefusal, type MakeJob } from '../../src/shared/maker/job'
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
    expect(j.steps.map((s) => s.state)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending', 'pending'])
    expect(j.current).toBe('01-design')
    expect(j.hint).toBe('에이전트가 제작을 시작하거나 이어서 할 차례입니다.')
  })

  it('asks to save before the requests exist', () => {
    const j = mergeJob(null, null, emptyDecisions('goblin_sword'), AT)
    expect([j.sent, j.hint]).toEqual([false, '에셋 설정을 마치고 ‘만들기 시작’을 누르세요.'])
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
    expect(j.hint).toBe('저장한 결정은 에이전트가 이어서 할 때 처리됩니다.')
  })

  it('after a redo was processed: 04 is waiting again on attempt 2', () => {
    const j = job(status('redo-handled'), 2)
    const s = step(j, '04-touch')
    expect([s.state, s.attempt, s.waiting, j.broken]).toEqual(['pending', 2, null, null])
    expect(j.hint).toBe('에이전트가 제작을 시작하거나 이어서 할 차례입니다.')
  })

  it('04 failed: redo yes, confirm no, the agent message shows', () => {
    const j = job(status('04-failed'), 2)
    const s = step(j, '04-touch')
    expect([s.state, s.canRedo, s.canConfirm]).toEqual(['failed', true, false])
    expect(s.message).toContain('칼 손잡이')
    expect(j.hint).toBe('에이전트가 이 단계를 마치지 못했습니다. 아래 이유를 보고 다시 요청하세요.')
  })

  it('gate 2 waiting: 06 can be confirmed', () => {
    const j = job(status('gate2'), 5)
    expect(step(j, '06-parts').canConfirm).toBe(true)
    expect(j.current).toBe('06-parts')
  })

  it('all done', () => {
    const j = job(status('done'), 6)
    expect(j.current).toBeNull()
    expect(j.steps.every((s) => s.waiting === null)).toBe(true)
    expect(j.hint).toBe('제작이 끝났습니다. 완성한 그림을 확인하세요.')
  })

  it('flags a record that breaks the step order and turns every button off', () => {
    const done = status('done')
    const broken = { ...done, steps: { ...done.steps, '03-clean': { ...done.steps['03-clean'], state: 'pending' as const } } }
    const j = job(broken, 6)
    expect(j.broken).toBe('기록이 이상합니다: 04 손질 단계가 03 자동 정리 단계보다 먼저 진행됐습니다.')
    expect(j.hint).toBe(j.broken)
    expect(j.steps.some((s) => s.canConfirm || s.canRedo || s.canPick)).toBe(false)
  })

  it('says a running step looks stuck after 20 minutes without a status write', () => {
    const gate1 = status('gate1')
    const running = { ...gate1, steps: { ...gate1.steps, '04-touch': { ...gate1.steps['04-touch'], state: 'running' as const } } }
    expect(job(running, 1, '2026-11-03T06:00:00.000Z').hint).toBe('에이전트가 제작하고 있습니다.')
    expect(job(running, 1, '2026-11-03T06:16:00.000Z').hint).toBe('한동안 소식이 없습니다. 오래 걸리는 작업일 수 있습니다. 에이전트 창에서 멈췄는지 보고, 멈췄으면 ‘실행’을 다시 누르세요.')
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
    expect(messages(confirmGate(job(running, 1), '04-touch', AT))).toEqual(['내 차례일 때만 확정할 수 있습니다.'])
  })

  it('redo: needs a reason, of any length, and makes the fixture d2', () => {
    const j = job(status('gate1'), 1)
    expect(messages(requestRedo(j, '04-touch', '   ', AT))).toEqual(['다시 할 이유를 적습니다.'])
    expect(requestRedo(j, '04-touch', 'x'.repeat(2000), AT).ok).toBe(true)   // 2026-11-22: a long instruction is not cut
    const d2 = allDecisions.decisions[1]
    expect(without(requestRedo(j, '04-touch', ` ${d2.reason} `, d2.at))).toEqual(decided(2))
  })

  it('redo: refuses a step that has not run', () => {
    expect(messages(requestRedo(job(status('gate1'), 1), '05-joints', '다시', AT))).toEqual(['내 차례·완료·실패일 때만 다시 할 수 있습니다.'])
  })

  it('refuses a new decision while one for that step is unhandled', () => {
    const j = job(status('gate1'), 2)
    expect(messages(confirmGate(j, '04-touch', AT))).toEqual([
      '저장한 결정이 아직 처리되지 않았습니다. 에이전트가 이어서 하면 처리됩니다.'
    ])
  })

  it('refuses any new decision while another step has one unhandled (a redo of 02, then a confirm of 04)', () => {
    const redo02 = without(requestRedo(job(status('gate1'), 1), '02-pixel', '격자가 어긋남', AT))
    const j = mergeJob(manifest, status('gate1'), redo02, AT)
    expect(step(j, '04-touch')).toMatchObject({ waiting: null, canConfirm: false, canRedo: false })
    expect(messages(confirmGate(j, '04-touch', AT))).toEqual([
      '저장한 결정이 아직 처리되지 않았습니다. 에이전트가 이어서 하면 처리됩니다.'
    ])
  })

  it('confirm on gate 2 makes the fixture d6', () => {
    const gate2 = job(status('gate2'), 5)
    expect(without(confirmGate(gate2, '06-parts', allDecisions.decisions[5].at))).toEqual(decided(6))
  })

  it.each(['recompose', 'aseprite'])('refuses a parts confirm while the %s picture differs from the confirmed one', (id) => {
    const gate = status('gate2')
    gate.steps['06-parts'].checks = [{ id, ok: false, detail: '기준 그림과 차이 3px' }]
    const refused = confirmGate(job(gate, 5), '06-parts', AT)
    expect(refused.ok).toBe(false)
    expect(refused.ok ? '' : refused.problems[0].message).toContain('기준 그림과 다릅니다')
  })

  it.each([['needs_review', true], ['failed', true], ['done', false], ['running', false], ['pending', false]] as const)(
    '관절로 돌아가기: confirmed joints take a fix while the parts are %s → %s', (parts, allowed) => {
      const gate = status('gate2')
      gate.steps['05-joints'] = { ...gate.steps['05-joints'], state: 'done' }
      gate.steps['06-parts'] = { ...gate.steps['06-parts'], state: parts }
      const j = job(gate, 5)
      expect(j.steps.find((s) => s.id === '05-joints')?.canFix).toBe(allowed)
      expect(requestFix(j, '05-joints', { joints: {}, bones: [{ op: 'join', name: 'arm_near_lo', into: 'arm_near_up' }] }, '', AT).ok).toBe(allowed)
    })

  it.each(['fail', 'warning', 'pass', undefined] as const)('neither blocks nor asks a reason for a %s connection check (2026-11-18)', (severity) => {
    const gate = status('gate2')
    gate.steps['06-parts'].checks = [{ id: 'joints', ok: severity === 'pass', severity, detail: '작은 외곽선 변화' }]
    expect(without(confirmGate(job(gate, 5), '06-parts', AT)).decisions.at(-1)?.reason).toBeNull()
  })

  it('re-picks a design after its conversion failed: another candidate or the same one, never a file outside them', () => {
    const failed = status('generated')
    const j = job(failed, 1)
    expect(step(j, '01-design')).toMatchObject({ state: 'done', canPick: true, canRedo: true })
    for (const choice of ['01-design/design-v1.png', '01-design/design-v2.png']) {
      expect(without(pickCandidate(j, '01-design', choice, AT)).decisions.at(-1)).toEqual({ id: 'd2', step: '01-design', kind: 'pick', reason: null, choice, at: AT })
    }
    expect(messages(pickCandidate(j, '01-design', '01-design/other.png', AT))).toEqual(['후보 중에서 고릅니다.'])
    // Once the pick is saved it waits for the agent; nothing else can be decided meanwhile.
    const picked = mergeJob(manifest, failed, without(pickCandidate(j, '01-design', '01-design/design-v1.png', AT)), AT)
    expect(step(picked, '01-design')).toMatchObject({ canPick: false, waiting: { kind: 'pick', choice: '01-design/design-v1.png' } })
    // Not after a later step failed, nor while 02 is fine.
    expect(step(job(status('04-failed'), 2), '01-design').canPick).toBe(false)
    expect(step(job(status('gate1'), 1), '01-design').canPick).toBe(false)
  })

  it('reads a failed step\'s cause and diagnosis, and no cause on a step that did not fail', () => {
    const failed = status('generated')
    failed.steps['02-pixel'] = { ...failed.steps['02-pixel'], cause: 'size', diagnosis: '02-pixel/diagnosis.md' }
    expect(step(job(failed, 1), '02-pixel')).toMatchObject({ cause: 'size', diagnosis: '02-pixel/diagnosis.md' })
    expect(step(job(status('generated'), 1), '02-pixel')).toMatchObject({ cause: null, diagnosis: null })
    const done = status('gate1')
    done.steps['02-pixel'] = { ...done.steps['02-pixel'], cause: 'tool' }
    expect(step(job(done, 1), '02-pixel').cause).toBeNull()
  })

  it('appends only, numbering from the count', () => {
    const file = appendDecision(decided(2), { step: '04-touch', kind: 'confirm', reason: null, choice: null, at: AT })
    expect(file.decisions.map((d) => d.id)).toEqual(['d1', 'd2', 'd3'])
    expect(file.decisions.slice(0, 2)).toEqual(decided(2).decisions)
  })
})


describe('뼈대 고치기 (2026-11-22)', () => {
  const emptyFile: DecisionsFile = { ...allDecisions, decisions: [] }
  const handled: DecisionsFile = { ...allDecisions, decisions: allDecisions.decisions.slice(0, 5) }   // gate2 handled d1–d5

  it('is a redo of the design carrying the new spec.json hash; the decision file reads it back, only on a redo', () => {
    const job = mergeJob(manifest, status('gate2'), handled, AT, 'character')
    expect(skeletonChangeRefusal(job)).toBeNull()
    const r = requestSkeletonChange(job, '', AT, 'a'.repeat(64))
    expect(r.ok && r.value.decisions.at(-1)).toEqual({ id: 'd6', step: '01-design', kind: 'redo', reason: '뼈대를 고쳤습니다.', choice: null, at: AT, skeletonChange: { specSha256: 'a'.repeat(64) } })
    if (!r.ok) return
    expect(parseDecisions(r.value).ok).toBe(true)
    expect(parseDecisions({ ...r.value, decisions: [{ ...r.value.decisions[5], kind: 'confirm', reason: null }] }).ok).toBe(false)
    expect(skeletonChangeRefusal(mergeJob(manifest, status('gate2'), r.value, AT, 'character'))).toMatch(/처리되지 않았습니다/)
  })

  it('waits for the start and is for characters only', () => {
    expect(skeletonChangeRefusal(mergeJob(manifest, null, emptyFile, AT, 'character'))).toMatch(/시작하지 않았습니다/)
    expect(skeletonChangeRefusal({ ...mergeJob(manifest, status('gate2'), emptyFile, AT, 'character'), kind: 'item' })).toMatch(/캐릭터만/)
  })
})

describe('picking a visually excluded design', () => {
  it('keeps the reason and permits one decision while later steps are untouched', () => {
    const statusFile = status('01-pick')
    statusFile.steps['01-design'].state = 'failed'
    const choice = '01-design/design-v3.main.png'
    const record = without(pickCandidate(job(statusFile, 0), '01-design', choice, AT, '  팔이 가립니다.  '))
    expect(record.decisions).toEqual([{ id: 'd1', step: '01-design', kind: 'pick', choice, at: AT, reason: '팔이 가립니다.', fromRejected: true }])
    expect(parseDecisions(record)).toEqual({ ok: true, value: record })
    expect(pickCandidate(mergeJob(manifest, statusFile, record, AT), '01-design', choice, AT, '팔이 가립니다.').ok).toBe(false)
    statusFile.steps['02-pixel'].endedAt = AT
    expect(pickCandidate(job(statusFile, 0), '01-design', choice, AT, '팔이 가립니다.').ok).toBe(false)
  })
})
