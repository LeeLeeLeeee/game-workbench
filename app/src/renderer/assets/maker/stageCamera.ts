import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Point } from '../../../shared/maker/projection'

/** The wheel zooms a picture from its fitted size (1×) up to this. */
const MAX_ZOOM = 8
/** The picture keeps at least this much of itself (px) inside the stage, however far it is dragged. */
const KEEP_PX = 48
/** A press that moves less than this (px) before it is let go is a click, not a pan. */
const CLICK_PX = 3

/** The zoom over the fitted size and where the picture's top-left corner sits in the stage (px). */
export interface Camera { zoom: number; at: Point }

/**
 * The 관절 and 부위 pictures' camera (2026-11-18): the wheel zooms around the pointer and dragging pans, at any zoom.
 * `fit` is the picture's fitted (1×) size and `room` the stage's inner box, both in px. The picture is placed by the camera
 * alone (absolute and translated, never scrolled), so nothing around it can shift what is under the pointer. A null camera
 * is fitted and centred; `aim(null)` (a double click) comes back to it. Off (`enabled` false): zoom 1, no wheel, no pan.
 * `centre` is the point of the fitted picture (px) a null camera puts at the stage's centre (default: the picture's middle).
 */
export function useStageCamera(stage: HTMLDivElement | null, fit: Point, room: { width: number; height: number }, enabled: boolean, centre: Point = [fit[0] / 2, fit[1] / 2], pixelZoom?: { scale: number; fixed: boolean }) {
  const [camera, setCamera] = useState<Camera | null>(null)
  // The camera as last set (state may not have rendered yet between quick wheel events), and the fitted size and room.
  const cameraNow = useRef<Camera | null>(null)
  const layout = useRef({ fit, room, centre, pixelZoom })
  layout.current = { fit, room, centre, pixelZoom }
  const pan = useRef<{ x: number; y: number; from: Point; moved: boolean; pointerId: number; before: Camera | null } | null>(null)
  const view: Camera = camera ?? { zoom: 1, at: [room.width / 2 - centre[0], room.height / 2 - centre[1]] }

  /** `at` held so that at least KEEP_PX of a picture of `size` stays inside the stage. */
  const keepIn = ([x, y]: Point, size: Point): Point => {
    const { width, height } = layout.current.room
    return [Math.min(width - KEEP_PX, Math.max(KEEP_PX - size[0], x)), Math.min(height - KEEP_PX, Math.max(KEEP_PX - size[1], y))]
  }
  /** The camera now, from the last one set (not the last render), so quick wheel events add up from where the last left. */
  const currentCamera = (): Camera => {
    const { centre: [cx, cy], room: { width, height } } = layout.current
    return cameraNow.current ?? { zoom: 1, at: [width / 2 - cx, height / 2 - cy] }
  }
  const aim = useCallback((next: Camera | null): void => {
    cameraNow.current = next
    setCamera(next)
  }, [])

  // The wheel zooms around the pointer (a trackpad pinch comes as Ctrl + small steps); not passive, so the page stays put.
  useEffect(() => {
    if (stage === null || !enabled) return
    const onWheel = (e: WheelEvent): void => {
      if (e.target instanceof Element && e.target.closest('.stage-toolbar')) return
      e.preventDefault()
      const pixels = layout.current.pixelZoom
      if (pixels?.fixed || e.deltaY === 0) return
      const box = stage.getBoundingClientRect()
      const px = e.clientX - box.left
      const py = e.clientY - box.top
      const now = currentCamera()
      const zoom = pixels
        ? nextPixelZoom(now.zoom, e.deltaY, pixels.scale)
        : Math.min(MAX_ZOOM, Math.max(1, now.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002))))
      if (zoom === now.zoom) return
      // The picture point under the pointer, in fitted pixels, stays under the pointer.
      const u = (px - now.at[0]) / now.zoom
      const v = (py - now.at[1]) / now.zoom
      const [fw, fh] = layout.current.fit
      aim({ zoom, at: keepIn([px - u * zoom, py - v * zoom], [fw * zoom, fh * zoom]) })
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [stage, enabled])

  /** `button`: the mouse button that pans (0 = left; 부위 고치기 paints with the left and pans with the right, 2). */
  const startPan = (e: PointerEvent<HTMLElement>, button = 0): void => {
    if (!enabled || e.button !== button || pan.current !== null) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    pan.current = { x: e.clientX, y: e.clientY, from: currentCamera().at, moved: false, pointerId: e.pointerId, before: cameraNow.current }
  }
  const movePan = (e: PointerEvent<HTMLElement>): void => {
    const start = pan.current
    if (start === null || start.pointerId !== e.pointerId) return
    if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < CLICK_PX) return
    start.moved = true
    const now = currentCamera()
    const [fw, fh] = layout.current.fit
    aim({ zoom: now.zoom, at: keepIn([start.from[0] + e.clientX - start.x, start.from[1] + e.clientY - start.y], [fw * now.zoom, fh * now.zoom]) })
  }
  /** Lets go of a press: true when it panned the picture, false when it was a click. */
  const endPan = (e?: PointerEvent<HTMLElement>): boolean => {
    if (e && e.pointerId !== pan.current?.pointerId) return false
    const moved = pan.current?.moved ?? false
    pan.current = null
    return moved
  }
  const cancelPan = (e?: PointerEvent<HTMLElement>): boolean => {
    const start = pan.current
    if (start === null || (e && e.pointerId !== start.pointerId)) return false
    pan.current = null
    aim(start.before)
    if (stage?.hasPointerCapture(start.pointerId)) stage.releasePointerCapture(start.pointerId)
    return true
  }
  return { view, zoom: enabled ? view.zoom : 1, aim, startPan, movePan, endPan, cancelPan }
}

/** One logical pixel is an integer number of screen pixels, except when fitting requires shrinking. */
function nextPixelZoom(zoom: number, delta: number, fittedScale: number): number {
  const scale = zoom * fittedScale
  const next = delta < 0 ? Math.floor(scale + 1e-6) + 1 : Math.ceil(scale - 1e-6) - 1
  const max = Math.floor(Math.max(1, fittedScale) * MAX_ZOOM)
  return Math.min(max, Math.max(fittedScale, next)) / fittedScale
}
