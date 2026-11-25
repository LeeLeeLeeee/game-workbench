// 다시 요청: why the step should be done again (and, where the step takes fixes, the fix itself), from that step on.
import type { RefObject } from 'react'
import type { JobStep } from '../../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../../shared/maker/kinds'
import { requestStepLabel } from '../../../../shared/maker/stages'
import { stepById } from '../../../../shared/maker/steps'
import { Button } from '../../../ui'

interface RedoProps {
  id: string
  kind: ReadyAssetKind
  /** The step asked again, and the step on screen (its fix goes with 이대로 다시 요청). */
  steps: { redo: JobStep; shown: JobStep }
  /** The step takes a fix in the request (not 부위, whose cells move on its picture). */
  withFix: boolean
  hasFix: boolean
  /** 다시 drops 손질 (04-touch is at or after the step asked again). */
  dropsTouch: boolean
  reason: { value: string; set: (text: string) => void; input: RefObject<HTMLTextAreaElement | null>; panel: RefObject<HTMLElement | null> }
  frozen: boolean
  /** 닫기, 이대로 다시 요청 (with the fix), 다시 요청 (the reason only). */
  actions: { onClose: () => void; onFix: () => void; onRedo: () => void }
  /** The review screen's side-panel foot (Todo-Review.dc.html): always there, 고칠 점 and 다시 요청 R, no 닫기. */
  foot?: boolean
}

export function RedoRequest({ id, kind, steps, withFix, hasFix, dropsTouch, reason, frozen, actions, foot = false }: RedoProps) {
  const { onClose, onFix, onRedo } = actions
  const note = <>
    {stepById(steps.redo.id, kind).redoNote ?? `${requestStepLabel(steps.redo.id, kind).replace(' · ', ' 중 ')}부터 다시 합니다. 뒤 단계도 다시 합니다.`}
    {dropsTouch && ' 손질한 내용은 새 그림에 들어가지 않습니다. 이전 시도에 보관됩니다.'}
  </>
  if (foot) {
    return (
      <section ref={reason.panel} aria-label="다시 요청" className="review-redo">
        <label htmlFor={id} className="side-panel-title">{withFix ? '고칠 점 (선택)' : '고칠 점'}</label>
        <textarea id={id} ref={reason.input} className="input" rows={3} placeholder="예: 칼날을 조금 더 길게" value={reason.value} onChange={(e) => reason.set(e.target.value)} />
        <span className="caption">{note}</span>
        <div className="review-redo-actions">
          {withFix && <Button disabled={frozen || !hasFix} onClick={onFix}>{stepById(steps.shown.id, kind).fixLabel ?? '이대로 다시 요청'}</Button>}
          <Button keycapAfter="R" disabled={frozen || reason.value.trim() === ''} onClick={onRedo}>{withFix ? '이유만 적고 다시 요청' : '다시 요청'}</Button>
        </div>
      </section>
    )
  }
  return (
    <section ref={reason.panel} aria-label="다시 요청" className="panel mk-request">
      <div className="panel-head center"><h3 className="h-card">다시 요청</h3><Button onClick={onClose}>닫기</Button></div>
      <div className="mk-request-fields">
      <div className="mk-field">
        <label htmlFor={id}>{withFix ? '다시 할 이유 (선택)' : '다시 할 이유'}</label>
        <textarea
          id={id}
          ref={reason.input}
          className="input"
          rows={2}
          placeholder="예: 칼날을 조금 더 길게"
          value={reason.value}
          onChange={(e) => reason.set(e.target.value)}
        />
        <span className="caption">{note}</span>
      </div>
      </div>
      <div className="mk-request-actions">
        {withFix && <Button variant="primary" disabled={frozen || !hasFix} onClick={onFix}>
          {stepById(steps.shown.id, kind).fixLabel ?? '이대로 다시 요청'}
        </Button>}
        <Button
          disabled={frozen || reason.value.trim() === ''}
          disabledReason={reason.value.trim() === '' ? '이유를 적으면 켜집니다' : null}
          onClick={onRedo}
        >
          {withFix ? '이유만 적고 다시 요청' : '다시 요청'}
        </Button>
      </div>
    </section>
  )
}
