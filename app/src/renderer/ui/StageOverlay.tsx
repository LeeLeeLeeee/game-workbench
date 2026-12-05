import { useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import './stage-overlay.css'

/** A box on the stage in CSS pixels of the stage element, which must be `position: relative`. */
export interface StageBox { x: number; y: number; width: number; height: number }
/** The stage's inner size, so chips and bars stay inside it: a clipped stage would cut them, a scrolling one would grow a scrollbar. */
export interface StageBounds { width: number; height: number }

const GAP = 6

/** Places an overlay of unknown size next to `box`: above it, or below when there is no room, kept inside `bounds`. */
function useInside(box: StageBox, bounds: StageBounds | undefined, gap: number) {
  const ref = useRef<HTMLElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const next = { width: el.offsetWidth, height: el.offsetHeight }
    setSize((now) => now.width === next.width && now.height === next.height ? now : next)
  })
  const below = box.y - gap - size.height < 0
  let left = box.x
  let top = below ? box.y + box.height + gap : box.y - gap - size.height
  if (bounds) {
    left = Math.max(0, Math.min(left, bounds.width - size.width))
    top = Math.max(0, Math.min(top, bounds.height - size.height))
  }
  return { ref, left, top, below, measured: size.width > 0 }
}

/** Clicks inside an overlay must not reach the stage (deselect, double-click zoom reset, drag start). */
const keep = (event: SyntheticEvent) => event.stopPropagation()

/** The hover or selection outline over a stage object (brief-w28-ui-proposals 공통 조작: 올림, 고름). An operation mark, never a state. */
export function StageMark({ box, selected = false }: { box: StageBox; selected?: boolean }) {
  return <span aria-hidden className="stage-mark" data-selected={selected || undefined}
    style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />
}

/** The name chip over a hovered or selected object, at its top left (below it at the stage's top edge). */
export function StageTag({ box, bounds, children }: { box: StageBox; bounds?: StageBounds; children: ReactNode }) {
  const place = useInside(box, bounds, 2)
  return <span ref={place.ref} className="stage-tag"
    style={{ left: place.left, top: place.top, visibility: place.measured ? undefined : 'hidden' }}>{children}</span>
}

export interface StageAction {
  label: string
  onClick: () => void
  /** One step of emphasis inside the bar; the white primary button stays the screen header's single one. */
  primary?: boolean
  /** A toggle (a tool, a scope): shown pressed and announced with aria-pressed. */
  pressed?: boolean
  disabled?: boolean
  /** Why it is off, said in words. Screens that also show it on a status line pass it there themselves. */
  title?: string
}

/** The floating toolbar over the selected object: above it, or below when there is no room, kept inside `bounds`.
 *  Overlaid, so nothing around it moves. `children` come after the buttons (a short text, a chip, a field). */
export function StageToolbar({ box, bounds, actions, label, children }: {
  box: StageBox
  bounds?: StageBounds
  actions: readonly StageAction[]
  label: string
  children?: ReactNode
}) {
  const place = useInside(box, bounds, GAP)
  return <div ref={(el) => { place.ref.current = el }} role="toolbar" aria-label={label} className="stage-toolbar"
    style={{ left: place.left, top: place.top, visibility: place.measured ? undefined : 'hidden' }}
    onPointerDown={keep} onClick={keep} onDoubleClick={keep} onWheel={keep}>
    {actions.map((action) => <button key={action.label} type="button" data-primary={action.primary || undefined}
      aria-pressed={action.pressed} disabled={action.disabled} title={action.title} onClick={action.onClick}>{action.label}</button>)}
    {children}
  </div>
}
