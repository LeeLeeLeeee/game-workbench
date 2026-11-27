import { useEffect, useState } from 'react'
import { agentTargetKey, type AgentRunView, type AgentTarget } from '../../shared/agents'

/** The running or last app-launched run of a target, kept current by onAgentRun; survives leaving the screen (main keeps it). */
export function useAgentRun(target: AgentTarget): AgentRunView | null {
  return useAgentRunKnown(target).run
}

/** How soon a failed first read of a run is tried again. */
const READ_RETRY_MS = 2_000

/**
 * useAgentRun, and whether the first read (or an event) has answered: until then a run may be going (T7 review P2-2).
 * `recheckMs`: while the run reads as running, read it again this often; a run from before an app restart ends without
 * an event, and only a new read says so (T7 review P2-3).
 */
export function useAgentRunKnown(target: AgentTarget, recheckMs: number | null = null): { run: AgentRunView | null; known: boolean } {
  const key = agentTargetKey(target)
  const [state, setState] = useState<{ key: string; run: AgentRunView | null } | null>(null)
  useEffect(() => {
    let alive = true
    let heard = false
    setState(null)
    const off = window.wb.onAgentRun((next) => {
      if (next.key !== key) return
      heard = true
      setState({ key, run: next })
    })
    // A read that fails leaves the run unknown and is tried again (T7 re-review P3-2): "none" would let a review in.
    let retry: number | undefined
    const read = (): void => {
      window.wb.agentRunGet(target).then((first) => { if (alive && !heard) setState({ key, run: first }) },
        () => { if (alive && !heard) retry = window.setTimeout(read, READ_RETRY_MS) })
    }
    read()
    return () => {
      alive = false
      window.clearTimeout(retry)
      off()
    }
    // The key identifies the target: a new object for the same target must not reload.
  }, [key])
  const running = state?.key === key && state.run?.state === 'running'
  useEffect(() => {
    if (!running || recheckMs === null) return
    let alive = true
    const timer = window.setInterval(() => {
      window.wb.agentRunGet(target).then((next) => { if (alive && next?.key === key) setState({ key, run: next }) }, () => undefined)
    }, recheckMs)
    return () => { alive = false; window.clearInterval(timer) }
  }, [running, recheckMs, key])
  return state?.key === key ? { run: state.run, known: true } : { run: null, known: false }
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
