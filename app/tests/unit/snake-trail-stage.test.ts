import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readCharacterSettings, type CharacterSettings } from '../../src/shared/characterSettings'
import { headBox, moveTrailCorner, setTrail, type TrailBox } from '../../src/shared/characterStage'
import type { SnakeTrail } from '../../src/shared/snakeTrail'
import { drawnRoad, roadLength, roundRoad, swingLeft, tailTip, trailLength, trailPose, wayBehind, type Point, type Road, type TrailPart } from '../../src/renderer/assets/character/trailPath'

const snake: SnakeTrail = { kind: 'snake', count: 9, head: { width: 32, height: 32, back: [2, 16] }, body: { width: 20, height: 16, front: [18, 8], back: [2, 8] }, tail: { width: 20, height: 16, front: [18, 8] } }
const near = (point: Point, x: number, y: number): void => { expect(point[0]).toBeCloseTo(x, 6); expect(point[1]).toBeCloseTo(y, 6) }

describe('the snake settings', () => {
  it('leaves out what the asset already says', () => {
    expect(setTrail({ hp: 3 }, snake, { count: 12 })).toEqual({ hp: 3, trail: { enabled: false, count: 12 } })
    expect(setTrail({ hp: 3, trail: { enabled: false, count: 12 } }, snake, { count: 9 })).toEqual({ hp: 3 })
    expect(setTrail({}, snake, { enabled: true, box: headBox(snake) })).toEqual({ trail: { enabled: true } })
  })
  it('keeps the count and the box when it is turned off and on', () => {
    const on: CharacterSettings = { trail: { enabled: true, count: 5, box: [-8, -8, 8, 8] } }
    const off = setTrail(on, snake, { enabled: false })
    expect(off).toEqual({ trail: { enabled: false, count: 5, box: [-8, -8, 8, 8] } })
    expect(setTrail(off, snake, { enabled: true })).toEqual(on)
    expect(setTrail({ trail: { enabled: true } }, snake, { enabled: false })).toEqual({})
  })
  it('saves only what the reader accepts, however far it is pulled', () => {
    for (const count of [-4, 0, 3.4, 99]) for (const by of [-9999, -3.6, 0, 9999]) for (const [across, down] of [[0, 1], [2, 1], [0, 3], [2, 3]] as const) {
      const box = moveTrailCorner(headBox(snake), across, down, by, -by), next = setTrail({}, snake, { enabled: true, count, box }), problems: string[] = []
      expect(readCharacterSettings(next, problems)).toEqual(next)
      expect(problems).toEqual([])
    }
  })
  it('covers an odd head in whole px and moves one corner only', () => {
    expect(headBox({ ...snake, head: { width: 31, height: 17, back: [2, 8] } })).toEqual([-15, -8, 16, 9])
    const box: TrailBox = [-16, -16, 16, 16]
    expect(moveTrailCorner(box, 0, 3, 4, -6)).toEqual([-12, -16, 16, 10])
    expect(moveTrailCorner(box, 0, 1, 100, 0)).toEqual([12, -16, 16, 16])
  })
})

describe('the way behind the head', () => {
  const square = roundRoad(100, 100), line: Road = { points: [[0, 0], [100, 0], [100, 50]], closed: false }
  it('goes back round a closed road as often as it is long', () => {
    expect(roadLength(square)).toBe(400)
    const way = wayBehind(square, 150, 900)
    near(way[0], 0, -50)
    expect(way.slice(1, 5)).toEqual([[-50, -50], [-50, 50], [50, 50], [50, -50]])
    expect(roadLength({ points: way, closed: false })).toBeGreaterThanOrEqual(900)
    near(wayBehind(square, 150 + 400 * 3, 10)[0], 0, -50)
  })
  it('goes straight back before the start of an open road and stops at its end', () => {
    expect(wayBehind(line, 0, 40).at(-1)).toEqual([-40, 0])
    expect(wayBehind(line, 120, 200).at(-1)).toEqual([-80, 0])
    near(wayBehind(line, 999, 10)[0], 100, 50)
  })
})

describe('a drawn road', () => {
  it('has the whole snake in sight before it, however short or near the edge it is', () => {
    const half: Point = [250, 100]
    for (const points of [[[-250, 0], [-230, 0]], [[0, 0], [0, 20]], [[250, 100], [235, 90]], [[-240, -100], [-240, -70]], [[10, 10], [-5, 25]]] satisfies Point[][]) {
      const road = drawnRoad(points, 300, half), start = roadLength({ points: road.points.slice(0, road.lead! + 1), closed: false })
      expect(road.points.slice(road.lead)).toEqual(points)
      expect(start).toBeGreaterThanOrEqual(300)
      for (const [x, y] of road.points) { expect(Math.abs(x)).toBeLessThanOrEqual(250.001); expect(Math.abs(y)).toBeLessThanOrEqual(100.001) }
      const way = wayBehind(road, start, 300)
      near(way[0], ...points[0] as [number, number])
      const tips = [3, 15].map((count) => tailTip(snake, 1, trailPose(snake, count, 1, way)))
      expect(Math.hypot(tips[0][0] - tips[1][0], tips[0][1] - tips[1][1])).toBeGreaterThan(20)
    }
  })
})

// What `pose` of snake_trail.gd gave for these ways (px of the room, the head last), read out of Godot 4.7.2. A change there needs them read again.
interface GamePose { trail: SnakeTrail; count: number; scale: number; way: Point[]; turned: number | null; /** With what the head swung standing. */ swing?: number; pose: { head: number; bodies: [Point, Point][]; tail: [Point, number] } }

describe('the same places as the game', () => {
  const cases = JSON.parse(readFileSync(join(__dirname, '../fixtures/snake-poses.json'), 'utf8')) as GamePose[]
  const turnedBy = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
  it.each(cases.map((one, index) => ({ index, ...one })))('way $index, $count bodies at $scale', ({ trail, count, scale, way, turned, swing, pose }) => {
    const stood = swing === undefined || turned === null ? 0 : (swing - turned) / ((trail.head.width / 2 - trail.head.back[0]) * scale)
    const parts = trailPose(trail, count, scale, way.toReversed(), stood), tail = parts.find(({ part }) => part === 'tail')!
    expect(turnedBy(parts.at(-1)!.angle, pose.head)).toBeLessThan(0.002)
    expect(turnedBy(tail.angle, pose.tail[1])).toBeLessThan(0.002)
    expect(Math.hypot(tail.at[0] - pose.tail[0][0], tail.at[1] - pose.tail[0][1])).toBeLessThan(0.01)
    const length = (trail.body.front[0] - trail.body.back[0]) * scale
    const bodies = parts.filter(({ part }) => part === 'body').map(({ at: [x, y], angle, long }) => [x, y, x - Math.cos(angle) * length * long, y - Math.sin(angle) * length * long])
    const drawn = pose.bodies.map(([front, back]) => [...front, ...back]).filter(([x, y, u, v]) => Math.hypot(u - x, v - y) >= 0.5)
    expect(bodies).toHaveLength(drawn.length)
    for (const body of drawn) expect(Math.min(...bodies.map((mine) => Math.max(...mine.map((value, at) => Math.abs(value - body[at])))))).toBeLessThan(0.01)
  })
})

describe('the parts on the way', () => {
  /** Where a part's own point is drawn. */
  const spot = ({ on, at, angle, long }: TrailPart, [x, y]: Point): Point => {
    const dx = (x - on[0]) * long, dy = y - on[1]
    return [at[0] + dx * Math.cos(angle) - dy * Math.sin(angle), at[1] + dx * Math.sin(angle) + dy * Math.cos(angle)]
  }
  const straight = (count: number, scale = 1) => trailPose(snake, count, scale, [[0, 0], [-1000, 0]])
  it('joins them on a straight line, the tail first', () => {
    const parts = straight(3)
    expect(parts.map(({ part }) => part)).toEqual(['tail', 'body', 'body', 'body', 'head'])
    near(parts[4].at, 0, 0)
    // The neck is 14px behind the middle of the head, and each body is 16px from joint to joint.
    expect(parts.slice(0, 4).map(({ at }) => at[0])).toEqual([-62, -46, -30, -14])
    near(tailTip(snake, 1, parts), -80, 0)
    expect(trailLength(snake, 3, 1)).toBe(80)
    near(tailTip(snake, 2, straight(3, 2)), -160, 0)
  })
  it('leaves no gap between the joints on corners', () => {
    const square = roundRoad(300, 200)
    for (let gone = 0; gone < roadLength(square); gone += 3) {
      const parts = trailPose(snake, 9, 1, wayBehind(square, gone, 200)), bodies = parts.filter(({ part }) => part === 'body'), head = parts[parts.length - 1]
      const fronts = [...bodies, ...parts.filter(({ part }) => part === 'tail')].map(({ at }) => at)
      for (const back of [spot(head, snake.head.back), ...bodies.map((body) => spot(body, snake.body.back))]) {
        expect(Math.min(...fronts.map((front) => Math.hypot(front[0] - back[0], front[1] - back[1])))).toBeLessThan(1e-6)
      }
    }
  })
  it('turns the tail only where the head turned', () => {
    const corner: Road = { points: [[0, 0], [200, 0], [200, 200]], closed: false }
    const pose = trailPose(snake, 9, 1, wayBehind(corner, 260, 200))
    expect(pose[pose.length - 1].angle).toBeCloseTo(Math.PI / 2, 6)
    const tail = pose.find(({ part }) => part === 'tail')!
    expect(tail.angle).toBeCloseTo(0, 6)
    expect(tail.at[1]).toBeCloseTo(0, 6)
  })
  /** Right round, round by 150°, and right round twice within a few px. */
  const sharp: [string, Point[]][] = [['180°', [[0, 0], [200, 0], [40, 0]]], ['150°', [[0, 0], [200, 0], [60, 80]]], ['twice', [[0, 0], [200, 0], [194, 0], [330, 0]]]]
  it.each(sharp)('keeps the neck on the head and no body longer than it is through a sharp turn (%s)', (_name, points) => {
    const road: Road = { points, closed: false }
    let before: TrailPart[] | null = null
    for (let gone = 150; gone <= roadLength(road); gone += 0.67) {
      const parts = trailPose(snake, 9, 1, wayBehind(road, gone, 200)), head = parts[parts.length - 1], bodies = parts.filter(({ part }) => part === 'body')
      // A first body folded to nothing is not drawn; then the next one begins where the folded one ends.
      expect(Math.min(...bodies.map(({ at }) => Math.hypot(at[0] - spot(head, snake.head.back)[0], at[1] - spot(head, snake.head.back)[1])))).toBeLessThan(0.5)
      for (const { long } of bodies) expect(long).toBeLessThanOrEqual(1 + 1e-9)
      if (before) {
        const turn = head.angle - before[before.length - 1].angle, tips = [parts, before].map((all) => tailTip(snake, 1, all))
        expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.16)
        expect(Math.hypot(tips[0][0] - tips[1][0], tips[0][1] - tips[1][1])).toBeLessThan(2)
      }
      before = parts
    }
  })
  it('has the rest of a sharp turn to swing where the way ends in one, and none elsewhere', () => {
    const back: Road = { points: [[0, 0], [200, 0], [40, 0]], closed: false }
    const left = (gone: number): number => swingLeft(snake, 1, wayBehind(back, gone, 200))
    expect([150, 200, 214, 300].map(left)).toEqual([0, 0, 0, 0])
    expect(left(207)).toBeCloseTo(0.5, 6)
    const way = wayBehind(back, 207, 200), looks = (stood: number): number => trailPose(snake, 9, 1, way, stood).at(-1)!.angle
    expect(looks(0)).toBeCloseTo(Math.PI / 2, 6)
    expect(looks(0.25)).toBeCloseTo(Math.PI * 0.75, 6)
    for (const stood of [0.5, 2]) expect(Math.abs(looks(stood))).toBeCloseTo(Math.PI, 6)
  })
  it('draws what is farther back in the room first, the head always last', () => {
    const up: Road = { points: [[0, 0], [0, -300]], closed: false }, down: Road = { points: [[0, 0], [0, 300]], closed: false }
    expect(trailPose(snake, 3, 1, wayBehind(up, 200, 200)).map(({ part }) => part)).toEqual(['body', 'body', 'body', 'tail', 'head'])
    expect(trailPose(snake, 3, 1, wayBehind(down, 200, 200)).map(({ part }) => part)).toEqual(['tail', 'body', 'body', 'body', 'head'])
  })
})
