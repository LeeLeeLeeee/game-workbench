// The make stages as the 보기 줄's tabs, and the result's view toggles.
import type { ReactNode } from 'react'
import { finishing, STAGE_STATES, type MakerStage, type StageId } from '../../../../shared/maker/stages'
import { Button, Spinner } from '../../../ui'
import type { Backdrop } from './MakerImage'

interface PillsProps {
  /** 에셋 한 장 (Make-*.dc.html): each stage's state after its name and 완성 last; 할 일: the names, 완성 first once made. */
  page: boolean
  /** A narrow window: the names only, so the 보기 줄 stays one line (U2 review). */
  narrow?: boolean
  stages: MakerStage[]
  active: MakerStage
  shown: MakerStage
  /** The automatic run waits for a free agent. */
  waiting: boolean
  onSelect: (id: StageId) => void
}

/** The make stages as the review screen's 보기 줄 tabs (white underline on the one shown); a tab opens that stage's result. */
export function StagePills({ page, narrow = false, stages, active, shown, waiting, onSelect }: PillsProps) {
  const complete = stages.find((s) => s.id === 'complete')
  const done = complete !== undefined && (page || complete.id === active.id)
  // Where a stage is (done, current, later), for its tab's place in the work.
  const place = (s: MakerStage): string => s.id === 'complete' ? (s.id === active.id ? 'current' : 'later') : s.state === 'done' ? 'done' : s.id === active.id ? 'current' : 'later'
  const tab = (s: MakerStage, label: ReactNode) => <li key={s.id} data-state={place(s)}>
    <button type="button" className="view-tab" aria-current={s.id === shown.id ? 'step' : undefined} onClick={() => onSelect(s.id)}>{label}</button>
  </li>
  const note = (s: MakerStage): string | null => {
    if (s.id === 'design' && s.state === 'review' && s.id !== shown.id) return '후보 보기'
    if (!page || narrow) return null
    if (s.state === 'done') return '확정됨'
    if (s.id !== active.id) return null
    if (waiting) return '대기 중'
    if (finishing(s)) return '게임에 넣기 전'
    if (s.state === 'running') return '실행 중'
    if (s.state === 'before_run' || s.state === 'agent_turn') return '실행 전'
    return STAGE_STATES[s.state]
  }
  return (
    <ol aria-label="제작 단계" className="view-tabs">
      {!page && done && tab(complete, '완성')}
      {stages.filter((s) => s.id !== 'complete').map((s) => {
        const status = note(s)
        return tab(s, <>{s.id === active.id && s.state === 'running' && <Spinner />}{s.label}{status && ` · ${status}`}</>)
      })}
      {page && complete && tab(complete, '완성')}
    </ol>
  )
}

interface ViewsProps {
  /** 디자인 고르기: 실루엣 or 원래 그림 (null: not picking). */
  candidates: { view: 'silhouette' | 'original'; set: (view: 'silhouette' | 'original') => void } | null
  /** Kinds whose output reads on both backdrops (null: none offered). */
  backdrop: { value: Backdrop; set: (value: Backdrop) => void } | null
}

export function ResultViews({ candidates, backdrop }: ViewsProps) {
  return (
    <>
      {candidates && <div role="group" aria-label="후보 보기" className="light-views">
        <Button style={{ minHeight: 36 }} variant="segment" pressed={candidates.view === 'silhouette'} onClick={() => candidates.set('silhouette')}>실루엣</Button>
        <Button style={{ minHeight: 36 }} variant="segment" pressed={candidates.view === 'original'} onClick={() => candidates.set('original')}>원래 그림</Button>
      </div>}
      {backdrop && <div role="group" aria-label="바탕" className="light-views">
        <Button style={{ minHeight: 36 }} variant="segment" pressed={backdrop.value === 'dark'} onClick={() => backdrop.set('dark')}>
          어두운 바탕
        </Button>
        <Button style={{ minHeight: 36 }} variant="segment" pressed={backdrop.value === 'light'} onClick={() => backdrop.set('light')}>
          밝은 바탕
        </Button>
      </div>}
    </>
  )
}
