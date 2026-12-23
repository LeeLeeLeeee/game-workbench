import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText } from '../input'
import { usePendingSave } from './pendingSaves'

type Job = () => Promise<unknown>

const DELAY_MS = 400

/** idle until the first edit; saving while one waits or runs; then saved, or error with why the last save failed. */
export type SaveQueueState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; message: string }

/**
 * Saves on input without a save button: runs the latest scheduled job after 400 ms of quiet. Pending work runs on unmount.
 * Jobs run one after another, and flush resolves once the last one (pending or already running) is done. A failed job is
 * sent again by the next flush, unless a newer edit takes its place or `discard` gives it up.
 */
export function useSaveQueue() {
  const pending = useRef<{ timer: number; run: Job } | null>(null)
  const running = useRef<Promise<unknown>>(Promise.resolve())
  const failed = useRef<Job | null>(null)
  const mounted = useRef(true)
  const [state, setState] = useState<SaveQueueState>({ kind: 'idle' })

  const cancel = useCallback((): void => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
  }, [])

  const flush = useCallback((): Promise<unknown> => {
    const run = pending.current?.run ?? failed.current
    if (!run) return running.current
    cancel()
    failed.current = null
    const done = running.current.then(run, run)
    running.current = done
    done.catch(() => { if (running.current === done && pending.current === null) failed.current = run })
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
      failed.current = null
      pending.current = { run, timer: window.setTimeout(() => void flush(), DELAY_MS) }
      setState((s) => (s.kind === 'saving' ? s : { kind: 'saving' }))
    },
    [cancel, flush]
  )

  const discard = useCallback((): void => {
    cancel()
    failed.current = null
    running.current = running.current.catch(() => undefined)
  }, [cancel])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  usePendingSave(flush)

  return { schedule, flush, discard, state }
}
