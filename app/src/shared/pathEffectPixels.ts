import { DISPLAY_EDGE } from './display'
import { pathPixelColumn, pathPointAt, placePathPoint, type PathPlacement, type PathPoint, type PathResult, type PathRevision, type TimedPath } from './paths'
import type { SheetSpec } from './play/types'

const BRUSH_RADIUS = 2
const TAIL_MS = 120
const SAMPLE_MS = 40
const MAX_CELL = 1024
const MAX_BODY = 60

export type SlashFrame = { tMs: number; duration: number; opacity: number; head: PathPoint }
export type PathEffectPlan = { path: TimedPath; placement: PathPlacement; frames: SlashFrame[]; sheet: SheetSpec }

/** One time table and pixel rectangle for the editor and the PNG. Coordinates use the foot boundary as zero. */
export function planPathEffect(path: PathRevision, placement: PathPlacement): PathResult<PathEffectPlan> {
  if (path.view !== 'side' || path.kind !== 'timed' || path.anchor !== 'actorFeet')
    return { ok: false, message: '칼 베기 시트에는 발을 기준으로 그린 옆모습의 시간 있는 선이 필요합니다.' }
  const duration = path.points.at(-1)!.tMs
  if (duration < 20) return { ok: false, message: '칼 베기 시트는 20ms 이상인 경로로 만들 수 있습니다.' }
  const intervals = Math.min(MAX_BODY - 1, Math.max(1, Math.round(duration / SAMPLE_MS)))
  const stamps = Array.from({ length: intervals + 1 }, (_, i) => Math.round(duration * i / intervals))
  const frames = stamps.map((tMs, i) => ({
    tMs, duration: i === intervals ? SAMPLE_MS : stamps[i + 1] - tMs,
    opacity: 1, head: placePathPoint(pathPointAt(path.points, tMs), path, placement)
  }))
  const last = frames[frames.length - 1]
  for (const opacity of [0.75, 0.5, 0.25, 0]) frames.push({ ...last, opacity })
  const points = path.points.map((p) => placePathPoint(p, path, placement))
  const xs = points.map(({ x }) => pathPixelColumn(x, false))
  const ys = points.map(({ y }) => pathPixelColumn(y, false))
  const left = Math.min(0, Math.min(...xs) - BRUSH_RADIUS)
  const top = Math.min(0, Math.min(...ys) - BRUSH_RADIUS)
  const frameWidth = Math.max(0, Math.max(...xs) + BRUSH_RADIUS + 1) - left
  const frameHeight = Math.max(0, Math.max(...ys) + BRUSH_RADIUS + 1) - top
  if (!Number.isSafeInteger(frameWidth) || !Number.isSafeInteger(frameHeight) || frameWidth > MAX_CELL || frameHeight > MAX_CELL)
    return { ok: false, message: '배율이나 위치를 줄여 시트 한 칸을 1024×1024px 이내로 맞춰 주세요.' }
  const bakeWidth = Math.max(frameWidth, 1 - left)
  const bakeHeight = Math.max(frameHeight, 1 - top)
  if (bakeHeight * Math.ceil(frames.length / Math.floor(DISPLAY_EDGE / bakeWidth)) > DISPLAY_EDGE)
    return { ok: false, message: '배율이나 위치를 줄여 Godot용 시트를 4096×4096px 이내로 맞춰 주세요.' }
  const sheet: SheetSpec = {
    file: 'sheet.png', frameWidth, frameHeight, frameCount: frames.length, durations: frames.map((frame) => frame.duration),
    loop: false, anchor: { x: -left || 0, y: -top || 0 }, display: 'pixel', resolution: 1
  }
  return { ok: true, value: { path, placement, frames, sheet } }
}

/** Rasterize the visited part of the stroke. Mirror the finished cell once around its anchor edge. */
export function pathEffectPixels(plan: PathEffectPlan, index: number, left = false): Uint8ClampedArray<ArrayBuffer> {
  const { path, placement, frames, sheet } = plan
  const { frameWidth: w, frameHeight: h, anchor } = sheet
  const pixels = new Uint8ClampedArray(w * h * 4)
  const frame = frames[index]
  if (!frame?.opacity) return pixels
  const from = Math.max(0, frame.tMs - TAIL_MS)
  const stamps = [from, ...path.points.filter((p) => p.tMs > from && p.tMs < frame.tMs).map((p) => p.tMs), frame.tMs]

  function mark(p: PathPoint, strength: number) {
    const x = pathPixelColumn(p.x, false) + anchor.x
    const y = pathPixelColumn(p.y, false) + anchor.y
    const radius = BRUSH_RADIUS * strength
    const alpha = Math.round(255 * strength * frame.opacity)
    for (let dy = -BRUSH_RADIUS; dy <= BRUSH_RADIUS; dy++) {
      for (let dx = -BRUSH_RADIUS; dx <= BRUSH_RADIUS; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue
        const i = ((y + dy) * w + (left ? w - 1 - x - dx : x + dx)) * 4
        if (pixels[i + 3] >= alpha) continue
        pixels[i] = Math.round(133 + 122 * strength)
        pixels[i + 1] = Math.round(193 + 57 * strength)
        pixels[i + 2] = 255
        pixels[i + 3] = alpha
      }
    }
  }

  for (let i = 1; i < stamps.length; i++) {
    const ta = stamps[i - 1]
    const tb = stamps[i]
    const a = placePathPoint(pathPointAt(path.points, ta), path, placement)
    const b = placePathPoint(pathPointAt(path.points, tb), path, placement)
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)))
    for (let step = 0; step < steps; step++) {
      const k = step / steps
      const strength = 1 - (frame.tMs - ta - (tb - ta) * k) / TAIL_MS
      mark({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, strength)
    }
  }
  mark(frame.head, 1)
  return pixels
}
