// 다시 요청: why the step should be done again (and, where the step takes fixes, the fix itself), from that step on.
import type { ReactNode, RefObject } from 'react'
import { canRetryTouch, TOUCH_RETRY_LABEL, type JobStep } from '../../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../../shared/maker/kinds'
import { requestStepLabel, type MakerStage } from '../../../../shared/maker/stages'
import { stepById, stepName, type StepId } from '../../../../shared/maker/steps'
import { Button } from '../../../ui'

const KIND_EXAMPLES: Record<ReadyAssetKind, string> = {
  character: '예. 모자 테두리를 조금 더 밝게',
  item: '예. 병마개와 병 몸통의 색을 다르게',
  prop: '예. 상자 뚜껑을 조금 더 밝게',
  material: '예. 돌바닥의 점을 줄여 주세요',
  tileset: '예. 흙과 풀이 만나는 경계를 더 완만하게',
  wall: '예. 뒤 모서리 윗면을 옆 조각과 같은 밝기로',
  map: '예. 출입구로 이어지는 길을 한 칸 넓게'
}

const STEP_EXAMPLES: Partial<Record<StepId, string>> = {
  '04-touch': '예. 오른쪽 가장자리의 밝은 점을 지워 주세요',
  '05-joints': '예. 손목 관절을 한 픽셀 아래로',
  '06-parts': '예. 소매 끝까지 팔 부위에 넣어 주세요',
  '06-poses': '예. 휘두르는 자세에서 손잡이를 더 또렷하게',
  '07-directions': '예. 뒷모습에서 모자 끝이 보이게'
}

interface RedoProps {
  id: string
  kind: ReadyAssetKind
  weapon: boolean
  /** The step asked again, and the step on screen (its fix goes with 이대로 다시 요청). */
  steps: { redo: JobStep; shown: JobStep }
  /** The step takes a fix in the request (not 부위, whose cells move on its picture). */
  withFix: boolean
  hasFix: boolean
  /** Replaces the step's fix button text, e.g. when a prop fix also moves its light. */
  fixLabel?: string
  label?: string
  /** 다시 drops 손질 (04-touch is at or after the step asked again). */
  dropsTouch: boolean
  onMarkTouch?: () => void
  reason: { value: string; set: (text: string) => void; input: RefObject<HTMLTextAreaElement | null>; panel: RefObject<HTMLElement | null> }
  frozen: boolean
  beforeReason?: ReactNode
  afterReason?: ReactNode
  hasReason?: boolean
  requestBlocked?: boolean
  stronger?: { label: string; step: JobStep; onRetry: () => void }
  from?: { stages: MakerStage[]; select: (stage: MakerStage) => void; registered: boolean }
  /** 이대로 다시 요청 (with the fix), 다시 요청 (the reason only). */
  actions: { onFix: () => void; onRedo: () => void }
  /** A room's placement draft: what the fix holds, for its one 다시 요청 and the 함께 보내기 box. */
  roomEdits?: { cells: number; props: number; send: boolean; setSend: (on: boolean) => void }
}

/** What a room's edits are called in 「… 함께 보내기」: 「고친 칸 3개 · 소품 1개」. */
export function roomEditsText({ cells, props }: { cells: number; props: number }): string {
  return [cells > 0 && `고친 칸 ${cells}개`, props > 0 && `소품 ${props}개`].filter(Boolean).join(' · ') || '고친 것'
}

/** The review screen's side-panel foot (Todo-Review.dc.html): always there, 고칠 점 and 다시 요청 R. */
export function RedoRequest({ id, kind, weapon, steps, withFix, hasFix, fixLabel, label, dropsTouch, onMarkTouch, reason, frozen, beforeReason, afterReason, hasReason, requestBlocked, stronger, from, actions, roomEdits }: RedoProps) {
  const { onFix, onRedo } = actions
  // Decision 4 (W65): a room's placement draft has one 다시 요청; its edits go along while 함께 보내기 is on (the default).
  // The choice lives in Progress, so R sends what the button would.
  const sendEdits = roomEdits?.send ?? true
  const oneRedo = kind === 'map' && withFix && roomEdits !== undefined
  const index = from?.stages.findIndex((stage) => stage.steps.includes(steps.redo.id)) ?? -1
  const chosen = from?.stages[index]
  const changesBase = kind === 'character' && (chosen?.id === 'design' || chosen?.id === 'pixel')
  const retryTouch = canRetryTouch(steps.redo)
  const redoDisabled = frozen || requestBlocked || (!retryTouch && !hasReason && reason.value.trim() === '')
  const strongerFromSameStep = stronger?.step.id === steps.redo.id
  const jointFix = withFix && steps.shown.id === '05-joints'
  const maskFailure = withFix && steps.redo.id === '05-tileset'
    && steps.shown.checks.some(({ id, ok }) => id === 'masks' && !ok)
  const withEdits = oneRedo && hasFix && sendEdits
  const redoLabel = label ?? (oneRedo ? '다시 요청' : retryTouch ? TOUCH_RETRY_LABEL
    : steps.redo.id === '04-touch' ? '글로 다시 요청 · 손질 처음부터'
    : steps.redo.id === '05-joints' ? '글로만 다시 요청'
    : withFix ? '이유만 적고 다시 요청' : '다시 요청')
  // Why a request button is off, beside it (M6a flaw 18); the joint hint and a frozen screen say so themselves.
  const fixOffWhy = withFix && !oneRedo && !hasFix && !frozen && !jointFix
  const oneRedoDisabled = withEdits ? frozen || !!requestBlocked : redoDisabled
  const redoOffWhy = (oneRedo ? oneRedoDisabled : redoDisabled) && !frozen && !requestBlocked
  const placeholder = STEP_EXAMPLES[steps.redo.id] ?? (weapon ? '예. 칼날을 조금 더 길게' : KIND_EXAMPLES[kind])
  const hasLaterStages = from !== undefined && from.stages.length > 1
  const releasesLater = !retryTouch && chosen !== undefined && from !== undefined && index < from.stages.length - 1
  const note = [
    !retryTouch && !from && `시작 단계 · ${requestStepLabel(steps.redo.id, kind)}`,
    from?.registered && changesBase && '기준 그림이 바뀌면 등록한 동작이 맞지 않아 게임에 다시 넣을 수 없습니다.',
    dropsTouch && '새 그림에서 지난 손질이 빠집니다.',
    steps.redo.id === '06-parts' && '지난 손질이 새 부위에서 빠질 수 있습니다.',
  ].filter(Boolean).join(' ')
  return (
    <section ref={reason.panel} aria-label="다시 요청" className="review-redo">
      {from && <>
        <span id={`${id}-from`} className="side-panel-title">어디부터 다시</span>
        <div role="group" aria-labelledby={`${id}-from`} className="mk-redo-from">
          {from.stages.map((stage, i) => <Button style={{ minHeight: 36 }} key={stage.id} variant="segment" pressed={i === index} disabled={frozen}
            onClick={() => from.select(stage)}>{stage.label}<span aria-hidden="true" style={{ visibility: i === index ? 'visible' : 'hidden', whiteSpace: 'nowrap' }}> · 고름</span></Button>)}
        </div>
      </>}
      {onMarkTouch && <Button style={{ minHeight: 36 }} disabled={frozen} onClick={onMarkTouch}>고칠 곳 표시 · 손질 유지</Button>}
      {beforeReason}
      <label htmlFor={id} className="side-panel-title">{withFix || (kind === 'map' && hasReason) ? '고칠 점 (선택)' : '고칠 점'}</label>
      <textarea id={id} ref={reason.input} className="input" rows={3} placeholder={placeholder} value={reason.value} onChange={(e) => reason.set(e.target.value)} />
      {afterReason}
      {hasLaterStages && <span id={`${id}-later`} className="caption" style={{ visibility: releasesLater ? 'visible' : 'hidden' }}>뒤 단계 확정이 풀립니다.</span>}
      {note && <span id={`${id}-note`} className="caption">{note}</span>}
      {jointFix && !hasFix && <span id={`${id}-joint`} className="caption review-redo-joint-hint">관절을 끌어 옮기면 단추 켜짐</span>}
      {stronger && !strongerFromSameStep && <span id={`${id}-stronger`} className="caption">{stepName(stronger.step.label)}부터 재요청</span>}
      {maskFailure && <span id={`${id}-masks`} className="caption">타일만 다시 만들면 재질 검사 실패가 남습니다.</span>}
      {fixOffWhy && <span id={`${id}-fix-off`} className="caption">수정 없음</span>}
      {redoOffWhy && <span id={`${id}-redo-off`} className="caption">{oneRedo ? '보낼 고칠 점이나 수정 없음' : '고칠 점 없음'}</span>}
      {oneRedo && hasFix && <label className="caption"><input type="checkbox" checked={sendEdits} disabled={frozen} onChange={(e) => roomEdits.setSend(e.target.checked)} /> {roomEditsText(roomEdits)} 함께 보내기</label>}
      <div className="review-redo-actions">
        {oneRedo && <Button style={{ minHeight: 36 }} keycapAfter="R" aria-describedby={[releasesLater && `${id}-later`, note && `${id}-note`, redoOffWhy && `${id}-redo-off`].filter(Boolean).join(' ')}
          disabled={oneRedoDisabled} onClick={withEdits ? onFix : onRedo}>{redoLabel}</Button>}
        {!oneRedo && withFix && <Button style={{ minHeight: 36 }} aria-describedby={jointFix && !hasFix ? `${id}-joint` : fixOffWhy ? `${id}-fix-off` : undefined} disabled={frozen || !hasFix} onClick={onFix}>{fixLabel ?? stepById(steps.shown.id, kind).fixLabel ?? '이대로 다시 요청'}</Button>}
        {!oneRedo && <Button style={{ minHeight: 36 }} keycapAfter={retryTouch ? undefined : "R"} aria-describedby={[releasesLater && `${id}-later`, note && `${id}-note`, maskFailure && `${id}-masks`, redoOffWhy && `${id}-redo-off`].filter(Boolean).join(' ')} disabled={redoDisabled} onClick={onRedo}>{redoLabel}</Button>}
        {stronger && <Button style={{ minHeight: 36 }} aria-describedby={!strongerFromSameStep ? `${id}-stronger` : note ? `${id}-note` : undefined}
          disabled={frozen || requestBlocked || (!canRetryTouch(stronger.step) && !hasReason && reason.value.trim() === '')}
          onClick={stronger.onRetry}>센 모델로 한 번 더 ({stronger.label})</Button>}
      </div>
    </section>
  )
}
