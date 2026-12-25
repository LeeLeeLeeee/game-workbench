import type { WalkTrail } from '../../../shared/snakeTrail'
import { roadLength, wayBehind, type Point, type Road } from './trailPath'

// How a body goes on its feet, by the same rule as walk_trail.gd: a foot on the floor stays there until its group steps. Lengths are in game px,
// y goes down, angles are clockwise from facing right. In a quarter room all of it is on the floor as it is, not as it is seen: twice as deep (flat, seen).

/** The game moves it this often. */
export const TICK = 1 / 60
// These are walk_trail.gd's own numbers, digit for digit: EASE, TURN, MIRROR, SWING_SECONDS, SETTLE_SECONDS, LIFT, AT_EASE and REACH_STEP.
const TURN_RATE = 12, TURN_MOST = 9.4248
/** It is turned over to face left once its cosine is past this, so that it does not flicker straight up or down. */
const TURN_OVER = 0.17
/** Seconds of its way that half a step has to last at least. */
export const HALF_LEAST = 0.08
/** Seconds a group takes to step where the body stands. */
export const SETTLE = 0.12
const LIFT = 0.06, QUARTER_LIFT = 0.2165
const STAGGER = 0.18, LIFT_PEAK = 0.42, BODY_MAX = 1.75, BODY_RAMP = 0.1
/** In a quarter room the body's picture is tilted by this much of the slope of its way as it is seen, up to the slope STEEP. From there on it catches up,
 * so that it is turned over straight up or down without a jump. */
const TILT = 0.5, STEEP = Math.PI / 4
/** In a quarter room a leg whose foot rests farther to the front than this, in px of the floor, is over the body. */
const IN_FRONT = 1
/** Of a leg's length, how far off a foot rests at most. */
export const REST_REACH = 0.95
/** And in a quarter room: legs painted for a view from above would have no reach left to step with. */
const QUARTER_REACH = 0.85
const PLACE_STEP = 4
/** The part of a step at which a foot is down: short of the whole, so that the game's single precision lands it in the same tick. */
export const LANDED = 1 - 0.001
/** Two groups this near to being as far off, in px, are the same, and the first one steps; and so are two legs as near to the eye. */
export const SAME = 0.001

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
  /** The longest stride the legs reach; in a quarter room `limitOf` has it for the way the body looks. */
  limit: number
  reach: number
  /** Seen in a quarter room, with the middle of the body this far above the floor. */
  quarter: boolean
  rise: number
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
  motion: number
  offset: Point
}

const add = (a: Point, b: Point, times = 1): Point => [a[0] + b[0] * times, a[1] + b[1] * times]
const less = (a: Point, b: Point): Point => add(a, b, -1)
const long = ([x, y]: Point): number => Math.hypot(x, y)
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
export const other = (group: 0 | 1): 0 | 1 => group === 0 ? 1 : 0
/** Neighbours step by turns: left and right, crosswise, three and three, four and four. */
export const groupOf = (leg: number): number => (Math.floor(leg / 2) + leg % 2) % 2
const delayOf = (count: number, leg: number): number => count < 6 ? 0 : STAGGER * (1 - Math.floor(leg / 2) / (count / 2 - 1))
const swingLength = (count: number): number => count < 6 ? 1 : 1 - STAGGER
const localPart = (phase: number, delay: number, length: number): number => clamp((phase - delay) / length, 0, 1)
const smooth = (u: number): number => u * u * (3 - 2 * u)
const swingOf = ({ up, group, part }: Gait, count: number, leg: number): number =>
  up && groupOf(leg) === group ? localPart(part, delayOf(count, leg), swingLength(count)) : 0
export const footInAir = (gait: Gait, count: number, leg: number): boolean => {
  const u = swingOf(gait, count, leg)
  return u > 0 && u < 1
}

const turned = ([x, y]: Point, angle: number, over: number): Point =>
  [x * Math.cos(angle) - over * y * Math.sin(angle), x * Math.sin(angle) + over * y * Math.cos(angle)]

/** A point of the screen on the floor of a quarter room, and back. */
export const flat = ([x, y]: Point, quarter: boolean): Point => quarter ? [x, 2 * y] : [x, y]
export const seen = ([x, y]: Point, quarter: boolean): Point => quarter ? [x, y / 2] : [x, y]

/** A leg from its hip, no longer than it rests at most and no shorter than it folds. */
function legAtRest(way: Point, a: number, b: number, most = REST_REACH): Point {
  const far = long(way), kept = clamp(far, Math.abs(a - b), most * (a + b))
  return far === 0 ? [0, kept] : [way[0] * kept / far, way[1] * kept / far]
}

/** How the body's picture is turned: as it looks, or in a quarter room less far than the way it goes is seen to go. */
function bodyTurn({ quarter }: Walker, angle: number, over: number): number {
  if (!quarter) return angle
  const way = Math.atan2(Math.sin(angle) / 2, over * Math.cos(angle)), past = Math.max(0, Math.abs(way) - STEEP)
  const tilt = Math.sign(way) * (TILT * (Math.abs(way) - past) + past * (Math.PI / 2 - TILT * STEEP) / (Math.PI / 2 - STEEP))
  return over === 1 ? tilt : Math.PI - tilt
}
/** Where a hip is seen from the middle of the body on the floor. */
const hipOf = (walker: Walker, leg: number, angle: number, over: number): Point => add(turned(walker.hips[leg], bodyTurn(walker, angle, over), over), [0, -walker.rise])
/** Where a foot rests on the floor from the middle of the body, by the way it looks. */
export function homeOf(walker: Walker, leg: number, angle: number, over: number): Point {
  const home = turned(walker.homes[leg], angle, over)
  if (!walker.quarter) return home
  const hip = hipOf(walker, leg, angle, over)
  return flat(add(hip, legAtRest(less(seen(home, true), hip), walker.a, walker.b, QUARTER_REACH)), true)
}
/** The longest stride every leg reaches while the body looks that way. */
export function limitOf(walker: Walker, angle: number, over: number): number {
  if (!walker.quarter) return walker.limit
  const { a, b, hips } = walker, way: Point = [Math.cos(angle), Math.sin(angle) / 2], e = way[0] ** 2 + way[1] ** 2
  return 4 * Math.min(...hips.map((_, leg) => {
    const [x, y] = less(seen(homeOf(walker, leg, angle, over), true), hipOf(walker, leg, angle, over)), on = x * way[0] + y * way[1]
    return (Math.sqrt(Math.max(0, on * on + e * ((a + b) ** 2 - x * x - y * y))) - Math.abs(on)) / e
  }))
}

/** The longest stride there is a way to go for. */
export function farthestOf(walker: Walker): number {
  if (!walker.quarter) return walker.limit
  return Math.max(...Array.from({ length: 33 }, (_, at) => (at / 32 - 0.5) * Math.PI).map((angle) => limitOf(walker, angle, 1)))
}

export function walkerOf(trail: WalkTrail, scale: number, quarter = false): Walker {
  const { body, head, tail, legs } = trail
  const local = ([x, y]: Point): Point => [(x + 0.5 - body.width / 2) * scale, (y + 0.5 - body.height / 2) * scale]
  const a = long(less(head.front, head.back)) * scale, b = long(less(tail.front, tail.back)) * scale
  const hips = legs.map(({ hip }) => local(hip)), reachOf = (homes: readonly Point[]): number => homes.reduce((sum, home) => sum + long(home), 0) / homes.length
  if (quarter) {
    // The feet as they are drawn are on the floor: their middle is how far down it is, and the rest how far they are to the sides.
    const feet = legs.map(({ foot }) => local(foot)), line = feet.reduce((sum, [, y]) => sum + y, 0) / feet.length
    const homes = feet.map(([x, y]): Point => [x, 2 * (y - line)])
    return { trail, scale, a, b, hips, homes, limit: Infinity, reach: reachOf(homes), quarter, rise: Math.max(0, line) }
  }
  const out = legs.map(({ foot }, leg) => legAtRest(less(local(foot), hips[leg]), a, b)), homes = hips.map((hip, leg) => add(hip, out[leg]))
  return { trail, scale, a, b, hips, homes, limit: 4 * Math.min(...out.map(([x, y]) => Math.sqrt((a + b) ** 2 - y * y) - Math.abs(x))), reach: reachOf(homes), quarter, rise: 0 }
}

/** How far one foot goes in a step, in game px: as set, or as far as the legs reach while the body looks that way. */
export const strideOf = (walker: Walker, stride: number, { angle, over }: Pick<Gait, 'angle' | 'over'> = { angle: 0, over: 1 }): number =>
  Math.min(stride * walker.scale, limitOf(walker, angle, over))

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
  return { at, angle, over, feet: walker.homes.map((_, leg) => place(add(at, homeOf(walker, leg, angle, over)), at, open)), group: 0, part: 0, up: false, first: false, motion: 0, offset: [0, 0] }
}

/** One tick later, with the middle of the body at `to`. `walk`: how much of that it walked by itself; the rest pushed it. */
export function tick(walker: Walker, stride: number, gait: Gait, to: Point, walk: Point, open: Open, face: Point = [0, 0], dt = TICK): Gait {
  const { scale, reach, a, b, quarter } = walker, { at: from } = gait
  let { angle, over, group, part, up, first } = gait
  const feet = [...gait.feet], walked = long(walk)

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

  const limit = limitOf(walker, angle, over), S = strideOf(walker, stride, { angle, over }), homes = gait.feet.map((_, leg) => homeOf(walker, leg, angle, over))
  const half = Math.max(S / 2, Math.min(walked / dt * HALF_LEAST, limit / 2), 2 * scale)
  const direction: Point = walked > 0 ? [walk[0] / walked, walk[1] / walked] : [0, 0], lead = add([0, 0], direction, half / 2)
  const next = (leg: number, at: Point): Point => place(add(add(at, homes[leg]), lead), at, open)
  // Position rounding on a straight diagonal must not add walking distance.
  const round = Math.abs(turn) > 0.0001 ? 0.5 * reach * Math.abs(turn) / half : 0
  // Feet painted far out in a quarter room go a long way round: they are not set down sooner for that.
  const gone = walked / half + (quarter ? Math.min(round, dt / HALF_LEAST) : round), whole = walked > 0 ? gone : Math.max(gone, dt / SETTLE)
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
    feet.forEach((foot, leg) => {
      if (groupOf(leg) !== group) return
      const delay = delayOf(feet.length, leg), length = swingLength(feet.length), end = delay + length
      if (part >= end || part + went <= delay) return
      const lands = landed || part + went >= end
      const body = lands ? add(from, less(to, from), 1 - (left + Math.max(0, part + went - end) / rate) / whole) : at
      // Aim ahead by the distance the body still walks after this foot lands, keeping the same planting point.
      const ahead = add(lead, direction, half * (1 - end) / rate), goal = place(add(add(body, homes[leg]), ahead), body, open)
      const before = smooth(localPart(part, delay, length)), after = smooth(localPart(part + went, delay, length))
      feet[leg] = lands ? goal : place(add(foot, less(goal, foot), (after - before) / (1 - before)), body, open)
    })
    part += went
    if (!landed) continue
    part = 0
    first = false
    if (walked > 0) group = other(group); else up = false
  }

  feet.forEach((foot, leg) => {
    const hip = add(seen(to, quarter), hipOf(walker, leg, angle, over)), way = less(seen(foot, quarter), hip), far = long(way)
    if (far <= a + b) return
    const near = flat(add(hip, way, (a + b) / far), quarter)
    feet[leg] = open(near) ? near : place(near, to, open)
  })
  const motion = walked > 0 ? Math.min(1, gait.motion + dt / BODY_RAMP) : 0
  const result: Gait = { at: to, angle, over, feet, group, part, up, first, motion, offset: [0, 0] }
  const across = (group === 0 ? 1 : -1) * over, directionOfLoad: Point = quarter ? [0, -1] : [-Math.sin(angle) * across, Math.cos(angle) * across]
  const last = long(gait.offset), max = BODY_MAX * scale
  const wanted = walked > 0 ? add([0, 0], directionOfLoad, Math.min(S / 10, max) * Math.sin(Math.PI * part) ** 2 * motion)
    : last > 0 ? add([0, 0], gait.offset, Math.max(0, 1 - max * dt / (SETTLE * last))) : gait.offset
  result.offset = reachableOffset(walker, S, result, wanted)
  return result
}

function liftedFoot(walker: Walker, stride: number, gait: Gait, leg: number): Point {
  const u = swingOf(gait, gait.feet.length, leg), v = u <= LIFT_PEAK ? 0.5 * u / LIFT_PEAK : 0.5 + 0.5 * (u - LIFT_PEAK) / (1 - LIFT_PEAK)
  const lift = 16 * v ** 2 * (1 - v) ** 2 * stride * (walker.quarter ? QUARTER_LIFT : LIFT)
  return add(seen(gait.feet[leg], walker.quarter), [0, -lift])
}

/** The body can shift only as far as every leg still reaches its drawn foot. */
function reachableOffset(walker: Walker, stride: number, gait: Gait, wanted: Point): Point {
  let length = long(wanted)
  if (length === 0) return wanted
  const direction: Point = [wanted[0] / length, wanted[1] / length], at = seen(gait.at, walker.quarter)
  gait.feet.forEach((_, leg) => {
    const [x, y] = less(liftedFoot(walker, stride, gait, leg), add(at, hipOf(walker, leg, gait.angle, gait.over)))
    const along = x * direction[0] + y * direction[1]
    length = Math.min(length, along + Math.sqrt(Math.max(0, (walker.a + walker.b) ** 2 - x * x - y * y + along * along)))
  })
  return add([0, 0], direction, Math.max(0, length))
}

/** Whether it stands still with its feet where they belong: a tick on the spot would change nothing. */
export const settled = (walker: Walker, stride: number, gait: Gait, open: Open): boolean => {
  const { up, feet } = gait
  return !up && long(gait.offset) === 0 && tick(walker, stride, gait, gait.at, [0, 0], open).feet.every((foot, leg) => long(less(foot, feet[leg])) < 1e-6)
}

// ── The floor it is tried on ──

/** A cell of the floor that is closed, counted from the middle of the stage. */
export type Cell = readonly [number, number]
/** The cell a point of the floor is in. Those of a quarter room stand on a corner, and are seen as diamonds twice as wide as high (map.gd `_cell_point`). */
export const cellAt = ([x, y]: Point, cell: number, quarter = false): Cell =>
  quarter ? [Math.floor((y + x) / cell), Math.floor((y - x) / cell)] : [Math.floor(x / cell), Math.floor(y / cell)]
/** The corners of a cell as it is seen, one after the other round it. */
export const cellCorners = ([cx, cy]: Cell, cell: number, quarter = false): Point[] =>
  ([[cx, cy], [cx + 1, cy], [cx + 1, cy + 1], [cx, cy + 1]] as const).map(([x, y]): Point => quarter ? [(x - y) * cell / 2, (x + y) * cell / 4] : [x * cell, y * cell])
export const sameCell = (a: Cell, b: Cell): boolean => a[0] === b[0] && a[1] === b[1]
export function openOf(blocks: readonly Cell[], cell: number, quarter = false): Open {
  const closed = new Set(blocks.map(String))
  return (at) => !closed.has(String(cellAt(at, cell, quarter)))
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
export interface WalkPart { part: 'head' | 'body' | 'tail'; leg: number; on: Point; at: Point; angle: number; over: 1 | -1; light?: number }

const facing = (from: Point, to: Point): number => Math.atan2(to[1] - from[1], to[0] - from[0])

/** The two pictures of a leg between its hip and its foot, the lower one first. `side`: to which side it bends; `rest`: where it goes when both are one point. */
export function legParts({ head, tail }: WalkTrail, leg: number, [a, b]: Point, hip: Point, foot: Point, side: 1 | -1, rest: Point = [0, 1]): WalkPart[] {
  /** A joint is the middle of its pixel. */
  const joint = ([x, y]: Point): Point => [x + 0.5, y + 0.5]
  const way = less(foot, hip), far = long(way), [x, y] = far > 0 ? [way[0] / far, way[1] / far] : [rest[0] / (long(rest) || 1), rest[1] / (long(rest) || 1)]
  const kept = clamp(far, Math.abs(a - b) + 0.01, a + b - 0.01), cos = clamp((a * a + kept * kept - b * b) / (2 * a * kept), -1, 1), high = side * a * Math.sqrt(1 - cos * cos)
  const knee: Point = [hip[0] + x * a * cos - y * high, hip[1] + y * a * cos + x * high]
  return [{ part: 'tail', leg, on: joint(tail.front), at: knee, angle: facing(knee, [hip[0] + x * kept, hip[1] + y * kept]), over: side }, { part: 'head', leg, on: joint(head.front), at: hip, angle: facing(hip, knee), over: side }]
}

/** The pictures from back to front where they are seen: the body last, or in a quarter room between the legs behind it and those in front. */
export function walkPose(walker: Walker, stride: number, gait: Gait): WalkPart[] {
  const { trail, a, b, homes, quarter, rise, scale } = walker, { body, legs } = trail, { angle, over, offset } = gait
  const distance = strideOf(walker, stride, gait), at = add(seen(gait.at, quarter), offset)
  const pictures = legs.map(({ bend }, leg): WalkPart[] => {
    const hip = add(at, hipOf(walker, leg, angle, over)), foot = liftedFoot(walker, distance, gait, leg)
    return legParts(trail, leg, [a, b], hip, foot, bend * over as 1 | -1, quarter ? undefined : turned(less(homes[leg], walker.hips[leg]), angle, over))
  })
  const middle: WalkPart = { part: 'body', leg: -1, on: [body.width / 2, body.height / 2], at: add(at, [0, -rise]), angle: bodyTurn(walker, angle, over), over }
  if (!quarter) return [...pictures.flat(), middle]
  const deep = homes.map((home) => Math.round(turned(home, angle, over)[1] / SAME) * SAME), order = legs.map((_, leg) => leg).sort((one, two) => deep[one] - deep[two] || one - two)
  const drawn = (front: boolean): WalkPart[] => order.filter((leg) => deep[leg] > IN_FRONT === front).flatMap((leg) => {
    const light = 0.82 + 0.18 * clamp(1 + (deep[leg] - IN_FRONT) / (8 * scale), 0, 1)
    return pictures[leg].map((part) => ({ ...part, light }))
  })
  return [...drawn(false), middle, ...drawn(true)]
}
