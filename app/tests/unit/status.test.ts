import { describe, expect, it } from 'vitest'
import {
  assetAutoBadge,
  assetJudgmentBadge,
  assetMotionBadge,
  characterBadge,
  checkBadge,
  formatSeconds,
  formatSigned,
  formatTime,
  formatValue,
  gameAttentionCount,
  gymListStatus,
  gymStatusLine,
  noNormalNote,
  normalCheck,
  reasonShort,
  reasonSentence,
  runBadge,
  worstOutcome,
  type GymItemFacts,
  type MotionFacts,
  type NormalFacts,
  type PlaySessionFacts,
  type RunFacts,
  type SavedInputFacts
} from '../../src/shared/status'
import type { RichText } from '../../src/shared/types'

const MINUS = '−'

/** Local time on the design's day, as ISO. */
const at = (h: number, m: number): string => new Date(2026, 9, 31, h, m).toISOString()

const plain = (text: RichText | null): string => (text ?? []).map((p) => p.text).join('')

function run(patch: Partial<RunFacts> = {}): RunFacts {
  return {
    runId: '20261031-140500-000-coyote_time-1',
    at: at(14, 5),
    kind: 'save_check',
    input: 'coyote_time-1',
    outcome: 'fail',
    judgeFrame: 101,
    reason: { whenFrame: 98, within: 3, judgeFrame: 101, values: { velocity_y: 160 } },
    frames: 108,
    error: null,
    values: { velocity_y: [0, 0, 20, 100, 160] },
    ...patch
  }
}

const passRun = (patch: Partial<RunFacts> = {}): RunFacts =>
  run({
    at: at(14, 20),
    kind: 'auto',
    outcome: 'pass',
    judgeFrame: 99,
    reason: { whenFrame: 98, within: 3, judgeFrame: 99, values: { velocity_y: -280 } },
    values: { velocity_y: [0, 20, 100, -280] },
    ...patch
  })

function input(patch: Partial<SavedInputFacts> = {}): SavedInputFacts {
  return {
    name: 'coyote_time-1',
    savedAt: at(14, 4),
    savedFrom: { session: '20261031-140200', attempt: 2 },
    lengthSec: 1.8,
    mapChanged: false,
    repro: 'reproduced',
    latest: null,
    lastPair: [],
    ...patch
  }
}

function session(attempts: PlaySessionFacts['attempts'], when = at(14, 2)): PlaySessionFacts {
  return { session: '20261031-140200', at: when, attempts, judgment: null }
}

const attempt = (n: number, verdict: 'pass' | 'fail' | 'not_triggered' | 'no_judge', savedAs: string | null = null) => ({
  n,
  verdict,
  judgeFrame: verdict === 'fail' ? 101 : null,
  lengthSec: 1.8,
  savedAs
})

function item(patch: Partial<GymItemFacts> = {}): GymItemFacts {
  return {
    name: 'coyote_time',
    hasJudge: true,
    usesInput: true,
    configured: true,
    savedInputs: [],
    noInputRun: null,
    latestSession: null,
    latestJudgment: null,
    lastPlayEmpty: false,
    running: null,
    ...patch
  }
}

const motion = (verdict: MotionFacts['verdict'], checks: MotionFacts['checks'] = ['pass'], changed = false): MotionFacts => ({
  checks,
  verdict,
  changed
})

describe('formatting', () => {
  it('signs numbers with + and U+2212', () => {
    expect(formatSigned(160)).toBe('+160')
    expect(formatSigned(-280)).toBe(`${MINUS}280`)
    expect(formatSigned(-280).charCodeAt(0)).toBe(0x2212)
    expect(formatSigned(0)).toBe('0')
    expect(formatSigned(-0.001)).toBe('0')
    expect(formatSigned(1.5)).toBe('+1.5')
    expect(formatSigned(-1.256)).toBe(`${MINUS}1.26`)
  })

  it('formats time and seconds', () => {
    expect(formatTime(at(14, 2))).toBe('14:02')
    expect(formatTime(at(9, 5))).toBe('09:05')
    expect(formatSeconds(1.8)).toBe('1.8초')
    expect(formatSeconds(2)).toBe('2.0초')
  })

  it('formats values: booleans, signed numbers, plain positive quantities', () => {
    expect(formatValue(true, [])).toBe('true')
    expect(formatValue(false, [true, false])).toBe('false')
    expect(formatValue(160, [0, 20, 160])).toBe('+160')
    expect(formatValue(-280, [0, -280])).toBe(`${MINUS}280`)
    expect(formatValue(30, [120, null, 64, 30])).toBe('30')
    expect(formatValue(30, [])).toBe('+30')
  })
})

describe('reason sentences', () => {
  it('fail: window from when, values in mono with a signed number', () => {
    const reason = reasonSentence(run())
    expect(reason).toEqual([
      { text: '프레임 98부터 3프레임 안에 기대 결과가 나오지 않았습니다. 프레임 101: ' },
      { text: 'velocity_y = +160', mono: true }
    ])
  })

  it('pass: frames taken, U+2212 for negatives', () => {
    expect(plain(reasonSentence(passRun()))).toBe(
      `프레임 98부터 1프레임 만에 기대 결과가 나왔습니다. 프레임 99: velocity_y = ${MINUS}280`
    )
  })

  it('pass with a strictly positive quantity stays plain', () => {
    const chase = passRun({
      input: null,
      judgeFrame: 412,
      reason: { whenFrame: 0, within: 600, judgeFrame: 412, values: { distance_to_hero: 30 } },
      values: { distance_to_hero: [300, 250, 30] }
    })
    expect(plain(reasonSentence(chase))).toBe(
      '프레임 0부터 412프레임 만에 기대 결과가 나왔습니다. 프레임 412: distance_to_hero = 30'
    )
  })

  it('joins several values with commas', () => {
    const several = run({ reason: { whenFrame: 98, within: 3, judgeFrame: 101, values: { velocity_y: 160, is_on_floor: false } } })
    const parts = reasonSentence(several)
    expect(plain(parts)).toBe(
      '프레임 98부터 3프레임 안에 기대 결과가 나오지 않았습니다. 프레임 101: velocity_y = +160, is_on_floor = false'
    )
    expect(parts.filter((p) => p.mono).map((p) => p.text)).toEqual(['velocity_y = +160', 'is_on_floor = false'])
  })

  it('not_triggered, error and no_judge', () => {
    expect(plain(reasonSentence(run({ outcome: 'not_triggered', frames: 107, reason: null, judgeFrame: null })))).toBe(
      '입력이 끝날 때까지(프레임 107) "언제"가 한 번도 참이 되지 않았습니다.'
    )
    const error = run({ outcome: 'error', reason: null, error: { line: 'res://actors/hero.gd:42 · Invalid get index', frame: 12 } })
    expect(reasonSentence(error)).toEqual([{ text: 'res://actors/hero.gd:42 · Invalid get index', mono: true }])
    expect(reasonSentence(run({ outcome: 'no_judge', reason: null }))).toEqual([])
  })

  it('short reasons for the list sub-line', () => {
    expect(reasonShort(run())).toEqual([{ text: '프레임 101 · ' }, { text: 'velocity_y +160', mono: true }])
    const dash = run({ judgeFrame: 41, reason: { whenFrame: 30, within: 10, judgeFrame: 41, values: { is_dashing: true } } })
    expect(plain(reasonShort(dash))).toBe('프레임 41 · is_dashing true')
    expect(plain(reasonShort(run({ outcome: 'not_triggered', frames: 107 })))).toBe('조건 미발생 · 프레임 107')
    const error = run({ outcome: 'error', error: { line: 'res://a.gd:1 · boom', frame: null } })
    expect(reasonShort(error)).toEqual([{ text: 'res://a.gd:1 · boom', mono: true }])
  })

  it('run badges', () => {
    expect(runBadge('pass')).toEqual({ text: '통과', tier: 'done' })
    expect(runBadge('fail')).toEqual({ text: '실패', tier: 'attention' })
    expect(runBadge('not_triggered')).toEqual({ text: '조건 미발생', tier: 'review' })
    expect(runBadge('error')).toEqual({ text: '오류', tier: 'attention' })
    expect(runBadge('no_judge')).toEqual({ text: '미확인', tier: 'notyet' })
  })
})

describe('asset statuses', () => {
  it('check and auto badges', () => {
    expect(checkBadge('pass')).toEqual({ text: '통과', tier: 'done' })
    expect(checkBadge('fail')).toEqual({ text: '실패', tier: 'attention' })
    expect(checkBadge('no_baseline')).toEqual({ text: '기준 없음', tier: 'review' })
    expect(checkBadge('warn')).toEqual({ text: '다시 확인', tier: 'review' })
    expect(assetAutoBadge(['pass', 'warn', 'fail'])).toEqual({ text: '실패 1', tier: 'attention' })
    expect(assetAutoBadge(['pass', 'warn'])).toEqual({ text: '다시 확인', tier: 'review' })
    expect(assetAutoBadge(['pass', 'fail', 'pass', 'fail'])).toEqual({ text: '실패 2', tier: 'attention' })
    expect(assetAutoBadge(['pass', 'no_baseline', 'pass', 'pass'])).toEqual({ text: '통과', tier: 'done' })
    expect(assetAutoBadge(['no_baseline', 'no_baseline'])).toEqual({ text: '기준 없음', tier: 'review' })
  })

  it('judgment badges', () => {
    expect(assetJudgmentBadge(null, false)).toEqual({ text: '미확인', tier: 'notyet' })
    expect(assetJudgmentBadge('good', false)).toEqual({ text: '좋음', tier: 'done' })
    expect(assetJudgmentBadge('fix', false)).toEqual({ text: '수정 필요', tier: 'attention' })
    expect(assetJudgmentBadge('good', true)).toEqual({ text: '바뀜', tier: 'review' })
  })

  it('motion list status: changed ▸ verdict (with the disagreeing auto result) ▸ auto ▸ 미확인', () => {
    expect(assetMotionBadge(motion('good', ['fail'], true))).toEqual({ text: '바뀜', tier: 'review' })
    expect(assetMotionBadge(motion('good', ['pass', 'fail']))).toEqual({ text: '좋음', tier: 'done', note: '(자동: 실패)' })
    expect(assetMotionBadge(motion('fix', ['pass', 'pass']))).toEqual({ text: '수정 필요', tier: 'attention', note: '(자동: 통과)' })
    expect(assetMotionBadge(motion('fix', ['fail']))).toEqual({ text: '수정 필요', tier: 'attention' })
    expect(assetMotionBadge(motion('good', ['pass']))).toEqual({ text: '좋음', tier: 'done' })
    expect(assetMotionBadge(motion(null, ['pass', 'fail']))).toEqual({ text: '실패 1', tier: 'attention' })
    expect(assetMotionBadge(motion(null, ['no_baseline']))).toEqual({ text: '미확인', tier: 'notyet' })
    // warn: never 자동 통과, 다시 확인 without a verdict.
    expect(assetMotionBadge(motion(null, ['pass', 'warn']))).toEqual({ text: '다시 확인', tier: 'review' })
    expect(assetMotionBadge(motion('fix', ['pass', 'warn']))).toEqual({ text: '수정 필요', tier: 'attention' })
    expect(assetMotionBadge(motion('good', ['pass', 'warn']))).toEqual({ text: '좋음', tier: 'done' })
  })

  it('character badge', () => {
    expect(characterBadge([])).toEqual({ text: '미확인', tier: 'notyet' })
    expect(characterBadge([motion(null), motion(null, ['fail'])])).toEqual({ text: '미확인', tier: 'notyet' })
    // Main artboard / plan-v1 그림 1: idle 좋음, walk 미확인, attack 수정 필요 → knight 확인 2.
    expect(characterBadge([motion('good'), motion(null, ['fail']), motion('fix', ['fail'])])).toEqual({
      text: '확인 2',
      tier: 'review'
    })
    expect(characterBadge([motion('good'), motion('good', ['pass'], true)])).toEqual({ text: '확인 1', tier: 'review' })
    expect(characterBadge([motion('good'), motion('good')])).toEqual({ text: '좋음', tier: 'done' })
    expect(characterBadge([motion('good'), motion('fix', ['fail'])])).toEqual({ text: '확인 1', tier: 'review' })
  })

  it('sidebar count: unjudged + changed + 수정 필요 motions, failing gym items', () => {
    const motions = [motion('good'), motion(null), motion('fix'), motion('good', ['pass'], true)]
    const gym = ['fail', 'map_changed', 'error', 'not_reproduced', 'pass', 'fix', 'unchecked'] as const
    expect(gameAttentionCount(motions, [...gym])).toBe(6)
    expect(gameAttentionCount([], [])).toBe(0)
    // 다시 확인 (warn) is not counted: a judged-good motion with a warn check needs no look.
    expect(gameAttentionCount([motion('good', ['pass', 'warn'])], [])).toBe(0)
  })

  it('노멀맵 row wording and the light card note', () => {
    const clean: NormalFacts = {
      sizes: null,
      silhouette: { pixels: 0, frames: [] },
      direction: { pixels: 0, frames: [] },
      greenDownFrames: [],
      rimOutward: 0.997,
      rimInward: 0,
      rimFrames: []
    }
    expect(normalCheck(clean)).toEqual({ status: 'pass', detail: '크기·실루엣 같음 · 초록 위 · 가장자리 바깥 99%' })
    expect(normalCheck({ ...clean, sizes: { color: [640, 64], normal: [320, 64] } })).toEqual({
      status: 'fail',
      detail: '크기 다름 · 그림 640×64, 노멀맵 320×64'
    })
    expect(normalCheck({ ...clean, silhouette: { pixels: 12, frames: [3, 7] } }).detail).toBe('실루엣 다름 12픽셀 (프레임 3, 7)')
    expect(normalCheck({ ...clean, direction: { pixels: 5, frames: [2] } }).detail).toBe('방향 이상 5픽셀 (프레임 2)')
    expect(normalCheck({ ...clean, greenDownFrames: [1, 2, 3, 4, 5, 6, 7, 8] }).detail).toBe('초록이 아래 (프레임 1–8). DirectX식 노멀맵')
    expect(normalCheck({ ...clean, rimOutward: 0.7, rimInward: 0.24, rimFrames: [4] })).toEqual({
      status: 'warn',
      detail: '가장자리 안쪽 24% (프레임 4)'
    })
    expect(noNormalNote('attack')).toBe('attack_n.png가 없습니다.')
  })
})

describe('gym list status', () => {
  it('미확인 with the reason it has nothing yet', () => {
    expect(gymListStatus(item())).toEqual({
      kind: 'unchecked',
      badge: { text: '미확인', tier: 'notyet' },
      sub: [{ text: '저장한 입력 없음' }]
    })
    expect(plain(gymListStatus(item({ configured: false, hasJudge: false })).sub)).toBe('맵이 비어 있습니다')
  })

  it('맵 바뀜 and 재현 안 됨 come first', () => {
    const changed = gymListStatus(item({ savedInputs: [input({ mapChanged: true, latest: passRun() })] }))
    expect(changed.kind).toBe('map_changed')
    expect(changed.badge).toEqual({ text: '맵 바뀜', tier: 'review' })
    expect(plain(changed.sub)).toBe('저장한 뒤 맵이 바뀌었습니다')

    const unreproduced = gymListStatus(item({ savedInputs: [input({ repro: 'not_reproduced', latest: run() })] }))
    expect(unreproduced.kind).toBe('not_reproduced')
    expect(unreproduced.badge).toEqual({ text: '재현 안 됨', tier: 'attention' })
    expect(plain(unreproduced.sub)).toBe('프레임 101 · velocity_y +160')
  })

  it('automatic result: failing save check, then passing after the fix', () => {
    const failed = gymListStatus(item({ savedInputs: [input({ latest: run() })] }))
    expect(failed.kind).toBe('fail')
    expect(failed.badge).toEqual({ text: '실패', tier: 'attention' })
    expect(plain(failed.sub)).toBe('프레임 101 · velocity_y +160')

    const fixed = gymListStatus(item({ savedInputs: [input({ latest: passRun() })] }))
    expect(fixed).toEqual({ kind: 'pass', badge: { text: '통과', tier: 'done' }, sub: [{ text: '14:20 자동 확인' }] })
  })

  it('no-input item and several inputs', () => {
    const chase = gymListStatus(item({ usesInput: false, noInputRun: passRun({ at: at(14, 10), input: null }) }))
    expect(plain(chase.sub)).toBe('입력 없음 · 14:10 자동 확인')

    const two = gymListStatus(
      item({ savedInputs: [input({ latest: passRun() }), input({ name: 'coyote_time-2', latest: run({ at: at(14, 20) }) })] })
    )
    expect(two.kind).toBe('fail')
    expect(plain(two.sub)).toBe('입력 2개 중 1개 실패')

    const worst = gymListStatus(
      item({
        savedInputs: [
          input({ latest: run() }),
          input({ name: 'coyote_time-2', latest: run({ outcome: 'error', error: { line: 'res://a.gd:1 · x', frame: 3 } }) })
        ]
      })
    )
    expect(worst.kind).toBe('error')
    expect(worst.badge).toEqual({ text: '오류', tier: 'attention' })
  })

  it('newer human verdict wins and shows the disagreeing auto result: 수정 필요 (자동: 통과)', () => {
    const judged = gymListStatus(
      item({
        savedInputs: [input({ latest: passRun() })],
        latestJudgment: { at: at(14, 30), session: 's2', verdict: 'fix', memo: '점프 느낌이 늦음' }
      })
    )
    expect(judged.kind).toBe('fix')
    expect(judged.badge).toEqual({ text: '수정 필요', tier: 'attention', note: '(자동: 통과)' })
    expect(plain(judged.sub)).toBe('14:30 직접 해 보기')

    // older verdict loses to the newer automatic result (Result artboard: 14:02 수정 필요, 14:20 통과)
    const older = gymListStatus(
      item({
        savedInputs: [input({ latest: passRun() })],
        latestJudgment: { at: at(14, 2), session: 's1', verdict: 'fix', memo: '' }
      })
    )
    expect(older.kind).toBe('pass')
  })

  it('items without judge code use the human verdict only', () => {
    const noJudge = item({ hasJudge: false, latestJudgment: { at: at(14, 2), session: 's1', verdict: 'good', memo: '' } })
    expect(gymListStatus(noJudge)).toEqual({
      kind: 'good',
      badge: { text: '좋음', tier: 'done' },
      sub: [{ text: '14:02 직접 해 보기' }]
    })
    expect(gymListStatus(item({ hasJudge: false })).kind).toBe('unchecked')
  })
})

describe('worstOutcome', () => {
  it('ranks like the list badge: error > fail > not_triggered > pass > no_judge', () => {
    expect(worstOutcome(['pass', 'no_judge'])).toBe('pass')
    expect(worstOutcome(['no_judge', 'not_triggered', 'fail'])).toBe('fail')
    expect(worstOutcome(['fail', 'error'])).toBe('error')
    expect(worstOutcome([])).toBe('pass')
  })
})

describe('gym status line', () => {
  it('1. nothing yet: play is primary, R waits for a saved input', () => {
    const line = gymStatusLine(item())
    expect(line.badge).toEqual({ text: '미확인', tier: 'notyet' })
    expect(line.sentence).toBe('직접 해 보고, 실패한 시도를 저장합니다.')
    expect(plain(line.sub)).toBe('저장한 입력은 코드를 고친 뒤 R로 같은 상황을 다시 돌립니다.')
    expect(line.primary).toBe('play')
    expect(line.runDisabledReason).toBe('시도를 저장하면 켜집니다')
    expect(line.playDisabledReason).toBeNull()
  })

  it('2. while the Godot window is open', () => {
    const line = gymStatusLine(item({ running: { activity: 'play', done: 0, total: 1 } }))
    expect(line.sentence).toBe('Godot 창에서 해 보는 중입니다. 창을 닫으면 시도가 아래 입력 칸에 나옵니다.')
    expect(line.primary).toBeNull()
    expect(line.playDisabledReason).toBe('창이 열려 있습니다')
  })

  it('a replay window promises no attempts (replay records nothing)', () => {
    const line = gymStatusLine(item({ running: { activity: 'replay', done: 0, total: 0 } }))
    expect(line.sentence).toBe('Godot 창에서 저장한 입력을 지금 코드로 다시 보는 중입니다.')
    expect(line.primary).toBeNull()
    expect(line.playDisabledReason).toBe('창이 열려 있습니다')
  })

  it('4. window closed with one failing attempt (particle follows the number)', () => {
    const two = gymStatusLine(item({ latestSession: session([attempt(1, 'pass'), attempt(2, 'fail'), attempt(3, 'no_judge')]) }))
    expect(two.sentence).toBe('시도 2가 실패했습니다. 저장하면 이 입력으로 자동 확인합니다.')
    expect(two.primary).toBe('save')
    const one = gymStatusLine(item({ latestSession: session([attempt(1, 'fail')]) }))
    expect(one.sentence).toBe('시도 1이 실패했습니다. 저장하면 이 입력으로 자동 확인합니다.')
  })

  it('window closed: several failing, none failing, no attempts, no judge code', () => {
    expect(gymStatusLine(item({ latestSession: session([attempt(1, 'fail'), attempt(2, 'fail')]) })).sentence).toBe(
      '실패한 시도가 2개 있습니다. 하나를 저장하면 그 입력으로 자동 확인합니다.'
    )
    const none = gymStatusLine(item({ latestSession: session([attempt(1, 'pass')]) }))
    expect(none.sentence).toBe('실패한 시도가 없습니다. 통과한 시도도 저장해 두면 나중에 깨지는 것을 잡습니다.')
    expect(none.primary).toBeNull()
    const empty = gymStatusLine(item({ lastPlayEmpty: true, latestSession: session([]) }))
    expect(empty.sentence).toBe('시도가 없습니다. 직접 해 보기를 다시 누릅니다.')
    expect(empty.primary).toBe('play')
    const noJudge = gymStatusLine(item({ hasJudge: false, latestSession: session([attempt(1, 'no_judge')]) }))
    expect(noJudge.sentence).toBe('눈으로 본 결과를 남깁니다. G 좋음, F 수정 필요.')
    expect(noJudge.primary).toBeNull()
    expect(noJudge.runDisabledReason).toBe('판정 코드(judge)를 쓰면 켜집니다')
  })

  it('6. saving: reproduction check running', () => {
    const line = gymStatusLine(
      item({ savedInputs: [input({ repro: 'checking' })], running: { activity: 'save_check', done: 0, total: 2 } })
    )
    expect(line.sentence).toBe('시도 2를 저장했습니다. 창 없이 2번 돌려 같은 결과가 나오는지 보는 중입니다.')
    expect(line.primary).toBeNull()
    expect(line.runDisabledReason).toBe('확인하는 중입니다')
    const first = gymStatusLine(
      item({
        savedInputs: [input({ repro: 'checking', savedFrom: { session: 's', attempt: 1 } })],
        running: { activity: 'save_check', done: 0, total: 2 }
      })
    )
    expect(first.sentence).toBe('시도 1을 저장했습니다. 창 없이 2번 돌려 같은 결과가 나오는지 보는 중입니다.')
  })

  it('6. after saving: failure reproduced, R is primary', () => {
    const line = gymStatusLine(
      item({ savedInputs: [input({ latest: run() })], latestSession: session([attempt(2, 'fail', 'coyote_time-1')]) })
    )
    expect(line.badge).toEqual({ text: '실패', tier: 'attention' })
    expect(line.sentence).toBe('실패를 재현했습니다. 코드를 고친 뒤 R을 누릅니다.')
    expect(line.sub).toEqual([{ text: 'coyote_time-1', mono: true }, { text: '을 창 없이 2번 돌려 2번 모두 실패했습니다.' }])
    expect(line.primary).toBe('run')
    expect(line.runDisabledReason).toBeNull()
  })

  it('8. after the fix: every saved input passes, no primary', () => {
    const line = gymStatusLine(item({ savedInputs: [input({ latest: passRun() })] }))
    expect(line.badge).toEqual({ text: '통과', tier: 'done' })
    expect(line.sentence).toBe('저장한 입력 1개가 모두 통과합니다.')
    expect(plain(line.sub)).toBe('코드를 바꾼 뒤에는 R로 다시 확인합니다.')
    expect(line.primary).toBeNull()
  })

  it('R running: R disabled and not primary', () => {
    const line = gymStatusLine(item({ savedInputs: [input({ latest: run({ kind: 'auto' }) }), input({ name: 'coyote_time-2', latest: passRun() })], running: { activity: 'auto', done: 0, total: 2 } }))
    expect(line.runDisabledReason).toBe('확인하는 중입니다')
    expect(line.primary).toBeNull()
    expect(line.sentence).toBe('저장한 입력 2개 중 1개가 실패합니다. 코드를 고친 뒤 R을 누릅니다.')
  })

  it('edge states: map changed, not reproduced, error, not triggered', () => {
    const changed = gymStatusLine(item({ savedInputs: [input({ mapChanged: true, latest: passRun() })] }))
    expect(changed.sentence).toBe('저장한 뒤 맵이 바뀌었습니다. 다시 해 보고 새로 저장한 뒤 예전 입력을 지웁니다.')
    expect(changed.primary).toBe('play')
    expect(changed.badge).toEqual({ text: '맵 바뀜', tier: 'review' })

    const unreproduced = gymStatusLine(item({ savedInputs: [input({ repro: 'not_reproduced', latest: run() })] }))
    expect(unreproduced.sentence).toBe(
      '같은 입력인데 결과가 달랐습니다. 게임 코드가 시스템 시간이나 시드 없는 난수를 쓰는지 확인합니다.'
    )
    expect(unreproduced.primary).toBe('run')

    const error = gymStatusLine(
      item({ savedInputs: [input({ latest: run({ kind: 'auto', outcome: 'error', error: { line: 'res://a.gd:1 · x', frame: 12 } }) })] })
    )
    expect(error.sentence).toBe('판정 전에 멈췄습니다. 코드를 고친 뒤 R을 누릅니다.')
    expect(error.primary).toBe('run')
    expect(error.badge).toEqual({ text: '오류', tier: 'attention' })

    const notTriggered = gymStatusLine(item({ savedInputs: [input({ latest: run({ kind: 'auto', outcome: 'not_triggered' }) })] }))
    expect(notTriggered.sentence).toBe('저장한 입력이 확인할 상황을 만들지 못했습니다. 다시 해 보고 새 시도를 저장합니다.')
    expect(notTriggered.primary).toBe('play')
    expect(notTriggered.badge).toEqual({ text: '조건 미발생', tier: 'review' })
  })

  it('11. new item with an empty map: open the editor, both buttons off', () => {
    const line = gymStatusLine(item({ configured: false, hasJudge: false }))
    expect(line.badge).toEqual({ text: '미확인', tier: 'notyet' })
    expect(line.sentence).toBe('Godot 에디터에서 맵과 배치를 채웁니다. 저장하면 여기에 바로 반영됩니다.')
    expect(line.primary).toBe('open_editor')
    expect(line.playDisabledReason).toBe('맵과 배치를 채우면 켜집니다')
    expect(line.runDisabledReason).toBe('판정 코드(judge)를 쓰면 켜집니다')
  })

  it('no-input item: R is primary before the first run', () => {
    const line = gymStatusLine(item({ usesInput: false }))
    expect(line.primary).toBe('run')
    expect(line.runDisabledReason).toBeNull()
    const passed = gymStatusLine(item({ usesInput: false, noInputRun: passRun({ input: null }) }))
    expect(passed.badge).toEqual({ text: '통과', tier: 'done' })
    expect(passed.primary).toBeNull()
  })
})
