import { useEffect, useId, useRef, useState } from 'react'
import type { MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon, Spinner } from '../../ui'
import { useAgentRun } from '../../ui/useAgentRun'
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
  // An agent writing in the folder, being started or 대기: 삭제 says so before it is pressed (main refuses it too).
  const run = useAgentRun({ kind: 'make', gameId, char: view.char })
  const [waiting, setWaiting] = useState<'starting' | 'queued' | null>(null)
  useEffect(() => {
    if (mode !== 'delete') return
    let alive = true
    const ask = (): void => {
      window.wb.agentWaiting({ kind: 'make', gameId, char: view.char }).then((next) => { if (alive) setWaiting(next) }, () => undefined)
    }
    ask()
    // Joining or leaving the 대기 line and being started are told as a maker change; a started run changes `run`.
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'maker') ask() })
    return () => {
      alive = false
      off()
    }
  }, [mode, gameId, view.char, run])
  const blocked = mode !== 'delete' ? null
    : run?.state === 'running' ? '작업 중에는 지울 수 없습니다. 먼저 멈춰 주세요.'
    : waiting === 'starting' ? '작업을 시작하는 중이라 지울 수 없습니다. 먼저 멈춰 주세요.'
    : waiting === 'queued' ? '대기 중에는 지울 수 없습니다. 먼저 대기를 취소해 주세요.' : null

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
        {view.canOpenAseprite && <AsepriteButton gameId={gameId} name={view.char} source="maker" />}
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
              {mode === 'rename' ? '화면에 보이는 이름만 바꿉니다. 파일 이름(영문)은 그대로입니다.' : `“${displayName}”의 요청, 생성 이미지, 제작 기록을 휴지통으로 옮깁니다.`}
            </p>
            {mode === 'rename' && <label className="field">보이는 이름<input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} disabled={busy} /></label>}
            <code className="caption">{view.dir}</code>
            {mode === 'delete' && <p className="caption">이미 게임에 넣은 파일은 지우지 않습니다.</p>}
            {blocked !== null && error === null && <p role="alert">{blocked}</p>}
            {error && <p role="alert">{error}</p>}
            <div className="mk-manage-footer">
              <Button disabled={busy} onClick={() => dialog.current?.close()}>취소</Button>
              <Button type="submit" variant="primary" disabled={busy || blocked !== null || (mode === 'rename' && name.trim() === '')} icon={busy ? <Spinner /> : undefined}>
                {busy ? '처리 중…' : mode === 'rename' ? '저장' : '휴지통으로 이동'}
              </Button>
            </div>
          </form>
        </dialog>
      )}
    </>
  )
}
