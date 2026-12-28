import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { registerTyping } from '../../wb/pendingSaves'

export interface DragHandlers {
  move?: (dx: number, dy: number, event: PointerEvent) => void
  /** After a move; `cancelled` when the pointer was taken away. */
  end?: (event: PointerEvent, cancelled: boolean) => void
  click?: () => void
}

/** Follows the pointer from here. Under 4px of travel it counts as a press. */
export function drag(start: ReactPointerEvent, { move, end, click }: DragHandlers): void {
  if (start.button !== 0) return
  start.stopPropagation()
  const { clientX, clientY, pointerId } = start
  let moved = false
  const onMove = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) return
    const dx = event.clientX - clientX, dy = event.clientY - clientY
    if (!moved && Math.hypot(dx, dy) < 4) return
    moved = true
    move?.(dx, dy, event)
  }
  const finish = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) return
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', finish)
    if (moved) end?.(event, event.type === 'pointercancel')
    else if (event.type === 'pointerup') click?.()
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', finish)
}

/** Arrow keys on a handle; Shift goes five times as far. */
export const arrowKeys = (go: (dx: number, dy: number) => void) => (event: ReactKeyboardEvent): void => {
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
  if (!way || event.metaKey || event.ctrlKey || event.altKey) return
  event.preventDefault()
  event.stopPropagation()
  const times = event.shiftKey ? 5 : 1
  go(way[0] * times, way[1] * times)
}

export interface PopState { x: number; y: number; above?: boolean; landing?: boolean; label: string; content: ReactNode }

/** The few things that can be done with what was pressed, next to it. Esc closes it and gives the focus back. */
export function Pop({ pop, onClose }: { pop: PopState; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [opener] = useState(() => document.activeElement)
  useLayoutEffect(() => {
    const node = box.current, host = node?.offsetParent
    if (!node || !host) return
    const area = host.getBoundingClientRect()
    const left = Math.max(8, Math.min(area.width - node.offsetWidth - 8, pop.x - area.left - (pop.landing ? 0 : node.offsetWidth / 2)))
    const top = pop.y - area.top - (pop.above ? node.offsetHeight : 0)
    node.style.left = `${left}px`
    node.style.top = `${Math.max(8, Math.min(area.height - node.offsetHeight - 8, top))}px`
  }, [pop])
  useEffect(() => {
    if (opener instanceof HTMLElement && opener.matches(':focus-visible')) box.current?.querySelector('button')?.focus()
    const away = (event: PointerEvent): void => { if (!box.current?.contains(event.target as Node)) onClose() }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [opener, onClose])
  return <div ref={box} className="cs-pop" data-land={pop.landing || undefined} role="dialog" aria-label={pop.label} onKeyDown={(event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onClose()
    if (opener instanceof HTMLElement) opener.focus()
  }}>{pop.content}</div>
}

/** A number on the picture: pressed, it is typed right there. */
export function StageNumber({ text, value, label, className, plain, onValue }: {
  text: string; value: number; label: string; className?: string; plain?: boolean; onValue: (value: number) => void
}) {
  const [typing, setTyping] = useState(false)
  /** Typed or given up by key: the keys go on from here, such as Escape in a pop. */
  const byKey = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const finish = (raw: string): void => {
    setTyping(false)
    const next = Number.parseFloat(raw)
    if (Number.isFinite(next) && next !== value) onValue(next)
  }
  const latest = useRef(finish)
  latest.current = finish
  // Quitting while it is typed keeps the number.
  useEffect(() => typing ? registerTyping(() => { if (input.current) latest.current(input.current.value) }) : undefined, [typing])
  if (!typing) return <button type="button" autoFocus={byKey.current} className={`cs-num ${className ?? ''}`} data-plain={plain || undefined} aria-label={`${label} ${text}, 눌러서 숫자 치기`} onClick={() => { byKey.current = false; setTyping(true) }}>{text}</button>
  return <input ref={input} className={`cs-type ${className ?? ''}`} aria-label={label} inputMode="decimal" defaultValue={value} autoFocus onFocus={(event) => event.target.select()}
    onPointerDown={(event) => event.stopPropagation()} onBlur={(event) => finish(event.target.value)}
    onKeyDown={(event) => {
      event.stopPropagation()
      // Enter must not press the button that takes the focus.
      if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); byKey.current = true }
      if (event.key === 'Enter') finish(event.currentTarget.value)
      if (event.key === 'Escape') setTyping(false)
    }} />
}
