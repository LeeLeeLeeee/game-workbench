import { useCallback, useEffect, useRef } from 'react'

type Job = () => Promise<unknown>

const DELAY_MS = 400

/**
 * Saves on input without a save button: runs the latest scheduled job after 400 ms of quiet. Pending work runs on unmount.
 * Jobs run one after another, and flush resolves once the last one (pending or already running) is done.
 */
export function useDebounced() {
  const pending = useRef<{ timer: number; run: Job } | null>(null)
  const running = useRef<Promise<unknown>>(Promise.resolve())

  const cancel = useCallback((): void => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
  }, [])

  const flush = useCallback((): Promise<unknown> => {
    const job = pending.current
    if (!job) return running.current
    cancel()
    running.current = running.current.then(job.run, job.run)
    return running.current
  }, [cancel])

  const schedule = useCallback(
    (run: Job): void => {
      cancel()
      pending.current = { run, timer: window.setTimeout(() => void flush(), DELAY_MS) }
    },
    [cancel, flush]
  )

  useEffect(() => () => void flush(), [flush])

  return { schedule, flush }
}
