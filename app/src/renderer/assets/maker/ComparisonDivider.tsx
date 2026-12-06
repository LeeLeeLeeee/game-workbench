import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

interface ComparisonDividerProps {
  split: number
  setSplit: (value: number) => void
  leftLabel: string
  actual?: boolean
  onDragStart?: () => void
}

export function ComparisonDivider({ split, setSplit, leftLabel, actual, onDragStart }: ComparisonDividerProps) {
  const dividerDrag = useRef<{ id: number; before: number } | null>(null)
  const slide = (value: number) => setSplit(Math.max(0, Math.min(100, Math.round(value))))
  const dragSplit = (e: PointerEvent<HTMLDivElement>) => {
    if (dividerDrag.current?.id !== e.pointerId) return
    const box = e.currentTarget.parentElement?.getBoundingClientRect()
    if (!box?.width) return
    slide(100 * (e.clientX - box.left) / box.width)
  }
  const cancelSplit = (divider: HTMLDivElement, pointerId: number) => {
    const drag = dividerDrag.current
    if (drag?.id !== pointerId) return
    dividerDrag.current = null
    setSplit(drag.before)
    if (divider.hasPointerCapture(pointerId)) divider.releasePointerCapture(pointerId)
  }
  const keySplit = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && dividerDrag.current) {
      e.stopPropagation()
      cancelSplit(e.currentTarget, dividerDrag.current.id)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      return
    }
    const value = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: 0, End: 100 }[e.key]
    if (value === undefined) return
    e.preventDefault()
    slide(value)
  }

  return <div className="mk-split-divider" data-actual={actual || undefined}
    role="slider" aria-label="비교 분할선" aria-valuemin={0} aria-valuemax={100}
    aria-valuenow={split} aria-valuetext={`${leftLabel} ${split}%`} tabIndex={0} style={{ left: `${split}%` }}
    onKeyDown={keySplit} onPointerDown={(e) => {
      e.stopPropagation()
      if (e.button !== 0 || dividerDrag.current) return
      onDragStart?.()
      dividerDrag.current = { id: e.pointerId, before: split }
      e.currentTarget.focus({ preventScroll: true })
      e.currentTarget.setPointerCapture(e.pointerId)
    }} onPointerMove={dragSplit} onPointerUp={(e) => {
      if (dividerDrag.current?.id === e.pointerId) dividerDrag.current = null
    }} onPointerCancel={(e) => cancelSplit(e.currentTarget, e.pointerId)}
    onLostPointerCapture={(e) => cancelSplit(e.currentTarget, e.pointerId)}
    onDoubleClick={(e) => e.stopPropagation()}>
    <span aria-hidden="true">‹ ›</span>
  </div>
}
