import { useEffect, useState } from 'react'
import { agentTargetKey, type AgentRunView, type AgentTarget } from '../../shared/agents'

/** The running or last app-launched run of a target, kept current by onAgentRun; survives leaving the screen (main keeps it). */
export function useAgentRun(target: AgentTarget): AgentRunView | null {
  const key = agentTargetKey(target)
  const [run, setRun] = useState<AgentRunView | null>(null)
  useEffect(() => {
    let alive = true
    let heard = false
    setRun(null)
    const off = window.wb.onAgentRun((next) => {
      if (next.key !== key) return
      heard = true
      setRun(next)
    })
    window.wb.agentRunGet(target).then((first) => { if (alive && !heard) setRun(first) }, () => undefined)
    return () => {
      alive = false
      off()
    }
    // The key identifies the target: a new object for the same target must not reload.
  }, [key])
  return run
}

/** Whole minutes since `from`, refreshed every 15 s while `ticking`. */
export function useMinutesSince(from: string | null, ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    if (!ticking) return
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [ticking, from])
  return from === null ? 0 : Math.max(0, Math.floor((now - Date.parse(from)) / 60_000))
}
