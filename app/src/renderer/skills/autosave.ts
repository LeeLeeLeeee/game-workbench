import { useEffect, useRef, useState } from 'react'
import type { PlaySaveResult } from '../../shared/types'
import { errorText } from '../input'
import { usePendingSave } from '../wb/pendingSaves'

export type SaveState = { kind: 'saved' } | { kind: 'saving' } | { kind: 'invalid'; count: number } | { kind: 'error'; message: string }

const DELAY_MS = 400

/**
 * 값 직접 고치기 saves by itself (Skill.dc.html shows only 저장됨). A valid change says 저장 중 at once and is written
 * shortly after the last edit; one with problems waits and says how many. Saves run one at a time, the newest last,
 * and leaving the screen before the delay, or after a save that failed, writes the last valid value right away.
 */
export function useAutosave(version: string, dirty: boolean, problems: number, save: () => Promise<PlaySaveResult>): SaveState {
  const [state, setState] = useState<SaveState>({ kind: 'saved' })
  const latest = useRef(save)
  latest.current = save
  const run = useRef({ waiting: false, busy: false, again: false, failed: false, mounted: true, done: Promise.resolve() })

  const write = async (): Promise<void> => {
    const now = run.current
    let next: SaveState
    do {
      now.again = false
      next = await latest.current().then((result): SaveState => result.ok ? { kind: 'saved' } : { kind: 'error', message: result.message },
        (e: unknown): SaveState => ({ kind: 'error', message: errorText(e) }))
    } while (now.again)
    now.busy = false
    now.failed = next.kind === 'error'
    if (now.mounted) setState(next)
  }
  const start = (): Promise<void> => {
    const now = run.current
    now.waiting = false
    if (now.busy) { now.again = true; return now.done }
    now.busy = true
    now.done = write()
    return now.done
  }

  useEffect(() => {
    const now = run.current
    // Back to the saved value while a write is still out: it is not saved until that write (and the one after it) lands.
    if (!dirty) { now.waiting = false; now.failed = false; setState((current) => now.busy ? { kind: 'saving' } : current.kind === 'error' ? current : { kind: 'saved' }); return }
    if (problems > 0) { now.waiting = false; now.failed = false; setState({ kind: 'invalid', count: problems }); return }
    now.waiting = true
    setState({ kind: 'saving' })
    const timer = setTimeout(() => { if (now.waiting) void start() }, DELAY_MS)
    return () => clearTimeout(timer)
  }, [version, dirty, problems])

  useEffect(() => {
    run.current.mounted = true
    return () => { run.current.mounted = false }
  }, [])
  usePendingSave(() => run.current.waiting || run.current.failed ? start() : run.current.done)
  return state
}

export const saveText = (state: SaveState): string =>
  state.kind === 'saving' ? '저장 중…' : state.kind === 'invalid' ? `저장 안 됨 · 문제 ${state.count}개` : state.kind === 'error' ? `저장 실패 · ${state.message}` : '저장됨'
