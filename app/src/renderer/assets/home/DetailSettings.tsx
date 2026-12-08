import { useEffect, useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import type { CriteriaPatch } from '../../../shared/maker/files'
import { type CameraView } from '../../../shared/maker/kinds'
import type { MakerView } from '../../../shared/types'
import { Button, FloatingPanel, Icon, useSideSlot } from '../../ui'
import { focusWhenShown } from '../../ui/focusWhenShown'
import { CriteriaForm } from '../maker/CriteriaForm'
import { KindPicker, type GameEdit } from '../maker/KindPicker'
import '../maker/maker.css'

/** Open the room criteria and game grid settings. */
export function DetailSettings({ gameId, view, onSaved, onPrepare, onGame, onTileValid, saves, prepareReason = null }: {
  gameId: string
  view: MakerView | null
  onSaved: () => Promise<void>
  /** Saves the form as a draft so its editors have an asset to change; null when it cannot be saved yet. */
  onPrepare: (() => void) | null
  /** Why the draft cannot be saved yet (onPrepare null), shown under its button. */
  prepareReason?: string | null
  /** The game's view or tile size was saved here. */
  onGame?: (view: CameraView, tileSize: number) => void
  /** Whether the typed tile size is one the game can use (8–64px). */
  onTileValid?: (ok: boolean) => void
  /**
   * Set to wait for every pending save here (the setup's and the 기준 form's line, the game's view and tile size);
   * resolves false when one did not go through.
   */
  saves?: MutableRefObject<() => Promise<boolean>>
}) {
  const [open, setOpen] = useState(false)
  /** One line for the setup's saves and the 기준 form's: a 기준 save never puts an older grid over a new setup's. */
  const saving = useRef<Promise<boolean>>(Promise.resolve(true))
  const gameSave = useRef<() => Promise<boolean>>(() => Promise.resolve(true))
  const criteriaSave = useRef<() => Promise<boolean>>(() => Promise.resolve(true))
  /** The 기준 form's changes not saved yet: kept here, so folding this away and opening it again loses none of them. */
  const criteriaEdits = useRef<CriteriaPatch>({})
  /** Likewise the game's view and tile size (GameEdit). */
  const gameEdit = useRef<GameEdit>({ unsaved: {}, failed: false, problem: null, typed: null, line: Promise.resolve(true), seq: 0 })
  useEffect(() => {
    if (saves) saves.current = async () => {
      const criteriaOk = await criteriaSave.current()
      const [setupOk, gameOk] = await Promise.all([saving.current, gameSave.current()])
      return criteriaOk && setupOk && gameOk
    }
  }, [saves])
  const spec = view?.spec
  const fixed = spec?.kind === 'map' ? spec.map : null
  const title = '자세히 정하기'
  /** 2026-11-25 (ux-redesign U2): the screen's side panel holds the editors while open (진행 순서 comes back after). */
  const slot = useSideSlot()
  const take = slot?.take
  useEffect(() => (open && take ? take() : undefined), [open, take])
  /**
   * Focus as the floating panel did (U2 review P1): into the editors when they open or are asked for again, and back to
   * what opened them when they close (the 에셋 관리 button for its menu), so the next Enter decides nothing by itself.
   */
  const panel = useRef<HTMLElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    // (`document` is checked: the form also renders in unit tests without a DOM.)
    if (typeof document === 'undefined') return
    const focused = document.activeElement
    if (open && focused instanceof HTMLElement && !panel.current?.contains(focused)) opener.current = focused
    // The slot shows a render or two after take(): the focus is tried each frame until the editors are visible.
    if (open) {
      wasOpen.current = true
      return focusWhenShown(() => panel.current)
    }
    if (wasOpen.current) {
      const back = opener.current
      opener.current = null
      if (back?.isConnected) back.focus()
    }
    wasOpen.current = open
  }, [open, slot?.element])
  const close = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return
    event.stopPropagation()
    setOpen(false)
  }
  const editors = (
      <div className="na-detail-body">
        {view === null ? <p className="caption">자세히 정하려면 지금 적은 내용을 먼저 초안으로 저장해야 합니다. 저장만 하고 에이전트는 시작하지 않습니다.
          {' '}<Button disabled={onPrepare === null} disabledReason={prepareReason} onClick={() => onPrepare?.()}>초안으로 저장하고 자세히 정하기</Button></p> : <CriteriaForm gameId={gameId} view={view} onSaved={onSaved} onNext={() => setOpen(false)} saves={criteriaSave} saving={saving} edits={criteriaEdits} />}
        <KindPicker gameId={gameId} kind="map" fixed={fixed} onSaved={onGame} saves={gameSave} kept={gameEdit} onTileValid={onTileValid} />
      </div>
  )
  return <section className="na-detail" aria-label="자세히 정하기">
    <button type="button" className="na-link" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? '자세히 정하기 접기' : '자세히 정하기'}</button>
    {open && slot?.element && createPortal(<section ref={panel} tabIndex={-1} role="dialog" aria-modal="false" aria-label={title} className="na-detail-panel" onKeyDown={close}>
      <div className="help-head"><h2 className="side-panel-title">{title}</h2>
        <Button variant="icon" aria-label={`${title} 닫기`} icon={<Icon name="close" size={14} />} onClick={() => setOpen(false)} /></div>
      {editors}
    </section>, slot.element)}
    {/* Without a side panel to open in (none on this screen), the editors float over it as before. */}
    {open && !slot && <FloatingPanel id="new-asset-detail" title={title} onClose={() => setOpen(false)}
      size={{ y: 104, width: Math.min(960, window.innerWidth - 48), height: window.innerHeight - 116 }}>
      {editors}
    </FloatingPanel>}
  </section>
}
