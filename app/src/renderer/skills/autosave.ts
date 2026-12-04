import { useEffect, useRef, useState } from 'react'
import type { PlaySaveResult } from '../../shared/types'
import { errorText } from '../input'

export type SaveState = { kind: 'saved' } | { kind: 'saving' } | { kind: 'invalid'; count: number } | { kind: 'error'; message: string }

const DELAY_MS = 400

/**
 * 값 직접 고치기 saves by itself (Skill.dc.html shows only 저장됨). A valid change says 저장 중 at once and is written
 * shortly after the last edit; one with problems waits and says how many. Saves run one at a time, the newest last,
 * and leaving the screen before the delay writes the last valid value right away.
 */
export function useAutosave(version: string, dirty: boolean, problems: number, save: () => Promise<PlaySaveResult>): SaveState {
  const [state, setState] = useState<SaveState>({ kind: 'saved' })
  const latest = useRef(save)
  latest.current = save
  const run = useRef({ waiting: false, busy: false, again: false, mounted: true })

  const start = (): void => {
    const now = run.current
    now.waiting = false
    if (now.busy) { now.again = true; return }
    now.busy = true
    const done = (next: SaveState): void => {
      now.busy = false
      if (now.again) { now.again = false; start(); return }
      if (now.mounted) setState(next)
    }
    latest.current().then((result) => done(result.ok ? { kind: 'saved' } : { kind: 'error', message: result.message }),
      (e: unknown) => done({ kind: 'error', message: errorText(e) }))
  }

  useEffect(() => {
    const now = run.current
    // Back to the saved value while a write is still out: it is not saved until that write (and the one after it) lands.
    if (!dirty) { now.waiting = false; setState((current) => now.busy ? { kind: 'saving' } : current.kind === 'error' ? current : { kind: 'saved' }); return }
    if (problems > 0) { now.waiting = false; setState({ kind: 'invalid', count: problems }); return }
    now.waiting = true
    setState({ kind: 'saving' })
    const timer = setTimeout(start, DELAY_MS)
    return () => clearTimeout(timer)
  }, [version, dirty, problems])

  // Leaving (뒤로 가기, another skill): the edit still waiting for its delay is written now.
  useEffect(() => {
    run.current.mounted = true
    return () => {
      run.current.mounted = false
      if (run.current.waiting) start()
    }
  }, [])
  return state
}

export const saveText = (state: SaveState): string =>
  state.kind === 'saving' ? '저장 중…' : state.kind === 'invalid' ? `저장 안 됨 · 문제 ${state.count}개` : state.kind === 'error' ? `저장 실패 · ${state.message}` : '저장됨'
