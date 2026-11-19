import { useEffect, useState } from 'react'

/** 확정하면 자동으로 이어서 실행 (설정 › 에이전트), read when the screen opens; off until known. */
export function useAutoContinue(): boolean {
  const [auto, setAuto] = useState(false)
  useEffect(() => {
    let alive = true
    window.wb.getAgentSettings().then((view) => { if (alive) setAuto(view.settings.autoContinue) }, () => undefined)
    return () => { alive = false }
  }, [])
  return auto
}
