import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeScope, WorkbenchApi } from '../../shared/types'
import { errorText } from '../input'
import { useWb } from './WorkbenchClientContext'

export interface WorkbenchQuery<T> {
  /** The last value read; kept while a newer read runs or fails. Null until the first read lands. */
  data: T | null
  loading: boolean
  /** Why the last read failed; cleared by the next read that lands. */
  error: string | null
  reload: () => void
}

/**
 * Reads from the app and reads again when `deps` change, when `reload` is called, or when the app reports a change of
 * one of `scopes` in `gameId`. One read runs at a time: asks that arrive meanwhile run once more after it, and only that
 * newest read lands. Nothing lands after the deps change or the screen closes.
 */
export function useWorkbenchQuery<T>(
  fetcher: (wb: WorkbenchApi) => Promise<T>,
  deps: readonly unknown[],
  opts: { gameId?: string | null; scopes?: readonly ChangeScope[] } = {}
): WorkbenchQuery<T> {
  const wb = useWb()
  const [state, setState] = useState<Omit<WorkbenchQuery<T>, 'reload'>>({ data: null, loading: true, error: null })
  const latest = useRef(fetcher)
  latest.current = fetcher
  const ask = useRef<() => void>(() => undefined)
  const scopes = opts.scopes ?? []
  const scopeKey = scopes.join(',')
  const gameId = opts.gameId

  useEffect(() => {
    let alive = true, busy = false, again = false
    const run = async (): Promise<void> => {
      if (busy) { again = true; return }
      busy = true
      setState((s) => (s.loading ? s : { ...s, loading: true }))
      for (;;) {
        again = false
        let landed: { value: T } | { problem: string }
        try { landed = { value: await latest.current(wb) } } catch (e) { landed = { problem: errorText(e) } }
        if (!alive) return
        if (again) continue
        busy = false
        setState((s) => ('value' in landed ? { data: landed.value, loading: false, error: null } : { data: s.data, loading: false, error: landed.problem }))
        return
      }
    }
    ask.current = () => void run()
    void run()
    const watched = scopeKey === '' ? [] : scopeKey.split(',')
    const off = watched.length === 0 ? () => undefined : wb.onChanged((event) => { if (event.gameId === gameId && watched.includes(event.scope)) void run() })
    return () => { alive = false; ask.current = () => undefined; off() }
  }, [wb, gameId, scopeKey, ...deps])

  const reload = useCallback(() => ask.current(), [])
  return { ...state, reload }
}
