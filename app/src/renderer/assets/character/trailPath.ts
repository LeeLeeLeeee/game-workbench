import type { SnakeTrail } from '../../../shared/snakeTrail'

// Where a snake's parts are on the way its head went, by the same rule as snake_trail.gd. All lengths are in game px.

export type Point = readonly [number, number]
/** A way to try the snake on. A closed one goes round and round. `lead`: how many points come before the one the head starts at. */
export interface Road { points: readonly Point[]; closed: boolean; lead?: number }
/** One part where it is drawn: its picture's own point `on` is put at `at`, turned by `angle` from facing right and `long` times as long, and upside
 * down when `over` is -1. `piece`: 0 the head, then the bodies from the front, -1 the tail. */
export interface TrailPart { part: 'head' | 'body' | 'tail'; piece: number; on: Point; at: Point; angle: number; long: number; over: 1 | -1 }
/** Which way up each piece was drawn last. */
export type Overs = Map<number, 1 | -1>

const gap = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1])
const between = (a: Point, b: Point, part: number): Point => [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part]
const cornersOf = ({ points, closed }: Road): readonly Point[] => closed ? [...points, points[0]] : points

export const roadLength = (road: Road): number => cornersOf(road).slice(1).reduce((sum, point, index) => sum + gap(road.points[index], point), 0)

/** The way behind a head that went `gone` along the road, the head first. Before the start of an open road it goes straight back. */
export function wayBehind(road: Road, gone: number, length: number): Point[] {
  const corners = cornersOf(road), whole = roadLength(road)
  let left = road.closed ? (gone % whole + whole) % whole : Math.max(0, Math.min(whole, gone)), index = 1
  while (index < corners.length - 1 && left > gap(corners[index - 1], corners[index])) left -= gap(corners[index - 1], corners[index++])
  const side = gap(corners[index - 1], corners[index])
  const way: Point[] = [between(corners[index - 1], corners[index], side && left / side)]
  for (let sum = left; ; sum += gap(corners[index - 1], corners[index])) {
    way.push(corners[index - 1])
    if (sum >= length) return way
    if (--index > 0) continue
    if (road.closed) { index = corners.length - 1; continue }
    const [x, y] = corners[0], far = gap(corners[0], corners[1]) || 1, more = length - sum
    way.push([x - (corners[1][0] - x) / far * more, y - (corners[1][1] - y) / far * more])
    return way
  }
}

/** The point this far back along the way, from its head or from `at`, which is before the point `next`. */
function backAt(way: readonly Point[], length: number, at = way[0], next = 1): Point {
  let left = length, before = at
  for (let index = next; index < way.length; index++) {
    const side = gap(before, way[index])
    if (left <= side && side > 0) return between(before, way[index], left / side)
    left -= side
    before = way[index]
  }
  return way[way.length - 1]
}

export const backAlong = (way: readonly Point[], length: number): Point => backAt(way, length)
export const neckLength = ({ head }: SnakeTrail): number => head.width / 2 - head.back[0]
export const bodyLength = ({ body }: SnakeTrail): number => body.front[0] - body.back[0]
/** From the middle of the head to the end of the tail, stretched out. */
export const trailLength = (trail: SnakeTrail, count: number, scale: number): number =>
  (neckLength(trail) + bodyLength(trail) * count + trail.tail.front[0]) * scale

const facing = (front: Point, back: Point): number => Math.atan2(front[1] - back[1], front[0] - back[0])

/** A sharp turn: how far the head went since, and where it looked before. */
interface Turn { gone: number; from: number }
/** In game px: how finely the way is walked to find its sharp turns. */
const WALK_STEP = 0.5

/** Which way the head looks at `at`, before the point `next` of the way: along its neck's length of the way. In a sharp turn it swings there while
 * it walks as far as its neck is long, and `stood` of that way while it stands. */
function headAngle(way: readonly Point[], neck: number, { gone, from }: Turn, stood = 0, at = way[0], next = 1): number {
  const angle = facing(at, backAt(way, Math.min(neck, gone), at, next)), part = gone / neck + stood
  if (part >= 1) return angle
  const turn = Math.atan2(Math.sin(angle - from), Math.cos(angle - from))
  // Right round, it always swings the same way.
  return from + (Math.PI - Math.abs(turn) < 0.01 ? Math.PI : turn) * part
}

/** The last sharp turn on the way: more than 120° at once, or, when no such turn is going on, from where the head looks. */
function lastTurn(way: readonly Point[], neck: number): Turn {
  let turn: Turn = { gone: Infinity, from: 0 }, ahead: Point | null = null
  for (let next = way.length - 1; next > 0; next--) {
    const from = way[next], to = way[next - 1], side = gap(from, to)
    if (side === 0) continue
    const heading: Point = [(to[0] - from[0]) / side, (to[1] - from[1]) / side], steps = Math.ceil(side / WALK_STEP)
    for (let step = 0; step < steps; step++) {
      if (ahead) {
        const look = headAngle(way, neck, turn, 0, between(from, to, step / steps), next)
        if (heading[0] * ahead[0] + heading[1] * ahead[1] < -0.5 || turn.gone >= neck && heading[0] * Math.cos(look) + heading[1] * Math.sin(look) < -0.5) turn = { gone: 0, from: look }
      }
      ahead = heading
      turn.gone += side / steps
    }
  }
  return turn
}

/** How long a head that stops at the start of a sharp turn takes to swing round (snake_trail.gd SWING_SECONDS). */
export const SWING_MS = 250
/** The part of a sharp turn still to swing where the way ends; 0 out of one. */
export function swingLeft(trail: SnakeTrail, scale: number, way: readonly Point[]): number {
  const neck = neckLength(trail) * scale
  return Math.max(0, 1 - lastTurn(way, neck).gone / neck)
}

/** A body in less room than this is not drawn. */
export const LEAST_BODY = 0.5

/** Which way its head looks, where its parts join, from the head back, and the end of its tail. */
function jointsOf(trail: SnakeTrail, count: number, scale: number, way: readonly Point[], stood: number): { angle: number; step: number; joints: Point[]; end: Point } {
  const { head, tail } = trail
  const neck = neckLength(trail) * scale, step = bodyLength(trail) * scale
  const angle = headAngle(way, neck, lastTurn(way, neck), stood)
  const joints = Array.from({ length: count + 1 }, (_, index) => backAt(way, neck + step * index))
  const end = backAt(way, neck + step * count + tail.front[0] * scale)
  const x = -neck, y = (head.back[1] - head.height / 2) * scale
  joints[0] = [way[0][0] + x * Math.cos(angle) - y * Math.sin(angle), way[0][1] + x * Math.sin(angle) + y * Math.cos(angle)]
  // Like a rope: a joint farther than one body from the one before is drawn in, and a nearer one folds that body.
  for (let index = 1; index <= count; index++) {
    const room = gap(joints[index - 1], joints[index])
    if (room > step) joints[index] = between(joints[index - 1], joints[index], step / room)
  }
  return { angle, step, joints, end }
}

/** The parts of a snake with its head at the start of `way`, in the order they are drawn: the head last, the others from the back of the room.
 * `stood`: the part of a sharp turn its head swung after it stopped. */
export function trailPose(trail: SnakeTrail, count: number, scale: number, way: readonly Point[], stood = 0): TrailPart[] {
  const { head, body, tail } = trail, { angle, step, joints, end } = jointsOf(trail, count, scale, way, stood)
  const last = joints[count], drag = facing(last, end)
  const parts: (TrailPart & { depth: number })[] = [{ part: 'tail', piece: -1, on: tail.front, at: last, angle: drag, long: 1, over: 1, depth: last[1] - Math.sin(drag) * tail.front[0] * scale / 2 }]
  for (let index = count; index > 0; index--) {
    const front = joints[index - 1], back = joints[index], room = gap(front, back)
    if (room >= LEAST_BODY) parts.push({ part: 'body', piece: index, on: body.front, at: front, angle: facing(front, back), long: room / step, over: 1, depth: (front[1] + back[1]) / 2 })
  }
  return [...parts.sort((a, b) => a.depth - b.depth).map(({ depth: _depth, ...part }) => part), { part: 'head', piece: 0, on: [head.width / 2, head.height / 2], at: way[0], angle, long: 1, over: 1 }]
}

/** Past this cosine to the other side a part is turned over, so that it does not flicker straight up or down (walk_trail.gd MIRROR). */
export const TURN_OVER = 0.17
/** How far above the floor of a quarter room its middle is, in game px. */
export const snakeRise = ({ body }: SnakeTrail, scale: number): number => body.height / 2 * scale

/** The same in a quarter room, by the rule of snake_trail.gd there: `way` and all lengths are on the floor as it is, twice as deep as it is seen,
 * and the parts are where they are seen. `before`: which way up they were, for a part that goes straight up or down. */
export function quarterPose(trail: SnakeTrail, count: number, scale: number, way: readonly Point[], stood = 0, before: Overs = new Map()): TrailPart[] {
  const { head, body, tail } = trail, { angle, step, joints, end } = jointsOf(trail, count, scale, way, stood), rise = snakeRise(trail, scale)
  const see = ([x, y]: Point): Point => [x, y / 2 - rise]
  const overOf = (piece: number, cos: number): 1 | -1 => { const was = before.get(piece) ?? (cos < -0.001 ? -1 : 1); return cos * was < -TURN_OVER ? -was as 1 | -1 : was }
  /** A part from joint to joint: as long as it is seen, and as thick as it is drawn. */
  const between = (part: 'body' | 'tail', piece: number, on: Point, front: Point, back: Point, whole: number): TrailPart => {
    const far = gap(front, back)
    return { part, piece, on, at: front, angle: facing(front, back), long: far / whole, over: overOf(piece, far ? (front[0] - back[0]) / far : 0) }
  }
  const cos = Math.cos(angle), sin = Math.sin(angle) / 2, seen: TrailPart = { part: 'head', piece: 0, on: [head.width / 2, head.height / 2], at: see(way[0]), angle: Math.atan2(sin, cos), long: Math.hypot(cos, sin), over: overOf(0, cos / Math.hypot(cos, sin)) }
  const x = -neckLength(trail) * scale * seen.long, y = (head.back[1] - head.height / 2) * scale * seen.over
  const neck: Point = [seen.at[0] + x * Math.cos(seen.angle) - y * Math.sin(seen.angle), seen.at[1] + x * Math.sin(seen.angle) + y * Math.cos(seen.angle)]
  const long = tail.front[0] * scale, last = joints[count], drag = facing(last, end), tip: Point = [last[0] - Math.cos(drag) * long, last[1] - Math.sin(drag) * long]
  const parts = [{ depth: (last[1] + tip[1]) / 2, drawn: between('tail', -1, tail.front, see(last), see(tip), long) }]
  for (let index = count; index > 0; index--) {
    const front = joints[index - 1], back = joints[index]
    const from = index === 1 ? neck : see(front), to = see(back)
    if (gap(from, to) >= LEAST_BODY) parts.push({ depth: (front[1] + back[1]) / 2, drawn: between('body', index, body.front, from, to, step) })
  }
  return [...parts.sort((a, b) => a.depth - b.depth).map(({ drawn }) => drawn), seen]
}

/** The far end of the tail: what is taken to make the snake longer. */
export function tailTip(trail: SnakeTrail, scale: number, parts: readonly TrailPart[]): Point {
  const { at: [x, y], angle, long } = parts.find(({ part }) => part === 'tail') ?? parts[parts.length - 1], far = trail.tail.front[0] * scale * long
  return [x - Math.cos(angle) * far, y - Math.sin(angle) * far]
}

/** A drawn road, with a way before it for a body of this length to lie on: straight back from its start, and then along the sides of the
 * stage, so that the tail is always in sight. The stage is `half` as wide and high to each side of the middle, and the road is on it. */
export function drawnRoad(points: readonly Point[], length: number, [w, h]: Point): Road {
  const [[x, y], next] = points, far = gap(points[0], next) || 1, dx = (x - next[0]) / far, dy = (y - next[1]) / far
  const toX = dx ? (Math.sign(dx) * w - x) / dx : Infinity, toY = dy ? (Math.sign(dy) * h - y) / dy : Infinity, out = Math.min(toX, toY)
  const edge: Point = [x + dx * out, y + dy * out], lead: Point[] = [edge]
  // Along the side toward its farther end, then on round the stage.
  let [cx, cy] = toX < toY ? [Math.sign(dx) * w, edge[1] > 0 ? -h : h] : [edge[0] > 0 ? -w : w, Math.sign(dy) * h], along = toX < toY ? 1 : 0
  for (let sum = out; sum < length; along = 1 - along) {
    sum += gap(lead[lead.length - 1], [cx, cy])
    lead.push([cx, cy])
    if (along) cx = -cx; else cy = -cy
  }
  return { points: [...lead.reverse(), ...points], closed: false, lead: lead.length }
}

/** A road round a rectangle of this size about the origin: straight stretches and four corners. */
export function roundRoad(width: number, height: number): Road {
  const x = width / 2, y = height / 2
  return { points: [[-x, y], [-x, -y], [x, -y], [x, y]], closed: true }
}
