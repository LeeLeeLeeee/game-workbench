import { useEffect, useId, useRef, useState } from 'react'
import type { MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon } from '../../ui'
import { AsepriteButton } from '../AsepriteButton'

interface MakerActionsProps {
  gameId: string
  view: MakerView
  beforeAction: () => Promise<void>
  onRenamed: () => Promise<void>
  onDeleted: () => void
}

export function MakerActions({ gameId, view, beforeAction, onRenamed, onDeleted }: MakerActionsProps) {
  const [mode, setMode] = useState<'rename' | 'delete' | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const displayName = view.displayName ?? view.char

  useEffect(() => {
    if (mode !== null) dialog.current?.showModal()
  }, [mode])

  const open = (next: 'rename' | 'delete'): void => {
    setName(displayName)
    setError(null)
    setMode(next)
  }

  const submit = async (): Promise<void> => {
    if (busy || mode === null) return
    setBusy(true)
    setError(null)
    try {
      await beforeAction()
      const result = mode === 'rename'
        ? await window.wb.makerRename(gameId, view.char, name)
        : await window.wb.makerDelete(gameId, view.char)
      if (!result.ok) {
        setError(result.problems.map((p) => p.message).join(' '))
        return
      }
      if (mode === 'delete') {
        onDeleted()
        return
      }
      await onRenamed()
      dialog.current?.close()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="mk-head-actions" role="group" aria-label="에셋 관리">
        <AsepriteButton gameId={gameId} name={view.char} source="maker" />
        <Button onClick={() => open('rename')}>이름 변경</Button>
        <Button onClick={() => open('delete')}>삭제</Button>
        <Button variant="icon" aria-label="파일 위치 열기" title="파일 위치 열기" icon={<Icon name="folder" />} onClick={() => void window.wb.revealInFinder(gameId, view.dir)} />
      </div>
      {mode !== null && (
        <dialog ref={dialog} className="mk-manage-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
          onClose={() => setMode(null)} onCancel={(e) => { if (busy) e.preventDefault() }} onKeyDown={(e) => e.stopPropagation()}>
          <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
            <h2 id={`${id}-title`} className="h-card">{mode === 'rename' ? '에셋 이름 변경' : '에셋 삭제'}</h2>
            <p id={`${id}-description`} className="caption">
              {mode === 'rename' ? '목록과 제목에 표시할 이름입니다. 제작 폴더와 요청의 ID는 유지됩니다.' : `“${displayName}”의 요청, 생성 이미지, 제작 기록을 휴지통으로 옮깁니다.`}
            </p>
            {mode === 'rename' && <label className="field">표시 이름<input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} disabled={busy} /></label>}
            <code className="caption">{view.dir}</code>
            {mode === 'delete' && <p className="caption">게임에 별도로 복사한 파일은 이 삭제에 포함되지 않습니다.</p>}
            {error && <p role="alert">{error}</p>}
            <div className="mk-manage-footer">
              <Button disabled={busy} onClick={() => dialog.current?.close()}>취소</Button>
              <Button type="submit" variant="primary" disabled={busy || (mode === 'rename' && name.trim() === '')}>
                {busy ? '처리 중…' : mode === 'rename' ? '저장' : '휴지통으로 이동'}
              </Button>
            </div>
          </form>
        </dialog>
      )}
    </>
  )
}
