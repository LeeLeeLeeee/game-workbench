import { isRoomBoundaryProblem, ROOM_BOUNDARY_NOT_FOUND } from '../../../../shared/maker/files'
// Beside the result: what this stage needs said (joints reopened, an unsent fix, why it failed, how to look at the
// candidates, 손질 notes), the agent's checks and review, and the decision saved and not yet taken up.
import type { ReactNode } from 'react'
import type { DecisionKind } from '../../../../shared/maker/files'
import type { JobStep } from '../../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../../shared/maker/kinds'
import type { MakerStage } from '../../../../shared/maker/stages'
import type { MakerView } from '../../../../shared/types'
import { Spinner } from '../../../ui'
import { translatePartNames, userMessage } from '../helpers'
import { FailureNote } from '../ReviewNotes'
import { TouchNotes, type TouchMarks } from '../TouchReview'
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
  humanCheck?: ReactNode
  failureHint?: string
  touchControls?: { marks: TouchMarks | null; onMarks: (marks: TouchMarks | null) => void; details: ReactNode }
  /** How the saved decision goes on. */
  saved: { finishing: boolean; running: boolean; queued: boolean; startFailed: boolean }
}

/** StageNotes' how-to sentences, for the review screen's "?". */
export function stageHelp(notes: NotesProps['notes'], touch?: { kind: ReadyAssetKind; canMark: boolean }): string[] {
  return [
    ...(notes.jointsReopened ? [JOINTS_REOPENED] : []),
    ...(notes.picking ? [PICKING[notes.picking]] : []),
    ...(touch ? touch.kind === 'wall' ? WALL_QUESTIONS : TOUCH_QUESTIONS : []),
  ]
}
const TOUCH_QUESTIONS = ['실루엣만으로 무엇인지 읽히나요?', '흑백에서 얼굴이 몸과 갈리나요?', '빛이 한쪽에서 오나요?']
const WALL_QUESTIONS = ['조각 사이 돌 줄눈이 이어지나요?', '윗면 색이 고른가요?']
const JOINTS_REOPENED = '관절이나 부위를 고쳐 다시 요청하면 부위를 다시 나눕니다.'
const PICKING = {
  silhouette: '실루엣으로 무엇인지 읽히나요? 머리·귀·다리·꼬리가 몸과 구분되나요?',
  original: '원래 그림에서 색과 얼굴을 확인하세요.'
} as const

export function StageNotes({ gameId, view, stage, step, image, partsShown, notes, touchControls, saved, humanCheck, failureHint }: NotesProps) {
  const { job } = view
  const failedStep = stage.state === 'failed' ? stage.step : undefined
  const reason = isRoomBoundaryProblem(stage.reason) ? ROOM_BOUNDARY_NOT_FOUND : stage.reason ?? '이유 없음'
  const failureReason = stage.step?.id === '06-parts' && reason.startsWith('부스러기: ')
    ? translatePartNames(reason) : reason
  const review = step.checks.find((c) => c.id === 'review')
  // An agent that passed \n through a shell quote leaves the two letters in the note (W29 밤 도둑): both break the line.
  const opinion = review ? userMessage(review.detail, job.steps, job.kind).trim().split(/\r?\n|\\n/) : []
  const checks = review && <>
    <p className="mk-message mk-review-opinion">검토 · {opinion.slice(0, 3).join('\n')}</p>
    {opinion.length > 3 && <details className="mk-review-opinion">
      <summary style={{ minHeight: 36 }}>더 보기</summary>
      <p>{opinion.slice(3).join('\n')}</p>
    </details>}
  </>
  return (
    <div className="mk-review-notes">
    {notes.unsent && <p id={notes.unsent.id} role="alert" className="mk-message">{notes.unsent.message}</p>}
    {stage.state === 'failed' && <p role="alert" className="mk-message">
      실패 · {userMessage(failureReason, job.steps, job.kind)}{failureHint && ` ${failureHint}`}
    </p>}
    {failedStep && <FailureNote key={JSON.stringify([gameId, view.char, failedStep.id, failedStep.attempt])}
      step={failedStep} diagnosis={view.diagnoses[failedStep.id] ?? null}
      onRead={(file) => window.wb.makerReadDiagnosis(gameId, view.char, failedStep.id, file)}
      onReveal={(file) => void window.wb.revealInFinder(gameId, `${view.dir}/${file}`)} />}
    {partsShown ? <details className="mk-work-notes">
      <summary style={{ minHeight: 36 }}>작업 메모와 자동 검사</summary>
      {checks}
    </details> : checks}
    {notes.touch && <TouchNotes key={`${view.char}-${step.attempt}`} review={notes.touch} image={image} {...touchControls} />}
    {humanCheck}

    {step.waiting && (
      <p role="status" className="secondary mk-saved-decision">
        {!saved.finishing && saved.running && <Spinner />}
        {saved.finishing ? '게임에 넣기 전' : saved.running ? '실행 중' : saved.queued ? '대기 중' : saved.startFailed ? '실행 실패' : '실행 전'}
        {' · '}{DECISION_NAMES[step.waiting.kind]} 저장됨
        {step.waiting.reason && ` · ${userMessage(step.waiting.reason, job.steps, job.kind)}`}
      </p>
    )}
    </div>
  )
}
