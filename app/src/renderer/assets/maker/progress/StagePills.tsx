// The make stages as pills (a pill opens that stage's result), and the result's view toggles.
import { STAGE_STATES, stageNote, type MakerStage, type StageId } from '../../../../shared/maker/stages'
import { Button, Spinner } from '../../../ui'
import { TOUCH_VIEWS, type TouchView } from '../TouchReview'
import type { Backdrop } from './MakerImage'

interface PillsProps {
  /** 에셋 한 장 (page): numbered with each stage's state and 게임에 들어감; `tabs`: the review screen's 보기 줄 (할 일:
   *  numbered labels, 완성 first once the asset is made). */
  layout: 'page' | 'tabs'
  stages: MakerStage[]
  active: MakerStage
  shown: MakerStage
  registered: boolean
  /** The automatic run waits for a free agent. */
  waiting: boolean
  onSelect: (id: StageId) => void
}

export function StagePills({ layout, stages, active, shown, registered, waiting, onSelect }: PillsProps) {
  const state = (s: MakerStage): string => (s.state === 'done' ? 'done' : s.id === active.id ? 'current' : 'later')
  if (layout === 'tabs') {
    const made = stages.find((s) => s.id === 'complete' && s.id === active.id)
    return (
      <ol aria-label="제작 단계" className="view-tabs">
        {made && <li><button type="button" className="view-tab" aria-current={shown.id === made.id ? 'step' : undefined} onClick={() => onSelect(made.id)}>완성</button></li>}
        {stages.filter((s) => s.id !== 'complete').map((s, i) => <li key={s.id}>
          <button type="button" className="view-tab" aria-current={s.id === shown.id ? 'step' : undefined} onClick={() => onSelect(s.id)}>
            {s.id === active.id && s.state === 'running' && <Spinner />}{i + 1} {s.label}
          </button>
        </li>)}
      </ol>
    )
  }
  return (
    <ol aria-label="제작 단계" className="ap-stages">
      {stages.filter((s) => s.id !== 'complete').map((s, i) => <li key={s.id} data-state={state(s)} data-shown={s.id === shown.id}>
        <button type="button" aria-current={s.id === shown.id ? 'step' : undefined} onClick={() => onSelect(s.id)}>
          {s.id === active.id && s.state === 'running' && <Spinner />}{i + 1} {s.label}{s.state === 'done' ? ' · 확정함' : s.id === active.id ? ` · ${s.state === 'running' ? '에이전트 작업 중' : waiting && ['before_run', 'agent_turn'].includes(s.state) ? STAGE_STATES.waiting : [STAGE_STATES[s.state], stageNote(s)].filter(Boolean).join(' · ')}` : ''}
        </button>
      </li>)}
      <li data-state={active.id === 'complete' && registered ? 'done' : active.id === 'complete' ? 'current' : 'later'} data-shown={shown.id === 'complete'}>
        <button type="button" aria-current={shown.id === 'complete' ? 'step' : undefined} onClick={() => onSelect('complete')}>게임에 들어감</button>
      </li>
    </ol>
  )
}

interface ViewsProps {
  /** 디자인 고르기: 실루엣 or 원래 그림 (null: not picking). */
  candidates: { view: 'silhouette' | 'original'; set: (view: 'silhouette' | 'original') => void } | null
  /** 픽셀 그림 확정's comparison views (null: not shown). */
  touch: { view: TouchView; set: (view: TouchView) => void } | null
  /** Kinds whose output reads on both backdrops (null: none offered). */
  backdrop: { value: Backdrop; set: (value: Backdrop) => void } | null
}

export function ResultViews({ candidates, touch, backdrop }: ViewsProps) {
  return (
    <>
      {candidates && <div role="group" aria-label="후보 보기" className="light-views">
        <Button variant="segment" pressed={candidates.view === 'silhouette'} onClick={() => candidates.set('silhouette')}>실루엣</Button>
        <Button variant="segment" pressed={candidates.view === 'original'} onClick={() => candidates.set('original')}>원래 그림</Button>
      </div>}
      {touch && <div role="group" aria-label="픽셀 그림 보기" className="light-views">
        {TOUCH_VIEWS.map((v) => <Button key={v.id} variant="segment" pressed={touch.view === v.id} onClick={() => touch.set(v.id)}>{v.label}</Button>)}
      </div>}
      {backdrop && <div role="group" aria-label="바탕" className="light-views">
        <Button variant="segment" pressed={backdrop.value === 'dark'} onClick={() => backdrop.set('dark')}>
          어두운 바탕
        </Button>
        <Button variant="segment" pressed={backdrop.value === 'light'} onClick={() => backdrop.set('light')}>
          밝은 바탕
        </Button>
      </div>}
    </>
  )
}
