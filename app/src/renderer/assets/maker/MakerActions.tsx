import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { AgentTarget } from '../../../shared/agents'
import { experimentShowsInTodo, type TodoItem } from '../../../shared/todo'
import type { MakerActionResult, MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Spinner, type MoreItem } from '../../ui'
import { useAgentRun } from '../../ui/useAgentRun'

interface MakerActionsProps {
  gameId: string
  /** null (새 에셋 before its draft is saved): nothing to manage yet. */
  view: MakerView | null
  beforeAction: () => Promise<void>
  onRenamed: () => Promise<void>
  onDeleted: () => void
}

/**
 * 에셋 관리 (Make-*.dc.html, 2026-11-25): 이름 변경, 삭제 and 파일 위치 열기 go in the
 * 화면 머리's 에셋 관리 menu. `dialog` (rename, delete) is rendered wherever the screen likes; it opens as a modal.
 */
export function useMakerActions({ gameId, view, beforeAction, onRenamed, onDeleted }: MakerActionsProps): { items: MoreItem[]; dialog: ReactNode } {
  const char = view?.char ?? ''
  const [mode, setMode] = useState<'rename' | 'delete' | null>(null)
  const displayName = view?.displayName ?? char
  const dir = view?.dir ?? ''
  const items: MoreItem[] = view === null ? [] : [
    { label: '이름 변경', onSelect: () => setMode('rename') },
    { label: '삭제', onSelect: () => setMode('delete') },
    { label: '파일 위치 열기', onSelect: () => void window.wb.revealInFinder(gameId, dir) }
  ]
  const dialog = (
    <>
      {mode === 'rename' && <RenameDialog asset={{ gameId, name: char, source: 'make' }} name={displayName} dir={dir} onClose={() => setMode(null)}
        save={async (name) => {
          await beforeAction()
          const result = await window.wb.makerRename(gameId, char, name)
          if (result.ok) await onRenamed()
          return result
        }} />}
      {mode === 'delete' && <DeleteDialog target={{ kind: 'make', gameId, char }} name={displayName} dir={dir}
        beforeAction={beforeAction} onClose={() => setMode(null)} onDeleted={onDeleted} />}
    </>
  )
  return { items, dialog }
}

interface RenameDialogProps {
  /** The asset and the screen it is renamed from, to say when the other screen's name changes with it. */
  asset: { gameId: string; name: string; source: 'make' | 'registered' }
  name: string
  dir: string
  /** Saves the name; the dialog closes on ok and shows the problems otherwise. */
  save: (name: string) => Promise<MakerActionResult>
  onClose: () => void
}

/** 에셋 이름 변경, on a make (에셋 관리) and on a registered asset (더 보기): one shown name for both. */
export function RenameDialog({ asset, name: current, dir, save, onClose }: RenameDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [name, setName] = useState(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shared, setShared] = useState(false)
  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])
  useEffect(() => {
    let alive = true
    window.wb.assetSharesName(asset.gameId, asset.name, asset.source).then((next) => { if (alive) setShared(next) }, () => undefined)
    return () => { alive = false }
  }, [asset.gameId, asset.name, asset.source])
  const submit = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await save(name)
      if (!result.ok) {
        setError(result.problems.map((p) => p.message).join(' '))
        return
      }
      dialogRef.current?.close()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return <dialog ref={dialogRef} className="mk-manage-dialog" aria-labelledby={`${id}-title`} aria-describedby={shared ? `${id}-description` : undefined}
    onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault() }} onKeyDown={(e) => e.stopPropagation()}>
    <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <h2 id={`${id}-title`} className="h-card">에셋 이름 변경</h2>
      {shared && <p id={`${id}-description`} className="caption">게임 에셋과 제작 화면의 표시 이름이 함께 바뀝니다.</p>}
      <label className="field">표시 이름<input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} disabled={busy} /></label>
      <code className="caption">{dir}</code>
      {error && <p role="alert">{error}</p>}
      <div className="mk-manage-footer">
        <Button style={{ minHeight: 36 }} disabled={busy} onClick={() => dialogRef.current?.close()}>취소</Button>
        <Button style={{ minHeight: 36 }} type="submit" variant="primary" disabled={busy || name.trim() === ''} icon={busy ? <Spinner /> : undefined}>
          {busy ? '처리 중…' : '저장'}
        </Button>
      </div>
    </form>
  </dialog>
}

interface DeleteDialogProps {
  target: Exclude<AgentTarget, { kind: 'animation' }>
  name: string
  dir?: string
  previousAttempt?: TodoItem['previousAttempt']
  beforeAction?: () => Promise<void>
  onClose: () => void
  onDeleted: () => void
}

export function DeleteDialog({ target, name, dir, previousAttempt, beforeAction, onClose, onDeleted }: DeleteDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useAgentRun(target)
  const [waiting, setWaiting] = useState<'starting' | 'queued' | null>(null)
  const scope = target.kind === 'experiment' ? 'gym' : 'maker'
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    let alive = true
    const ask = (): void => {
      window.wb.agentWaiting(target).then((next) => { if (alive) setWaiting(next) }, () => undefined)
    }
    ask()
    const off = window.wb.onChanged((event) => { if (event.gameId === target.gameId && event.scope === scope) ask() })
    return () => {
      alive = false
      off()
    }
  }, [target, scope, run])
  const running = run?.state === 'running'
  const blocked = run?.stopping && running ? '멈추는 중' : running ? '실행 중'
    : waiting === 'starting' ? '실행 시작 중' : waiting === 'queued' ? '대기 중' : null
  const stop = async (): Promise<void> => {
    if (busy || run?.stopping || (!running && waiting === null)) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.wb.agentRunStop(target)
      if (result.ok) setWaiting(await window.wb.agentWaiting(target))
      else setError(result.message)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const title = target.kind === 'make' ? '에셋 삭제' : target.attempt === '' ? '실험 삭제' : '실험 시도 삭제'
  const subject = target.kind === 'make' ? '요청, 생성 이미지, 제작 기록을'
    : previousAttempt ? '최신 시도와 작업 기록을' : '실험 폴더를'
  const submit = async (): Promise<void> => {
    if (busy || blocked !== null) return
    setBusy(true)
    setError(null)
    try {
      await beforeAction?.()
      if (target.kind === 'make') {
        const result = await window.wb.makerDelete(target.gameId, target.char)
        if (!result.ok) { setError(result.problems.map((p) => p.message).join(' ')); return }
      } else {
        const result = await window.wb.deleteExperimentAttempt(target.gameId, target.experiment, target.attempt)
        if (!result.ok) { setError(result.message); return }
      }
      dialog.current?.close()
      onDeleted()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="mk-manage-dialog" aria-labelledby={`${id}-title`}
    aria-describedby={previousAttempt ? `${id}-description ${id}-previous-attempt` : `${id}-description`}
    onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault() }} onKeyDown={(e) => e.stopPropagation()}>
    <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <h2 id={`${id}-title`} className="h-card">{title}</h2>
      <p id={`${id}-description`} className="caption">“{name}”의 {subject} 휴지통으로 옮깁니다.</p>
      {dir && <code className="caption">{dir}</code>}
      {target.kind === 'make' && <p className="caption">이미 게임에 넣은 파일은 지우지 않습니다.</p>}
      {previousAttempt && <p id={`${id}-previous-attempt`} className="caption">
        이전 시도(결과 {previousAttempt.n})로 돌아갑니다. {experimentShowsInTodo(previousAttempt.state)
          ? '할 일에 다시 표시됩니다.'
          : '할 일에서는 숨겨집니다.'}
      </p>}
      {error && <p role="alert">{error}</p>}
      <div className="mk-manage-footer">
        <span id={`${id}-state`} role="status" className="caption">{blocked}</span>
        {blocked && <Button style={{ minHeight: 36 }} disabled={busy || run?.stopping} onClick={() => void stop()}>
          {!running && waiting === 'queued' ? '대기 취소' : '멈추기'}
        </Button>}
        <Button style={{ minHeight: 36 }} disabled={busy} onClick={() => dialog.current?.close()}>취소</Button>
        <Button style={{ minHeight: 36 }} type="submit" variant="primary" disabled={busy || blocked !== null} aria-describedby={blocked ? `${id}-state` : undefined} icon={busy ? <Spinner /> : undefined}>
          {busy ? '처리 중…' : '휴지통으로 이동'}
        </Button>
      </div>
    </form>
  </dialog>
}
