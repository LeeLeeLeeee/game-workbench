import { ATTEMPT_LABEL } from '../../shared/experiments'
import type { AttemptView, ExperimentView } from '../../shared/types'
import type { ScreenStatus } from '../ui'

/**
 * The 상태 한 줄 of an experiment's decision screen (design-notes-r2, 할 일: 실험 결정): one line says the attempt's state,
 * so the screen never says two things (audit-r2 57: 실행 전 in the head, 작업 중 in the card).
 */
export function experimentStatus({ view, attempt, running, queued, changes }: {
  view: ExperimentView | null
  attempt: AttemptView | null
  /** The app's run of this attempt is going. */
  running: boolean
  /** Its place in the run queue, or null. */
  queued: number | null
  /** A staging result's changed values (바뀐 곳). */
  changes: number
}): ScreenStatus {
  if (attempt === null) return { word: '요청 없음', rest: '다음: 옆 패널 아래에 부탁할 것 적고 요청', live: true }
  if (running || attempt.state === 'working') return { word: '에이전트 작업 중', rest: '다음에 내가 할 일: 결과 확인', live: true }
  if (queued !== null) return { word: '대기', rest: queued === 0 ? '다음 차례' : `앞에 ${queued}건`, live: true }
  if (attempt.state === 'review') {
    if (view?.experiment.kind === 'logic') {
      return attempt.adoptBlock ? { word: '내 차례', rest: '다음: 로직 검사에서 Godot으로 검사 · 검사 기록이 있어야 확정', live: true }
        : { word: '내 차례', rest: `다음: 확정 · Godot 검사 ${attempt.runsAfter.length}번`, live: true }
    }
    return { word: '내 차례', rest: `다음: 재생해 보고 확정${changes ? ` · 바뀐 곳 ${changes}개` : ''}`, live: true }
  }
  if (attempt.state === 'failed') return { word: '멈춤', rest: `다음: 실행 · ${attempt.agent?.reason || '에이전트가 실패했습니다'}`, live: true }
  if (attempt.state === 'invalid') return { word: '멈춤', rest: `다음: 다시 요청 · ${attempt.resultProblem ?? '결과를 읽을 수 없음'}`, live: true }
  if (attempt.state === 'waiting') return { word: '멈춤', rest: '다음: 실행 · 실행 전', live: true }
  return { word: ATTEMPT_LABEL[attempt.state], live: true }
}
