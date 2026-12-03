// 다시 요청: why the step should be done again (and, where the step takes fixes, the fix itself), from that step on.
import type { ReactNode, RefObject } from 'react'
import { canRetryTouch, TOUCH_RETRY_LABEL, type JobStep } from '../../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../../shared/maker/kinds'
import { requestStepLabel, type MakerStage } from '../../../../shared/maker/stages'
import { stepById } from '../../../../shared/maker/steps'
import { Button } from '../../../ui'

export const TOUCH_MARK_HELP = '표시를 붙여 요청하면 지금 손질한 그림에서 이어서 고칩니다. 아래에 글만 써서 다시 요청하면 04 손질을 처음부터 합니다.'

interface RedoProps {
  id: string
  kind: ReadyAssetKind
  /** The step asked again, and the step on screen (its fix goes with 이대로 다시 요청). */
  steps: { redo: JobStep; shown: JobStep }
  /** The step takes a fix in the request (not 부위, whose cells move on its picture). */
  withFix: boolean
  hasFix: boolean
  /** Replaces the step's fix button text, e.g. when a prop fix also moves its light. */
  fixLabel?: string
  /** 다시 drops 손질 (04-touch is at or after the step asked again). */
  dropsTouch: boolean
  onMarkTouch?: () => void
  reason: { value: string; set: (text: string) => void; input: RefObject<HTMLTextAreaElement | null>; panel: RefObject<HTMLElement | null> }
  frozen: boolean
  beforeReason?: ReactNode
  afterReason?: ReactNode
  hasReason?: boolean
  requestBlocked?: boolean
  from?: { stages: MakerStage[]; select: (stage: MakerStage) => void; registered: boolean }
  /** 이대로 다시 요청 (with the fix), 다시 요청 (the reason only). */
  actions: { onFix: () => void; onRedo: () => void }
}

/** The review screen's side-panel foot (Todo-Review.dc.html): always there, 고칠 점 and 다시 요청 R. */
export function RedoRequest({ id, kind, steps, withFix, hasFix, fixLabel, dropsTouch, onMarkTouch, reason, frozen, beforeReason, afterReason, hasReason, requestBlocked, from, actions }: RedoProps) {
  const { onFix, onRedo } = actions
  const index = from?.stages.findIndex((stage) => stage.steps.includes(steps.redo.id)) ?? -1
  const chosen = from?.stages[index]
  const later = from?.stages.slice(index + 1).map((stage) => stage.label).join(', ')
  const changesBase = kind === 'character' && (chosen?.id === 'design' || chosen?.id === 'pixel')
  const retryTouch = canRetryTouch(steps.redo)
  const note = retryTouch ? 'Aseprite에서 손질한 내용과 패치를 그대로 사용합니다.' : from && chosen ? <>
    {chosen.label}부터 다시 합니다. {later && `뒤 단계인 ${later}도 다시 확인합니다. `}
    {from.registered && (changesBase ? '기준 그림이 바뀌면 등록한 동작과 맞지 않아 게임에 다시 넣을 수 없습니다. 게임에는 지난 그림과 동작이 남습니다.' : '다시 확정해 넣을 때까지 게임에는 지난 에셋이 남습니다.')}
  </> : <>
    {stepById(steps.redo.id, kind).redoNote ?? `${requestStepLabel(steps.redo.id, kind).replace(' · ', ' 중 ')}부터 다시 합니다. 뒤 단계도 다시 합니다.`}
  </>
  return (
    <section ref={reason.panel} aria-label="다시 요청" className="review-redo">
      {from && <>
        <span id={`${id}-from`} className="side-panel-title">어디부터 다시</span>
        <div role="group" aria-labelledby={`${id}-from`} className="mk-redo-from">
          {from.stages.map((stage, i) => <Button key={stage.id} variant="segment" pressed={i === index} disabled={frozen}
            onClick={() => from.select(stage)}>{i + 1} {stage.label}</Button>)}
        </div>
      </>}
      {onMarkTouch && <>
        <Button disabled={frozen} onClick={onMarkTouch}>고칠 곳 표시</Button>
        {steps.shown.id !== '04-touch' && <p className="caption">{TOUCH_MARK_HELP}</p>}
      </>}
      {beforeReason}
      <label htmlFor={id} className="side-panel-title">{(withFix || retryTouch) ? '고칠 점 (선택)' : '고칠 점'}</label>
      <textarea id={id} ref={reason.input} className="input" rows={3} placeholder={kind === 'wall' ? '예. 뒤 모서리 윗면을 옆 조각과 같은 밝기로' : '예. 칼날을 조금 더 길게'} value={reason.value} onChange={(e) => reason.set(e.target.value)} />
      {afterReason}
      <span id={`${id}-note`} className="caption">{note}{dropsTouch && ' 손질한 내용은 새 그림에 들어가지 않습니다. 이전 시도에 보관됩니다.'}
        {steps.redo.id === '06-parts' && ' 다른 부위도 다시 자르므로 지난 손질이 새 결과에서 빠질 수 있습니다. 지난 손질은 이전 시도에 보관됩니다.'}</span>
      <div className="review-redo-actions">
        {withFix && <Button disabled={frozen || !hasFix} onClick={onFix}>{fixLabel ?? stepById(steps.shown.id, kind).fixLabel ?? '이대로 다시 요청'}</Button>}
        <Button keycapAfter="R" aria-describedby={`${id}-note`} disabled={frozen || requestBlocked || (!retryTouch && !hasReason && reason.value.trim() === '')} onClick={onRedo}>{retryTouch ? TOUCH_RETRY_LABEL : withFix ? '이유만 적고 다시 요청' : '다시 요청'}</Button>
      </div>
    </section>
  )
}
