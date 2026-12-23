import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { REMOVAL_KIND_LABELS, canRemove, type AssetUse, type RemovalPlace, type RemovalPlan, type RemovalTarget } from '../../../shared/assetRemoval'
import type { SpriteSheet } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon, Spinner } from '../../ui'
import { useThumb } from '../home/AssetsHome'
import { FrameCanvas, fitScale, useSheetBitmap } from '../sprite'
import './removal.css'

type Remove = (target: RemovalTarget, onRemoved: () => void) => void
const RemovalContext = createContext<Remove | null>(null)
/** 게임에서 빼기 of the game shown; null where assets are only looked at. */
export const useAssetRemoval = (): Remove | null => useContext(RemovalContext)

/**
 * 게임에서 빼기 (W184): kept above the screens, so that taking one out can be undone from the screen it leads to. An asset
 * nothing uses goes at once; one in use shows where, and each place opens where it is cleared.
 */
export function AssetRemovalProvider({ gameId, onOpen, children }: { gameId: string; onOpen: (place: RemovalPlace) => void; children: ReactNode }) {
  const [asked, setAsked] = useState<{ id: number; target: RemovalTarget; onRemoved: () => void } | null>(null)
  const asks = useRef(0)
  // A window's `close` event comes after the next one may have been asked for: it clears only its own.
  const close = (id: number): void => setAsked((now) => now?.id === id ? null : now)
  const [last, setLast] = useState<{ id: string; title: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Put back from 정리 instead: there is nothing left to undo here.
  useEffect(() => {
    if (!last) return
    return window.wb.onChanged((event) => {
      if (event.gameId !== gameId || event.scope !== 'assets') return
      void window.wb.removedAssets(gameId).then(({ items }) => setLast((now) => now && items.some(({ id }) => id === now.id) ? now : null), () => undefined)
    })
  }, [gameId, last])
  const undo = async (): Promise<void> => {
    if (!last) return
    setBusy(true)
    try {
      const result = await window.wb.assetRestore(gameId, last.id)
      if (result.ok) setLast(null)
      setNotice(result.ok ? `「${last.title}」 게임에 되돌림` : result.message)
    } catch (error) { setNotice(errorText(error)) } finally { setBusy(false) }
  }
  return <RemovalContext.Provider value={(target, onRemoved) => setAsked({ id: ++asks.current, target, onRemoved })}>
    {children}
    {asked && <RemovalDialog key={asked.id} gameId={gameId} target={asked.target} onClose={() => close(asked.id)}
      onSwitch={(target) => setAsked({ ...asked, target })} onOpen={(place) => { close(asked.id); onOpen(place) }}
      onDone={(removed) => { close(asked.id); setLast(removed); setNotice(null); asked.onRemoved() }} />}
    {(last || notice) && <div role="status" className="removal-undo">
      <span>{notice ?? `「${last?.title}」 게임에서 뺌`}</span>
      {last && <Button disabled={busy} onClick={() => void undo()}>되돌리기</Button>}
      <Button variant="text" onClick={() => { setLast(null); setNotice(null) }}>닫기</Button>
    </div>}
  </RemovalContext.Provider>
}

function RemovalDialog({ gameId, target, onClose, onSwitch, onOpen, onDone }: {
  gameId: string; target: RemovalTarget; onClose: () => void; onSwitch: (target: RemovalTarget) => void
  onOpen: (place: RemovalPlace) => void; onDone: (removed: { id: string; title: string }) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [plan, setPlan] = useState<RemovalPlan | null>(null)
  const [withSkills, setWithSkills] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = async (skills: boolean): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.wb.assetRemove(gameId, target, skills)
      if (result.ok) onDone(result)
      else setError(result.message)
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  useEffect(() => {
    let alive = true
    setPlan(null)
    setWithSkills(false)
    setError(null)
    window.wb.assetRemovalPlan(gameId, target).then((next) => {
      if (!alive) return
      setPlan(next)
      if (canRemove(next, false) && next.notes.length === 0) void remove(false)
      else if (!dialog.current?.open) dialog.current?.showModal()
    }, (e: unknown) => {
      if (!alive) return
      setError(errorText(e))
      if (!dialog.current?.open) dialog.current?.showModal()
    })
    return () => { alive = false }
  }, [gameId, target])
  // Taken out at once, but the game changed in between: the reason needs the window after all.
  useEffect(() => { if (error && !dialog.current?.open) dialog.current?.showModal() }, [error])

  const blocked = plan !== null && plan.uses.length + plan.unread.length > 0
  const press = (use: AssetUse): void => {
    if (use.open.view === 'effect-set') onSwitch({ type: 'effect-set', id: use.open.id })
    else if (use.open.view === 'file') void window.wb.revealInFinder(gameId, use.open.path)
    else onOpen(use.open)
  }
  return <dialog ref={dialog} className="removal-dialog" aria-labelledby={titleId} onClose={onClose}
    onCancel={(event) => { if (busy) event.preventDefault() }} onKeyDown={(event) => event.stopPropagation()}>
    <h2 id={titleId} className="h-card">게임에서 빼기{plan && ` · ${plan.title}`}</h2>
    {plan && <p className="caption">{REMOVAL_KIND_LABELS[plan.kind]}{!blocked && ' · 지우지 않고 보관합니다. 「정리」에서 되살릴 수 있습니다.'}</p>}
    {!plan && !error && <p role="status" className="caption"><Spinner />쓰는 곳 찾는 중…</p>}
    {plan && plan.uses.length > 0 && <section aria-label="먼저 치울 곳">
      <h3>쓰는 곳 {plan.uses.length} · 누르면 그 화면이 열립니다. 거기서 먼저 빼 주세요.</h3>
      <div className="removal-uses">{plan.uses.map((use) => <button key={JSON.stringify(use.open)} type="button" className="removal-use" onClick={() => press(use)}>
        <UseThumb gameId={gameId} use={use} />
        <span className="removal-use-title">{use.title}</span>
        <span className="caption">{use.how.join(' · ')}</span>
      </button>)}</div>
    </section>}
    {plan && plan.unread.length > 0 && <section aria-label="읽지 못한 것">
      <h3>읽지 못한 것 {plan.unread.length} · 여기서 쓰는지 알 수 없어 빼지 않습니다.</h3>
      <div className="removal-uses">{plan.unread.map(({ title, path }) => <button key={path} type="button" className="removal-use" title={path}
        onClick={() => void window.wb.revealInFinder(gameId, path)}>
        <span className="removal-thumb"><Icon name="help" size={18} /></span>
        <span className="removal-use-title">{title}</span><span className="caption">파일 위치 열기</span>
      </button>)}</div>
    </section>}
    {plan && plan.skills.length > 0 && <button type="button" className="removal-skills" aria-pressed={withSkills} disabled={busy} onClick={() => setWithSkills((on) => !on)}>
      <span className="removal-check" aria-hidden="true">{withSkills && <Icon name="check" size={14} />}</span>
      <span><b>이 캐릭터만 쓰는 스킬 {plan.skills.length}개도 함께 빼기</b>
        <span className="caption">{plan.skills.map(({ name }) => name).join(' · ')}</span></span>
    </button>}
    {plan?.notes.map((note) => <p key={note} className="caption removal-note">{note}</p>)}
    {error && <p role="alert" className="removal-problem">{error}</p>}
    <div className="mk-manage-footer">
      <Button disabled={busy} onClick={() => dialog.current?.close()}>{blocked ? '닫기' : '취소'}</Button>
      {plan && !blocked && <Button variant="primary" disabled={busy || !canRemove(plan, withSkills)} icon={busy ? <Spinner /> : undefined}
        title={canRemove(plan, withSkills) ? undefined : '이 캐릭터의 스킬을 함께 뺄지 고르세요'} onClick={() => void remove(withSkills)}>게임에서 빼기</Button>}
    </div>
  </dialog>
}

function UseThumb({ gameId, use }: { gameId: string; use: AssetUse }) {
  if (!use.picture) return <span className="removal-thumb"><Icon name={use.open.view === 'file' ? 'folder' : 'play'} size={18} /></span>
  return <AssetThumb gameId={gameId} {...use.picture} />
}
function AssetThumb({ gameId, source, name }: { gameId: string; source: 'make' | 'registered'; name: string }) {
  return <SheetThumb sheet={useThumb(gameId, source, name, '')} />
}
export function SheetThumb({ sheet }: { sheet: SpriteSheet | null }) {
  const bitmap = useSheetBitmap(sheet?.image ?? null)
  return <span className="removal-thumb" aria-hidden="true">{sheet && <FrameCanvas bitmap={bitmap} sheet={sheet} frame={0} scale={fitScale(sheet, 72)} />}</span>
}
