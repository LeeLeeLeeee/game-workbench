import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { StageBounds, StageBox } from '../../ui/StageOverlay'
import type { Point } from '../../../shared/maker/projection'

const GAP = 10

// Wrap the buttons at the wider side when the full panel cannot go above or below.
// On a narrow stage keep the details scrollable in the taller vertical gap.
function popupLayout(box: StageBox, size: StageBounds, bounds: StageBounds) {
  const across = Math.floor(Math.max(box.x, bounds.width - box.x - box.width) - GAP - 4)
  const vertical = Math.floor(Math.max(box.y, bounds.height - box.y - box.height) - GAP - 4)
  const sideFits = across >= 350 || (vertical < 80 && across >= 80)
  const maxWidth = sideFits && size.height > vertical ? Math.min(bounds.width - 8, across) : bounds.width - 8
  const maxHeight = !sideFits && vertical >= 80 ? Math.min(bounds.height - 8, vertical) : bounds.height - 8
  const [left, top] = besidePlace(box, { width: Math.min(size.width, maxWidth), height: Math.min(size.height, maxHeight) }, bounds)
  return { left, top, maxWidth, maxHeight }
}

export function popupPlace(box: StageBox, size: StageBounds, bounds: StageBounds, list?: StageBox | null) {
  const place = popupLayout(box, size, bounds)
  if (!list?.width || !list.height || place.top + size.height <= list.y) return place
  return popupLayout(box, size, { ...bounds, width: list.x })
}

/** Beside the picked thing: over it, else under it, else to its side; inside its top for one that fills the stage. */
function besidePlace(box: StageBox, { width, height }: StageBounds, bounds: StageBounds): Point {
  const inside = (value: number, size: number, limit: number) => Math.max(4, Math.min(value, limit - size - 4))
  const left = inside(box.x + box.width / 2 - width / 2, width, bounds.width)
  if (box.y - GAP - height >= 4) return [left, Math.min(box.y - GAP, bounds.height - 4) - height]
  if (box.y + box.height + GAP + height <= bounds.height - 4) return [left, Math.max(4, box.y + box.height + GAP)]
  const top = inside(box.y, height, bounds.height)
  if (box.x + box.width + GAP + width <= bounds.width - 4) return [Math.max(4, box.x + box.width + GAP), top]
  if (box.x - GAP - width >= 4) return [box.x - GAP - width, top]
  return [left, inside(box.y + GAP, height, bounds.height)]
}

/** The small bar beside what is picked on the stage. */
export function RoomPopup({ box, bounds, label, onKeyDown, children }: {
  box: StageBox; bounds: StageBounds; label: string; onKeyDown: (event: KeyboardEvent<HTMLElement>) => void; children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const [size, setSize] = useState<StageBounds | null>(null)
  const [list, setList] = useState<StageBox | null>(null)
  useLayoutEffect(() => {
    const popup = ref.current
    if (!popup) return
    const measure = () => {
      const next = { width: popup.offsetWidth, height: popup.offsetHeight }
      setSize((now) => now?.width === next.width && now.height === next.height ? now : next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(popup)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const popup = ref.current
    if (!popup) return
    const card = popup.closest('.room-stage-shell')?.querySelector('.room-corner .room-card')?.getBoundingClientRect()
    const stage = popup.offsetParent?.getBoundingClientRect()
    const open = card?.width && card.height && stage ? { x: card.x - stage.x, y: card.y - stage.y, width: card.width, height: card.height } : null
    setList((now) => now?.x === open?.x && now?.y === open?.y ? now : open)
  })
  const place = popupPlace(box, size ?? { width: 0, height: 0 }, bounds, list)
  return <section ref={ref} className="room-popup" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}
    style={{ ...place, visibility: size ? undefined : 'hidden' }}>{children}</section>
}

/** 「보기」: its list lies over the stage, so it closes as soon as the pointer or the focus goes elsewhere. */
export function RoomViewMenu({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const away = (event: Event) => {
      const menu = ref.current
      if (menu?.open && !(event.target instanceof Node && menu.contains(event.target))) menu.open = false
    }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('focusin', away, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('focusin', away, true)
    }
  }, [])
  return <details ref={ref} className="room-view-menu" onKeyDown={(event) => {
    if (event.key !== 'Escape' || !event.currentTarget.open) return
    event.stopPropagation()
    event.currentTarget.open = false
    event.currentTarget.querySelector('summary')?.focus()
  }}>
    <summary>보기</summary>
    <div className="room-view-options">{children}</div>
  </details>
}

/** A grip on the stage: dragged by the pointer, or moved with the arrow keys. */
export function StageGrip({ label, className, style, disabled, children, onDrag, onDrop, onCancel, onStep }: {
  label: string; className: string; style?: CSSProperties; disabled: boolean; children?: ReactNode
  /** How far the pointer has gone since the press, in CSS pixels. */
  onDrag: (dx: number, dy: number) => void; onDrop: (dx: number, dy: number) => void; onCancel: () => void
  onStep: (dx: number, dy: number) => void
}) {
  const from = useRef<{ pointer: number; at: Point } | null>(null)
  const stop = () => {
    if (!from.current) return false
    from.current = null
    onCancel()
    return true
  }
  const way = (event: PointerEvent): Point => [event.clientX - from.current!.at[0], event.clientY - from.current!.at[1]]
  return <button type="button" className={className} style={style} aria-label={label} title={label} disabled={disabled}
    onPointerDown={(event) => {
      if (event.button !== 0 || from.current) return
      from.current = { pointer: event.pointerId, at: [event.clientX, event.clientY] }
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={(event) => { if (from.current?.pointer === event.pointerId) onDrag(...way(event)) }}
    onPointerUp={(event) => {
      if (from.current?.pointer !== event.pointerId) return
      const [dx, dy] = way(event)
      from.current = null
      onDrop(dx, dy)
    }}
    onPointerCancel={stop} onLostPointerCapture={stop}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && stop()) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
      if (!step || event.metaKey || event.ctrlKey || event.altKey) return
      event.preventDefault()
      event.stopPropagation()
      const far = event.shiftKey ? 10 : 1
      onStep(step[0] * far, step[1] * far)
    }}>{children}</button>
}

/** A value written on the stage. Clicking it lets the exact number be typed there. */
export function StageValue({ label, value, text, style, disabled, own, onChange }: {
  label: string; value: number; text: string; style?: CSSProperties; disabled: boolean
  /** Differs from the character's: orange. */
  own?: boolean; onChange: (value: number) => void
}) {
  const [typing, setTyping] = useState(false)
  if (!typing) return <button type="button" className="room-value" data-own={own} style={style} aria-label={`${label} · ${text}`} title="눌러서 숫자로 적기"
    disabled={disabled} onClick={() => setTyping(true)}>{text}</button>
  return <input className="room-value" style={style} aria-label={label} inputMode="decimal" autoFocus defaultValue={value}
    onFocus={(event) => event.currentTarget.select()}
    onBlur={(event) => {
      const next = Number(event.currentTarget.value)
      setTyping(false)
      if (event.currentTarget.value.trim() && Number.isFinite(next) && next !== value) onChange(next)
    }}
    onKeyDown={(event) => {
      event.stopPropagation()
      if (event.key === 'Enter') event.currentTarget.blur()
      if (event.key === 'Escape') setTyping(false)
    }} />
}
