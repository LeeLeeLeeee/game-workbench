// V3 review: the 상태 한 줄 of 할 일's experiment screen says what 할 일's list says, and does not point at 확정 when it is off.
import { describe, expect, it } from 'vitest'
import type { AgentRunView } from '../../src/shared/agents'
import type { AttemptView, ExperimentView } from '../../src/shared/types'
import { experimentStatus, runEnded } from '../../src/renderer/skills/experimentStatus'

const attempt = (patch: Partial<AttemptView>): AttemptView => ({
  record: { id: 'a1', n: 1, summary: '', createdAt: '', feedback: [], rejected: null }, input: null, agent: null, result: null, resultProblem: null,
  changedFiles: [], runsAfter: [], state: 'review', adoptBlock: null, dir: '', commands: { codex: '', claude: '', agy: '', prompt: '' }, ...patch
} as AttemptView)
const view = { experiment: { kind: 'staging' } } as ExperimentView
const run = (state: AgentRunView['state'], reason: string | null = null): AgentRunView => ({
  id: 'r', key: 'k', target: { kind: 'experiment', gameId: 'g', experiment: 'e', attempt: 'a1' }, agent: 'claude', state, stopping: false,
  startedAt: '', endedAt: null, exitCode: null, activity: '', reason
} as AgentRunView)

describe('experiment 상태 줄', () => {
  it('says 멈춤 and 실행 for a working attempt whose app run ended without a result (P2)', () => {
    const working = attempt({ state: 'working' })
    expect(runEnded(working, run('succeeded'))).toBe(true)
    expect(experimentStatus({ view, attempt: working, run: run('failed', 'claude가 없습니다'), queued: null, changes: 0 }))
      .toMatchObject({ word: '멈춤', rest: '다음: 실행 · 실행 실패: claude가 없습니다' })
  })
  it('keeps 작업 중 for a working attempt with no app run (one started outside the app), or one still running', () => {
    const working = attempt({ state: 'working' })
    expect(runEnded(working, null)).toBe(false)
    expect(experimentStatus({ view, attempt: working, run: null, queued: null, changes: 0 }).word).toBe('에이전트 작업 중')
    expect(experimentStatus({ view, attempt: working, run: run('running'), queued: null, changes: 0 }).word).toBe('에이전트 작업 중')
  })
  it('says it cannot be confirmed when the pictures changed, not to play and confirm (P2)', () => {
    const blocked = attempt({ adoptBlock: '이 결과를 만든 뒤 그림이 바뀌었습니다: idle.png. 지금 그림으로 다시 요청하세요.' })
    expect(experimentStatus({ view, attempt: blocked, run: null, queued: null, changes: 2 }))
      .toMatchObject({ word: '확정할 수 없음', rest: '다음: 지금 그림으로 다시 요청' })
  })
  it('says 실행 전 for a saved experiment request that has not started', () => {
    for (const recent of [null, run('succeeded')]) {
      expect(experimentStatus({ view, attempt: attempt({ state: 'waiting' }), run: recent, queued: null, changes: 0 }))
        .toMatchObject({ word: '실행 전', rest: '다음: 실행' })
    }
  })
  it.each([
    ['failed', '신호 SIGTERM로 끝났습니다', '실행 실패: 신호 SIGTERM로 끝났습니다'],
    ['failed', ' ', '실행 실패: 이유가 기록되지 않았습니다'],
    ['stopped', '사용자가 멈췄습니다', '사용자가 멈췄습니다'],
    ['stopped', null, '실행을 멈췄습니다']
  ] as const)('shows a %s run before the agent writes the attempt state', (state, reason, text) => {
    const waiting = attempt({ state: 'waiting' })
    const ended = run(state, reason)
    expect(runEnded(waiting, ended)).toBe(false)
    expect(experimentStatus({ view, attempt: waiting, run: ended, queued: null, changes: 0 }))
      .toMatchObject({ word: '멈춤', rest: `다음: 실행 · ${text}` })
    expect(experimentStatus({ view, attempt: waiting, run: ended, queued: { game: 1, total: 1 }, changes: 0 }))
      .toMatchObject({ word: '대기', rest: '이 게임에서 1번째 · 전체 1번째' })
  })
  it('asks for something to be written before the first request (68)', () => {
    expect(experimentStatus({ view, attempt: null, run: null, queued: null, changes: 0 })).toMatchObject({ word: '요청 없음', rest: '다음: 부탁할 것 적기' })
  })
})
