import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readCharacterSettings } from '../../src/shared/characterSettings'
import { headBox, hitBox, plainTrail, setHitBox, setTrail, snakeHurtbox, trailChosen, type TrailBox } from '../../src/shared/characterStage'
import { readWalkTrail, type SnakeTrail, type WalkTrail } from '../../src/shared/snakeTrail'
import { headNote } from '../../src/renderer/skills/RangeEditor'
import { roundRoad, type Point, type Road } from '../../src/renderer/assets/character/trailPath'
import { TICK, groupOf, openOf, pointOn, seen, settled, standAt, stretchOf, strideOf, tick, walkPose, walkerOf, type Gait, type Open, type WalkPart, type Walker } from '../../src/renderer/assets/character/walkGait'

/** A body on this many feet, its legs in pairs from the front, the left one above. */
function walk(count: WalkTrail['count'], stride = 14): WalkTrail {
  const pairs = count / 2
  const legs = Array.from({ length: count }, (_, leg) => {
    const x = pairs === 1 ? 14 : Math.round(23 - Math.floor(leg / 2) * 18 / (pairs - 1)), left = leg % 2 === 0
    return { hip: [x, left ? 5 : 14] as Point, foot: [x + (x > 14 ? 4 : x < 14 ? -4 : 0), left ? -8 : 27] as Point, bend: (left ? 1 : -1) as 1 | -1 }
  })
  return JSON.parse(JSON.stringify({ kind: 'walk', count, stride, body: { width: 28, height: 20 }, head: { width: 12, height: 6, front: [1, 3], back: [10, 3] }, tail: { width: 12, height: 6, front: [1, 2], back: [11, 2] }, legs })) as WalkTrail
}
const anywhere: Open = () => true
const gap = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1])
/** Every tick of a walk along the road. */
function along(walker: Walker, stride: number, road: Road, speed: number, length: number, open: Open = anywhere, from = 0): Gait[] {
  const [a, b] = [pointOn(road, from), pointOn(road, from + 0.5)], all = [standAt(walker, a, Math.atan2(b[1] - a[1], b[0] - a[0]), open)]
  for (let gone = from + speed * TICK; gone <= from + length; gone += speed * TICK) {
    const to = pointOn(road, gone), before = all[all.length - 1]
    all.push(tick(walker, stride, before, to, [to[0] - before.at[0], to[1] - before.at[1]], open))
  }
  return all
}
const swings = ({ up, group }: Gait, leg: number): boolean => up && groupOf(leg) === group
/** Where a point of the part's own picture is drawn. */
function spot({ part, on, at, angle, over }: WalkPart, { trail, scale }: Walker, [x, y]: Point): Point {
  const { front, back } = part === 'body' ? { front: [0, 0], back: [1, 0] } : trail[part]
  const lies = Math.atan2(back[1] - front[1], back[0] - front[0]), dx = (x + 0.5 - on[0]) * scale, dy = (y + 0.5 - on[1]) * scale
  const u = dx * Math.cos(lies) + dy * Math.sin(lies), v = (dy * Math.cos(lies) - dx * Math.sin(lies)) * over
  return [at[0] + u * Math.cos(angle) - v * Math.sin(angle), at[1] + u * Math.sin(angle) + v * Math.cos(angle)]
}

describe('the settings of a walker', () => {
  const trail = walk(4)
  it('leaves out what the asset says', () => {
    expect(readWalkTrail(trail)).toEqual(trail)
    expect(setTrail({}, trail, { enabled: true, stride: 20.4 })).toEqual({ trail: { enabled: true, stride: 20 } })
    expect(setTrail({ trail: { enabled: true, stride: 20 } }, trail, { stride: 14 })).toEqual({ trail: { enabled: true } })
    expect(setTrail({ trail: { enabled: false, stride: 20 } }, trail, { stride: undefined })).toEqual({})
  })
  it('saves only what the reader accepts', () => {
    for (const stride of [-3, 0, 1, 256, 999]) {
      const next = setTrail({}, trail, { enabled: true, stride }), problems: string[] = []
      expect(readCharacterSettings(next, problems)).toEqual(next)
      expect(problems).toEqual([])
    }
  })
  describe('changed from a snake and back', () => {
    const snake: SnakeTrail = { kind: 'snake', count: 9, head: { width: 32, height: 32, back: [2, 16] }, body: { width: 20, height: 16, front: [18, 8], back: [2, 8] }, tail: { width: 20, height: 16, front: [18, 8] } }
    const box: TrailBox = [-6, -5, 14, 7], walkBox: TrailBox = [-9, -8, 9, 8], both = { trail: { enabled: true, count: 5, stride: 20, box, walkBox } }
    const images = { head: '', body: '', tail: '' }
    it('keeps what was chosen for the other', () => {
      expect(setHitBox({ trail: { enabled: true, count: 5, box } }, trail, walkBox)).toEqual({ trail: { enabled: true, count: 5, box, walkBox } })
      expect(setTrail({ trail: { enabled: true, count: 5, box } }, trail, { stride: 20 })).toEqual({ trail: { enabled: true, count: 5, box, stride: 20 } })
      expect(setTrail({ trail: { enabled: true, stride: 20, walkBox } }, snake, { count: 5 })).toEqual({ trail: { enabled: true, count: 5, stride: 20, walkBox } })
      expect(setTrail(both, trail, { enabled: false })).toEqual({ trail: { ...both.trail, enabled: false } })
      // Also when it happens to be what this asset says.
      expect(setTrail({ trail: { enabled: true, box: headBox(trail), count: 14 } }, trail, { stride: 14 })).toEqual({ trail: { enabled: true, box: headBox(trail), count: 14 } })
      expect(readCharacterSettings(both)).toEqual(both)
    })
    it('puts back only its own', () => {
      expect(plainTrail(both, trail)).toEqual({ trail: { enabled: true, count: 5, box } })
      expect(plainTrail(both, snake)).toEqual({ trail: { enabled: true, stride: 20, walkBox } })
      expect(plainTrail({ trail: { enabled: false, stride: 20, walkBox } }, trail)).toEqual({})
      expect([trailChosen({ trail: { enabled: true, count: 5, box } }, trail), trailChosen({ trail: { enabled: true, count: 5, box } }, snake), trailChosen({ trail: { enabled: true, walkBox } }, trail)]).toEqual([false, true, true])
    })
    it('is hit by its own box alone', () => {
      expect([hitBox(both, trail), hitBox(both, snake), hitBox({ trail: { enabled: true, box } }, trail)]).toEqual([walkBox, box, headBox(trail)])
      const hurt = (asset: SnakeTrail | WalkTrail, settings: object) => snakeHurtbox({ role: 'enemy', trail: { ...asset, images }, gameScale: 1 }, settings, 'top-down')
      expect(hurt(trail, both)).toEqual({ x: -9, y: -8, width: 18, height: 16, turn: false })
      expect(hurt(snake, both)).toEqual({ x: -6, y: -5, width: 20, height: 12, turn: false })
      expect(hurt(trail, { trail: { enabled: true, box } })).toEqual({ x: -14, y: -10, width: 28, height: 20, turn: false })
    })
  })
  it('is hit on its body, and says so', () => {
    expect(headBox(trail)).toEqual([-14, -10, 14, 10])
    const view = { role: 'enemy' as const, trail: { ...trail, images: { head: '', body: '', tail: '' } }, gameScale: 2 }
    expect(snakeHurtbox(view, { trail: { enabled: true } }, 'top-down')).toEqual({ x: -28, y: -20, width: 56, height: 40, turn: false })
    const side = snakeHurtbox(view, { trail: { enabled: true } }, 'side')
    const reach = Math.sqrt((19 * 0.95) ** 2 - 4 ** 2) - 4.5
    expect(side?.y).toBeCloseTo((-10 - reach) * 2)
    const short = { ...view, trail: { ...view.trail, tail: view.trail.head, head: { ...view.trail.head, back: [2, 3] as [number, number] } } }
    expect(snakeHurtbox(short, { trail: { enabled: true } }, 'side')?.y).toBe(-40)
    const said = headNote({ character: 'bug', title: '벌레', motion: null, only: { part: '몸통', way: '다리로 걷기' } })
    expect(said).toContain('벌레의 몸통만')
    expect(said).not.toContain('머리')
  })
})

describe.each([false, true])('weight transfer (quarter: %s)', (quarter) => {
  it.each([6, 8] as const)('staggers %i feet and settles the body when stopped', (count) => {
    const trail = walk(count), walker = walkerOf(trail, 1, quarter)
    let gait = standAt(walker, [0, 0], 0, anywhere)
    let staggered = 0, highest = 0, lowest = 0
    const pose = (): WalkPart[] => walkPose(walker, trail.stride, gait)
    const offset = (): number => pose().find(({ part }) => part === 'body')!.at[1] - seen(gait.at, quarter)[1] + walker.rise
    for (let step = 1; step <= 180; step++) {
      gait = tick(walker, trail.stride, gait, [step / 2, 0], [0.5, 0], anywhere)
      const lifts = pose().filter(({ part, leg }) => part === 'tail' && groupOf(leg) === gait.group).map((part) => seen(gait.feet[part.leg], quarter)[1] - spot(part, walker, trail.tail.back)[1])
      if (Math.min(...lifts) < 0.03 && Math.max(...lifts) > 0.2) staggered++
      lowest = Math.min(lowest, offset())
      highest = Math.max(highest, offset())
    }
    expect(staggered).toBeGreaterThan(0)
    expect(lowest).toBeLessThan(-0.5)
    if (quarter) expect(highest).toBeCloseTo(0)
    else expect(highest).toBeGreaterThan(0.5)
    for (let step = 0; step < 8; step++) {
      const before = Math.abs(offset())
      gait = tick(walker, trail.stride, gait, gait.at, [0, 0], anywhere)
      expect(Math.abs(offset())).toBeLessThanOrEqual(before + 1e-9)
    }
    expect(offset()).toBeCloseTo(0, 8)
  })
})

describe.each([2, 4, 6, 8] as const)('a body on %i feet', (count) => {
  const trail = walk(count), square = roundRoad(260, 180)
  it.each([1, 2])('never slides a foot that stands, round corners and turned over (scale %i)', (scale) => {
    const walker = walkerOf(trail, scale), all = along(walker, trail.stride, square, 60 * scale, 1500)
    let slid = 0, stood = 0
    for (let at = 1; at < all.length; at++) for (let leg = 0; leg < count; leg++) {
      const same = all[at].over === all[at - 1].over ? leg : leg ^ 1
      if (swings(all[at], leg) || swings(all[at - 1], same) || all[at].group !== (all[at].over === all[at - 1].over ? all[at - 1].group : 1 - all[at - 1].group)) continue
      stood++
      if (gap(all[at].feet[leg], all[at - 1].feet[same]) > 1e-9) slid++
    }
    expect(new Set(all.map(({ over }) => over)).size).toBe(2)
    expect(stood).toBeGreaterThan(500)
    expect(slid / stood).toBeLessThan(0.02)
  })
  it('puts a foot down one stride on, and half of the feet or more stand', () => {
    const walker = walkerOf(trail, 1), line: Road = { points: [[0, 0], [900, 0]], closed: false }, all = along(walker, trail.stride, line, 40, 600)
    const prints: Point[] = []
    for (let at = 1; at < all.length; at++) {
      if (swings(all[at - 1], 0) && !swings(all[at], 0)) prints.push(all[at].feet[0])
      expect(all[at].feet.filter((_, leg) => !swings(all[at], leg)).length).toBeGreaterThanOrEqual(count / 2)
    }
    expect(prints.length).toBeGreaterThan(10)
    for (let at = 2; at < prints.length; at++) expect(gap(prints[at], prints[at - 1])).toBeCloseTo(strideOf(walker, trail.stride), 6)
  })
  it('keeps every joint together', () => {
    const walker = walkerOf(trail, 2)
    for (const gait of along(walker, trail.stride, square, 90, 900)) {
      const parts = walkPose(walker, trail.stride, gait), body = parts[parts.length - 1]
      expect(body.part).toBe('body')
      for (let leg = 0; leg < count; leg++) {
        const lower = parts[leg * 2], upper = parts[leg * 2 + 1], end = spot(lower, walker, trail.tail.back)
        expect(gap(spot(upper, walker, trail.head.front), spot(body, walker, trail.legs[leg].hip))).toBeLessThan(1e-6)
        expect(gap(spot(upper, walker, trail.head.back), spot(lower, walker, trail.tail.front))).toBeLessThan(1e-6)
        if (!swings(gait, leg)) expect(gap(end, gait.feet[leg])).toBeLessThan(0.02)
      }
    }
  })
  it('stands on no closed cell in a narrow way, and puts its feet down when it stops', () => {
    const blocks = Array.from({ length: 12 }, (_, x) => [[x, -1], [x, 1]] as const).flat(), open = openOf(blocks, 32), walker = walkerOf(trail, 1)
    const lane: Road = { points: [[8, 16], [370, 16]], closed: false }, all = along(walker, trail.stride, lane, 40, 360, open)
    for (const { feet } of all) for (const foot of feet) expect(open(foot)).toBe(true)
    let last = all[all.length - 1], ticks = 0
    for (; ticks < 60 && !settled(walker, trail.stride, last, open); ticks++) last = tick(walker, trail.stride, last, last.at, [0, 0], open)
    expect(ticks).toBeLessThan(60)
    expect(last.up).toBe(false)
  })
  it('leaves its feet behind when it is pushed, and then brings them along', () => {
    const walker = walkerOf(trail, 1), still = standAt(walker, [0, 0], 0, anywhere), pushed = tick(walker, trail.stride, still, [6, 0], [0, 0], anywhere)
    expect(pushed.angle).toBe(0)
    pushed.feet.forEach((foot, leg) => { if (!swings(pushed, leg)) expect(foot).toEqual(still.feet[leg]) })
    let last = pushed
    for (let at = 0; at < 60; at++) last = tick(walker, trail.stride, last, last.at, [0, 0], anywhere)
    expect(settled(walker, trail.stride, last, anywhere)).toBe(true)
    last.feet.forEach((foot, leg) => expect(gap(foot, [still.feet[leg][0] + 6, still.feet[leg][1]])).toBeLessThanOrEqual(Math.max(1, trail.stride / 8)))
  })
})

// What walk_trail.gd gave for these walks, read out of Godot (px of the room, every few ticks). A change there needs them read again.
interface GameWalk {
  name: string; trail: WalkTrail; scale: number; look: number; start: Point; cell: number; blocked: [number, number][]; every: number
  moves: { step: Point; walked: boolean; face: Point; ticks: number }[]
  poses: { at: Point; body: Point; angle: number; mirror: number; group: number; gone: number; stepping: boolean; feet: Point[]; legs: [Point, Point, Point, number][] }[]
}
describe('the same places as the game', () => {
  const cases = JSON.parse(readFileSync(join(__dirname, '../fixtures/walk-poses.json'), 'utf8')) as GameWalk[]
  it.each(cases)('$name', ({ trail, scale, look, start, cell, blocked, every, moves, poses }) => {
    const walker = walkerOf(trail, scale), open = openOf(blocked, cell)
    let gait = standAt(walker, start, look, open), ticks = 0, read = 0
    const near = (mine: Point, game: Point): void => expect(gap(mine, game)).toBeLessThan(0.01)
    for (const { step, walked, face, ticks: length } of moves) for (let left = length; left > 0; left--) {
      gait = tick(walker, trail.stride, gait, [gait.at[0] + step[0], gait.at[1] + step[1]], walked ? step : [0, 0], open, face)
      if (++ticks % every) continue
      const game = poses[read++], parts = walkPose(walker, trail.stride, gait)
      near(gait.at, game.at)
      near(parts[parts.length - 1].at, game.body)
      expect(Math.abs(Math.atan2(Math.sin(gait.angle - game.angle), Math.cos(gait.angle - game.angle)))).toBeLessThan(0.001)
      expect([gait.over, gait.group, gait.up]).toEqual([game.mirror, game.group, game.stepping])
      expect(gait.part).toBeCloseTo(game.gone, 3)
      game.feet.forEach((foot, leg) => near(gait.feet[leg], foot))
      game.legs.forEach(([hip, knee, foot, side], leg) => {
        const lower = parts[leg * 2], upper = parts[leg * 2 + 1]
        near(upper.at, hip)
        near(spot(upper, walker, trail.head.back), knee)
        near(lower.at, knee)
        near(spot(lower, walker, trail.tail.back), foot)
        expect([upper.over, lower.over]).toEqual([side, side])
      })
    }
    expect(read).toBe(poses.length)
  })
})

describe('how far it can go', () => {
  const open = openOf([[2, 0]], 32)
  it('stops with its middle before a closed cell', () => {
    const line: Road = { points: [[0, 16], [200, 16]], closed: false }, { begin, end } = stretchOf(line, 10, open)
    expect(begin).toBe(0)
    expect(end).toBeGreaterThan(62)
    expect(end).toBeLessThan(64)
    expect(stretchOf(line, 10, anywhere)).toEqual({ begin: 0, end: 200 })
  })
  it('goes round for ever unless the road is closed somewhere', () => {
    const square = roundRoad(200, 100)
    expect(stretchOf(square, 150, anywhere)).toEqual({ begin: 0, end: Infinity })
    const { begin, end } = stretchOf(square, 150, openOf([[0, -2]], 32))
    // The cell is 0 to 32 px right of the middle, on the far side.
    expect(end).toBeLessThan(200)
    expect(end - begin).toBeGreaterThan(560)
    expect(end - begin).toBeLessThan(600)
  })
})
