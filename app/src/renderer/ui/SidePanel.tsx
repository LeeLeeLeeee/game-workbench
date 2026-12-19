import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { HelpContent, useHelp } from './help'
import './layout.css'

/**
 * A screen's side-panel slot (2026-11-25): an editor opened from the screen (자세히 정하기) shows there in place of the
 * panel's own content, as the help does, and the panel's content comes back when it closes. `take` while open.
 */
export interface SideSlot { element: HTMLElement | null; take: (options?: { keepWidth?: boolean }) => () => void }
const SideSlotContext = createContext<SideSlot | null>(null)
const SlotRegister = createContext<{ setElement: (el: HTMLElement | null) => void; taken: boolean; expanded: boolean } | null>(null)

/** Around a screen whose side panel can hold an editor opened elsewhere on it. */
export function SideSlotHost({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [counts, setCounts] = useState({ fixed: 0, expanded: 0 })
  // An editor opened while "?" is open would be hidden behind the help: the help closes (U2 review).
  const closeHelp = useHelp()?.close
  const take = useCallback<SideSlot['take']>(({ keepWidth } = {}) => {
    closeHelp?.()
    const width = keepWidth ? 'fixed' : 'expanded'
    setCounts(counts => ({ ...counts, [width]: counts[width] + 1 }))
    return () => setCounts(counts => ({ ...counts, [width]: counts[width] - 1 }))
  }, [closeHelp])
  const slot = useMemo(() => ({ element, take }), [element, take])
  const register = useMemo(() => ({
    setElement, taken: counts.fixed + counts.expanded > 0, expanded: counts.expanded > 0,
  }), [counts])
  return <SideSlotContext.Provider value={slot}><SlotRegister.Provider value={register}>{children}</SlotRegister.Provider></SideSlotContext.Provider>
}

export function useSideSlot(): SideSlot | null {
  return useContext(SideSlotContext)
}

/**
 * 옆 패널 (Main.dc.html): what to check, values and notes. The only scrolling area of a work screen; `footer` stays
 * fixed at the bottom (다시 요청). The top menu's "?" shows this screen's help here, keeping the panel's own content.
 */
export function SidePanel({ label, children, head, notice, footer, wide = false, onUse, hideWhenIdle }: {
  label: string; children: ReactNode; footer?: ReactNode
  /** Anything done in the panel: a press, a key, the focus, a wheel or a scroll of its body (스킬 화면 keeps its tab). */
  onUse?: () => void
  /**
   * Rule 4 (U2·U3 re-review): what the screen's header actions report (실행 or 확정 failing, a conflict before 확정, 복제
   * failing) sits at the top of the panel, seen over the help, an editor and any tab. Editors stay open under it.
   */
  notice?: ReactNode
  /** Tabs fixed at the top, 40px like the 보기 줄; hidden with the panel's content while the help shows. */
  head?: ReactNode
  /** 380px instead of 360px (스킬 화면). */
  wide?: boolean
  hideWhenIdle?: boolean
}) {
  const help = useHelp()
  const addHost = help?.addHost
  useEffect(() => addHost?.(), [addHost])
  const showHelp = help?.open ?? false
  const slot = useContext(SlotRegister)
  const editing = slot?.taken ?? false
  return <aside className={['side-panel', wide && 'side-panel-wide', slot?.expanded && 'side-panel-editing'].filter(Boolean).join(' ')} aria-label={label} hidden={hideWhenIdle && !notice && !showHelp && !editing}
    onPointerDownCapture={onUse} onKeyDownCapture={onUse} onFocusCapture={onUse} onWheelCapture={onUse}>
    {notice && <div className="side-panel-notice" role="alert">{notice}</div>}
    {head && !showHelp && !editing && <div className="side-panel-head">{head}</div>}
    <div className="side-panel-body" hidden={showHelp || editing} onScroll={onUse}>{children}</div>
    {slot && <div ref={slot.setElement} className="side-panel-body side-panel-slot" hidden={showHelp || !editing} />}
    {showHelp && <div className="side-panel-body"><HelpContent /></div>}
    {footer && <div className="side-panel-foot">{footer}</div>}
  </aside>
}

/** Where a screen without a side panel (a list) shows the help: under its 화면 머리, only while the help is open. */
export function HelpSlot() {
  const help = useHelp()
  const addHost = help?.addHost
  useEffect(() => addHost?.(), [addHost])
  return help?.open ? <HelpPanel /> : null
}

/** The help alone in a side panel: in a HelpSlot, or the shell's for a screen that has neither. */
export function HelpPanel() {
  return <aside className="side-panel" aria-label="도움말"><div className="side-panel-body"><HelpContent /></div></aside>
}
