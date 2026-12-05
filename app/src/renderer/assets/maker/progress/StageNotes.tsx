// Beside the result: what this stage needs said (joints reopened, an unsent fix, why it failed, how to look at the
// candidates, 손질 notes), the agent's checks and review, and the decision saved and not yet taken up.
import type { ReactNode } from 'react'
import type { DecisionKind } from '../../../../shared/maker/files'
import type { JobStep } from '../../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../../shared/maker/kinds'
import type { MakerStage } from '../../../../shared/maker/stages'
import type { MakerView } from '../../../../shared/types'
import { Spinner } from '../../../ui'
import { userMessage } from '../helpers'
import { FailureNote } from '../ReviewNotes'
import { TouchNotes, type TouchMarks } from '../TouchReview'
import { TOUCH_MARK_HELP } from './RedoRequest'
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
    /** What the header's Aseprite button changes (and not), said here so the one-line header keeps its shape (W29). */
    aseprite?: { id: string; text: string } | null
  }
  humanCheck?: ReactNode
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
    ...(touch?.canMark ? [TOUCH_MARK_HELP] : [])
  ]
}
const TOUCH_QUESTIONS = ['실루엣만으로 무엇인지 읽히나요?', '흑백에서 얼굴이 몸과 갈리나요?', '빛이 한쪽에서 오나요?']
const WALL_QUESTIONS = ['조각 사이 돌 줄눈이 이어지나요?', '윗면 색이 고른가요?']
const JOINTS_REOPENED = '부위를 확인하는 중에도 관절을 고칠 수 있습니다. 관절을 옮기거나 부위를 합친 뒤 다시 요청하면, 에이전트가 관절을 다시 확인하고 부위를 다시 자릅니다.'
const PICKING = {
  silhouette: '먼저 실루엣으로 보세요: 무엇인지 읽히나요? 머리·귀·다리·꼬리가 몸과 떨어져 보이나요? 그다음 원래 그림으로 색과 얼굴을 봅니다.',
  original: '실루엣으로 다시 보려면 위의 실루엣을 누르세요.'
} as const

export function StageNotes({ gameId, view, stage, step, image, partsShown, notes, touchControls, saved, humanCheck }: NotesProps) {
  const { job } = view
  const review = step.checks.find((c) => c.id === 'review')
  // An agent that passed \n through a shell quote leaves the two letters in the note (W29 밤 도둑): both break the line.
  const opinion = review ? userMessage(review.detail, job.steps, job.kind).trim().split(/\r?\n|\\n/) : []
  const checks = review && <>
    <p className="mk-message mk-review-opinion">에이전트의 검토 의견: {opinion.slice(0, 3).join('\n')}</p>
    {opinion.length > 3 && <details className="mk-review-opinion">
      <summary>더 보기</summary>
      <p>{opinion.slice(3).join('\n')}</p>
    </details>}
  </>
  return (
    <div className="mk-review-notes">
    {notes.unsent && <p id={notes.unsent.id} role="alert" className="mk-message">{notes.unsent.message}</p>}
    {notes.aseprite && <p id={notes.aseprite.id} className="caption">{notes.aseprite.text}</p>}
    {stage.state === 'failed' && <p role="alert" className="mk-message">실패: {userMessage(stage.reason ?? '이유가 기록되지 않았습니다.', job.steps, job.kind)}</p>}
    {stage.state === 'failed' && stage.step && <FailureNote step={stage.step} diagnosis={view.diagnoses[stage.step.id] ?? null}
      onReveal={(file) => void window.wb.revealInFinder(gameId, `${view.dir}/${file}`)} />}
    {partsShown ? <details className="mk-work-notes">
      <summary>작업 메모와 자동 검사</summary>
      {checks}
    </details> : checks}
    {notes.touch && <TouchNotes key={`${view.char}-${step.attempt}`} review={notes.touch} image={image} {...touchControls} />}
    {humanCheck}

    {step.waiting && (
      <p role="status" className="secondary mk-saved-decision">
        {!saved.finishing && saved.running && <Spinner />}저장한 결정: {DECISION_NAMES[step.waiting.kind]}
        {step.waiting.reason && ` (${userMessage(step.waiting.reason, job.steps, job.kind)})`}. {saved.finishing ? '게임에 넣기를 다시 누르세요.' : saved.running ? '에이전트가 이어서 하고 있습니다.' : saved.queued ? '차례가 되면 에이전트가 이어서 합니다.' : saved.startFailed ? '설정을 확인한 뒤 실행을 누르세요.' : '실행을 눌러 다음 단계를 시작하세요.'}
      </p>
    )}
    </div>
  )
}
