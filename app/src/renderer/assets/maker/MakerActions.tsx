import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { AgentTarget } from '../../../shared/agents'
import { experimentShowsInTodo, type TodoItem } from '../../../shared/todo'
import type { MakerActionResult, MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Spinner, type MoreItem } from '../../ui'
import { useAgentRun } from '../../ui/useAgentRun'
import { AsepriteButton } from '../AsepriteButton'

interface MakerActionsProps {
  gameId: string
  /** null (새 에셋 before its draft is saved): nothing to manage yet. */
  view: MakerView | null
  beforeAction: () => Promise<void>
  onRenamed: () => Promise<void>
  onDeleted: () => void
}

/**
 * 에셋 관리 (Make-*.dc.html, 2026-11-25): Aseprite로 열기 stays a button; 이름 변경, 삭제 and 파일 위치 열기 go in the
 * 화면 머리's 에셋 관리 menu. `dialog` (rename, delete) is rendered wherever the screen likes; it opens as a modal.
 */
export function useMakerActions({ gameId, view, beforeAction, onRenamed, onDeleted }: MakerActionsProps): { items: MoreItem[]; aseprite: ReactNode; dialog: ReactNode } {
  const char = view?.char ?? ''
  const [mode, setMode] = useState<'rename' | 'delete' | null>(null)
  const displayName = view?.displayName ?? char
  const dir = view?.dir ?? ''
  const items: MoreItem[] = view === null ? [] : [
    { label: '이름 변경', onSelect: () => setMode('rename') },
    { label: '삭제', onSelect: () => setMode('delete') },
    { label: '파일 위치 열기', onSelect: () => void window.wb.revealInFinder(gameId, dir) }
  ]
  const aseprite = view?.canOpenAseprite ? <AsepriteButton gameId={gameId} name={char} source="maker" /> : null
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
  return { items, aseprite, dialog }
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
  return <dialog ref={dialogRef} className="mk-manage-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
    onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault() }} onKeyDown={(e) => e.stopPropagation()}>
    <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <h2 id={`${id}-title`} className="h-card">에셋 이름 변경</h2>
      <p id={`${id}-description`} className="caption">
        화면에 보이는 이름만 바꿉니다. 파일 이름(영문)은 그대로입니다.{shared && ' 게임에 넣은 에셋 화면과 제작 화면의 이름이 함께 바뀝니다.'}
      </p>
      <label className="field">보이는 이름<input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} disabled={busy} /></label>
      <code className="caption">{dir}</code>
      {error && <p role="alert">{error}</p>}
      <div className="mk-manage-footer">
        <Button disabled={busy} onClick={() => dialogRef.current?.close()}>취소</Button>
        <Button type="submit" variant="primary" disabled={busy || name.trim() === ''} icon={busy ? <Spinner /> : undefined}>
          {busy ? '처리 중…' : '저장'}
        </Button>
      </div>
    </form>
  </dialog>
}

interface DeleteDialogProps {
  target: AgentTarget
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
  const scope = target.kind === 'experiment' ? 'gym' : target.kind === 'animation' ? 'assets' : 'maker'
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
  const blocked = run?.state === 'running' ? '작업 중에는 지울 수 없습니다. 먼저 멈춰 주세요.'
    : waiting === 'starting' ? '작업을 시작하는 중이라 지울 수 없습니다. 먼저 멈춰 주세요.'
    : waiting === 'queued' ? '대기 중에는 지울 수 없습니다. 먼저 대기를 취소해 주세요.' : null
  const title = target.kind === 'make' ? '에셋 삭제' : target.kind === 'animation' ? '동작 요청 삭제' : target.attempt === '' ? '실험 삭제' : '실험 시도 삭제'
  const subject = target.kind === 'make' ? '요청, 생성 이미지, 제작 기록을' : target.kind === 'animation' ? '동작 요청과 작업 기록을'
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
        const result = target.kind === 'animation' ? await window.wb.animationDelete(target.gameId, target.asset, target.id)
          : await window.wb.deleteExperimentAttempt(target.gameId, target.experiment, target.attempt)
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
        이전 시도(결과 {previousAttempt.n}){experimentShowsInTodo(previousAttempt.state)
          ? '가 목록에 다시 나타납니다'
          : '로 돌아갑니다. 할 일 목록에는 나오지 않습니다.'}
      </p>}
      {(error || blocked) && <p role="alert">{error || blocked}</p>}
      <div className="mk-manage-footer">
        <Button disabled={busy} onClick={() => dialog.current?.close()}>취소</Button>
        <Button type="submit" variant="primary" disabled={busy || blocked !== null} icon={busy ? <Spinner /> : undefined}>
          {busy ? '처리 중…' : '휴지통으로 이동'}
        </Button>
      </div>
    </form>
  </dialog>
}
