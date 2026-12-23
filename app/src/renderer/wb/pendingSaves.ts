import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'

type Flush = () => Promise<unknown>

const pending = new Set<Flush>()

/** `flush` sends what is not saved yet and resolves once it is done; returns how to take it off the list. */
export function registerPendingSave(flush: Flush): () => void {
  pending.add(flush)
  return () => { pending.delete(flush) }
}

const typing = new Set<() => void>()

/** `commit` hands a value still being typed to its screen; returns how to take it off the list. */
export function registerTyping(commit: () => void): () => void {
  typing.add(commit)
  return () => { typing.delete(commit) }
}

/** Sends every edit not saved yet and waits. A save that fails holds nobody up: its own screen says why. */
export async function flushPendingSaves(): Promise<void> {
  // The screens take the typed values and render first, so their saves carry them.
  if (typing.size > 0) flushSync(() => { for (const commit of typing) commit() })
  await Promise.allSettled([...pending].map((flush) => flush()))
}

/** Registers a screen's saves. Leaving sends what waits, and it stays on the list until that is done. */
export function usePendingSave(flush: Flush): void {
  const latest = useRef(flush)
  latest.current = flush
  useEffect(() => {
    const send = (): Promise<unknown> => latest.current()
    const done = registerPendingSave(send)
    return () => { void send().then(done, done) }
  }, [])
}

declare global {
  interface Window {
    /** The main process runs this before the window closes or the app quits, and waits (a few seconds at most). */
    wbFlushSaves?: () => Promise<void>
  }
}
if (typeof window !== 'undefined') window.wbFlushSaves = flushPendingSaves
