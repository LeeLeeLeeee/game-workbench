import { useEffect, useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import type { CriteriaPatch } from '../../../shared/maker/files'
import { type AssetKind, type CameraView } from '../../../shared/maker/kinds'
import type { MakerView } from '../../../shared/types'
import { Button, FloatingPanel, Icon, useSideSlot } from '../../ui'
import { CriteriaForm } from '../maker/CriteriaForm'
import type { KeptSetup } from '../maker/ItemSetup'
import { KindPicker, type GameEdit } from '../maker/KindPicker'
import { screenOf } from '../maker/kindScreens'
import '../maker/maker.css'

/**
 * 자세히 정하기 (2026-11-15): the step-by-step maker's own editors, folded under 새 에셋 and 에셋 한 장 — the skeleton
 * and pose editor or each kind's setup, the full 기준 form, and the game's view and tile size. Closed, the simple choices
 * on 새 에셋 are enough to start. `view` null: the asset is saved as a draft first (`onPrepare`), as 요청문 보기 does.
 * Opened, they show in the screen's side panel (2026-11-25), or float over a screen that has none.
 */
export function DetailSettings({ gameId, view, onSaved, onPrepare, kind, hideLink = false, onGame, onTileValid, saves, open: initiallyOpen = false, openTo = 0, change = false, openBone = null, skeletonOnly = false, prepareReason = null }: {
  gameId: string
  view: MakerView | null
  onSaved: () => Promise<void>
  /** Saves the form as a draft so its editors have an asset to change; null when it cannot be saved yet. */
  onPrepare: (() => void) | null
  /** Why the draft cannot be saved yet (onPrepare null), shown under its button. */
  prepareReason?: string | null
  kind: AssetKind
  hideLink?: boolean
  /** The game's view or tile size was saved here. */
  onGame?: (view: CameraView, tileSize: number) => void
  /** Whether the typed tile size is one the game can use (8–64px). */
  onTileValid?: (ok: boolean) => void
  /**
   * Set to wait for every pending save here (the setup's and the 기준 form's line, the game's view and tile size);
   * resolves false when one did not go through.
   */
  saves?: MutableRefObject<() => Promise<boolean>>
  open?: boolean
  /** 뼈대 편집 (새 에셋, 에셋 페이지): a new number above 0 opens this at the skeleton editor. */
  openTo?: number
  /** With openTo: the skeleton editor opens in 뼈대 고치기 (a started asset's skeleton is locked otherwise). */
  change?: boolean
  /** With openTo: the bone the skeleton editor picks (its English name), 선택한 뼈 open; null = as it was. */
  openBone?: string | null
  /**
   * With openTo: the panel is the skeleton editor alone, titled 뼈대 편집 (뼈대 고치기 with change), as the button that
   * opened it says (2026-11-22). The 자세히 정하기 link opens it whole again.
   */
  skeletonOnly?: boolean
}) {
  const [open, setOpen] = useState(initiallyOpen)
  /** One line for the setup's saves and the 기준 form's: a 기준 save never puts an older grid over a new setup's. */
  const saving = useRef<Promise<boolean>>(Promise.resolve(true))
  const gameSave = useRef<() => Promise<boolean>>(() => Promise.resolve(true))
  const setup = useRef<HTMLDivElement>(null)
  const criteriaSave = useRef<() => Promise<boolean>>(() => Promise.resolve(true))
  /** The 기준 form's changes not saved yet: kept here, so folding this away and opening it again loses none of them. */
  const criteriaEdits = useRef<CriteriaPatch>({})
  /** Likewise the setup's change not saved or refused (KeptSetup) and the game's view and tile size (GameEdit). */
  const setupEdit = useRef<KeptSetup | null>(null)
  const gameEdit = useRef<GameEdit>({ unsaved: {}, failed: false, problem: null, typed: null, line: Promise.resolve(true), seq: 0 })
  // Opened, the setup editors show what is saved, with a change not saved over it (setupEdit): only that one still
  // stops a start (a refused skeleton save started over from what is saved). The 기준 form sends its changes again.
  useEffect(() => {
    if (!open) return
    saving.current = saving.current.then((ok) => ok || setupEdit.current === null)
  }, [open])
  /** Opened by a 뼈대 button with skeletonOnly: the rest is hidden (still there, so its saves are waited for as before). */
  const [only, setOnly] = useState(false)
  useEffect(() => {
    if (openTo <= 0) return
    setOpen(true)
    setOnly(skeletonOnly)
  }, [openTo])
  // Once per new number, after the open above has drawn the panel.
  const scrolledTo = useRef(0)
  useEffect(() => {
    if (!open || openTo === scrolledTo.current) return
    scrolledTo.current = openTo
    setup.current?.scrollIntoView({ block: 'start' })
  }, [openTo, open])
  useEffect(() => {
    if (saves) saves.current = async () => {
      const criteriaOk = await criteriaSave.current()
      const [setupOk, gameOk] = await Promise.all([saving.current, gameSave.current()])
      return criteriaOk && setupOk && gameOk
    }
  }, [saves])
  /**
   * The setup and the 기준 form hold what they show: after the setup saves (a new canvas or footprint changes the grid) the
   * form is read again, and after the form saves a map's description (it is the map's too) the setup is.
   */
  const [revision, setRevision] = useState(0)
  const spec = view?.spec
  const fixed = spec?.kind === 'prop' ? spec.prop : spec?.kind === 'material' ? spec.material : spec?.kind === 'tileset' ? spec.tileset : spec?.kind === 'map' ? spec.map : null
  const screen = screenOf(kind)
  const Setup = kind === 'character' ? screen.setup : null
  const setupSaved = async (): Promise<void> => {
    await onSaved()
    // The form's last change (now behind this save in the line, put over the new grid) is saved before it is read again.
    void criteriaSave.current().then(() => setRevision((r) => r + 1))
  }
  const title = only ? (change ? '뼈대 고치기' : '뼈대 편집') : '자세히 정하기'
  /** 2026-11-25 (ux-redesign U2): the screen's side panel holds the editors while open (진행 순서 comes back after). */
  const slot = useSideSlot()
  const take = slot?.take
  // Every request (a 뼈대 button pressed again while the editors are open behind the help) shows them: the help closes
  // each time, not only the first (U2 review: 옆 패널 본문에 새로 보여야 할 것이 생기면 도움말을 닫는다).
  useEffect(() => (open && take ? take() : undefined), [open, take, openTo])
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
      let frame = 0, tries = 0
      const into = (): void => {
        panel.current?.focus()
        if (!panel.current?.contains(document.activeElement) && ++tries < 20) frame = window.requestAnimationFrame(into)
      }
      frame = window.requestAnimationFrame(into)
      return () => window.cancelAnimationFrame(frame)
    }
    if (wasOpen.current) {
      const back = opener.current
      opener.current = null
      if (back?.isConnected) back.focus()
    }
    wasOpen.current = open
  }, [open, openTo, slot?.element])
  const close = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return
    event.stopPropagation()
    setOpen(false)
  }
  const editors = (
      <div className="na-detail-body">
        {view === null ? <p className="caption">자세히 정하려면 지금 적은 내용을 먼저 초안으로 저장해야 합니다. 저장만 하고 에이전트는 시작하지 않습니다.
          {' '}<Button disabled={onPrepare === null} disabledReason={prepareReason} onClick={() => onPrepare?.()}>초안으로 저장하고 자세히 정하기</Button></p> : <>
          {Setup && <div ref={setup}><Setup gameId={gameId} view={view} onSaved={setupSaved} saving={saving} kept={setupEdit} changeAsk={change ? openTo : 0} pickAsk={openBone === null ? null : { bone: openBone, n: openTo }} onNext={() => setOpen(false)} /></div>}
          <div hidden={only}>
            <CriteriaForm key={revision} gameId={gameId} view={view} onSaved={onSaved} onNext={() => setOpen(false)} saves={criteriaSave} saving={saving} edits={criteriaEdits} />
          </div>
        </>}
        <div hidden={only}>
          {kind !== 'character' && <KindPicker gameId={gameId} kind={kind} fixed={fixed} onSaved={onGame} saves={gameSave} kept={gameEdit} onTileValid={onTileValid} />}
        </div>
      </div>
  )
  return <section className="na-detail" aria-label="자세히 정하기">
    {!hideLink && <button type="button" className="na-link" aria-expanded={open} onClick={() => {
      setOnly(false)
      setOpen(!open || only)
    }}>
      {open && !only ? '자세히 정하기 접기' : '자세히 정하기'}</button>}
    {open && slot?.element && createPortal(<section ref={panel} tabIndex={-1} role="dialog" aria-modal="false" aria-label={title} className="na-detail-panel" onKeyDown={close}>
      <div className="help-head"><h2 className="side-panel-title">{title}</h2>
        <Button variant="icon" aria-label={`${title} 닫기`} icon={<Icon name="close" size={14} />} onClick={() => setOpen(false)} /></div>
      {editors}
    </section>, slot.element)}
    {/* Without a side panel to open in (none on this screen), the editors float over it as before. */}
    {open && !slot && <FloatingPanel id="new-asset-detail" title={title} onClose={() => setOpen(false)}
      size={{ y: 104, width: Math.min(kind === 'character' ? 1280 : 960, window.innerWidth - 48), height: window.innerHeight - 116 }}>
      {editors}
    </FloatingPanel>}
  </section>
}
