import { useEffect, useRef, useState } from 'react'
import { type DesignMarkupComparison, type DesignMarkupView, type MarkupMark } from '../../../../shared/markup'
import type { MakerActionResult } from '../../../../shared/types'
import { MarkupCanvas, MarkupEditor, canSaveMarkup } from '../../markup/MarkupEditor'

interface DesignMarkupProps {
  gameId: string
  char: string
  file: string
  comparing: boolean
  onClose: () => void
  onSent: (result: MakerActionResult) => void
}

export function DesignMarkup({ gameId, char, file, comparing, onClose, onSent }: DesignMarkupProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [loaded, setLoaded] = useState<DesignMarkupView | null>(null)
  const [comparison, setComparison] = useState<DesignMarkupComparison | null>(null)
  const [marks, setMarks] = useState<MarkupMark[]>([])
  const [dirty, setDirty] = useState(false)
  const [revision, setRevision] = useState(0)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [showOverlay, setShowOverlay] = useState(false)

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let current = true
    if (comparing) {
      void window.wb.makerCompareDesignMarkup(gameId, char, file).then(result => {
        if (!current) return
        if (result.ok) setComparison(result.value)
        else setProblem(result.problems[0].message)
      }).catch(error => { if (current) setProblem(String(error)) })
    } else {
      void window.wb.makerOpenDesignMarkup(gameId, char, file).then(result => {
        if (!current) return
        if (result.ok) {
          setLoaded(result.value)
          setMarks(result.value.marks)
          setDirty(false)
        } else setProblem(result.problems[0].message)
      }).catch(error => { if (current) setProblem(String(error)) })
    }
    return () => { current = false }
  }, [gameId, char, file, comparing, revision])

  async function saveOrSend(send: boolean) {
    if (!loaded || !(send ? sendEnabled : saveEnabled)) return
    setBusy(true)
    setProblem('')
    try {
      let ref = loaded.ref
      if (dirty || ref === null) {
        const saved = await window.wb.makerSaveDesignMarkup(gameId, char, file,
          { attempt: loaded.attempt, sourceSha256: loaded.sourceSha256 }, marks)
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

  const sendEnabled = loaded !== null && canSaveMarkup(marks, loaded.picture)
  const saveEnabled = dirty && (sendEnabled || (marks.length === 0 && loaded?.ref != null))
  const sameSize = comparison !== null && comparison.original.width === comparison.result.width && comparison.original.height === comparison.result.height
  return <dialog ref={dialog} className="markup-dialog" aria-labelledby="design-markup-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
    onKeyDown={event => event.stopPropagation()}>
    <h2 id="design-markup-title">{comparing ? '보낸 표시와 결과' : '디자인 고칠 곳 표시'}</h2>
    {problem && <p role="alert">{problem}</p>}
    {!comparing && <>
      {loaded ? <>
        {loaded.staleTexts.length > 0 && <div>
          <p>원본 그림이 바뀌었습니다. 이전 글을 가져와 새 그림에 영역을 다시 그릴 수 있습니다.</p>
          <button type="button" disabled={busy || marks.length > 0} onClick={() =>
            edit(loaded.staleTexts.map(text => ({ tool: 'lasso', points: [], text })))}>이전 글 모두 가져오기</button>
        </div>}
        <MarkupEditor key={revision} picture={loaded.picture} marks={marks} onChange={edit} disabled={busy} />
        {loaded.ref !== null && !dirty && <p role="status">{marks.length ? '표시를 저장했습니다.' : '표시를 지웠습니다.'}</p>}
      </> : !problem && <p role="status">그림을 여는 중입니다.</p>}
    </>}
    {comparison && <>
      {sameSize ? <label><input type="checkbox" checked={showOverlay} onChange={event => setShowOverlay(event.target.checked)} /> 구도와 자른 위치가 같으면 결과에 겹쳐 보기</label>
        : <p className="caption">원본과 결과 크기가 다릅니다. 원본에서 표시한 부위를 찾아 비교하세요.</p>}
      <div className="markup-compare">
        <figure><MarkupCanvas picture={comparison.original} marks={comparison.marks} label="보낸 표시가 있는 원본" /><figcaption>보낸 원본</figcaption></figure>
        <figure><MarkupCanvas picture={comparison.result} marks={showOverlay && sameSize ? comparison.marks : []} label="디자인 결과" /><figcaption>새 결과</figcaption></figure>
      </div>
      <ol>{comparison.marks.map((mark, i) => <li key={i}>{mark.text}</li>)}</ol>
    </>}
    <div className="markup-actions">
      <button type="button" disabled={busy} onClick={onClose}>닫기</button>
      {!comparing && <>
        {problem && <button type="button" disabled={busy} onClick={() => { setProblem(''); setLoaded(null); setRevision(n => n + 1) }}>원본 다시 열기</button>}
        {loaded && <>
          <button type="button" disabled={busy || !saveEnabled} onClick={() => void saveOrSend(false)}>표시 저장</button>
          <button type="button" disabled={busy || !sendEnabled} onClick={() => void saveOrSend(true)}>표시대로 다시 요청</button>
        </>}
      </>}
    </div>
  </dialog>
}
