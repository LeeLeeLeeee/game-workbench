import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { WalkTrail } from '../../src/shared/snakeTrail'
import { quarterPose, type Overs, type Point, type TrailPart } from '../../src/renderer/assets/character/trailPath'
import { cellAt, cellCorners, flat, groupOf, limitOf, openOf, seen, standAt, strideOf, tick, walkPose, walkerOf, type Gait, type WalkPart } from '../../src/renderer/assets/character/walkGait'
import { SNAKE } from '../fixtures/snake-game'

// The preview of a quarter room against what walk_trail.gd and snake_trail.gd gave there (tests/godot/quarter-trail.test.ts writes the files anew).

interface Move { step: Point; walked: boolean; face: Point; ticks: number }
const read = <T>(file: string): T[] => JSON.parse(readFileSync(join(__dirname, '../fixtures', file), 'utf8')) as T[]
const gap = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1])
const near = (mine: Point, game: Point): void => expect(gap(mine, game)).toBeLessThan(0.01)
const turnedBy = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
const add = ([x, y]: Point, [dx, dy]: Point): Point => [x + dx, y + dy]

interface GameWalk {
  name: string; trail: WalkTrail; scale: number; look: number; start: Point; cell: number; blocked: Point[]; every: number; moves: Move[]
  poses: { at: Point; body: Point; angle: number; turn: number; rise: number; mirror: number; group: number; gone: number; stepping: boolean; feet: Point[]; legs: [Point, Point, Point, number][]; order: number[] }[]
}
const walks = read<GameWalk>('walk-poses-quarter.json')

describe('a body on its feet in a quarter room', () => {
  it.each(walks)('stands where the game has it: $name', ({ trail, scale, look, start, cell, blocked, every, moves, poses }) => {
    const walker = walkerOf(trail, scale, true), open = openOf(blocked, cell, true)
    /** The far end of a leg's picture. */
    const end = ({ part, at, angle }: WalkPart): Point => { const long = part === 'head' ? walker.a : walker.b; return [at[0] + Math.cos(angle) * long, at[1] + Math.sin(angle) * long] }
    let gait = standAt(walker, flat(start, true), look, open), ticks = 0, checked = 0
    for (const { step, walked, face, ticks: length } of moves) for (let left = length; left > 0; left--) {
      const way = flat(step, true)
      gait = tick(walker, trail.stride, gait, add(gait.at, way), walked ? way : [0, 0], open, flat(face, true))
      if (++ticks % every) continue
      const game = poses[checked++], parts = walkPose(walker, trail.stride, gait), body = parts.find(({ part }) => part === 'body')!
      near(seen(gait.at, true), game.at)
      near(body.at, game.body)
      expect(walker.rise).toBeCloseTo(game.rise, 3)
      expect(turnedBy(gait.angle, game.angle)).toBeLessThan(0.001)
      expect(turnedBy(body.angle, game.turn)).toBeLessThan(0.001)
      expect([gait.over, gait.group, gait.up]).toEqual([game.mirror, game.group, game.stepping])
      expect(gait.part).toBeCloseTo(game.gone, 2)
      game.feet.forEach((foot, leg) => near(gait.feet[leg], foot))
      game.legs.forEach(([hip, knee, foot, side], leg) => {
        const upper = parts.find((one) => one.leg === leg && one.part === 'head')!, lower = parts.find((one) => one.leg === leg && one.part === 'tail')!
        near(upper.at, hip)
        near(lower.at, knee)
        near(end(lower), foot)
        expect([upper.over, lower.over]).toEqual([side, side])
      })
      expect(parts.filter(({ part }) => part !== 'head').map(({ leg }) => leg)).toEqual(game.order)
    }
    expect(checked).toBe(poses.length)
  })
  it('never slides a foot that stands, and never takes a leg farther than it reaches', () => {
    const { trail } = walks.find(({ trail: { count } }) => count === 8)!, walker = walkerOf(trail, 1, true), anywhere = (): boolean => true
    let gait: Gait = standAt(walker, [0, 0], 0, anywhere)
    for (let at = 0; at < 900; at++) {
      const way = flat([Math.cos(at / 90), Math.sin(at / 90)], true), before = gait
      gait = tick(walker, trail.stride, gait, add(gait.at, way), way, anywhere)
      if (gait.over !== before.over || gait.group !== before.group) continue
      gait.feet.forEach((foot, leg) => { if (groupOf(leg) !== gait.group) expect(gap(foot, before.feet[leg])).toBeLessThan(2.5) })
      expect(strideOf(walker, trail.stride, gait)).toBeLessThanOrEqual(limitOf(walker, gait.angle, gait.over) + 1e-9)
    }
  })
})

interface GameSnake { name: string; start: Point; every: number; moves: Move[]; poses: { at: Point; head: [Point, Point, Point]; pieces: ([Point, Point, number, number] | null)[] }[] }

describe('a snake in a quarter room', () => {
  it.each(read<GameSnake>('snake-poses-quarter.json'))('lies where the game has it: $name', ({ start, every, moves, poses }) => {
    const trail = SNAKE as Parameters<typeof quarterPose>[0], from = flat(start, true), overs: Overs = new Map()
    // It starts by a wall, with nothing behind it and its head to the right.
    let way: Point[] = [from, [from[0] - 0.0001, from[1]]], ticks = 0, checked = 0, seenPieces = 0
    const ends = ({ part, at, angle, long }: TrailPart): [Point, Point] => { const far = (part === 'tail' ? 18 : 16) * long; return [at, [at[0] - Math.cos(angle) * far, at[1] - Math.sin(angle) * far]] }
    // Nothing is pushed in the preview.
    const pushed = moves.findIndex(({ step, walked }) => !walked && gap(step, [0, 0]) > 0), own = pushed < 0 ? moves : moves.slice(0, pushed)
    for (const { step, ticks: length } of own) for (let left = length; left > 0; left--) {
      const move = flat(step, true)
      if (gap(move, [0, 0]) > 0) way = [add(way[0], move), ...way]
      const parts = quarterPose(trail, trail.count, 1, way, 0, overs)
      for (const { piece, over } of parts) overs.set(piece, over)
      if (++ticks % every) continue
      const game = poses[checked++], head = parts.at(-1)!, [at, x, y] = game.head
      near(seen(way[0], true), game.at)
      near(head.at, at)
      near([Math.cos(head.angle) * head.long, Math.sin(head.angle) * head.long], x)
      near([-Math.sin(head.angle) * head.over, Math.cos(head.angle) * head.over], y)
      game.pieces.forEach((piece, index) => {
        if (!piece) return
        const mine = parts.find((part) => part.piece === (index < trail.count ? index + 1 : -1))!, [front, back] = ends(mine)
        near(front, piece[0])
        near(back, piece[1])
        expect(mine.over).toBe(piece[2])
        seenPieces++
      })
      const depths = parts.slice(0, -1).map(({ piece }) => game.pieces[piece < 0 ? trail.count : piece - 1]?.[3]).filter((depth) => depth !== undefined)
      depths.slice(1).forEach((depth, index) => expect(depth).toBeGreaterThanOrEqual(depths[index] - 0.001))
    }
    expect(checked).toBe(Math.floor(own.reduce((sum, { ticks }) => sum + ticks, 0) / every))
    expect(seenPieces).toBeGreaterThan(checked)
  })
})

describe('the cells of a quarter room', () => {
  it('are diamonds twice as wide as high, each with its own middle in it', () => {
    for (const cell of [[0, 0], [2, -1], [-3, 4]] as const) {
      const corners = cellCorners(cell, 32, true), xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y)
      expect([Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]).toEqual([32, 16])
      expect(cellAt(flat([(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2], true), 32, true)).toEqual(cell)
    }
  })
})
