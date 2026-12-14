import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { type DesignMarkupComparison, type DesignMarkupView, type MarkupMark, type MarkupPicture } from '../../../../shared/markup'
import type { MakerActionResult } from '../../../../shared/types'
import { MarkupComparisonPictures, MarkupEditor, canSaveMarkup, type MarkupStageParts } from '../../markup/MarkupEditor'
import { Button } from '../../../ui'
import { useSideSlot } from '../../../ui/SidePanel'
import type { StageAction, StageBox } from '../../../ui/StageOverlay'

interface DesignMarkupProps {
  gameId: string
  char: string
  file: string
  comparing: boolean
  confirmsLaterSteps?: boolean
  onClose: () => void
  onSent: (result: MakerActionResult) => void
  stage?: {
    box: StageBox
    picture: MarkupPicture
    refreshPicture: (picture: MarkupPicture) => void
    attempt: number
    open: boolean
    disabled: boolean
    name: string
    render: (parts: MarkupStageParts | null, request: StageAction, busy: boolean) => ReactNode
  }
}

export function DesignMarkup({ gameId, char, file, comparing, confirmsLaterSteps = false, onClose, onSent, stage }: DesignMarkupProps) {
  const unsavedTexts = useRef<string[]>([])
  const dialog = useRef<HTMLDialogElement>(null)
  const leaveDialog = useRef<HTMLDialogElement>(null)
  const [loaded, setLoaded] = useState<DesignMarkupView | null>(null)
  const [comparison, setComparison] = useState<DesignMarkupComparison | null>(null)
  const [marks, setMarks] = useState<MarkupMark[]>([])
  const [dirty, setDirty] = useState(false)
  const [revision, setRevision] = useState(0)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmingRedo, setConfirmingRedo] = useState(false)
  const [showOverlay, setShowOverlay] = useState(false)
  const overlayNote = useId()
  const refreshPicture = stage?.refreshPicture

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let current = true
    if (comparing) {
      const result = window.wb.makerCompareDesignMarkup(gameId, char, file)
      void result.then(result => {
        if (!current) return
        if (result.ok) setComparison(result.value)
        else setProblem(result.problems[0].message)
      }).catch(error => { if (current) setProblem(String(error)) })
    } else {
      const result = window.wb.makerOpenDesignMarkup(gameId, char, file)
      void result.then(result => {
        if (!current) return
        if (result.ok) {
          const { value } = result
          if (revision > 0) refreshPicture?.(value.picture)
          const recovered = !value.reflectAttempt && unsavedTexts.current.length > 0
          setLoaded(recovered ? { ...value, staleTexts: unsavedTexts.current } : value)
          setMarks(recovered ? [] : value.marks)
          if (!value.reflectAttempt) unsavedTexts.current = []
          setDirty(false)
        } else setProblem(result.problems[0].message)
      }).catch(error => { if (current) setProblem(String(error)) })
    }
    return () => { current = false }
  }, [gameId, char, file, comparing, revision, refreshPicture])

  async function saveOrSend(send: boolean) {
    if (!loaded || busy || (stage && (!stage.open || stage.disabled || !onCurrentPicture)) || !(send ? sendEnabled : saveEnabled)) return
    setBusy(true)
    setProblem('')
    try {
      let ref = loaded.ref
      if (dirty || ref === null) {
        const base = { attempt: loaded.attempt, sourceSha256: loaded.sourceSha256, basisSha256: loaded.basisSha256 }
        const saved = await window.wb.makerSaveDesignMarkup(gameId, char, file, base, marks)
        if (!saved.ok) { setProblem(saved.problems[0].message); return }
        ref = saved.value
        setLoaded({ ...loaded, ref, marks, staleTexts: [] })
        setDirty(false)
      }
      if (send && ref !== null) {
        const result = await window.wb.makerRedoDesignMarkup(gameId, char, file, ref)
        if (result.ok) onSent(result)
        else setProblem(result.problems[0].message)
      }
    } catch (error) {
      setProblem(String(error))
    } finally {
      setBusy(false)
    }
  }

  function edit(next: MarkupMark[]) {
    setMarks(next)
    setDirty(true)
  }

  /** Esc and 닫기: unsaved marks ask first, like the doodle board's 「편집 계속 / 버리고 진행」. */
  function close() {
    if (busy) return
    if (!dirty) { onClose(); return }
    leaveDialog.current?.showModal()
  }

  function reopen() {
    if (dirty) unsavedTexts.current = marks.map(mark => mark.text).filter(text => text.trim() !== '')
    setProblem('')
    setLoaded(null)
    setRevision(n => n + 1)
  }

  const reflectAttempt = loaded?.reflectAttempt
  const sendEnabled = loaded !== null && canSaveMarkup(marks, loaded.picture)
  const saveEnabled = dirty && (sendEnabled || (marks.length === 0 && loaded?.ref != null))
  const onCurrentPicture = !stage || (loaded?.attempt === stage.attempt && loaded.picture.src === stage.picture.src)
  const restoreText = loaded && loaded.staleTexts.length > 0 && <div>
    <Button style={{ minHeight: 36 }} disabled={busy || stage?.disabled || marks.length > 0} onClick={() =>
      edit(loaded.staleTexts.map(text => ({ tool: 'lasso', points: [], text })))}>이전 글 모두 가져오기</Button>
  </div>
  const savedNote = loaded && loaded.ref !== null && !dirty && <p role="status">{marks.length ? '표시 저장됨' : '표시 삭제됨'}</p>

  const leaveConfirmation = <dialog ref={leaveDialog} className="mk-manage-dialog" aria-labelledby="design-markup-leave-title"
    aria-describedby="design-markup-leave-note" onKeyDown={event => {
      event.stopPropagation()
      // Opened from Esc (no user activation), Chromium groups it with the markup dialog, so its own Esc never closes it.
      if (event.key === 'Escape') { event.preventDefault(); leaveDialog.current?.close() }
    }}>
    <h2 id="design-markup-leave-title">저장하지 않은 표시</h2>
    <p id="design-markup-leave-note">닫으면 저장하지 않은 표시가 사라집니다.</p>
    <div className="mk-basis-actions">
      <Button style={{ minHeight: 36 }} autoFocus onClick={() => leaveDialog.current?.close()}>편집 계속</Button>
      <Button style={{ minHeight: 36 }} onClick={() => { leaveDialog.current?.close(); onClose() }}>버리기</Button>
    </div>
  </dialog>

  if (stage) {
    const disabled = stage.disabled || busy || !stage.open
    const request = {
      label: '표시하고 다시 요청',
      disabled: disabled || !sendEnabled || !onCurrentPicture || confirmingRedo,
      onClick: () => confirmsLaterSteps ? setConfirmingRedo(true) : void saveOrSend(true),
    }
    const render = (parts: MarkupStageParts | null) => <>
      {stage.open && <DesignMarkupSide>
        <section className="review-section mk-design-markup-side" aria-label="디자인 고칠 점"
          onKeyDown={event => {
            if (event.key !== 'Tab') event.stopPropagation()
            if (event.key === 'Escape') { event.preventDefault(); close() }
          }}>
          <h3>{stage.name} 고칠 점</h3>
          {parts ? <>{parts.notes}{restoreText}{savedNote}</> : !problem && <p role="status">{loaded
            ? '후보 그림 변경됨' : '그림 여는 중'}</p>}
          {problem && <p role="alert">{problem}</p>}
          {confirmingRedo && <p role="status">뒤 단계 확정이 풀립니다.</p>}
          <div className="markup-actions">
            <Button style={{ minHeight: 36 }} disabled={busy} onClick={close}>표시 닫기</Button>
            {(problem || (loaded && !onCurrentPicture)) && <Button style={{ minHeight: 36 }} disabled={disabled} onClick={reopen}>원본 다시 열기</Button>}
            {parts && <Button style={{ minHeight: 36 }} disabled={disabled || !saveEnabled} onClick={() => void saveOrSend(false)}>표시 저장</Button>}
            {parts && confirmingRedo && <>
              <Button style={{ minHeight: 36 }} disabled={busy} onClick={() => setConfirmingRedo(false)}>취소</Button>
              <Button style={{ minHeight: 36 }} disabled={disabled || !sendEnabled} onClick={() => void saveOrSend(true)}>뒤 단계도 다시 하기</Button>
            </>}
          </div>
          {leaveConfirmation}
        </section>
      </DesignMarkupSide>}
      {stage.render(parts, request, busy)}
    </>
    return loaded && onCurrentPicture
      ? <MarkupEditor key={revision} picture={loaded.picture} marks={marks} onChange={edit} disabled={disabled} screenBrush
        stage={{ box: stage.box, render }} />
      : render(null)
  }

  const sameSize = comparison !== null && comparison.original.width === comparison.result.width && comparison.original.height === comparison.result.height
  return <dialog ref={dialog} className="markup-dialog" aria-labelledby="design-markup-title"
    onCancel={event => { event.preventDefault(); close() }}
    onKeyDown={event => event.stopPropagation()}>
    <h2 id="design-markup-title">{comparing ? '보낸 표시와 결과' : '디자인 고칠 곳 표시'}</h2>
    {!comparing && <>
      {reflectAttempt ? <p role="status">픽셀 그림에서 Aseprite 수정 반영 필요</p> : loaded ? <>
        <MarkupEditor key={revision} picture={loaded.picture} marks={marks} onChange={edit} disabled={busy} screenBrush />
        {restoreText}{savedNote}
      </> : !problem && <p role="status">그림 여는 중</p>}
    </>}
    {comparison && <>
      {comparison.outside && <p>표시 밖에서 바뀐 픽셀 {comparison.outside.count}개</p>}
      {sameSize ? <>
        <label><input type="checkbox" checked={showOverlay} aria-describedby={overlayNote} onChange={event => setShowOverlay(event.target.checked)} /> 결과에 겹쳐 보기</label>
        <p id={overlayNote} className="caption">구도와 자른 위치가 같아야 정확히 겹칩니다.</p>
      </>
        : <p className="caption">그림 크기가 달라 겹쳐 볼 수 없음</p>}
      <MarkupComparisonPictures original={comparison.original} result={comparison.result} marks={comparison.marks}
        overlay={showOverlay && sameSize} resultLabel="디자인 결과" highlight={comparison.outside?.highlight} />
      <ol>{comparison.marks.map((mark, i) => <li key={i}>{mark.text}</li>)}</ol>
    </>}
    {problem && <p role="alert">{problem}</p>}
    {confirmingRedo && <p role="status">뒤 단계 확정이 풀립니다.</p>}
    <div className="markup-actions">
      <button style={{ minHeight: 36 }} type="button" disabled={busy} onClick={close}>닫기</button>
      {!comparing && <>
        {problem && <button style={{ minHeight: 36 }} type="button" disabled={busy} onClick={reopen}>원본 다시 열기</button>}
        {!reflectAttempt && loaded && <>
          <button style={{ minHeight: 36 }} type="button" disabled={busy || !saveEnabled} onClick={() => void saveOrSend(false)}>표시 저장</button>
          {confirmingRedo ? <>
            <button style={{ minHeight: 36 }} type="button" disabled={busy} onClick={() => setConfirmingRedo(false)}>취소</button>
            <button style={{ minHeight: 36 }} type="button" disabled={busy || !sendEnabled} onClick={() => void saveOrSend(true)}>뒤 단계도 다시 하기</button>
          </> : <button style={{ minHeight: 36 }} type="button" disabled={busy || !sendEnabled}
            onClick={() => confirmsLaterSteps ? setConfirmingRedo(true) : void saveOrSend(true)}>표시대로 다시 요청</button>}
        </>}
      </>}
    </div>
    {leaveConfirmation}
  </dialog>
}


function DesignMarkupSide({ children }: { children: ReactNode }) {
  const slot = useSideSlot()
  const take = slot?.take
  useLayoutEffect(() => take?.({ keepWidth: true }), [take])
  return slot?.element ? createPortal(children, slot.element) : null
}
