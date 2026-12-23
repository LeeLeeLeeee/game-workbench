// A number field that commits on Enter, on leaving it, or after a pause while the typed value is in range.
import { useEffect, useRef, useState, type Ref } from 'react'
import { registerTyping } from '../wb/pendingSaves'

/** A typed number in range is committed after this pause too, not only on Enter or leaving the field. */
const NUMBER_PAUSE_MS = 400

export function NumberInput({ id, value, min, max, label, disabled, fractional, commitUnchanged, onCommit, inputRef }: {
  id?: string; value: number; min: number; max: number; label: string; disabled?: boolean; fractional?: boolean; commitUnchanged?: boolean; onCommit: (value: number) => void
  /** The input element, for a caller that moves the focus to it. */
  inputRef?: Ref<HTMLInputElement>
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const commit = (text: string, edited = draft !== null): void => {
    clearTimeout(pause.current)
    waiting.current = null
    const number = Number(text)
    setDraft(null)
    if (text.trim() === '' || !Number.isFinite(number)) return
    const clamped = Math.max(min, Math.min(max, number))
    const next = fractional ? clamped : Math.round(clamped)
    if (next === value && !(commitUnchanged && edited)) return
    onCommit(next)
  }
  // The value typed and still in its pause, and this render's commit: another value may have changed meanwhile.
  const waiting = useRef<string | null>(null)
  const latest = useRef(commit)
  latest.current = commit
  const send = (): void => { if (waiting.current !== null) latest.current(waiting.current, true) }
  useEffect(() => {
    const done = registerTyping(send)
    return () => { done(); send() }
  }, [])
  const typed = (text: string): void => {
    setDraft(text)
    clearTimeout(pause.current)
    waiting.current = null
    const number = Number(text)
    // A value out of range waits for Enter or leaving the field, which clamp it (no jump while typing past a minimum).
    if (text.trim() === '' || !Number.isFinite(number) || number < min || number > max) return
    waiting.current = text
    pause.current = setTimeout(send, NUMBER_PAUSE_MS)
  }
  return <input ref={inputRef} id={id} className="input fx-num" type="number" min={min} max={max} step={fractional ? 'any' : undefined} aria-label={label} disabled={disabled} value={draft ?? String(value)}
    onChange={(event) => typed(event.target.value)} onBlur={(event) => commit(event.target.value)}
    onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) commit(event.currentTarget.value) }} />
}
