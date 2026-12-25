import { sideRise } from '../../../shared/characterStage'
import type { SnakeTrail } from '../../../shared/snakeTrail'
import type { Ground } from './sideGait'
import { LEAST_BODY, SWING_MS, TURN_OVER, backAlong, bodyLength, neckLength, type Overs, type Point, type TrailPart } from './trailPath'
import { TICK } from './walkGait'

// A snake in a side room, by the same rule as side_trail.gd: the way its head went lies on the floor, the body follows it, and what has no floor
// under it comes down. Lengths are in game px, y goes down.

// These are side_trail.gd's own numbers HEAD_LEAN, HEAD_FALL, HEAD_EASE and SETTLE_CELLS, and snake_trail.gd's SPACING, BEND and SPARE.
const HEAD_LEAN = 0.35, HEAD_FALL = 0.9, HEAD_RATE = 12, SETTLE_CELLS = 8
const SPACING = 8, BEND = 0.03, SPARE = 2

export interface SideSnake {
  trail: SnakeTrail
  scale: number
  /** As much of the way is kept as this many bodies lie on. */
  most: number
  flies: boolean
}
export interface SnakeWay {
  /** Oldest first; the last one is the point of the floor under the head. */
  points: readonly Point[]
  side: 1 | -1
  lean: number
  /** How far it went since it last turned round, and that with what it swung standing: at the neck's length the neck is behind the head. */
  turned: number
  swing: number
  /** Some of it may have no floor under it. */
  loose: boolean
  /** The longest it has been: a part that had room to come out stays out, folded back along a way that was pushed together. */
  longest: number
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
const gap = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1])
const facing = (front: Point, back: Point): number => Math.atan2(front[1] - back[1], front[0] - back[0])
const needed = ({ trail, scale, most }: SideSnake, { cell }: Ground): number => (neckLength(trail) + bodyLength(trail) * most + trail.tail.front[0]) * scale + SPARE * cell

/** It lies straight behind the head, as far as there is room. */
export function snakeLies(snake: SideSnake, ground: Ground, to: Point, side: 1 | -1): SnakeWay {
  const lies = !snake.flies && ground.holds(to) !== null, whole = needed(snake, ground), points: Point[] = [to]
  let length = 0
  while (length < whole) {
    const next: Point = [to[0] - side * (length + 2), to[1]]
    if (ground.blocks([next[0], next[1] - 1]) || lies && ground.holds(next) === null) break
    length += 2
    if (length % SPACING === 0) points.push(next)
  }
  if (length % SPACING !== 0) points.push([to[0] - side * length, to[1]])
  return { points: points.reverse(), side, lean: 0, turned: Infinity, swing: Infinity, loose: false, longest: length }
}
const lengthOf = (points: readonly Point[]): number => points.slice(1).reduce((sum, point, index) => sum + gap(points[index], point), 0)

const neckOf = ({ trail, scale }: SideSnake): number => neckLength(trail) * scale
/** The head is mirrored on the spot; its neck goes through under it. */
function faced(snake: SideSnake, way: SnakeWay, look: number): SnakeWay {
  if (look === 0 || look === way.side) return way
  const neck = neckOf(snake)
  return { ...way, side: look < 0 ? -1 : 1, turned: 0, swing: neck - Math.min(way.swing, neck) }
}

/** The head went to `to`: its own steps lengthen the way, a push or a fall carries the way along. */
export function snakeGoes(snake: SideSnake, ground: Ground, way: SnakeWay, to: Point, walked: boolean): SnakeWay {
  const { flies } = snake, { points } = way, last = points[points.length - 1], dx = to[0] - last[0], dy = to[1] - last[1], step = Math.hypot(dx, dy)
  if (step === 0) return way
  if (!walked || !flies && dx === 0) {
    const pushed = dx === 0 && !flies ? points : points.map(([x, y]): Point => {
      const next: Point = [ground.along(x, x + dx, y), y]
      return flies && !ground.blocks([next[0], y + dy]) ? [next[0], y + dy] : next
    })
    return { ...way, points: [...pushed.slice(0, -1), to], loose: !flies }
  }
  const now = Math.abs(dx) > TURN_OVER * step ? faced(snake, way, Math.sign(dx)) : way, gone = { ...now, turned: now.turned + step, swing: now.swing + step, loose: !flies }
  if (points.length > 1) {
    const before = points[points.length - 2], side = gap(before, last), x = (last[0] - before[0]) / (side || 1), y = (last[1] - before[1]) / (side || 1)
    if (side + step <= SPACING && (x * dx + y * dy) / step > 0 && Math.abs(x * dy - y * dx) / step < BEND) return { ...gone, points: [...points.slice(0, -1), to] }
  }
  return { ...gone, points: [...points, to] }
}

/** Once a tick, after the head went. `walked`: whether it did by itself; `face`: the side it looks to when not. */
export function snakeTick(snake: SideSnake, ground: Ground, before: SnakeWay, walked: boolean, face: number, floored: boolean, vy: number, dt = TICK): SnakeWay {
  const neck = neckOf(snake), way = walked ? before : faced(snake, before, Math.sign(face))
  const swing = !walked && way.swing < neck ? way.swing + neck / SWING_MS * 1000 * dt : way.swing
  let { points, loose } = way
  if (loose) {
    // Not past a head that falls as well.
    const step = Math.max(vy, SETTLE_CELLS * ground.cell) * dt, high = points[points.length - 1][1]
    loose = !floored
    points = points.map((point, index): Point => {
      const floor = index < points.length - 1 ? ground.under(point) : point[1]
      if (floor - point[1] <= 0.01) return point
      loose = true
      return [point[0], Math.min(point[1] + step, floor, !floored && point[1] <= high ? high : Infinity)]
    })
  }
  const whole = needed(snake, ground)
  for (let index = points.length - 1, length = 0; index > 0; index--) {
    length += gap(points[index], points[index - 1])
    if (length < whole) continue
    points = points.slice(index - 1)
    break
  }
  // The head looks along its neck's length of the way.
  const head = points[points.length - 1], back = backAlong(points.toReversed(), Math.min(neck, way.turned)), x = head[0] - back[0], y = head[1] - back[1], most = floored ? HEAD_LEAN : HEAD_FALL
  const goal = Math.hypot(x, y) > 0.001 ? way.side * clamp(Math.atan2(y, Math.abs(x)), -most, most) : 0
  return { ...way, points, loose, swing, longest: Math.max(way.longest, lengthOf(points)), lean: Math.abs(goal - way.lean) > 0.001 ? way.lean + (goal - way.lean) * Math.min(1, HEAD_RATE * dt) : way.lean }
}

/** Whether nothing of it moves on while its head stands. */
export const snakeRests = (snake: SideSnake, { loose, swing }: SnakeWay): boolean => !loose && swing >= neckOf(snake)

/** The parts from back to front: the tail, the bodies up to the head, and the head. Without the room for them behind the head the last ones are left out. */
export function sideSnakePose({ trail, scale, flies }: SideSnake, count: number, { points, side, lean, swing, longest }: SnakeWay, before: Overs = new Map()): TrailPart[] {
  const { head, body, tail } = trail, neck = neckLength(trail) * scale, step = bodyLength(trail) * scale, way = points.toReversed()
  const whole = lengthOf(way), most = Math.max(whole, longest), end = neck + step * count + tail.front[0] * scale
  const out = end <= most + 0.01 ? count + 1 : clamp(Math.floor((most + 0.01 - neck) / step), 0, count), bodies = Math.min(out, count)
  const belly = (body.height - body.front[1]) * scale, spot = (length: number): Point => { const [x, y] = backAlong(way, length > whole ? Math.max(0, 2 * whole - length) : length); return [x, y - belly] }
  const joints = Array.from({ length: bodies + 1 }, (_, index) => spot(neck + step * index)), at: Point = [way[0][0], way[0][1] - sideRise(trail) * scale]
  const x = (head.back[0] - head.width / 2) * scale * side * (Math.min(swing / neck, 1) * 2 - 1), y = (head.back[1] - head.height / 2) * scale
  joints[0] = [at[0] + x * Math.cos(lean) - y * Math.sin(lean), at[1] + x * Math.sin(lean) + y * Math.cos(lean)]
  const overOf = (piece: number, cos: number): 1 | -1 => { const was = before.get(piece) ?? side; return cos * was < -TURN_OVER ? -was as 1 | -1 : was }
  const parts: TrailPart[] = []
  for (let index = 1; index <= bodies; index++) {
    const front = joints[index - 1], room = gap(front, joints[index]), x = joints[index][0] - front[0], y = joints[index][1] - front[1]
    // Drawn in, never stretched: first down to its floor, the rest of it along. One that flies has none.
    if (room > step) {
      const down = flies ? y * step / room : clamp(y, -step, step)
      joints[index] = [front[0] + (flies ? x * step / room : Math.sign(x) * Math.sqrt(step ** 2 - down ** 2)), front[1] + down]
    }
    const angle = facing(front, joints[index])
    if (room >= LEAST_BODY) parts.unshift({ part: 'body', piece: index, on: body.front, at: front, angle, long: Math.min(room, step) / step, over: overOf(index, Math.cos(angle)) })
  }
  if (out > count) {
    const angle = facing(joints[count], spot(end))
    parts.unshift({ part: 'tail', piece: -1, on: tail.front, at: joints[count], angle, long: 1, over: overOf(-1, Math.cos(angle)) })
  }
  return [...parts, { part: 'head', piece: 0, on: [head.width / 2, head.height / 2], at, angle: lean + (side < 0 ? Math.PI : 0), long: 1, over: side }]
}
