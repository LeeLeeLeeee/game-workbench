import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { CharacterSettings } from '../../../shared/characterSettings'
import { hitBox, moveTrailCorner, setHitBox, type TrailBox } from '../../../shared/characterStage'
import type { MovementTrail } from '../../../shared/snakeTrail'
import type { CharacterView } from '../../../shared/types'
import { arrowKeys, drag } from './pointer'
import { dataUrlToBlob } from '../sprite'
import { roadLength, type Point, type Road, type TrailPart } from './trailPath'
import type { WalkPart } from './walkGait'

// The empty floor of 「이동 미리보기」, seen from above or as a quarter room is: what a snake (TrailTry) and a walker (WalkTry) are both tried on.

export type Commit = (change: (current: CharacterSettings) => CharacterSettings) => void
export type Pull = (event: ReactPointerEvent, change: (current: CharacterSettings, dx: number, dy: number) => CharacterSettings) => void

/** The stage above the panel and below the buttons, in screen px. */
export const TOP = 60, BOTTOM = 96
/** From the sides of the stage to where a road may go, so that nothing to pull is out of sight. */
const SIDE = 48
/** A shorter line than this, in screen px, is a slip of the hand. */
const LEAST_ROAD = 40
/** Drawn points closer than this are the hand shaking. */
const ROAD_STEP = 6
const CORNERS = [[0, 1, '왼쪽 위'], [2, 1, '오른쪽 위'], [0, 3, '왼쪽 아래'], [2, 3, '오른쪽 아래']] as const

/** Where the floor is on the stage: its middle (in a side room the top of its floor) in screen px, and how far a road may go from there in game px. */
export interface Floor { size: { width: number; height: number }; cell: number; quarter: boolean; zoom: number; middle: Point; half: Point }

/** `unit`: how large what walks here is, in game px. */
export function floorOf(size: { width: number; height: number }, cell: number, unit: number, quarter = false): Floor {
  const high = size.height - TOP - BOTTOM, fit = Math.min(high / (7 * unit), size.width / (12 * unit))
  const zoom = fit >= 1 ? Math.min(5, Math.floor(fit)) : Math.max(0.2, fit)
  return { size, cell, quarter, zoom, middle: [size.width / 2, TOP + high / 2], half: [Math.max(1, size.width / 2 - SIDE) / zoom, Math.max(1, high / 2 - SIDE / 2) / zoom] }
}
export const onScreen = ({ middle, zoom }: Floor, [x, y]: Point): Point => [middle[0] + x * zoom, middle[1] + y * zoom]
/** `value` kept this far inside an edge of the stage. */
export const inside = (value: number, edge: number, end: number): number => Math.max(edge, Math.min(end - edge, value))

export function strokeWay(ctx: CanvasRenderingContext2D, floor: Floor, points: readonly Point[], closed: boolean, color: string, width: number, dash: number[] = [], lying = false): void {
  ctx.save()
  ctx.beginPath()
  points.forEach((point, index) => { const [x, y] = onScreen(floor, point); if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
  if (closed) ctx.closePath()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.setLineDash(dash)
  // A strip that lies on the floor of a quarter room is half as wide where it goes across the stage.
  if (lying) ctx.scale(1, 0.5)
  ctx.stroke()
  ctx.restore()
}

/** Clears the canvas and draws the cells and the road. */
export function paintFloor(ctx: CanvasRenderingContext2D, floor: Floor, way?: Road): void {
  const { size, cell, quarter, zoom, middle } = floor, dpr = window.devicePixelRatio || 1
  if (ctx.canvas.width !== Math.round(size.width * dpr) || ctx.canvas.height !== Math.round(size.height * dpr)) {
    ctx.canvas.width = Math.round(size.width * dpr)
    ctx.canvas.height = Math.round(size.height * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#0b0f15'
  ctx.fillRect(0, 0, size.width, size.height)
  const step = cell * zoom
  ctx.strokeStyle = '#18212d'
  ctx.lineWidth = 1
  ctx.beginPath()
  if (quarter) {
    // Both ways along the cells, from the height of the middle.
    const up = middle[1] * 2, down = (size.height - middle[1]) * 2, over = Math.max(up, down)
    for (let x = middle[0] % step - Math.ceil(over / step) * step; x < size.width + over; x += step) for (const way of [1, -1]) {
      ctx.moveTo(x - way * up, 0)
      ctx.lineTo(x + way * down, size.height)
    }
  } else {
    for (let x = middle[0] % step; x < size.width; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, size.height) }
    for (let y = middle[1] % step; y < size.height; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(size.width, Math.round(y) + 0.5) }
  }
  ctx.stroke()
  ctx.lineJoin = ctx.lineCap = 'round'
  if (!way) return
  const shown = way.points.slice(way.lead ?? 0)
  strokeWay(ctx, floor, shown, way.closed, '#1c2836', step, [], quarter)
  strokeWay(ctx, floor, shown, way.closed, '#7d98ad', 2, [4, 9])
}

export function paintBox(ctx: CanvasRenderingContext2D, [x, y]: Point, [left, top, right, bottom]: TrailBox, px: number): void {
  ctx.fillStyle = 'rgba(255, 153, 94, 0.14)'
  ctx.strokeStyle = '#ff995e'
  ctx.lineWidth = 2
  ctx.fillRect(x + left * px, y + top * px, (right - left) * px, (bottom - top) * px)
  ctx.strokeRect(x + left * px, y + top * px, (right - left) * px, (bottom - top) * px)
}

/** A press beside a corner of the box: neither a road nor a cell of the floor. `at` and `box` are where the box is drawn. */
export const nearBox = (x: number, y: number, at: Point, box: TrailBox, px: number): boolean =>
  x - at[0] > box[0] * px - 12 && x - at[0] < box[2] * px + 12 && y - at[1] > box[1] * px - 12 && y - at[1] < box[3] * px + 12

/** Draws a road from here. `line`: what is drawn until now, null once it is let go. */
export function drawLine(event: ReactPointerEvent, { middle, zoom, half }: Floor, on: {
  line: (points: Point[] | null) => void
  road: (points: Point[]) => void
  short: () => void
  press?: (at: Point) => void
}): void {
  const area = event.currentTarget.getBoundingClientRect()
  const spot = (at: { clientX: number; clientY: number }): Point =>
    [Math.max(-half[0], Math.min(half[0], (at.clientX - area.left - middle[0]) / zoom)), Math.max(-half[1], Math.min(half[1], (at.clientY - area.top - middle[1]) / zoom))]
  const points = [spot(event)]
  drag(event, {
    move: (_dx, _dy, at) => {
      const next = spot(at), last = points[points.length - 1]
      if (Math.hypot(next[0] - last[0], next[1] - last[1]) * zoom >= ROAD_STEP) points.push(next)
      on.line(points)
    },
    end: (_event, cancelled) => {
      on.line(null)
      if (cancelled) return
      if (points.length < 2 || roadLength({ points, closed: false }) * zoom < LEAST_ROAD) on.short(); else on.road(points)
    },
    click: () => on.press?.(points[0]),
  })
}

export type Pictures = Record<'head' | 'body' | 'tail', ImageBitmap>
type Imaged = NonNullable<CharacterView['trail']>
/** The pictures of its three parts, once they are read. */
export function usePictures(trail: Imaged, say: (text: string) => void): Pictures | null {
  const [pictures, setPictures] = useState<Pictures | null>(null), { head, body, tail } = trail.images
  useEffect(() => {
    let alive = true
    const read = (image: string): Promise<ImageBitmap> => createImageBitmap(dataUrlToBlob(image), { colorSpaceConversion: 'none' })
    setPictures(null)
    void Promise.all([read(head), read(body), read(tail)]).then(([head, body, tail]) => { if (alive) setPictures({ head, body, tail }) },
      () => { if (alive) say(trail.kind === 'walk' ? '몸통과 다리 그림을 열지 못했습니다' : '뱀 그림을 열지 못했습니다') })
    return () => { alive = false }
  }, [head, body, tail])
  return pictures
}

/** Draws one picture with its own point `on` at `at`. A leg's picture lies along its own two joints, and is turned over across them. */
export function paintPart(ctx: CanvasRenderingContext2D, floor: Floor, pictures: Pictures, trail: Imaged, { part, on, at, angle, over, long = 1 }: (WalkPart | TrailPart) & { long?: number }, px: number): void {
  const [x, y] = onScreen(floor, at)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(px * long, px * over)
  if (trail.kind === 'walk' && part !== 'body') { const { front, back } = trail[part]; ctx.rotate(-Math.atan2(back[1] - front[1], back[0] - front[0])) }
  ctx.imageSmoothingEnabled = px < 1
  ctx.drawImage(pictures[part], -on[0], -on[1])
  ctx.restore()
}

/** Calls `step` with the ms since the last frame, for as long as it plays. */
export function useFrames(playing: boolean, step: (dt: number) => void): void {
  const latest = useRef(step)
  latest.current = step
  useEffect(() => {
    if (!playing) return
    let id = 0, last = performance.now()
    const frame = (now: number): void => {
      latest.current(Math.max(0, Math.min(50, now - last)))
      last = now
      id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
  }, [playing])
}

/** The corners of where it is hit, to pull, and its size. `at`: the middle of the hit part on the screen. `textY`: where the size is said, above the box without it.
 * `side`: -1 when the box is turned over with a body that looks left. */
export function HitCorners({ trail, settings, floor, at, px, textY, side = 1, note, pull, commit, onTake }: {
  trail: MovementTrail; settings: CharacterSettings; floor: Floor; at: Point; px: number; textY?: number; side?: 1 | -1; note?: string; pull: Pull; commit: Commit; onTake: () => void
}) {
  const box = hitBox(settings, trail), wide = box[2] - box[0], high = box[3] - box[1], { size } = floor
  return <>
    {CORNERS.map(([left, down, name]) => {
      // The corner that is on this side of the picture now.
      const across = side === 1 ? left : left === 0 ? 2 : 0
      return <button key={name} type="button" className="cs-corner cs-handle" data-lean={left === 0 === (down === 1) || undefined}
        style={{ left: at[0] + side * box[across] * px, top: at[1] + box[down] * px }} aria-label={`맞는 범위 ${name} 모서리, ${wide} × ${high}px, 끌어서 바꾸기`}
        onPointerDown={(event) => { onTake(); pull(event, (current, dx, dy) => setHitBox(current, trail, moveTrailCorner(box, across, down, side * dx / px, dy / px))) }}
        onKeyDown={arrowKeys((dx, dy) => { onTake(); commit((current) => setHitBox(current, trail, moveTrailCorner(hitBox(current, trail), across, down, side * dx, dy))) })} />
    })}
    <span className="cs-box-text" style={{ left: inside(at[0] + side * (box[0] + box[2]) / 2 * px, note ? 112 : 80, size.width), top: inside(textY ?? at[1] + box[1] * px - 22, 20, size.height - BOTTOM) }}>맞는 범위 {wide} × {high}px · {note ?? (floor.quarter ? '발밑 기준' : '돌지 않음')}</span>
  </>
}
