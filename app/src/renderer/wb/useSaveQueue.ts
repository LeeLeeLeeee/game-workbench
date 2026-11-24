import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText } from '../input'

type Job = () => Promise<unknown>

const DELAY_MS = 400

/** idle until the first edit; saving while one waits or runs; then saved, or error with why the last save failed. */
export type SaveQueueState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; message: string }

/**
 * Saves on input without a save button: runs the latest scheduled job after 400 ms of quiet. Pending work runs on unmount.
 * Jobs run one after another, and flush resolves once the last one (pending or already running) is done.
 */
export function useSaveQueue() {
  const pending = useRef<{ timer: number; run: Job } | null>(null)
  const running = useRef<Promise<unknown>>(Promise.resolve())
  const mounted = useRef(true)
  const [state, setState] = useState<SaveQueueState>({ kind: 'idle' })

  const cancel = useCallback((): void => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
  }, [])

  const flush = useCallback((): Promise<unknown> => {
    const job = pending.current
    if (!job) return running.current
    cancel()
    const done = running.current.then(job.run, job.run)
    running.current = done
    // The state follows the last job once nothing else waits or runs after it.
    const settle = (next: SaveQueueState): void => {
      if (mounted.current && running.current === done && pending.current === null) setState(next)
    }
    done.then(() => settle({ kind: 'saved' }), (e: unknown) => settle({ kind: 'error', message: errorText(e) }))
    return done
  }, [cancel])

  const schedule = useCallback(
    (run: Job): void => {
      cancel()
      pending.current = { run, timer: window.setTimeout(() => void flush(), DELAY_MS) }
      setState((s) => (s.kind === 'saving' ? s : { kind: 'saving' }))
    },
    [cancel, flush]
  )

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      void flush()
    }
  }, [flush])

  return { schedule, flush, state }
}
