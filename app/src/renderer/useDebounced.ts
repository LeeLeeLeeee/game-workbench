import { useCallback, useEffect, useRef } from 'react'

type Job = () => Promise<unknown>

const DELAY_MS = 400

/** Saves on input without a save button: runs the latest scheduled job after 400 ms of quiet. Pending work runs on unmount. */
export function useDebounced() {
  const pending = useRef<{ timer: number; run: Job } | null>(null)

  const cancel = useCallback((): void => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
  }, [])

  const flush = useCallback((): Promise<unknown> => {
    const job = pending.current
    if (!job) return Promise.resolve()
    cancel()
    return job.run()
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
