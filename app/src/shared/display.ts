import type { DisplaySpec } from './validators'
export { readDisplay, MAX_RESOLUTION, type DisplaySpec } from './validators'

export const DISPLAY_EDGE = 4096

type Point = { x: number; y: number }
type Size = { width: number; height: number }
export type DisplayRect = Point & Size

/** The rectangle in game pixels, before any pixel snapping. */
export function displayRect(
  image: Size & { anchor: Point; resolution?: number }, at: Point, scale = 1, flip = false
): DisplayRect {
  const k = scale / (image.resolution ?? 1)
  return {
    x: at.x - (flip ? image.width - image.anchor.x : image.anchor.x) * k,
    y: at.y - image.anchor.y * k,
    width: image.width * k,
    height: image.height * k
  }
}

/** Picture position in room coordinates, snapped like Godot's round for pixel art. */
export function pictureAt(at: Point, camera: Point, spec: DisplaySpec & { parallax?: number }): Point {
  const drift = 1 - (spec.parallax ?? 1)
  const x = at.x + camera.x * drift
  const y = at.y + camera.y * drift
  if (spec.display === 'smooth') return { x, y }
  const round = (n: number) => n < 0 ? -Math.round(-n) || 0 : Math.round(n)
  return { x: round(x), y: round(y) }
}
