import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AnimationMarkupRef } from '../../shared/animation'
import type { DesignMarkupComparison, DesignMarkupView, MarkupMark } from '../../shared/markup'
import { errorText } from '../input'
import { StageToolbar, type StageBounds, type StageBox } from '../ui/StageOverlay'
import { Button } from '../ui'
import { MarkupComparisonPictures, MarkupEditor, canSaveMarkup } from './markup/MarkupEditor'

interface FrameMarkup {
  gameId: string; asset: string; id: string; frame: number; sheet: string
}

export interface AnimationMarkupPlacement {
  stage: HTMLDivElement
  bounds: StageBounds
  box: StageBox
  toolbarOffset: number
}

export function AnimationStageMarkup({ gameId, asset, id, frame, sheet, placement, side, draft, disabled, onDraft, onSaving, onSaved }: FrameMarkup & {
  placement: AnimationMarkupPlacement
  side: HTMLDivElement
  draft?: MarkupMark[]
  disabled: boolean
  onDraft: (marks: MarkupMark[] | undefined) => void
  onSaving: (saving: boolean) => void
  onSaved: (ref: AnimationMarkupRef, hasMarks: boolean) => void
}) {
  const [view, setView] = useState<DesignMarkupView | null>(null)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const [editorVersion, setEditorVersion] = useState(0)

  useEffect(() => {
    let current = true
    void window.wb.animationMarkupOpen(gameId, asset, id, frame, sheet).then(
      result => { if (current) setView(result) },
      error => { if (current) setProblem(errorText(error)) },
    )
    return () => { current = false }
  }, [gameId, asset, id, frame, sheet, reload])

  const marks = draft ?? view?.marks ?? []
  const saveEnabled = view && draft && (canSaveMarkup(marks, view.picture) || (!marks.length && view.marks.length > 0))
  async function save() {
    if (!view || !saveEnabled || disabled) return
    onSaving(true)
    setProblem('')
    setNotice('')
    try {
      const { attempt, sourceSha256, basisSha256 } = view
      const ref = await window.wb.animationMarkupSave(gameId, asset, id, frame, { attempt, sourceSha256, basisSha256 }, marks)
      setView({ ...view, marks, staleTexts: [] })
      onDraft(undefined)
      setNotice(marks.length ? '표시를 저장했습니다.' : '표시를 지웠습니다.')
      onSaved(ref, marks.length > 0)
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      onSaving(false)
    }
  }

  const status = <>
    <span role="status" className="caption">{view ? draft ? '저장하지 않은 표시' : notice : problem ? '' : '그림을 여는 중입니다.'}</span>
    {problem && <p role="alert">{problem}</p>}
  </>
  const reopen = <Button disabled={disabled} onClick={() => {
    setProblem('')
    setView(null)
    setReload(n => n + 1)
  }}>검토한 그림 다시 열기</Button>
  const actions = <div className="animation-mark-actions">
    <b>{frame}번 프레임 표시</b>
    <Button variant="text" disabled={disabled || draft === undefined} onClick={() => {
      onDraft(undefined)
      setNotice('')
      setEditorVersion(n => n + 1)
    }}>변경 버리기</Button>
    <Button disabled={disabled || !saveEnabled} onClick={() => void save()}>표시 저장</Button>
  </div>
  if (!view) return createPortal(<>{actions}{status}{problem && reopen}</>, side)

  return <MarkupEditor key={editorVersion} picture={view.picture} marks={marks} disabled={disabled} sendFromReview
    onChange={next => onDraft(JSON.stringify(next) === JSON.stringify(view.marks) ? undefined : next)}
    stage={{ box: placement.box, render: ({ drawing, tools, notes }) => <>
      {drawing}
      {createPortal(<StageToolbar box={{ x: 12, y: 0, width: 0, height: placement.toolbarOffset }} bounds={placement.bounds}
        label="프레임 표시 도구" actions={tools} />, placement.stage)}
      {createPortal(<>
        {actions}
        {status}
        {problem && reopen}
        {view.staleTexts.length > 0 && <>
          <p className="caption">이전 글을 가져온 뒤 현재 프레임에 영역을 다시 그릴 수 있습니다.</p>
          <Button disabled={disabled || marks.length > 0} onClick={() =>
            onDraft(view.staleTexts.map(text => ({ tool: 'lasso', points: [], text })))}>이전 글 모두 가져오기</Button>
        </>}
        {notes}
      </>, side)}
    </> }} />
}

export function AnimationMarkupDialog({ gameId, asset, id, frame, sheet, onClose }: FrameMarkup & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [comparison, setComparison] = useState<DesignMarkupComparison | null>(null)
  const [problem, setProblem] = useState('')
  const [overlay, setOverlay] = useState(false)

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let current = true
    void window.wb.animationMarkupCompare(gameId, asset, id, frame, sheet).then(
      result => { if (current) setComparison(result) },
      error => { if (current) setProblem(errorText(error)) },
    )
    return () => { current = false }
  }, [gameId, asset, id, frame, sheet])

  return <dialog ref={dialog} className="markup-dialog" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose() }}
    onKeyDown={event => event.stopPropagation()}>
    <h2 id={title}>{frame}번 프레임 보낸 표시와 결과</h2>
    {!comparison && !problem && <p role="status">그림을 여는 중입니다.</p>}
    {comparison && <>
      {comparison.outside
        ? <p>표시 밖에서 바뀐 칸 {comparison.outside.count}개. 분홍색으로 표시합니다.</p>
        : <p>원본과 결과 크기가 달라 바뀐 칸을 비교할 수 없습니다.</p>}
      {comparison.outside && <label><input type="checkbox" checked={overlay} onChange={event => setOverlay(event.target.checked)} /> 결과에 표시 겹쳐 보기</label>}
      <MarkupComparisonPictures original={comparison.original} result={comparison.result} marks={comparison.marks}
        overlay={overlay} highlight={comparison.outside?.highlight} resultLabel="새 프레임 결과" />
      <ol>{comparison.marks.map((mark, i) => <li key={i}>{mark.text}</li>)}</ol>
    </>}
    {problem && <p role="alert">{problem}</p>}
    <div className="markup-actions">
      <button type="button" onClick={onClose}>닫기</button>
    </div>
  </dialog>
}
