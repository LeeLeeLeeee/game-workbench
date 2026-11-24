import { useId, useState } from 'react'

interface NumFieldProps {
  label: string
  value: number
  step: number
  /** The label is read out only (the slider beside it shows it). */
  quiet?: boolean
  disabled?: boolean
  onCommit: (n: number) => void
}

/**
 * A number that is applied on Enter or when the field loses focus (not on every typed key); the ↑/↓ keys and the
 * field's own arrows apply at once.
 */
export function NumField({ label, value, step, quiet, disabled, onCommit }: NumFieldProps) {
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const send = (raw: string): void => {
    setText(null)
    const n = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(n) || n === value) return
    onCommit(n)
  }
  const commit = (): void => {
    if (text !== null) send(text)
  }
  const stepBy = (sign: 1 | -1): void => {
    const now = Number(text ?? value)
    send(String(Math.round(((Number.isFinite(now) ? now : value) + sign * step) * 100) / 100))
  }
  return (
    <div className="mk-num">
      {!quiet && <label htmlFor={id}>{label}</label>}
      <input
        id={id}
        className="input mono"
        type="number"
        step={step}
        aria-label={quiet ? label : undefined}
        disabled={disabled}
        value={text ?? String(value)}
        onChange={(e) => {
          // The field's own arrows come without typing (no inputType): applied at once.
          const typed = e.nativeEvent instanceof InputEvent && e.nativeEvent.inputType !== ''
          if (typed) setText(e.target.value)
          else send(e.target.value)
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault()
          stepBy(e.key === 'ArrowUp' ? 1 : -1)
        }}
      />
    </div>
  )
}

/** The bone name, renamed on Enter or when the field loses focus. */
export function NameField({ value, onCommit }: { value: string; onCommit: (name: string) => void }) {
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const commit = (): void => {
    if (text === null) return
    setText(null)
    if (text !== value) onCommit(text)
  }
  return (
    <div className="mk-num">
      <label htmlFor={id}>이름 (영문 · 파일에 쓰는 이름)</label>
      <input
        id={id}
        className="input mono"
        value={text ?? value}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
      />
    </div>
  )
}
