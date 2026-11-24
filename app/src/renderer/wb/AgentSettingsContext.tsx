import { createContext, useContext, useEffect, useState } from 'react'
import type { AgentSettingsView } from '../../shared/agents'

type Listener = (view: AgentSettingsView) => void

/**
 * 설정 › 에이전트 between screens without window events: 설정 reports a save, screens that show where a run goes (or
 * whether 확정 continues by itself) follow it, and 바꾸기 opens 설정 on the 에이전트 part. App provides the opener.
 */
export interface AgentSettingsHub {
  /** 설정 saved this view. */
  saved: (view: AgentSettingsView) => void
  /** Called with each saved view; returns the unsubscribe. */
  subscribe: (listener: Listener) => () => void
  openAgentSettings: () => void
}

export function createAgentSettingsHub(openAgentSettings: () => void = () => undefined): AgentSettingsHub {
  const listeners = new Set<Listener>()
  return {
    saved: (view) => { for (const listener of [...listeners]) listener(view) },
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    openAgentSettings
  }
}

export const AgentSettingsContext = createContext<AgentSettingsHub>(createAgentSettingsHub())

export const useAgentSettingsHub = (): AgentSettingsHub => useContext(AgentSettingsContext)

/**
 * The agent settings as this screen last saw them: read when it opens, then each save from 설정. A save that lands
 * before the first read answers wins. Null until known.
 */
export function useAgentSettings(): AgentSettingsView | null {
  const hub = useAgentSettingsHub()
  const [view, setView] = useState<AgentSettingsView | null>(null)
  useEffect(() => {
    let initial = true
    window.wb.getAgentSettings().then((value) => { if (initial) setView(value) }, () => undefined)
    const unsubscribe = hub.subscribe((value) => { initial = false; setView(value) })
    return () => { initial = false; unsubscribe() }
  }, [hub])
  return view
}
