import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TRAIL_BODIES } from '../../src/shared/characterStage'
import type { SnakeTrail, WalkTrail } from '../../src/shared/snakeTrail'
import { groundOf, sidePose, sideStand, sideTick, sideWalkerOf, type Ground, type Pass } from '../../src/renderer/assets/character/sideGait'
import { DEEP, changeCell, passOf, roomOf, stepBody, type Body, type Land } from '../../src/renderer/assets/character/sideRun'
import { sideSnakePose, snakeGoes, snakeLies, snakeTick } from '../../src/renderer/assets/character/sideSnake'
import type { Overs, Point, TrailPart } from '../../src/renderer/assets/character/trailPath'

// The preview of a side room against what side_trail.gd gave there (tests/godot/side-trail.test.ts writes the files anew).

interface Move { step: Point; walked: boolean; face: number; floor: boolean; fall: number; ticks: number }
interface Case<Trail, Pose> { name: string; trail: Trail; scale: number; look: 1 | -1; start: Point; cell: number; rows: string[]; flies: boolean; moves: Move[]; every: number; poses: Pose[] }
const read = <Trail, Pose>(file: string): Case<Trail, Pose>[] => JSON.parse(readFileSync(join(__dirname, '../fixtures', file), 'utf8')) as Case<Trail, Pose>[]
const gap = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1])
const near = (mine: Point, game: Point): void => expect(gap(mine, game)).toBeLessThan(0.01)
/** As the game adds, in 32 bits: a foot that comes down right on the edge of a cell falls to the same side, and a step ends in the same tick. */
const add = ([x, y]: Point, [dx, dy]: Point): Point => [Math.fround(x + Math.fround(dx)), Math.fround(y + Math.fround(dy))]
const turnedBy = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
const MARKS: Record<string, Pass> = { '#': 'block', '=': 'platform' }
const roomFrom = ({ rows, cell }: { rows: string[]; cell: number }): Ground =>
  groundOf((x, y) => x < 0 || x >= rows[0].length ? 'block' : MARKS[rows[y]?.[x]] ?? 'walk', cell, rows.length)

interface WalkPose { at: Point; middle: Point; side: number; lean: number; dip: number; air: boolean; group: number; gone: number; stepping: boolean; feet: Point[]; legs: [Point, Point, Point, number][] }

describe('a body on its feet in a side room', () => {
  it.each([6, 8])('loads the body and lands the %i feet at different times', (count) => {
    const { trail } = read<WalkTrail, WalkPose>('walk-poses-side.json').find((one) => one.name.startsWith(`${count}족 걷기`))!
    const ground = groundOf((_, y) => y >= 0 ? 'block' : 'walk', 32, 1), walker = sideWalkerOf(trail, 1)
    const parts = (gait: ReturnType<typeof sideStand>) => sidePose(walker, trail.stride, ground, gait)
    const height = (gait: ReturnType<typeof sideStand>) => parts(gait).find(({ part }) => part === 'body')!.at[1]
    let gait = sideStand(walker, ground, [0, 0], 1), most = 0
    const landings: number[][] = Array.from({ length: count }, () => [])
    let lifted = Array<boolean>(count).fill(false)
    for (let tick = 1; tick <= 100; tick++) {
      gait = sideTick(walker, trail.stride, ground, gait, [tick, 0], 1, 1, true, 0)
      most = Math.max(most, height(gait) + walker.rise)
      const after = parts(gait).filter(({ part }) => part === 'tail').sort((a, b) => a.leg - b.leg)
        .map(({ at, angle, long = 1 }) => at[1] + Math.sin(angle) * walker.b * long < -0.02)
      expect(after.filter(Boolean).length).toBeLessThanOrEqual(count / 2)
      after.forEach((up, leg) => { if (!up && lifted[leg]) landings[leg].push(tick) })
      lifted = after
    }
    expect(most).toBeGreaterThanOrEqual(1)
    expect(most).toBeLessThanOrEqual(2)
    expect(landings.every((times) => times.length > 2)).toBe(true)
    const rear = count - 2 + (count / 2 - 1) % 2
    expect(landings[0][1]).not.toBe(landings[rear][1])
    let before = height(gait)
    for (let tick = 0; tick < 40; tick++) {
      gait = sideTick(walker, trail.stride, ground, gait, gait.at, 0, 1, true, 0)
      const now = height(gait)
      expect(now).toBeLessThanOrEqual(before + 1e-6)
      before = now
    }
    expect(before).toBeCloseTo(-walker.rise, 6)
    expect(gait.up).toBe(false)
  })

  it.each([[9, 0.9], [17, 1.5]])('limits the body compression for a %ipx stride', (stride, compression) => {
    const { trail } = read<WalkTrail, WalkPose>('walk-poses-side.json').find((one) => one.name.startsWith('6족 걷기'))!
    const ground = groundOf((_, y) => y >= 0 ? 'block' : 'walk', 32, 1), walker = sideWalkerOf(trail, 1)
    let gait = sideStand(walker, ground, [0, 0], 1), most = 0
    for (let tick = 1; tick <= 100; tick++) {
      gait = sideTick(walker, stride, ground, gait, [tick, 0], 1, 1, true, 0)
      most = Math.max(most, sidePose(walker, stride, ground, gait).find(({ part }) => part === 'body')!.at[1] + walker.rise)
    }
    expect(most).toBeGreaterThan(compression - 0.05)
    expect(most).toBeLessThanOrEqual(compression + 1e-6)
  })

  it.each(read<WalkTrail, WalkPose>('walk-poses-side.json'))('stands where the game has it: $name', (one) => {
    const { trail, scale, look, start, flies, moves, every, poses } = one, ground = roomFrom(one), walker = sideWalkerOf(trail, scale)
    const end = ({ part, at, angle, long = 1 }: ReturnType<typeof sidePose>[number]): Point => {
      const length = (part === 'head' ? walker.a : walker.b) * long
      return [at[0] + Math.cos(angle) * length, at[1] + Math.sin(angle) * length]
    }
    let gait = sideStand(walker, ground, start, look, flies), ticks = 0, checked = 0
    for (const { step, walked, face, floor, fall, ticks: length } of moves) for (let left = length; left > 0; left--) {
      gait = sideTick(walker, trail.stride, ground, gait, add(gait.at, step), walked ? step[0] : 0, face, floor, fall)
      if (++ticks % every) continue
      const game = poses[checked++], parts = sidePose(walker, trail.stride, ground, gait), body = parts.find(({ part }) => part === 'body')!
      near(gait.at, game.at)
      near(body.at, game.middle)
      expect([gait.side, gait.air, gait.group, gait.up]).toEqual([game.side, game.air, game.group, game.stepping])
      expect(Math.abs(gait.lean - game.lean)).toBeLessThan(0.001)
      expect(gait.part).toBeCloseTo(game.gone, 2)
      game.feet.forEach((foot, leg) => near(gait.feet[leg], foot))
      game.legs.forEach(([hip, knee, foot, side], leg) => {
        const upper = parts.find((part) => part.leg === leg && part.part === 'head')!, lower = parts.find((part) => part.leg === leg && part.part === 'tail')!
        near(upper.at, hip)
        near(end(upper), knee)
        near(lower.at, knee)
        near(end(lower), foot)
        expect([upper.over, lower.over]).toEqual([side, side])
      })
    }
    expect(checked).toBe(poses.length)
  })
})

interface SnakePose { at: Point; side: number; lean: number; bodies: [Point, Point][]; tail?: [Point, number] }

describe('a snake in a side room', () => {
  it.each(read<SnakeTrail, SnakePose>('snake-poses-side.json'))('lies where the game has it: $name, $scale', (one) => {
    const { trail, scale, look, start, flies, moves, every, poses } = one, ground = roomFrom(one), snake = { trail, scale, most: trail.count, flies }, overs: Overs = new Map()
    const back = ({ at, angle, long }: TrailPart): Point => { const far = (trail.body.front[0] - trail.body.back[0]) * scale * long; return [at[0] - Math.cos(angle) * far, at[1] - Math.sin(angle) * far] }
    let way = snakeLies(snake, ground, start, look), at = start, ticks = 0, checked = 0
    for (const { step, walked, face, floor, fall, ticks: length } of moves) for (let left = length; left > 0; left--) {
      at = add(at, step)
      const own = walked && (flies ? gap(step, [0, 0]) > 0 : step[0] !== 0)
      way = snakeTick(snake, ground, snakeGoes(snake, ground, way, at, walked), own, face, floor, fall)
      const parts = sideSnakePose(snake, trail.count, way, overs)
      for (const { piece, over } of parts) overs.set(piece, over)
      if (++ticks % every) continue
      const game = poses[checked++], tail = parts.find(({ part }) => part === 'tail')
      expect(way.side).toBe(game.side)
      expect(Math.abs(way.lean - game.lean)).toBeLessThan(0.001)
      game.bodies.forEach(([front, rear], index) => {
        const mine = parts.find(({ piece }) => piece === index + 1)
        // Folded to nothing it is not drawn.
        if (!mine) { expect(gap(front, rear)).toBeLessThan(0.51); return }
        near(mine.at, front)
        near(back(mine), rear)
      })
      expect(tail !== undefined).toBe(game.tail !== undefined)
      if (!tail || !game.tail) continue
      near(tail.at, game.tail[0])
      expect(turnedBy(tail.angle, game.tail[1])).toBeLessThan(0.001)
    }
    expect(checked).toBe(poses.length)
  })
  it('comes down beside a wall and does not hang on it', () => {
    const [one] = read<SnakeTrail, SnakePose>('snake-poses-side.json'), snake = { trail: one.trail, scale: 1, most: one.trail.count, flies: false }, ground = groundOf((x, y) => x >= 4 || y >= 0 ? 'block' : 'walk', 32, 1)
    let way = snakeLies(snake, ground, [100, -96], -1)
    for (let y = -95; y <= 0; y++) way = snakeTick(snake, ground, snakeGoes(snake, ground, way, [100, y], false), false, 0, y === 0, 200)
    for (let left = 60; left > 0; left--) way = snakeTick(snake, ground, way, false, 0, true, 0)
    expect(way.points.length).toBeGreaterThan(3)
    expect(way.points.every(([, y]) => y === 0)).toBe(true)
    expect(way.loose).toBe(false)
  })
  it('keeps enough of its way for the most bodies it can be pulled to', () => {
    const [one] = read<SnakeTrail, SnakePose>('snake-poses-side.json'), snake = { trail: one.trail, scale: 1, most: TRAIL_BODIES.max, flies: false }, ground = groundOf((_, y) => y >= 0 ? 'block' : 'walk', 32, 1)
    let way = snakeLies(snake, ground, [0, 0], 1)
    for (let x = 1; x <= 900; x++) way = snakeTick(snake, ground, snakeGoes(snake, ground, way, [x, 0], true), true, 0, true, 0)
    expect(sideSnakePose(snake, TRAIL_BODIES.max, way).map(({ part }) => part)).toEqual(['tail', ...Array.from({ length: TRAIL_BODIES.max }, () => 'body'), 'head'])
  })
})

describe('how an enemy goes to and fro in the side preview', () => {
  const rules = { speed: 60, tall: 40, flies: false }, cell = 32, cols = 6
  const from: Body = { at: [16, 0], vy: 0, dir: 1, floored: true }
  const goes = (land: Land, body: Body, ticks: number): { body: Body; dirs: number[]; xs: number[] } => {
    const ground = roomOf(land, cols, cell), dirs: number[] = [], xs: number[] = []
    let now = body
    for (let left = ticks; left > 0; left--) { now = stepBody(now, ground, rules).body; dirs.push(now.dir); xs.push(now.at[0]) }
    return { body: now, dirs, xs }
  }
  it('turns at the wall of the room, before a block and at the end of its floor', () => {
    expect(Math.max(...goes(new Map(), from, 400).xs)).toBeLessThanOrEqual(cols * cell - 4)
    expect(Math.max(...goes(new Map([['2,-1', 'block']]), from, 400).xs)).toBeLessThanOrEqual(2 * cell - 4)
    const gone = goes(new Map([['2,0', 'walk'], ['2,1', 'walk']]), from, 400)
    expect(Math.max(...gone.xs)).toBeLessThanOrEqual(2 * cell - 4)
    expect(gone.body.at[1]).toBeCloseTo(0)
    expect(new Set(gone.dirs)).toEqual(new Set([1, -1]))
  })
  it('passes under and through what is only a platform', () => {
    expect(Math.max(...goes(new Map([['2,-1', 'platform']]), from, 200).xs)).toBeGreaterThan(3 * cell)
  })
  it('falls until it stands, on a platform too, and does not walk on its way down', () => {
    const land: Land = new Map([['0,-2', 'platform']]), down = goes(land, { at: [16, -160], vy: 0, dir: 1, floored: false }, 20)
    expect(down.xs.every((x) => x === 16)).toBe(true)
    const stood = goes(land, { at: [16, -160], vy: 0, dir: 1, floored: false }, 60).body
    expect([stood.floored, stood.at[1]]).toEqual([true, -2 * cell])
  })
  it('stays as high as it is while it flies', () => {
    let body: Body = { at: [0, -96], vy: 0, dir: 1, floored: false }
    for (let left = 300; left > 0; left--) body = stepBody(body, roomOf(new Map(), cols, cell), { ...rules, flies: true }).body
    expect(body.at[1]).toBe(-96)
  })
  it('changes a cell from open to closed to a platform and back, and keeps the lowest floor and the walls', () => {
    const steps = [1, 2, 3].reduce<Land[]>((lands) => [...lands, changeCell(lands[lands.length - 1], [1, -1], cols)], [new Map()])
    expect(steps.map((land) => passOf(land, cols)(1, -1))).toEqual(['walk', 'block', 'platform', 'walk'])
    expect(steps[3].size).toBe(0)
    expect([passOf(new Map(), cols)(0, DEEP), passOf(new Map(), cols)(cols, -3), passOf(new Map(), cols)(-cols - 1, -3)]).toEqual(['block', 'block', 'block'])
  })
})
