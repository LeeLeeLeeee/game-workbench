import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'

/** Guide topics the full guide can open at (guide/GuideDialog.tsx TOPICS). */
export type GuideTopic = 'start' | 'make' | 'motion' | 'skill' | 'gym' | 'ai' | 'help'

/** What the "?" in the top menu shows for the screen: the sentences moved off the screen, and where the full guide opens. */
export interface ScreenHelp { items: readonly string[]; topic: GuideTopic }

interface HelpState {
  open: boolean
  toggle: () => void
  close: () => void
  /** The screen's own help, or the menu's default when the screen gives none. */
  help: ScreenHelp
  setScreenHelp: (help: ScreenHelp | null) => void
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
  const [screen, setScreen] = useState<ScreenHelp | null>(null)
  const [hosts, setHosts] = useState(0)
  const toggle = useCallback(() => setOpen((value) => !value), [])
  const close = useCallback(() => setOpen(false), [])
  const addHost = useCallback(() => {
    setHosts((count) => count + 1)
    return () => setHosts((count) => count - 1)
  }, [])
  return useMemo(() => ({ open, toggle, close, help: screen ?? fallback, setScreenHelp: setScreen, hosts, addHost, openGuide }),
    [open, toggle, close, screen, fallback, hosts, addHost, openGuide])
}

export function useHelp(): HelpState | null {
  return useContext(HelpContext)
}

/** A screen's help sentences, shown while the screen is open. Pass a module constant (or a memoised object). */
export function useScreenHelp(help: ScreenHelp): void {
  const state = useHelp()
  const set = state?.setScreenHelp
  useEffect(() => {
    if (!set) return
    set(help)
    return () => set(null)
  }, [set, help])
}

/** The help shown inside a side panel. */
export function HelpContent() {
  const state = useHelp()
  if (!state) return null
  return <section className="help" aria-label="이 화면 도움말">
    <div className="help-head">
      <h2 className="side-panel-title">이 화면 도움말</h2>
      <Button variant="icon" aria-label="도움말 닫기" icon={<Icon name="close" />} onClick={state.close} />
    </div>
    {state.help.items.map((item) => <p key={item}>{item}</p>)}
    <div><Button onClick={() => state.openGuide(state.help.topic)}>전체 가이드 열기</Button></div>
  </section>
}
