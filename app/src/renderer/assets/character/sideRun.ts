import { fallStep, jumpRule } from '../../../shared/jump'
import { groundOf, type Ground, type Pass } from './sideGait'
import type { Point } from './trailPath'
import { TICK, type Cell } from './walkGait'

// The side room 「이동 미리보기」 tries an enemy in, and how the game moves it there (side_body.gd, side_fight.gd _walk): it falls, and walks to and fro
// between walls and the ends of its floor.

/** The cells changed here, by `x,y`. The floor's top is at y 0 and its cells go down from row 0. */
export type Land = ReadonlyMap<string, Pass>
/** The rows of the floor that can be changed; what is below them is always closed. */
export const DEEP = 2
const NEXT: Record<Pass, Pass> = { walk: 'block', block: 'platform', platform: 'walk' }
/** `cols`: how many cells the room is wide to each side of the middle. */
export const passOf = (land: Land, cols: number) => (x: number, y: number): Pass =>
  x < -cols || x >= cols || y >= DEEP ? 'block' : land.get(`${x},${y}`) ?? (y >= 0 ? 'block' : 'walk')
export const roomOf = (land: Land, cols: number, cell: number): Ground => groundOf(passOf(land, cols), cell, DEEP + 1)

/** The land with this cell closed, then a platform, then open; one that is as at first is left out. */
export function changeCell(land: Land, [x, y]: Cell, cols: number): Land {
  const next = NEXT[passOf(land, cols)(x, y)], now = new Map(land)
  if (next === (y >= 0 ? 'block' : 'walk')) now.delete(`${x},${y}`); else now.set(`${x},${y}`, next)
  return now
}

export interface Body { at: Point; vy: number; dir: 1 | -1; floored: boolean }
export interface BodyRules { speed: number; /** How high its picture is. */ tall: number; flies: boolean }

/** So far ahead of its middle it looks for a wall and for the end of the floor. */
const AHEAD = 4
const FALL = jumpRule()

/** One tick of the game: gravity, and its own step where it stands. `walk`: how far it went by itself. */
export function stepBody({ at: [x, y], vy, dir, floored }: Body, ground: Ground, { speed, tall, flies }: BodyRules, dt = TICK): { body: Body; walk: number } {
  const { cell } = ground
  let high = y, fast = 0, stands = flies ? false : floored
  if (!flies) {
    const { vy: after, dy } = fallStep(FALL, cell, vy, dt * 1000), floor = ground.under([x, y])
    stands = y + dy >= floor
    high = stands ? floor : y + dy
    fast = stands ? 0 : after
  }
  if (!stands && !flies) return { body: { at: [x, high], vy: fast, dir, floored: false }, walk: 0 }
  const step = dir * speed * dt, front = x + step + dir * AHEAD
  const open = Array.from({ length: Math.max(1, Math.ceil(tall / cell)) }, (_, row) => high - 1 - Math.min(row * cell, Math.max(0, tall - 1))).every((at) => !ground.blocks([front, at]))
  const goes = open && (flies || Math.abs(ground.beside(Math.floor(front / cell), high, 0) - high) <= 2)
  return { body: { at: [goes ? x + step : x, high], vy: fast, dir: goes ? dir : dir === 1 ? -1 : 1, floored: stands }, walk: goes ? step : 0 }
}
