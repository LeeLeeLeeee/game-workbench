import type { AnimationPathAttachment } from './animation'
import { pathPixelColumn, pathPointAt, placePathPoint, type PathPlacement, type PathPoint, type TimedPath } from './paths'

export function animationPathOrigin(pixels: ArrayLike<number>, stride: number, height: number, width: number, frame: number): PathPoint | null {
  const offset = (frame - 1) * width
  for (let y = height - 1; y >= 0; y--) {
    let first = width
    let last = -1
    for (let x = 0; x < width; x++) {
      if (pixels[(y * stride + offset + x) * 4 + 3] === 0) continue
      first = Math.min(first, x)
      last = x
    }
    if (last >= 0) return { x: (first + last + 1) / 2, y: y + 1 }
  }
  return null
}

export function placeAnimationPath(path: TimedPath, placement: PathPlacement, startFrame: number, intervals: number[],
  anchor: PathPoint, direction: string): Pick<AnimationPathAttachment, 'left' | 'points' | 'samples'> {
  const durationMs = intervals.reduce((a, b) => a + b, 0)
  const originalMs = path.points.at(-1)!.tMs
  const left = /왼쪽|\bleft\b/i.test(direction)
  const placed = (p: PathPoint) => {
    const at = placePathPoint(p, path, placement)
    return { x: anchor.x + pathPixelColumn(at.x, left) + 0.5, y: anchor.y + at.y }
  }
  const samples = []
  let tMs = 0
  for (let i = 0; i <= intervals.length; i++) {
    const original = tMs / durationMs * originalMs
    const point = placed(pathPointAt(path.points, original))
    const next = path.points.findIndex((p) => p.tMs > original)
    const j = next < 0 ? path.points.length - 1 : next
    const a = placePathPoint(path.points[j - 1], path, placement, left)
    const b = placePathPoint(path.points[j], path, placement, left)
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    samples.push({ frame: startFrame + i, tMs, ...point, dx: length ? (b.x - a.x) / length : 0, dy: length ? (b.y - a.y) / length : 0 })
    tMs += intervals[i] ?? 0
  }
  return { left, points: path.points.map(placed), samples }
}
