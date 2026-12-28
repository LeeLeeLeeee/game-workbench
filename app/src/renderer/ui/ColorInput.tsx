import { useEffect, useRef, useState } from 'react'

/** React's onChange comes at every step of a drag in the color window; the browser's own change event once, when it closes. */
export function ColorInput({ value, change, disabled }: { value: string; change: (color: string) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const keep = useRef(change)
  keep.current = change
  useEffect(() => {
    const node = input.current
    if (!node) return
    const done = () => { keep.current(node.value); setDraft(null) }
    node.addEventListener('change', done)
    return () => node.removeEventListener('change', done)
  }, [])
  return <input ref={input} type="color" disabled={disabled} value={draft ?? value} onChange={event => setDraft(event.target.value)} />
}
