import { ATTEMPT_LABEL } from '../../shared/experiments'
import { queuePositionLabel, runReason, type AgentRunView, type QueuePosition } from '../../shared/agents'
import type { AttemptView, ExperimentView } from '../../shared/types'
import type { ScreenStatus } from '../ui'

/**
 * An attempt marked working whose app run ended without a result: the agent is not on it any more (as 할 일's list says,
 * experimentTarget). With no app run (one started outside the app) it is still working.
 */
export const runEnded = (attempt: AttemptView | null, run: AgentRunView | null): boolean =>
  attempt?.state === 'working' && run !== null && run.state !== 'running'

/**
 * The 상태 한 줄 of an experiment's decision screen (design-notes-r2, 할 일: 실험 결정): one line says the attempt's state,
 * so the screen never says two things (audit-r2 57: 실행 전 in the head, 작업 중 in the card).
 */
export function experimentStatus({ view, attempt, run, queued, changes }: {
  view: ExperimentView | null
  attempt: AttemptView | null
  /** The app's run of this attempt (useAgentRun). */
  run: AgentRunView | null
  /** Its place in the run queue, or null. */
  queued: QueuePosition | null
  /** A staging result's changed values (바뀐 곳). */
  changes: number
}): ScreenStatus {
  if (attempt === null) return { word: '요청 없음', rest: '다음: 부탁할 것 적기', live: true }
  const stopped = (): ScreenStatus => ({ word: '멈춤', rest: `다음: 실행 · ${runReason(run) ?? '작업이 멈췄습니다'}`, live: true })
  if (queued !== null) return { word: '대기', rest: queuePositionLabel(queued), live: true }
  if (runEnded(attempt, run)) return stopped()
  if (run?.state === 'running' || attempt.state === 'working') return { word: '에이전트 작업 중', rest: '다음에 내가 할 일: 결과 확인', live: true }
  if (attempt.state === 'waiting' && (run?.state === 'failed' || run?.state === 'stopped')) return stopped()
  if (attempt.state === 'review') {
    if (view?.experiment.kind === 'logic') {
      return attempt.adoptBlock ? { word: '내 차례', rest: '다음: 로직 검사에서 Godot으로 검사 · 검사 기록이 있어야 확정', live: true }
        : { word: '내 차례', rest: `다음: 확정 · Godot 검사 ${attempt.runsAfter.length}번`, live: true }
    }
    if (view?.experiment.kind === 'wiring') {
      return attempt.adoptBlock ? { word: '검사 필요', rest: '다음은 전투 장면 다시 검사', live: true }
        : { word: '내 차례', rest: '다음은 확정', live: true }
    }
    // The pictures it was made with changed (V3 review P2): it cannot be confirmed; why is in the side panel's notice.
    if (attempt.adoptBlock) return { word: '확정할 수 없음', rest: '다음: 지금 그림으로 다시 요청', live: true }
    return { word: '내 차례', rest: `다음: 재생해 보고 확정${changes ? ` · 바뀐 곳 ${changes}개` : ''}`, live: true }
  }
  if (attempt.state === 'failed') return { word: '멈춤', rest: `다음: 실행 · ${attempt.agent?.reason || '에이전트가 실패했습니다'}`, live: true }
  if (attempt.state === 'invalid') return { word: '멈춤', rest: `다음: 다시 요청 · ${attempt.resultProblem ?? '결과를 읽을 수 없음'}`, live: true }
  if (attempt.state === 'waiting') return { word: '실행 전', rest: '다음: 실행', live: true }
  return { word: ATTEMPT_LABEL[attempt.state], live: true }
}
