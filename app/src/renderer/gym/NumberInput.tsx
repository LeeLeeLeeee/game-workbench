// A number field that commits on Enter, on leaving it, or after a pause while the typed value is in range.
import { useEffect, useRef, useState, type Ref } from 'react'

/** A typed number in range is committed after this pause too, not only on Enter or leaving the field. */
const NUMBER_PAUSE_MS = 400

export function NumberInput({ id, value, min, max, label, disabled, onCommit, inputRef }: {
  id?: string; value: number; min: number; max: number; label: string; disabled?: boolean; onCommit: (value: number) => void
  /** The input element, for a caller that moves the focus to it. */
  inputRef?: Ref<HTMLInputElement>
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(pause.current), [])
  const commit = (text: string): void => {
    clearTimeout(pause.current)
    const number = Number(text)
    setDraft(null)
    if (text.trim() === '' || !Number.isFinite(number)) return
    const next = Math.round(Math.max(min, Math.min(max, number)))
    if (next === value) return
    onCommit(next)
  }
  const typed = (text: string): void => {
    setDraft(text)
    clearTimeout(pause.current)
    const number = Number(text)
    // A value out of range waits for Enter or leaving the field, which clamp it (no jump while typing past a minimum).
    if (text.trim() === '' || !Number.isFinite(number) || number < min || number > max) return
    pause.current = setTimeout(() => commit(text), NUMBER_PAUSE_MS)
  }
  return <input ref={inputRef} id={id} className="input fx-num" type="number" min={min} max={max} aria-label={label} disabled={disabled} value={draft ?? String(value)}
    onChange={(event) => typed(event.target.value)} onBlur={(event) => commit(event.target.value)}
    onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) commit(event.currentTarget.value) }} />
}
