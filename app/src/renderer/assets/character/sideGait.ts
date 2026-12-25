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
  limit: number
}
export interface SideGait {
  /** The point of the floor the game moves. */
  at: Point
  side: 1 | -1
  lean: number
  /** How far the body is down in its knees. */
  dip: number
  air: boolean
  /** How fast it last fell. */
  fall: number
  /** On what they stand, also while they are lifted; in the air where they hang. */
  feet: readonly Point[]
  group: 0 | 1
  part: number
  up: boolean
  first: boolean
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
    bends: legs.map(({ hip, foot, bend }) => !fromAbove ? bend : foot[0] < hip[0] ? 1 : -1),
    limit: Math.max(0, 4 * Math.min(...hips.map(([, y], leg) => Math.sqrt(Math.max(0, (a + b) ** 2 - (rise - y) ** 2)) - Math.abs(besides[leg])))) }
}
export const sideStride = ({ scale, limit }: SideWalker, stride: number): number => Math.min(stride * scale, limit)

const hipOf = ({ hips, rise }: SideWalker, leg: number, { at, side, dip, lean }: Pick<SideGait, 'at' | 'side' | 'dip' | 'lean'>): Point => {
  const x = hips[leg][0] * side, y = hips[leg][1]
  return [at[0] + x * Math.cos(lean) - y * Math.sin(lean), at[1] + dip - rise + x * Math.sin(lean) + y * Math.cos(lean)]
}

/** Where a foot comes to stand on the way from the body to `x`: over steps it can take, short of walls, edges and what the leg does not reach. */
function stand({ a, b, hips, rise }: SideWalker, ground: Ground, leg: number, side: number, x: number, body: Point): Point {
  const { cell } = ground, held = ground.holds(body)
  if (held === null) return [x, body[1]]
  const long = a + b, hip: Point = [body[0] + hips[leg][0] * side, body[1] + hips[leg][1] - rise], last = Math.floor(x / cell)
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
  return { at, side, lean: 0, dip: 0, air, fall: 0, feet, group: 0, part: 0, up: false, first: false }
}

/** One tick later, with the body at `to`. `walk`: how far of that it walked by itself; `face`: the side it looks to when it did not walk. */
export function sideTick(walker: SideWalker, stride: number, ground: Ground, gait: SideGait, to: Point, walk: number, face: number, floored: boolean, vy: number, dt = TICK): SideGait {
  const { scale, a, b, rise, homes, limit } = walker, S = sideStride(walker, stride)
  let { side, lean, dip, group, part, up, first } = gait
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
    return { at: to, side, lean: ease(side * clamp(vy / FALL_SPEED, -1, 1) * FALL_LEAN), dip: 0, air: true, fall: vy, feet, group, part: 0, up: false, first }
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
    if (!up) {
      const body = toward(from, to, 1 - left / whole), offs = [off(0, body), off(1, body)]
      if (walks) group = offs[1] > offs[0] + SAME ? 1 : 0
      else {
        const late = ([other(group), group] as const).find((which) => offs[which] > Math.max(scale, S / 8))
        if (late === undefined) break
        group = late
      }
      first = walks
      part = 0
      up = true
    }
    const rate = first ? 2 : 1, went = Math.min(1 - part, left * rate)
    left -= went / rate
    if (left < 1e-9) left = 0
    const body = toward(from, to, 1 - left / whole), landed = part + went >= LANDED
    feet.forEach((foot, leg) => { if (groupOf(leg) === group) feet[leg] = landed ? goal(leg, body) : toward(foot, goal(leg, body), went / (1 - part)) })
    part += went
    if (!landed) continue
    part = 0
    first = false
    up = walks
    if (walks) group = other(group)
  }

  feet.forEach((foot, leg) => {
    const hip = hipOf(walker, leg, { at: to, side, dip, lean })
    if (gap(foot, hip) <= a + b) return
    const wide = Math.sqrt(Math.max(0, (a + b) ** 2 - (foot[1] - hip[1]) ** 2))
    feet[leg] = stand(walker, ground, leg, side, clamp(foot[0], hip[0] - wide, hip[0] + wide), to)
  })
  // How the floor under the resting feet lies, by least squares.
  const spots = homes.map((_, leg) => goal(leg, to, 0)), mean = [0, 1].map((axis) => spots.reduce((sum, spot) => sum + spot[axis], 0) / spots.length)
  const across = spots.reduce((sum, [x, y]) => sum + (x - mean[0]) * (y - mean[1]), 0), wide = spots.reduce((sum, [x]) => sum + (x - mean[0]) ** 2, 0)
  return { at: to, side, lean: ease(wide > scale ** 2 ? clamp(Math.atan(across / wide), -FLOOR_LEAN, FLOOR_LEAN) : 0),
    dip: Math.max(0, dip - Math.max(dip * LEAN_RATE * dt, 0.01)), air: false, fall: gait.fall, feet, group, part, up, first }
}

/** The pictures from back to front: the legs of the far side, the body and the legs of the near one, whichever way it looks. */
export function sidePose(walker: SideWalker, stride: number, ground: Ground, gait: SideGait): WalkPart[] {
  const { trail, a, b, bends, rise } = walker, { at, side, lean, dip, feet, group, part, up } = gait, lift = up ? sideStride(walker, stride) * LIFT * Math.sin(Math.PI * part) : 0
  const legs = feet.map((foot, leg): WalkPart[] =>
    legParts(trail, leg, [a, b], hipOf(walker, leg, gait), up && groupOf(leg) === group ? ground.out([foot[0], foot[1] - lift]) : foot, bends[leg] * side as 1 | -1))
  const middle: WalkPart = { part: 'body', leg: -1, on: [trail.body.width / 2, trail.body.height / 2], at: [at[0], at[1] + dip - rise], angle: lean + (side < 0 ? Math.PI : 0), over: side }
  return [...legs.filter((_, leg) => leg % 2 === 0).flat(), middle, ...legs.filter((_, leg) => leg % 2 === 1).flat()]
}
