import type { WalkTrail } from '../../../shared/snakeTrail'
import { roadLength, wayBehind, type Point, type Road } from './trailPath'

// How a body goes on its feet, by the same rule as walk_trail.gd: a foot on the floor stays there until its group steps. Lengths are in game px,
// y goes down, angles are clockwise from facing right.

/** The game moves it this often. */
export const TICK = 1 / 60
// These are walk_trail.gd's own numbers, digit for digit: EASE, TURN, MIRROR, SWING_SECONDS, SETTLE_SECONDS, LIFT, AT_EASE and REACH_STEP.
const TURN_RATE = 12, TURN_MOST = 9.4248
/** It is turned over to face left once its cosine is past this, so that it does not flicker straight up or down. */
const TURN_OVER = 0.17
/** Seconds of its way that half a step has to last at least. */
const HALF_LEAST = 0.08
/** Seconds a group takes to step where the body stands. */
const SETTLE = 0.12
/** Of the stride, how high a foot is lifted, as seen from 50° above. */
const LIFT = 0.1607
/** Of a leg's length, how far off a foot rests at most. */
const REST_REACH = 0.95
const PLACE_STEP = 4
/** The part of a step at which a foot is down: short of the whole, so that the game's single precision lands it in the same tick. */
const LANDED = 1 - 0.001
/** Two groups this near to being as far off, in px, are the same, and the first one steps. */
const SAME = 0.001

/** Whether a foot can stand here. */
export type Open = (at: Point) => boolean
export interface Walker {
  trail: WalkTrail
  scale: number
  /** The upper and the lower leg. */
  a: number
  b: number
  /** Where each hip is and each foot rests, from the middle of a body that faces right. */
  hips: readonly Point[]
  homes: readonly Point[]
  /** The longest stride the legs reach. */
  limit: number
  reach: number
}
export interface Gait {
  at: Point
  angle: number
  over: 1 | -1
  /** Where each foot stands, or is on its way over the floor. */
  feet: readonly Point[]
  /** The group that steps, and the part of its step it went; `first`: from standing, half as far. */
  group: 0 | 1
  part: number
  up: boolean
  first: boolean
}

const add = (a: Point, b: Point, times = 1): Point => [a[0] + b[0] * times, a[1] + b[1] * times]
const less = (a: Point, b: Point): Point => add(a, b, -1)
const long = ([x, y]: Point): number => Math.hypot(x, y)
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
const other = (group: 0 | 1): 0 | 1 => group === 0 ? 1 : 0
/** Neighbours step by turns: left and right, crosswise, three and three, four and four. */
export const groupOf = (leg: number): number => (Math.floor(leg / 2) + leg % 2) % 2

const turned = ([x, y]: Point, angle: number, over: number): Point =>
  [x * Math.cos(angle) - over * y * Math.sin(angle), x * Math.sin(angle) + over * y * Math.cos(angle)]

export function walkerOf(trail: WalkTrail, scale: number): Walker {
  const { body, head, tail, legs } = trail
  const local = ([x, y]: Point): Point => [(x + 0.5 - body.width / 2) * scale, (y + 0.5 - body.height / 2) * scale]
  const a = long(less(head.front, head.back)) * scale, b = long(less(tail.front, tail.back)) * scale
  const hips = legs.map(({ hip }) => local(hip))
  const out = legs.map(({ foot }, leg): Point => {
    const way = less(local(foot), hips[leg]), far = long(way), kept = clamp(far, Math.abs(a - b), REST_REACH * (a + b))
    return far === 0 ? [0, kept] : [way[0] * kept / far, way[1] * kept / far]
  })
  const homes = hips.map((hip, leg) => add(hip, out[leg]))
  return { trail, scale, a, b, hips, homes, limit: 4 * Math.min(...out.map(([x, y]) => Math.sqrt((a + b) ** 2 - y * y) - Math.abs(x))), reach: homes.reduce((sum, home) => sum + long(home), 0) / homes.length }
}

/** How far one foot goes in a step, in game px: as set, or as far as the legs reach. */
export const strideOf = ({ scale, limit }: Walker, stride: number): number => Math.min(stride * scale, limit)

/** The last place a foot can stand on the straight way there from the middle of the body. It never goes past a wall. */
export function place(target: Point, from: Point, open: Open): Point {
  const way = less(target, from), steps = Math.ceil(long(way) / PLACE_STEP)
  let kept = from
  for (let step = 1; step <= steps; step++) {
    const next = step === steps ? target : add(from, way, step / steps)
    if (!open(next)) return kept
    kept = next
  }
  return kept
}

/** It stands with every foot where it rests. */
export function standAt(walker: Walker, at: Point, angle: number, open: Open): Gait {
  const over = Math.cos(angle) < 0 ? -1 : 1
  return { at, angle, over, feet: walker.homes.map((home) => place(add(at, turned(home, angle, over)), at, open)), group: 0, part: 0, up: false, first: false }
}

/** One tick later, with the middle of the body at `to`. `walk`: how much of that it walked by itself; the rest pushed it. */
export function tick(walker: Walker, stride: number, gait: Gait, to: Point, walk: Point, open: Open, face: Point = [0, 0], dt = TICK): Gait {
  const { homes, hips, scale, limit, reach, a, b } = walker, { at: from } = gait
  let { angle, over, group, part, up, first } = gait
  const feet = [...gait.feet], walked = long(walk), S = strideOf(walker, stride)

  const goal = walked > 0 ? walk : face
  let turn = 0
  if (goal[0] !== 0 || goal[1] !== 0) {
    const ahead = Math.atan2(goal[1], goal[0]) - angle, diff = Math.atan2(Math.sin(ahead), Math.cos(ahead))
    // Right round, it always turns the same way.
    const full = Math.abs(diff) > Math.PI - 0.01 ? Math.PI : diff
    turn = Math.abs(full) < 0.001 ? full : clamp(full * TURN_RATE * dt, -TURN_MOST * dt, TURN_MOST * dt)
    angle += turn
  }
  const cos = Math.cos(angle)
  if (over === 1 ? cos < -TURN_OVER : cos > TURN_OVER) {
    // Turned over, its left legs are its right ones: the feet stay on the floor and change legs.
    over = over === 1 ? -1 : 1
    for (let leg = 0; leg < feet.length; leg += 2) [feet[leg], feet[leg + 1]] = [feet[leg + 1], feet[leg]]
    group = other(group)
  }

  const half = Math.max(S / 2, Math.min(walked / dt * HALF_LEAST, limit / 2), 2 * scale)
  const lead: Point = walked > 0 ? [walk[0] / walked * half / 2, walk[1] / walked * half / 2] : [0, 0]
  const next = (leg: number, at: Point): Point => place(add(add(at, turned(homes[leg], angle, over)), lead), at, open)
  const gone = walked + 0.5 * reach * Math.abs(turn), whole = walked > 0 ? gone / half : Math.max(gone / half, dt / SETTLE)
  let left = whole
  const along = (): Point => add(from, less(to, from), 1 - left / whole)
  const off = (which: number, at: Point): number => Math.max(...feet.map((foot, leg) => groupOf(leg) === which ? long(less(foot, next(leg, at))) : 0))
  while (left > 0) {
    if (!up) {
      const at = along(), offs = [off(0, at), off(1, at)]
      if (walked > 0) { group = offs[1] > offs[0] + SAME ? 1 : 0; first = true } else {
        const late = ([other(group), group] as const).find((which) => offs[which] > Math.max(scale, S / 8))
        if (late === undefined) break
        group = late
        first = false
      }
      part = 0
      up = true
    }
    const rate = first ? 2 : 1, went = Math.min(1 - part, left * rate)
    left -= went / rate
    if (left < 1e-9) left = 0
    const at = along(), landed = part + went >= LANDED
    // On its way it does not cross the corner of a wall either.
    feet.forEach((foot, leg) => { if (groupOf(leg) === group) feet[leg] = landed ? next(leg, at) : place(add(foot, less(next(leg, at), foot), went / (1 - part)), at, open) })
    part += went
    if (!landed) continue
    part = 0
    first = false
    if (walked > 0) group = other(group); else up = false
  }

  feet.forEach((foot, leg) => {
    const hip = add(to, turned(hips[leg], angle, over)), way = less(foot, hip), far = long(way)
    if (far <= a + b) return
    const near = add(hip, way, (a + b) / far)
    feet[leg] = open(near) ? near : place(near, to, open)
  })
  return { at: to, angle, over, feet, group, part, up, first }
}

/** Whether it stands still with its feet where they belong: a tick on the spot would change nothing. */
export const settled = (walker: Walker, stride: number, gait: Gait, open: Open): boolean => {
  const { up, feet } = gait
  return !up && tick(walker, stride, gait, gait.at, [0, 0], open).feet.every((foot, leg) => long(less(foot, feet[leg])) < 1e-6)
}

// ── The floor it is tried on ──

/** A cell of the floor that is closed, counted from the middle of the stage. */
export type Cell = readonly [number, number]
export const cellAt = ([x, y]: Point, cell: number): Cell => [Math.floor(x / cell), Math.floor(y / cell)]
export const sameCell = (a: Cell, b: Cell): boolean => a[0] === b[0] && a[1] === b[1]
export function openOf(blocks: readonly Cell[], cell: number): Open {
  const closed = new Set(blocks.map(String))
  return (at) => !closed.has(String(cellAt(at, cell)))
}
export const pointOn = (road: Road, gone: number): Point => wayBehind(road, gone, 0)[0]

/** How far along the road the body can be from where it is at `gone`: up to a closed cell on each side, as in the game where its middle
 * cannot enter one. A round road that nothing closes has no end. `first`: where an open road begins for the body. */
export function stretchOf(road: Road, gone: number, open: Open, first = 0): { begin: number; end: number } {
  const whole = roadLength(road), low = road.closed ? gone - whole : first, high = road.closed ? gone + whole : whole
  const free = (way: 1 | -1, last: number): number | null => {
    for (let at = gone; ; at += way) {
      const next = way > 0 ? Math.min(at + 1, last) : Math.max(at - 1, last)
      if (!open(pointOn(road, next))) return at
      if (next === last) return null
    }
  }
  const back = free(-1, low), ahead = free(1, high)
  return { begin: back ?? (road.closed ? 0 : low), end: ahead ?? (road.closed ? Infinity : high) }
}

/** One picture where it is drawn: its own point `on` is put at `at`, turned by `angle`, and turned over across that when `over` is -1. */
export interface WalkPart { part: 'head' | 'body' | 'tail'; leg: number; on: Point; at: Point; angle: number; over: 1 | -1 }

const facing = (from: Point, to: Point): number => Math.atan2(to[1] - from[1], to[0] - from[0])

/** The pictures from back to front, the body last. */
export function walkPose(walker: Walker, stride: number, { at, angle, over, feet, group, part, up }: Gait): WalkPart[] {
  const { trail: { head, tail, body, legs }, a, b, hips, homes } = walker
  /** A joint is the middle of its pixel. */
  const joint = ([x, y]: Point): Point => [x + 0.5, y + 0.5]
  const lift = up ? strideOf(walker, stride) * LIFT * Math.sin(Math.PI * part) : 0
  const parts = legs.flatMap(({ bend }, leg): WalkPart[] => {
    const hip = add(at, turned(hips[leg], angle, over)), foot: Point = [feet[leg][0], feet[leg][1] - (groupOf(leg) === group ? lift : 0)]
    const way = less(foot, hip), far = long(way), rest = turned(less(homes[leg], hips[leg]), angle, over)
    const [x, y] = far > 0 ? [way[0] / far, way[1] / far] : [rest[0] / (long(rest) || 1), rest[1] / (long(rest) || 1)]
    const kept = clamp(far, Math.abs(a - b) + 0.01, a + b - 0.01), side = bend * over as 1 | -1
    const cos = clamp((a * a + kept * kept - b * b) / (2 * a * kept), -1, 1), high = side * a * Math.sqrt(1 - cos * cos)
    const knee: Point = [hip[0] + x * a * cos - y * high, hip[1] + y * a * cos + x * high]
    return [{ part: 'tail', leg, on: joint(tail.front), at: knee, angle: facing(knee, [hip[0] + x * kept, hip[1] + y * kept]), over: side }, { part: 'head', leg, on: joint(head.front), at: hip, angle: facing(hip, knee), over: side }]
  })
  return [...parts, { part: 'body', leg: -1, on: [body.width / 2, body.height / 2], at, angle, over }]
}
