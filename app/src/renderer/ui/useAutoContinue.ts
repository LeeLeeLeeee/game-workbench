import { useEffect, useState } from 'react'
import type { AgentSettingsView } from '../../shared/agents'

/** 확정하면 자동으로 이어서 실행 (설정 › 에이전트), read when the screen opens and again whenever 설정 saves; off until known. */
export function useAutoContinue(): boolean {
  const [auto, setAuto] = useState(false)
  useEffect(() => {
    let initial = true
    window.wb.getAgentSettings().then((view) => { if (initial) setAuto(view.settings.autoContinue) }, () => undefined)
    const saved = (e: Event): void => { initial = false; setAuto((e as CustomEvent<AgentSettingsView>).detail.settings.autoContinue) }
    window.addEventListener('agent-settings-saved', saved)
    return () => { initial = false; window.removeEventListener('agent-settings-saved', saved) }
  }, [])
  return auto
}
