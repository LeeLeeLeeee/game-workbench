import type { ArenaPoint, ArenaShape } from './arena'
import type { CombatBox, CombatView } from './combat'

export const forward = (x: number, y: number, fallback: ArenaPoint = { x: 1, y: 0 }): ArenaPoint => {
  const length = Math.hypot(x, y)
  return length ? { x: x / length, y: y / length } : fallback
}

export function place(origin: ArenaPoint, local: ArenaPoint, facing: ArenaPoint, view: CombatView): ArenaPoint {
  if (view === 'side') return { x: origin.x + local.x * facing.x, y: origin.y + local.y }
  return { x: origin.x + facing.x * local.x - facing.y * local.y, y: origin.y + facing.y * local.x + facing.x * local.y }
}

export function rectangle(box: CombatBox, origin: ArenaPoint, facing: ArenaPoint, view: CombatView): Extract<ArenaShape, { kind: 'rect' }> {
  const { x, y, width, height } = box, way = view === 'top' && box.turn === false ? { x: 1, y: 0 } : facing
  return { kind: 'rect', corners: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
    .map((p) => place(origin, p, way, view)) }
}

const dot = (a: ArenaPoint, b: ArenaPoint): number => a.x * b.x + a.y * b.y
const sub = (a: ArenaPoint, b: ArenaPoint): ArenaPoint => ({ x: a.x - b.x, y: a.y - b.y })
const cross = (a: ArenaPoint, b: ArenaPoint): number => a.x * b.y - a.y * b.x
const lerp = (a: ArenaPoint, b: ArenaPoint, t: number): ArenaPoint => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
const edges = (corners: ArenaPoint[]): [ArenaPoint, ArenaPoint][] => corners.map((a, i) => [a, corners[(i + 1) % corners.length]])
const EPSILON = 1e-8

export function nearestInBox(point: ArenaPoint, corners: ArenaPoint[]): ArenaPoint {
  const start = corners[0], x = sub(corners[1], start), y = sub(corners[3], start), d = sub(point, start)
  const u = Math.max(0, Math.min(1, dot(d, x) / dot(x, x))), v = Math.max(0, Math.min(1, dot(d, y) / dot(y, y)))
  return { x: start.x + u * x.x + v * y.x, y: start.y + u * x.y + v * y.y }
}

export function contactPoint(attack: ArenaShape, hurt: Extract<ArenaShape, { kind: 'rect' }>): ArenaPoint | null {
  const corners = hurt.corners
  if (attack.kind === 'circle') {
    const p = nearestInBox(attack, corners)
    return (attack.x - p.x) ** 2 + (attack.y - p.y) ** 2 < attack.radius ** 2 - EPSILON ? p : null
  }
  // Rectangle edge normals give all separating axes, including the two axes in a side view.
  for (const [a, b] of [...edges(corners), ...edges(attack.corners)]) {
    const axis = { x: a.y - b.y, y: b.x - a.x }
    const p = corners.map((c) => dot(c, axis)), q = attack.corners.map((c) => dot(c, axis))
    if (Math.min(Math.max(...p), Math.max(...q)) - Math.max(Math.min(...p), Math.min(...q)) <= EPSILON) return null
  }
  let polygon = attack.corners
  const sign = Math.sign(cross(sub(corners[1], corners[0]), sub(corners[3], corners[0])))
  for (const [a, b] of edges(corners)) {
    const edge = sub(b, a), clipped: ArenaPoint[] = []
    for (const [p, q] of edges(polygon)) {
      const dp = cross(edge, sub(p, a)) * sign, dq = cross(edge, sub(q, a)) * sign
      if (dp >= 0) clipped.push(p)
      if ((dp >= 0) !== (dq >= 0)) clipped.push(lerp(p, q, dp / (dp - dq)))
    }
    polygon = clipped
  }
  const center = { x: 0, y: 0 }
  let area = 0
  for (const [p, q] of edges(polygon)) {
    const weight = cross(p, q)
    area += weight
    center.x += (p.x + q.x) * weight
    center.y += (p.y + q.y) * weight
  }
  return Math.abs(area) > EPSILON ? { x: center.x / (3 * area), y: center.y / (3 * area) } : null
}
