/** Count chip (sidebar 남은 일, section counts). Not a status. */
export function Chip({ count, label }: { count: number; label?: string }) {
  return (
    <span className="chip-count" aria-label={label}>
      {count}
    </span>
  )
}

/** Monospace value-name chip (항목 구성 › 확인 값). */
export function ValueChip({ children }: { children: string }) {
  return <span className="chip-value">{children}</span>
}
