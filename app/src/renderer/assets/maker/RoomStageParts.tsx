import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { StageBounds, StageBox } from '../../ui/StageOverlay'
import type { Point } from '../../../shared/maker/projection'

const GAP = 10

/** Narrower than this, a bar beside the pick is mostly wrapping. */
const SIDE = 350

/**
 * Over the pick, else under it, else beside it with its buttons wrapped, else over or under it with its details scrolling;
 * inside its top for one that fills the stage. `size` is the bar's own, before any limit, and `heightAt` its height once
 * wrapped to a width, so where it goes never depends on where it was. `list`: the open list in the bottom right corner.
 */
export function popupPlace(box: StageBox, size: StageBounds, bounds: StageBounds, list?: StageBox | null, heightAt: (width: number) => number = () => size.height, compact = false, avoid?: StageBox): { left: number; top: number; maxWidth: number; maxHeight: number } {
  const inside = (value: number, length: number, limit: number) => Math.max(4, Math.min(value, limit - length - 4))
  const open = list?.width && list.height ? list : null
  const full = bounds.height - 8
  const above = Math.min(box.y - GAP, bounds.height - 4), below = Math.max(4, box.y + box.height + GAP)
  const before = box.x - GAP, after = Math.max(4, box.x + box.width + GAP)
  // Beside the list only when the whole width would cover it.
  const ends = open && open.x >= SIDE ? [bounds.width, open.x] : [bounds.width]
  const clear = (left: number, top: number, width: number, height: number) =>
    (!open || left + width <= open.x || top + height <= open.y) &&
    (!avoid || left + width <= avoid.x || left >= avoid.x + avoid.width || top + height <= avoid.y || top >= avoid.y + avoid.height)
  const middle = (width: number, end: number) => inside(box.x + box.width / 2 - width / 2, width, end)
  function upright(end: number, scroll: boolean) {
    const maxWidth = end - 8, width = Math.min(size.width, maxWidth), wrapped = heightAt(width), left = middle(width, end)
    const gaps = [{ room: above - 4, over: true }, { room: bounds.height - 4 - below, over: false }]
    if (compact) gaps.reverse()
    if (scroll) gaps.sort((a, b) => b.room - a.room)
    for (const { room, over } of gaps) {
      if (scroll ? room < 80 : room < wrapped) continue
      const height = Math.min(wrapped, room), top = over ? above - height : below
      if (clear(left, top, width, height)) return { left, top, maxWidth, maxHeight: Math.min(full, room) }
    }
    return null
  }
  function beside(end: number) {
    const last = Math.min(before, end - 4)
    const sides = [{ room: Math.floor(end - 4 - after), right: true }, { room: Math.floor(last - 4), right: false }].sort((a, b) => b.room - a.room)
    // A short inspector fits below the pick. When expanded, keep the centre of the room clear if both sides fit.
    if (compact && sides[1].room >= size.width) sides.reverse()
    for (const { room, right } of sides) {
      if (room < Math.min(size.width, SIDE)) continue
      const width = Math.min(size.width, room), height = Math.min(heightAt(width), full)
      const left = right ? after : last - width, top = inside(box.y, height, bounds.height)
      if (clear(left, top, width, height)) return { left, top, maxWidth: room, maxHeight: full }
      const edge = right ? end - 4 - width : 4
      if (avoid && clear(edge, top, width, height)) return { left: edge, top, maxWidth: room, maxHeight: full }
    }
    return null
  }
  for (const end of ends) {
    const place = upright(end, false)
    if (place) return place
  }
  for (const end of ends) {
    const place = beside(end)
    if (place) return place
  }
  for (const end of ends) {
    const place = upright(end, true)
    if (place) return place
  }
  if (avoid) return popupPlace(box, size, bounds, list, heightAt, compact)
  const end = ends[ends.length - 1], width = Math.min(size.width, end - 8), height = Math.min(heightAt(width), full)
  return { left: middle(width, end), top: inside(box.y + GAP, height, bounds.height), maxWidth: end - 8, maxHeight: full }
}

/** The small bar beside what is picked on the stage. */
export function RoomPopup({ box, bounds, label, onKeyDown, children, propGroup, avoid }: {
  propGroup?: boolean; avoid?: StageBox
  box: StageBox; bounds: StageBounds; label: string; onKeyDown: (event: KeyboardEvent<HTMLElement>) => void; children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const [place, setPlace] = useState<ReturnType<typeof popupPlace> | null>(null)
  const measure = () => {
    const popup = ref.current
    if (!popup) return
    const compact = propGroup || !!popup.querySelector('.room-quick')
    // Placed below the pick, the short bar reaches the corner's buttons too, which lie over it.
    const card = popup.closest('.room-stage-shell')?.querySelector(compact ? '.room-corner' : '.room-corner .room-card')?.getBoundingClientRect()
    const stage = popup.offsetParent?.getBoundingClientRect()
    const list = card && stage ? { x: card.x - stage.x, y: card.y - stage.y, width: card.width, height: card.height } : null
    const { maxWidth, maxHeight } = popup.style, scrolled = popup.scrollTop
    popup.style.maxHeight = popup.style.maxWidth = 'none'
    const size = { width: Math.ceil(popup.getBoundingClientRect().width), height: popup.offsetHeight }
    const next = popupPlace(box, size, bounds, list, (width) => {
      popup.style.maxWidth = `${width}px`
      return popup.offsetHeight
    }, compact, avoid)
    popup.style.maxWidth = maxWidth
    popup.style.maxHeight = maxHeight
    popup.scrollTop = scrolled
    setPlace((now) => now && now.left === next.left && now.top === next.top && now.maxWidth === next.maxWidth && now.maxHeight === next.maxHeight ? now : next)
  }
  const latest = useRef(measure)
  useLayoutEffect(() => {
    latest.current = measure
    measure()
  })
  useLayoutEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(() => latest.current())
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return <section ref={ref} className={propGroup ? 'room-popup room-prop-group' : 'room-popup'} aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}
    style={{ ...place, visibility: place ? undefined : 'hidden' }}>{children}</section>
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
