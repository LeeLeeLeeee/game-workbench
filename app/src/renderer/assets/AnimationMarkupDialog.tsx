import { useEffect, useId, useRef, useState } from 'react'
import type { DesignMarkupComparison, DesignMarkupView, MarkupMark } from '../../shared/markup'
import { errorText } from '../input'
import { MarkupCanvas, MarkupEditor, canSaveMarkup } from './markup/MarkupEditor'

export function AnimationMarkupDialog({ gameId, asset, id, frame, comparing, sheet, onClose, onSaved }: {
  gameId: string; asset: string; id: string; frame: number; comparing: boolean; sheet: string
  onClose: () => void; onSaved: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [view, setView] = useState<DesignMarkupView | null>(null)
  const [comparison, setComparison] = useState<DesignMarkupComparison | null>(null)
  const [marks, setMarks] = useState<MarkupMark[]>([])
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [reload, setReload] = useState(0)
  const [overlay, setOverlay] = useState(false)
  const texts = useRef<string[]>([])
  const initialSheet = useRef(sheet)

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let current = true
    const failed = (error: unknown) => { if (current) setProblem(errorText(error)) }
    if (comparing) {
      void window.wb.animationMarkupCompare(gameId, asset, id, frame, initialSheet.current)
        .then(result => { if (current) setComparison(result) }, failed)
    } else {
      void window.wb.animationMarkupOpen(gameId, asset, id, frame, reload === 0 ? initialSheet.current : undefined).then(result => {
        if (!current) return
        setView(texts.current.length ? { ...result, staleTexts: texts.current } : result)
        setMarks(texts.current.length ? [] : result.marks)
        setDirty(false)
        texts.current = []
      }, failed)
    }
    return () => { current = false }
  }, [gameId, asset, id, frame, comparing, reload])

  const edit = (next: MarkupMark[]) => { setMarks(next); setDirty(true) }
  const saveEnabled = view && dirty && (canSaveMarkup(marks, view.picture) || (!marks.length && view.ref !== null))
  async function save() {
    if (!view || !saveEnabled || busy) return
    setBusy(true)
    setProblem('')
    try {
      const { attempt, sourceSha256, basisSha256 } = view
      await window.wb.animationMarkupSave(gameId, asset, id, frame, { attempt, sourceSha256, basisSha256 }, marks)
      onSaved()
      onClose()
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  function reopen() {
    if (dirty) texts.current = marks.map(mark => mark.text).filter(text => text.trim())
    setProblem('')
    setView(null)
    setReload(n => n + 1)
  }

  return <dialog ref={dialog} className="markup-dialog" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
    onKeyDown={event => event.stopPropagation()}>
    <h2 id={title}>{frame}번 프레임 {comparing ? '보낸 표시와 결과' : '고칠 곳 표시'}</h2>
    {problem && <p role="alert">{problem}</p>}
    {!view && !comparison && !problem && <p role="status">그림을 여는 중입니다.</p>}
    {view && <>
      {view.staleTexts.length > 0 && <>
        <p>이전 글을 가져온 뒤 현재 프레임에 영역을 다시 그릴 수 있습니다.</p>
        <button type="button" disabled={busy || marks.length > 0} onClick={() =>
          edit(view.staleTexts.map(text => ({ tool: 'lasso', points: [], text })))}>이전 글 모두 가져오기</button>
      </>}
      <MarkupEditor picture={view.picture} marks={marks} onChange={edit} disabled={busy} />
    </>}
    {comparison && <>
      {comparison.outside
        ? <p>표시 밖에서 바뀐 칸 {comparison.outside.count}개. 분홍색으로 표시합니다.</p>
        : <p>원본과 결과 크기가 달라 바뀐 칸을 비교할 수 없습니다.</p>}
      {comparison.outside && <label><input type="checkbox" checked={overlay} onChange={event => setOverlay(event.target.checked)} /> 결과에 표시 겹쳐 보기</label>}
      <div className="markup-compare">
        <figure><MarkupCanvas picture={comparison.original} marks={comparison.marks} label="보낸 표시가 있는 원본" /><figcaption>보낸 원본</figcaption></figure>
        <figure><MarkupCanvas picture={comparison.result} marks={overlay ? comparison.marks : []} highlight={comparison.outside?.highlight}
          label="새 프레임 결과" /><figcaption>새 결과</figcaption></figure>
      </div>
      <ol>{comparison.marks.map((mark, i) => <li key={i}>{mark.text}</li>)}</ol>
    </>}
    <div className="markup-actions">
      <button type="button" disabled={busy} onClick={onClose}>닫기</button>
      {!comparing && <>
        {problem && <button type="button" disabled={busy} onClick={reopen}>원본 다시 열기</button>}
        <button type="button" disabled={busy || !saveEnabled} onClick={() => void save()}>표시 저장</button>
      </>}
    </div>
  </dialog>
}
