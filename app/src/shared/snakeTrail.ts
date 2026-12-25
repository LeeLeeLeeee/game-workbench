import { MAX_WALK_STRIDE, TRAIL_BODIES } from './characterSettings'
import { isRecord } from './validators'

type Point = [number, number]
interface Picture { width: number; height: number }

export interface SnakeTrail {
  kind: 'snake'
  count: number
  head: Picture & { back: Point }
  body: Picture & { front: Point; back: Point }
  tail: Picture & { front: Point }
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function picture<K extends 'front' | 'back' = never>(value: unknown, ...keys: K[]): value is Picture & Record<K, Point> {
  if (!isRecord(value)) return false
  const { width, height } = value
  if (!integer(width, 1, 512) || !integer(height, 1, 512)) return false
  if (Object.keys(value).length !== keys.length + 2) return false
  return keys.every(key => {
    const point = value[key]
    return Array.isArray(point) && point.length === 2 && integer(point[0], 0, width - 1) && integer(point[1], 0, height - 1)
  })
}

function validTrail(raw: unknown): raw is SnakeTrail {
  if (!isRecord(raw) || Object.keys(raw).length !== 5 || raw.kind !== 'snake' || !integer(raw.count, TRAIL_BODIES.min, TRAIL_BODIES.max)) return false
  return picture(raw.head, 'back') && picture(raw.body, 'front', 'back') && picture(raw.tail, 'front')
}

export function readSnakeTrail(raw: unknown): SnakeTrail | null {
  if (!validTrail(raw)) return null
  if (raw.head.back[0] * 2 >= raw.head.width || raw.tail.front[0] === 0) return null
  const { front, back } = raw.body
  return front[1] === back[1] && integer(front[0] - back[0], 2, 256) ? raw : null
}

type LegSegment = Picture & { front: Point; back: Point }
export interface WalkTrail {
  kind: 'walk'
  count: 2 | 4 | 6 | 8
  stride: number
  body: Picture
  /** The same two image slots carry proximal and distal segments for every pair. */
  head: LegSegment
  tail: LegSegment
  legs: { hip: Point; foot: Point; bend: 1 | -1 }[]
}
export type MovementTrail = SnakeTrail | WalkTrail

function segment(value: unknown): value is LegSegment {
  if (!picture(value, 'front', 'back')) return false
  const { front, back } = value
  return front[0] !== back[0] || front[1] !== back[1]
}

function validWalk(raw: unknown): raw is WalkTrail {
  if (!isRecord(raw) || raw.kind !== 'walk' || Object.keys(raw).length !== 7) return false
  if (raw.count !== 2 && raw.count !== 4 && raw.count !== 6 && raw.count !== 8) return false
  if (!integer(raw.stride, 1, MAX_WALK_STRIDE) || !picture(raw.body) || !segment(raw.head) || !segment(raw.tail)) return false
  if (!Array.isArray(raw.legs) || raw.legs.length !== raw.count) return false
  const { width, height } = raw.body
  for (const leg of raw.legs) {
    if (!isRecord(leg) || Object.keys(leg).length !== 3 || (leg.bend !== 1 && leg.bend !== -1)) return false
    const { hip, foot } = leg
    if (!Array.isArray(hip) || hip.length !== 2 || !integer(hip[0], 0, width - 1) || !integer(hip[1], 0, height - 1)) return false
    if (!Array.isArray(foot) || foot.length !== 2 || !integer(foot[0], -1024, 1024) || !integer(foot[1], -1024, 1024)) return false
  }
  return true
}

export function readWalkTrail(raw: unknown): WalkTrail | null {
  return validWalk(raw) ? raw : null
}

export function readMovementTrail(raw: unknown): MovementTrail | null {
  return readSnakeTrail(raw) ?? readWalkTrail(raw)
}
