import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'

/** Guide topics the full guide can open at (guide/GuideDialog.tsx TOPICS). */
export type GuideTopic = 'start' | 'make' | 'room' | 'motion' | 'skill' | 'gym' | 'ai' | 'help'

/** What the "?" in the top menu shows for the screen: the sentences moved off the screen, and where the full guide opens. */
export interface ScreenHelp { items: readonly string[]; topic: GuideTopic }

interface HelpState {
  open: boolean
  /** `fromKeyboard`: the help takes the focus once open (its keys stay in it, U1 review). */
  toggle: (fromKeyboard?: boolean) => void
  close: () => void
  /** What the screen's parts gave (their sentences together; the guide topic of the last one, the screen opened last),
   *  or the menu's default when they gave none. */
  help: ScreenHelp
  /** One part's help under `id`; null removes it. */
  setScreenHelp: (id: string, help: ScreenHelp | null) => void
  /** Side panels on screen; with none the shell shows the help in a panel of its own. */
  hosts: number
  addHost: () => () => void
  openGuide: (topic: GuideTopic) => void
}

const HelpContext = createContext<HelpState | null>(null)
export const HelpProvider = HelpContext.Provider

/** The help state the shell owns (Main.dc.html: "?" turns the side panel into this screen's help). */
export function useHelpState(fallback: ScreenHelp, openGuide: (topic: GuideTopic) => void): HelpState {
  const [open, setOpen] = useState(false)
  /** Where the focus was when the help opened ("?" when clicked); it goes back there when the help closes. */
  const opener = useRef<HTMLElement | null>(null)
  /** Opened from the keyboard: the help's first button gets the focus when it appears. */
  const focusInside = useRef(false)
  const wasOpen = useRef(false)
  const [parts, setParts] = useState<readonly { id: string; help: ScreenHelp }[]>([])
  const [hosts, setHosts] = useState(0)
  const toggle = useCallback((fromKeyboard = false) => setOpen((value) => {
    // Nothing focused (the page itself): "?" is where the focus goes back.
    if (!value) opener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    focusInside.current = !value && fromKeyboard
    return !value
  }), [])
  useEffect(() => {
    if (!open || !focusInside.current) return
    focusInside.current = false
    document.querySelector<HTMLElement>('section.help button')?.focus()
  }, [open])
  const close = useCallback(() => setOpen(false), [])
  // The close button goes away with the help: without this the focus fell to the page, where the next Enter was the
  // screen's 확정 (U0 review P1).
  useEffect(() => {
    if (open || !wasOpen.current) { wasOpen.current = open; return }
    wasOpen.current = false
    const back = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('[aria-label="이 화면 도움말"]')
    const lost = document.activeElement === null || document.activeElement === document.body
    if (lost) back?.focus()
  }, [open])
  const addHost = useCallback(() => {
    setHosts((count) => count + 1)
    return () => setHosts((count) => count - 1)
  }, [])
  const setScreenHelp = useCallback((id: string, help: ScreenHelp | null) => setParts((list) => {
    if (help === null) return list.filter((part) => part.id !== id)
    return list.some((part) => part.id === id) ? list.map((part) => part.id === id ? { id, help } : part) : [...list, { id, help }]
  }), [])
  const help = useMemo<ScreenHelp>(() => parts.length === 0 ? fallback
    : { items: [...new Set(parts.flatMap((part) => part.help.items))], topic: parts[parts.length - 1].help.topic }, [parts, fallback])
  return useMemo(() => ({ open, toggle, close, help, setScreenHelp, hosts, addHost, openGuide }),
    [open, toggle, close, help, setScreenHelp, hosts, addHost, openGuide])
}

export function useHelp(): HelpState | null {
  return useContext(HelpContext)
}

/**
 * Sentences a screen (or one of its parts) moved into "?", shown while it is open; parts on screen together add theirs
 * up. Pass a module constant or a memoised object.
 */
export function useScreenHelp(help: ScreenHelp): void {
  const state = useHelp()
  const set = state?.setScreenHelp
  const id = useId()
  useEffect(() => { set?.(id, help) }, [set, id, help])
  useEffect(() => () => set?.(id, null), [set, id])
}

/** The help shown inside a side panel. */
export function HelpContent() {
  const state = useHelp()
  if (!state) return null
  // Keys typed in the help stay in it (1, R, Enter would pick or ask on the screen behind); Esc closes it.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    event.stopPropagation()
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
    state.close()
  }
  return <section className="help" aria-label="이 화면 도움말" onKeyDown={onKeyDown}>
    <div className="help-head">
      <h2 className="side-panel-title">이 화면 도움말</h2>
      <Button variant="icon" style={{ minWidth: 36, minHeight: 36 }} aria-label="도움말 닫기" icon={<Icon name="close" />} onClick={state.close} />
    </div>
    {state.help.items.map((item) => <p key={item}>{item}</p>)}
    <div><Button style={{ minHeight: 36 }} onClick={() => state.openGuide(state.help.topic)}>사용자 가이드 열기</Button></div>
  </section>
}
