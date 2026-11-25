// Beside the result: what this stage needs said (joints reopened, an unsent fix, why it failed, how to look at the
// candidates, 손질 notes), the agent's checks and review, and the decision saved and not yet taken up.
import type { DecisionKind } from '../../../../shared/maker/files'
import type { JobStep } from '../../../../shared/maker/job'
import type { MakerStage } from '../../../../shared/maker/stages'
import type { MakerView } from '../../../../shared/types'
import { Spinner } from '../../../ui'
import { checkSummary, userMessage } from '../helpers'
import { FailureNote } from '../ReviewNotes'
import { TouchNotes } from '../TouchReview'
import type { ImageFn } from './MakerImage'

const DECISION_NAMES: Record<DecisionKind, string> = { confirm: '확정', redo: '다시 요청', pick: '고르기', fix: '수정 요청' }

interface NotesProps {
  gameId: string
  view: MakerView
  stage: MakerStage
  step: JobStep
  image: ImageFn
  /** 부위 is reviewed: the checks and the agent's review fold under 작업 메모. */
  partsShown: boolean
  notes: {
    /** 관절 opened again while 부위 waits. */
    jointsReopened: boolean
    /** A fix drawn and not sent: why 확정 is off. */
    unsent: { id: string; message: string | null } | null
    /** Picking a design: the view the candidates are in. */
    picking: 'silhouette' | 'original' | null
    touch: MakerView['touchReview'] | null
  }
  /** How the saved decision goes on. */
  saved: { finishing: boolean; running: boolean; queued: boolean; startFailed: boolean; autoContinue: boolean }
  /** The review screen moved the how-to sentences (joints reopened, looking at candidates) into "?". */
  quiet?: boolean
}

/** StageNotes' how-to sentences, for the review screen's "?". */
export function stageHelp(notes: NotesProps['notes']): string[] {
  return [
    ...(notes.jointsReopened ? [JOINTS_REOPENED] : []),
    ...(notes.picking ? [PICKING[notes.picking]] : [])
  ]
}
const JOINTS_REOPENED = '부위를 확인하는 중에도 관절을 고칠 수 있습니다. 관절을 옮기거나 부위를 합친 뒤 다시 요청하면, 에이전트가 관절을 다시 확인하고 부위를 다시 자릅니다.'
const PICKING = {
  silhouette: '먼저 실루엣으로 보세요: 무엇인지 읽히나요? 머리·귀·다리·꼬리가 몸과 떨어져 보이나요? 그다음 원래 그림으로 색과 얼굴을 봅니다.',
  original: '실루엣으로 다시 보려면 위의 실루엣을 누르세요.'
} as const

export function StageNotes({ gameId, view, stage, step, image, partsShown, notes, saved, quiet = false }: NotesProps) {
  const { job } = view
  const summary = checkSummary(step.checks, job.kind)
  const review = step.checks.find((c) => c.id === 'review')
  const checks = <>
    {summary && <p className="caption">{summary}</p>}
    {review && <p className="mk-message">에이전트의 검토 의견: {userMessage(review.detail, job.steps, job.kind)}</p>}
  </>
  return (
    <div className="mk-review-notes">
    {!quiet && notes.jointsReopened && <p className="caption">{JOINTS_REOPENED}</p>}
    {notes.unsent && <p id={notes.unsent.id} role="alert" className="mk-message">{notes.unsent.message}</p>}
    {stage.state === 'failed' && <p role="alert" className="mk-message">실패: {userMessage(stage.reason ?? '이유가 기록되지 않았습니다.', job.steps, job.kind)}</p>}
    {stage.state === 'failed' && stage.step && <FailureNote step={stage.step} diagnosis={view.diagnoses[stage.step.id] ?? null}
      onReveal={(file) => void window.wb.revealInFinder(gameId, `${view.dir}/${file}`)} />}
    {!quiet && notes.picking && <p className="caption">{PICKING[notes.picking]}</p>}
    {notes.touch && <TouchNotes key={`${view.char}-${step.attempt}`} review={notes.touch} image={image} />}
    {partsShown ? <details className="mk-work-notes">
      <summary>작업 메모와 자동 검사</summary>
      {checks}
    </details> : checks}

    {step.waiting && (
      <p role="status" className="secondary">
        {!saved.finishing && saved.running && <Spinner />}저장한 결정: {DECISION_NAMES[step.waiting.kind]}
        {step.waiting.reason && ` (${userMessage(step.waiting.reason, job.steps, job.kind)})`}. {saved.finishing ? '게임에 넣기를 다시 누르세요.' : saved.running ? '에이전트가 이어서 하고 있습니다.' : saved.queued ? '차례가 되면 에이전트가 이어서 합니다.' : saved.startFailed ? '설정을 확인한 뒤 실행을 누르세요.' : saved.autoContinue ? '실행을 눌러 이어서 하세요.' : '에이전트에게 이어서 하라고 하세요.'}
      </p>
    )}
    </div>
  )
}
