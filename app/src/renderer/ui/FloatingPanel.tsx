import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'
import { isEditableTarget } from '../input'
import './floating-panel.css'

/** Where a panel sits and how big it is, in CSS pixels of the window. */
export interface PanelGeometry { x: number; y: number; width: number; height: number }

const STORE = 'wb.panel.'
/** Resize handles on all four edges and corners; the corners come last so they win where they overlap an edge. */
type Edge = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
const EDGES: readonly Edge[] = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']
/** How much of a panel stays reachable when it is dragged towards an edge. */
const KEEP = 80
/** The panel touched last comes to the front. */
let topLayer = 60

function stored(id: string): PanelGeometry | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORE + id) ?? 'null')
    if (!value || typeof value !== 'object') return null
    const g = value as Record<string, unknown>
    if (![g.x, g.y, g.width, g.height].every((n) => typeof n === 'number' && Number.isFinite(n))) return null
    return { x: g.x as number, y: g.y as number, width: g.width as number, height: g.height as number }
  } catch { return null }
}

function remember(id: string, g: PanelGeometry): void {
  try { window.localStorage.setItem(STORE + id, JSON.stringify(g)) } catch { /* storage off: the panel opens at its default */ }
}

/** Keeps the title bar on screen and the size inside the window. */
export function fitPanel(g: PanelGeometry, view: { width: number; height: number }, min: { width: number; height: number }): PanelGeometry {
  const width = Math.max(min.width, Math.min(g.width, view.width - 16))
  const height = Math.max(min.height, Math.min(g.height, view.height - 16))
  const x = Math.min(Math.max(g.x, KEEP - width), view.width - KEEP)
  const y = Math.min(Math.max(g.y, 0), view.height - 40)
  return { x, y, width, height }
}

/** Like fitPanel, but moves the whole panel inside the window when it fits (on opening and when the window changes). */
export function containPanel(g: PanelGeometry, view: { width: number; height: number }, min: { width: number; height: number }): PanelGeometry {
  const fit = fitPanel(g, view, min)
  const x = Math.max(8, Math.min(fit.x, view.width - fit.width - 8))
  const y = Math.max(8, Math.min(fit.y, view.height - fit.height - 8))
  return { ...fit, x, y }
}

/** The panel after its `edge` handle moved by (dx, dy). Left and top handles keep the opposite edge where it is. */
export function resizePanel(from: PanelGeometry, edge: Edge, dx: number, dy: number, view: { width: number; height: number }, min: { width: number; height: number }): PanelGeometry {
  const right = from.x + from.width
  const bottom = from.y + from.height
  let width = from.width
  if (edge.includes('e')) width = from.width + dx
  if (edge.includes('w')) width = from.width - dx
  width = Math.max(min.width, Math.min(width, view.width - 16))
  let height = from.height
  if (edge.includes('s')) height = Math.min(from.height + dy, view.height - from.y - 8)
  if (edge.includes('n')) height = Math.min(from.height - dy, bottom)
  height = Math.max(min.height, height)
  return { x: edge.includes('w') ? right - width : from.x, y: edge.includes('n') ? bottom - height : from.y, width, height }
}

const windowSize = (): { width: number; height: number } => ({ width: window.innerWidth, height: window.innerHeight })

/** Where the panel wants to be: where the person last left it, else the default. A small window only adapts it. */
function wanted(id: string, size: Partial<PanelGeometry> | undefined): PanelGeometry {
  const view = windowSize()
  const width = size?.width ?? Math.min(520, view.width - 48)
  const height = size?.height ?? Math.min(640, view.height - 96)
  return stored(id) ?? { x: size?.x ?? view.width - width - 24, y: size?.y ?? 64, width, height }
}

/**
 * A panel floating over the screen (2026-11-17): the screen under it keeps working, the title bar drags it, its edges and
 * corners resize it, and both are remembered per `id`. It renders where it is placed in the tree (position: fixed), so its
 * content keeps its place in the page's structure and labels. `isolateKeys` keeps keys typed in it from reaching the
 * screen's shortcuts; Esc closes it (in a field, the first Esc only leaves the field).
 */
export function FloatingPanel({ id, title, onClose, children, size, minWidth = 300, minHeight = 180, isolateKeys = false, autoFocus = false, className }: {
  id: string
  title: ReactNode
  onClose: () => void
  children: ReactNode
  /** Where it first opens; later it reopens where it was left. */
  size?: Partial<PanelGeometry>
  minWidth?: number
  minHeight?: number
  isolateKeys?: boolean
  /** Take the focus on open, so Esc closes it before anything inside was clicked. */
  autoFocus?: boolean
  className?: string
}) {
  const min = { width: minWidth, height: minHeight }
  // Only what the person does (dragging the title bar, pulling the corner) is remembered; a window that shrinks moves
  // the panel in for now, and it goes back when the window grows again.
  const [first] = useState(() => wanted(id, size))
  const preferred = useRef(first)
  const [g, setG] = useState<PanelGeometry>(() => containPanel(first, windowSize(), min))
  const [layer, setLayer] = useState(() => ++topLayer)
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const sizing = useRef<{ edge: Edge; x: number; y: number; from: PanelGeometry } | null>(null)
  const latest = useRef(g)
  latest.current = g

  useEffect(() => {
    const onResize = (): void => setG(containPanel(preferred.current, windowSize(), min))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [min.width, min.height])

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => {
      const lost = document.activeElement === null || document.activeElement === document.body
      if (lost && opener?.isConnected) opener.focus()
    }
  }, [])
  useEffect(() => { if (autoFocus) root.current?.focus() }, [])

  const front = (): void => { if (layer !== topLayer) setLayer(++topLayer) }
  const startSize = (edge: Edge) => (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    sizing.current = { edge, x: event.clientX, y: event.clientY, from: latest.current }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveSize = (event: PointerEvent<HTMLDivElement>): void => {
    const s = sizing.current
    if (!s) return
    const next = resizePanel(s.from, s.edge, event.clientX - s.x, event.clientY - s.y, windowSize(), min)
    latest.current = next
    setG(next)
  }
  const endSize = (event: PointerEvent<HTMLDivElement>): void => {
    if (!sizing.current) return
    sizing.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    preferred.current = { ...latest.current }
    remember(id, preferred.current)
  }
  const startDrag = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    drag.current = { dx: event.clientX - latest.current.x, dy: event.clientY - latest.current.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return
    const next = fitPanel({ ...latest.current, x: event.clientX - drag.current.dx, y: event.clientY - drag.current.dy }, { width: window.innerWidth, height: window.innerHeight }, min)
    latest.current = next
    setG(next)
  }
  const endDrag = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    preferred.current = { ...preferred.current, x: latest.current.x, y: latest.current.y }
    remember(id, preferred.current)
  }
  // Runs after the content's own key handlers. Stopping here (React's listener on the app root) keeps the key from the
  // screen's window listeners without cutting off handlers inside the panel.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (isolateKeys) event.stopPropagation()
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return
    event.stopPropagation()
    const target = event.target
    // Esc in a field only leaves the field (what was typed stays); the next Esc closes the panel.
    if (isEditableTarget(target)) {
      root.current?.focus()
      return
    }
    onClose()
  }
  const style: CSSProperties = { left: g.x, top: g.y, zIndex: layer, width: g.width, height: g.height }
  const handle = (edge: Edge): ReactNode => <div key={edge} aria-hidden="true" className={`floating-panel-size floating-panel-size-${edge}`}
    onPointerDown={startSize(edge)} onPointerMove={moveSize} onPointerUp={endSize} onPointerCancel={endSize} />
  return <div ref={root} tabIndex={-1} role="dialog" aria-modal="false" aria-label={typeof title === 'string' ? title : undefined}
    className={['floating-panel', className].filter(Boolean).join(' ')} style={style}
    onPointerDownCapture={front} onKeyDown={onKeyDown}>
    <div className="floating-panel-head" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
      <span className="floating-panel-title">{title}</span>
      <Button variant="icon" aria-label={`${typeof title === 'string' ? title : '창'} 닫기`} icon={<Icon name="close" size={14} />} onClick={onClose} />
    </div>
    <div className="floating-panel-body">{children}</div>
    {EDGES.map(handle)}
  </div>
}
