import { useState } from 'react'

/** Words on the picture: pressed, they are typed right there. */
export function Words({ value, empty, label, most, className, locked, onValue }: { value: string; empty?: string; label: string; most: number; className: string; locked: boolean; onValue: (value: string) => void }) {
  const [typing, setTyping] = useState(false)
  if (!typing) return <button type="button" className={className} data-empty={!value || undefined} disabled={locked} title={`${label} · 눌러서 고치기`} onClick={() => setTyping(true)}>{value || empty}</button>
  const finish = (text: string): void => { setTyping(false); const next = text.trim(); if (next !== value && (next || empty)) onValue(next) }
  return <input className={`${className} ss-typing`} aria-label={label} defaultValue={value} maxLength={most} autoFocus onFocus={(event) => event.target.select()} onBlur={(event) => finish(event.target.value)}
    onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); if (event.key === 'Escape') setTyping(false) }} />
}
