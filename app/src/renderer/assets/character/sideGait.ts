import { sideRise } from '../../../shared/characterStage'
import type { WalkTrail } from '../../../shared/snakeTrail'
import type { Point } from './trailPath'
import { HALF_LEAST, LANDED, REST_REACH, SAME, SETTLE, TICK, groupOf, legParts, other, type WalkPart } from './walkGait'

// How a body goes on its feet in a side room, by the same rule as side_trail.gd: it stands with its feet on the point the game moves, finds the
// tops of blocks and platforms, hangs its feet in the air and comes down into its knees. Lengths are in game px, y goes down.

// These are side_trail.gd's own numbers: LEAN_EASE, FLOOR_LEAN, FALL_LEAN, FALL_SPEED, FOLD, TRAIL, HANG_EASE, DIP, MAX_DIP, LIFT, CLIMB, SPREAD, APART and INSET.
const LEAN_RATE = 10, FLOOR_LEAN = 0.3, FALL_LEAN = 0.2, FALL_SPEED = 600
const FOLD = 0.2, DRAG_SECONDS = 0.03, HANG_RATE = 12
const DIP = 0.02, MOST_DIP = 0.3
const LIFT = 0.25, CLIMB = 0.6, SPREAD = 0.65, APART = 0.2, INSET = 1
const STAGGER = 0.18, LOAD = 1.5, KNEE_GAP = 4

export type Pass = 'walk' | 'block' | 'platform'
/** What of a side room can be stood on (side_trail.gd Ground). */
export interface Ground {
  cell: number
  blocks: (at: Point) => boolean
  /** The top of what is stood on in this column, coming from a floor at `y`: up a block, on the level or down. Infinity without one. */
  beside: (column: number, y: number, climb: number) => number
  /** The first floor at or below a point, as wide as a body stands. */
  under: (at: Point) => number
  /** The column that holds a body here, its own one first; null in the air. */
  holds: (at: Point) => number | null
  /** How far one can go along this height from `x` to `to` before a wall. */
  along: (x: number, to: number, y: number) => number
  /** Where a foot stops in this column on the way to the next one. */
  edge: (column: number, next: number) => number
  /** Up out of the blocks. */
  out: (at: Point) => Point
}

/** `rows`: below this many no floor is looked for. */
export function groundOf(pass: (x: number, y: number) => Pass, cell: number, rows: number): Ground {
  const cellOf = (value: number): number => Math.floor(value / cell)
  const down = (column: number, row: number): number => {
    for (let at = row; at < rows; at++) if (pass(column, at) !== 'walk') return at * cell
    return Infinity
  }
  const beside = (column: number, y: number, climb: number): number => {
    let row = Math.round(y / cell)
    if (pass(column, row - 1) !== 'block') return down(column, row)
    while (pass(column, row - 1) === 'block') if (y - --row * cell > climb) return Infinity
    return row * cell
  }
  const columns = (x: number): number[] => {
    const first = Math.floor(x / cell - 0.25), last = Math.floor(x / cell + 0.2499)
    return Array.from({ length: last - first + 1 }, (_, index) => first + index)
  }
  const edge = (column: number, next: number): number => next > column ? (column + 1) * cell - INSET : column * cell + INSET
  return {
    cell, beside, edge,
    blocks: ([x, y]) => pass(cellOf(x), cellOf(y)) === 'block',
    under: ([x, y]) => {
      // A wall beside it is no floor.
      const row = Math.ceil(y / cell - 0.01)
      return Math.min(...columns(x).filter((column) => column === cellOf(x) || pass(column, row - 1) !== 'block').map((column) => down(column, row)))
    },
    holds: ([x, y]) => [cellOf(x), ...columns(x)].find((column) => Math.abs(beside(column, y, 0) - y) < 0.5) ?? null,
    along: (x, to, y) => {
      const row = Math.floor((y - 0.01) / cell), last = cellOf(to)
      for (let column = cellOf(x); column !== last;) {
        const next = column + Math.sign(last - column)
        if (pass(next, row) === 'block') return edge(column, next)
        column = next
      }
      return to
    },
    out: ([x, y]) => {
      let row = cellOf(y), high = y
      while (pass(cellOf(x), row) === 'block' && row > -200) high = row-- * cell
      return [x, high]
    }
  }
}

export interface SideWalker {
  trail: WalkTrail
  scale: number
  a: number
  b: number
  /** From the floor to the middle of the body at rest, and how far it can go down into its knees. */
  rise: number
  low: number
  /** Where each hip is from the middle of a body that looks right, and each foot rests beside the point it stands on. */
  hips: readonly Point[]
  homes: readonly number[]
  bends: readonly (1 | -1)[]
  fromAbove: boolean
  stagger: number
  limit: number
}
export interface SideGait {
  /** The point of the floor the game moves. */
  at: Point
  side: 1 | -1
  lean: number
  /** How far the body is down in its knees. */
  dip: number
  load: number
  air: boolean
  /** How fast it last fell. */
  fall: number
  /** On what they stand, also while they are lifted; in the air where they hang. */
  feet: readonly Point[]
  group: 0 | 1
  part: number
  up: boolean
  first: boolean
  stepSide: 1 | -1
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))
const toward = (from: Point, to: Point, part: number): Point => [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part]
const gap = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1])

export function sideWalkerOf(trail: WalkTrail, scale: number): SideWalker {
  const { body, head, tail, legs } = trail, a = gap(head.front, head.back) * scale, b = gap(tail.front, tail.back) * scale, rise = sideRise(trail) * scale
  // Legs drawn to both sides of the body, as seen from above, are folded down with their knees out over the floor.
  const fromAbove = legs.some(({ hip, foot }) => foot[1] < hip[1]), apart = APART * (a + b)
  const besides = legs.map(({ hip, foot }, leg) => {
    const beside = clamp((foot[0] - hip[0]) * scale, -SPREAD * (a + b), SPREAD * (a + b))
    if (!fromAbove) return beside
    // The far one stands nearer to the body's middle, or the near one would hide it.
    if (beside === 0) return apart / 2 * (leg % 2 ? 1 : -1)
    return leg % 2 ? beside : beside - Math.sign(beside) * apart
  })
  const hips = legs.map(({ hip: [x, y] }): Point => [(x + 0.5 - body.width / 2) * scale, (y + 0.5 - body.height / 2) * scale])
  return { trail, scale, a, b, rise, low: Math.min(MOST_DIP * rise, rise - body.height / 2 * scale), hips, homes: hips.map(([x], leg) => x + besides[leg]),
    fromAbove, stagger: !fromAbove && legs.length >= 6 ? STAGGER : 0,
    bends: legs.map(({ hip, foot, bend }) => !fromAbove ? bend : foot[0] < hip[0] ? 1 : -1),
    limit: Math.max(0, 4 * Math.min(...hips.map(([, y], leg) => Math.sqrt(Math.max(0, (a + b) ** 2 - (rise - y) ** 2)) - Math.abs(besides[leg])))) }
}
export const sideStride = ({ scale, limit }: SideWalker, stride: number): number => Math.min(stride * scale, limit)

const middleOf = ({ rise, low }: SideWalker, { at, dip, load }: Pick<SideGait, 'at' | 'dip' | 'load'>): Point =>
  [at[0], at[1] - rise + Math.min(low, dip + load)]

const hipOf = (walker: SideWalker, leg: number, gait: Pick<SideGait, 'at' | 'side' | 'dip' | 'load' | 'lean'>): Point => {
  const { hips } = walker, { side, lean } = gait, [mx, my] = middleOf(walker, gait)
  const x = hips[leg][0] * side, y = hips[leg][1]
  return [mx + x * Math.cos(lean) - y * Math.sin(lean), my + x * Math.sin(lean) + y * Math.cos(lean)]
}

const delayOf = ({ stagger, homes }: SideWalker, leg: number, side: number, stepSide: number): number => {
  if (stagger === 0) return 0
  const last = homes.length / 2 - 1, pair = Math.floor(leg / 2)
  return stagger * (side === stepSide ? pair : last - pair) / last
}
const advance = (part: number, start: number, end: number): number => {
  const u = clamp((part - start) / (end - start), 0, 1)
  return u * u * (3 - 2 * u)
}
export const sideSwings = (walker: SideWalker, { up, group, part, side, stepSide }: SideGait, leg: number): boolean => {
  const delay = delayOf(walker, leg, side, stepSide)
  return up && groupOf(leg) === group && part >= delay && part < 1 - walker.stagger + delay
}

/** Where a foot comes to stand on the way from the body to `x`: over steps it can take, short of walls, edges and what the leg does not reach. */
function stand({ a, b, hips, rise }: SideWalker, ground: Ground, leg: number, side: number, x: number, body: Point,
  hip: Point = [body[0] + hips[leg][0] * side, body[1] + hips[leg][1] - rise]): Point {
  const { cell } = ground, held = ground.holds(body)
  if (held === null) return [x, body[1]]
  const long = a + b, last = Math.floor(x / cell)
  let column = held, y = body[1], near = clamp(body[0], column * cell + INSET, (column + 1) * cell - INSET)
  while (column !== last) {
    const next = column + Math.sign(last - column), top = ground.beside(next, y, CLIMB * rise - (body[1] - y)), first: Point = [Math.max(column, next) * cell - (next > column ? 0 : 0.01), top]
    if (top === Infinity || gap(hip, first) > long) return [ground.edge(column, next), y]
    column = next
    y = top
    near = first[0]
  }
  const wide = Math.sqrt(Math.max(0, long ** 2 - (y - hip[1]) ** 2)), reached = clamp(x, hip[0] - wide, hip[0] + wide)
  return [reached === x ? x : clamp(reached, Math.min(near, x), Math.max(near, x)), y]
}

export function sideStand(walker: SideWalker, ground: Ground, at: Point, side: 1 | -1, flies = false): SideGait {
  const air = flies || ground.holds(at) === null
  const feet = walker.homes.map((home, leg): Point => {
    const x = at[0] + home * side
    return air ? [ground.along(at[0], x, at[1]), at[1] - (flies ? FOLD * walker.rise : 0)] : stand(walker, ground, leg, side, x, at)
  })
  return { at, side, lean: 0, dip: 0, load: 0, air, fall: 0, feet, group: 0, part: 0, up: false, first: false, stepSide: side }
}

/** One tick later, with the body at `to`. `walk`: how far of that it walked by itself; `face`: the side it looks to when it did not walk. */
export function sideTick(walker: SideWalker, stride: number, ground: Ground, gait: SideGait, to: Point, walk: number, face: number, floored: boolean, vy: number, dt = TICK): SideGait {
  const { scale, a, b, rise, homes, limit } = walker, S = sideStride(walker, stride)
  let { side, lean, dip, group, part, up, first, stepSide } = gait
  let feet = [...gait.feet]
  const ease = (goal: number): number => Math.abs(goal - lean) < 0.001 ? goal : lean + (goal - lean) * Math.min(1, LEAN_RATE * dt)

  if ((walk !== 0 ? walk : face) * side < 0) {
    // Mirrored on the spot: the feet stay, and the front pairs take over those of the back ones.
    side = side === 1 ? -1 : 1
    const { length } = feet, before = feet
    if (length > 2) feet = before.map((_, leg) => before[length - 2 - Math.floor(leg / 2) * 2 + leg % 2])
    if (length % 4 === 0) group = other(group)
  }
  if (!floored) {
    const { at } = gait, late = clamp((to[0] - at[0]) / dt * DRAG_SECONDS, -FOLD * rise, FOLD * rise), drop = vy > 0 ? 0 : -FOLD * rise
    feet = feet.map(([x, y], leg): Point => {
      const foot = toward([x + to[0] - at[0], y + to[1] - at[1]], [to[0] + homes[leg] * side - late, to[1] + drop], Math.min(1, HANG_RATE * dt))
      return [ground.along(to[0], foot[0], foot[1]), foot[1]]
    })
    return { at: to, side, lean: ease(side * clamp(vy / FALL_SPEED, -1, 1) * FALL_LEAN), dip: 0, load: 0, air: true, fall: vy, feet, group, part: 0, up: false, first, stepSide }
  }
  if (gait.air) {
    feet = feet.map(([x], leg) => stand(walker, ground, leg, side, x, to))
    dip = clamp(gait.fall * DIP, 0, walker.low)
  }

  const from: Point = [gait.at[0], to[1]], walks = walk !== 0, half = Math.max(S / 2, Math.min(Math.abs(walk) / dt * HALF_LEAST, limit / 2), 2 * scale)
  const lead = Math.sign(walk) * half / 2, whole = walks ? Math.abs(walk) / half : dt / SETTLE
  const goal = (leg: number, body: Point, ahead = lead): Point => stand(walker, ground, leg, side, body[0] + homes[leg] * side + ahead, body)
  const off = (which: number, body: Point): number => Math.max(...feet.map((foot, leg) => groupOf(leg) === which ? gap(foot, goal(leg, body)) : 0))
  let left = whole
  while (left > 0) {
    const before = toward(from, to, 1 - left / whole)
    if (!up) {
      const offs = [off(0, before), off(1, before)]
      if (walks) group = offs[1] > offs[0] + SAME ? 1 : 0
      else {
        const late = ([other(group), group] as const).find((which) => offs[which] > Math.max(scale, S / 8))
        if (late === undefined) break
        group = late
      }
      first = walks
      part = 0
      up = true
      stepSide = side
    }
    const rate = first ? 2 : 1, went = Math.min(1 - part, left * rate)
    left -= went / rate
    if (left < 1e-9) left = 0
    const body = toward(from, to, 1 - left / whole), landed = part + went >= LANDED, after = landed ? 1 : part + went
    feet.forEach((foot, leg) => {
      if (groupOf(leg) !== group) return
      const delay = delayOf(walker, leg, side, stepSide), end = 1 - walker.stagger + delay
      if (part >= end || after <= delay) return
      const sample = toward(before, body, clamp((Math.min(after, end) - part) / went, 0, 1))
      const target = goal(leg, sample)
      const a = advance(part, delay, end), b = advance(after, delay, end)
      feet[leg] = after >= end ? target : toward(foot, target, (b - a) / (1 - a))
    })
    part += went
    if (!landed) continue
    part = 0
    first = false
    up = walks
    stepSide = side
    if (walks) group = other(group)
  }

  // How the floor under the resting feet lies, by least squares.
  const spots = homes.map((_, leg) => goal(leg, to, 0)), mean = [0, 1].map((axis) => spots.reduce((sum, spot) => sum + spot[axis], 0) / spots.length)
  const across = spots.reduce((sum, [x, y]) => sum + (x - mean[0]) * (y - mean[1]), 0), wide = spots.reduce((sum, [x]) => sum + (x - mean[0]) ** 2, 0)
  const compression = Math.min(walker.low, LOAD * scale, S / 10)
  const load = walks ? compression * Math.sin(Math.PI * part) ** 2 : Math.max(0, gait.load - compression * dt / SETTLE)
  const next = { at: to, side, lean: ease(wide > scale ** 2 ? clamp(Math.atan(across / wide), -FLOOR_LEAN, FLOOR_LEAN) : 0),
    dip: Math.max(0, dip - Math.max(dip * LEAN_RATE * dt, 0.01)), load, air: false, fall: gait.fall, feet, group, part, up, first, stepSide }
  if (walks && side !== stepSide) {
    let needed = 0
    feet.forEach(([x, y], leg) => {
      if (sideSwings(walker, next, leg)) return
      const [hx, hy] = hipOf(walker, leg, next)
      const high = Math.sqrt(Math.max(0, (a + b) ** 2 - (x - hx) ** 2))
      needed = Math.max(needed, y - hy - high)
    })
    next.load = Math.min(load + needed, compression)
  }
  feet.forEach((foot, leg) => {
    const hip = hipOf(walker, leg, next)
    if (gap(foot, hip) <= a + b) return
    const wide = Math.sqrt(Math.max(0, (a + b) ** 2 - (foot[1] - hip[1]) ** 2))
    feet[leg] = stand(walker, ground, leg, side, clamp(foot[0], hip[0] - wide, hip[0] + wide), to, hip)
  })
  return next
}

type SidePart = WalkPart & { long?: number }

/** The pictures from back to front: the legs of the far side, the body and the legs of the near one, whichever way it looks. */
export function sidePose(walker: SideWalker, stride: number, ground: Ground, gait: SideGait): SidePart[] {
  const { trail, a, b, bends, scale, stagger } = walker, { side, lean, feet, part, stepSide } = gait
  const legs = feet.map((foot, leg): SidePart[] => {
    const u = (part - delayOf(walker, leg, side, stepSide)) / (1 - stagger)
    const at = sideSwings(walker, gait, leg) ? ground.out([foot[0], foot[1] - LIFT * sideStride(walker, stride) * Math.sin(Math.PI * u) ** 2]) : foot
    return legParts(trail, leg, [a, b], hipOf(walker, leg, gait), at, bends[leg] * side as 1 | -1)
  })
  if (!walker.fromAbove) for (let leg = 0; leg < legs.length; leg += 2) {
    const [lower, upper] = legs[leg], [near] = legs[leg + 1]
    const shift = Math.max(0, KNEE_GAP * scale - gap(lower.at, near.at)) / 2
    if (shift === 0) continue
    const knee: Point = [lower.at[0] - side * shift, lower.at[1]]
    const foot: Point = [lower.at[0] + b * Math.cos(lower.angle), lower.at[1] + b * Math.sin(lower.angle)]
    legs[leg] = [
      { ...lower, at: knee, angle: Math.atan2(foot[1] - knee[1], foot[0] - knee[0]), long: gap(knee, foot) / b },
      { ...upper, angle: Math.atan2(knee[1] - upper.at[1], knee[0] - upper.at[0]), long: gap(upper.at, knee) / a },
    ]
  }
  const middle: WalkPart = { part: 'body', leg: -1, on: [trail.body.width / 2, trail.body.height / 2], at: middleOf(walker, gait), angle: lean + (side < 0 ? Math.PI : 0), over: side }
  return [...legs.filter((_, leg) => leg % 2 === 0).flat(), middle, ...legs.filter((_, leg) => leg % 2 === 1).flat()]
}
