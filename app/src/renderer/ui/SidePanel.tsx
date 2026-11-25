import { useEffect, type ReactNode } from 'react'
import { HelpContent, useHelp } from './help'
import './layout.css'

/**
 * 옆 패널 (Main.dc.html): what to check, values and notes. The only scrolling area of a work screen; `footer` stays
 * fixed at the bottom (다시 요청). The top menu's "?" shows this screen's help here, keeping the panel's own content.
 */
export function SidePanel({ label, children, footer, wide = false }: {
  label: string; children: ReactNode; footer?: ReactNode
  /** 380px instead of 360px (스킬 화면). */
  wide?: boolean
}) {
  const help = useHelp()
  const addHost = help?.addHost
  useEffect(() => addHost?.(), [addHost])
  const showHelp = help?.open ?? false
  return <aside className={wide ? 'side-panel side-panel-wide' : 'side-panel'} aria-label={label}>
    <div className="side-panel-body" hidden={showHelp}>{children}</div>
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
