import type { WalkTrail } from '../../src/shared/snakeTrail'
import { picture, writeSnakeGame, type SnakeGame } from './snake-game'

type Rgb = [number, number, number]

/** Legs evenly along both sides of a body of 40 by 26 px, feet well out from it. */
function walker(count: WalkTrail['count'], stride: number, out: number): WalkTrail {
  const pairs = count / 2
  const legs = Array.from({ length: count }, (_, i): WalkTrail['legs'][number] => {
    const at = pairs === 1 ? 0 : 1 - 2 * Math.floor(i / 2) / (pairs - 1), side = i % 2 ? 1 : -1
    return { hip: [Math.round(20 + at * 12), 13 + side * 6], foot: [Math.round(20 + at * 24), 13 + side * out], bend: i % 2 ? -1 : 1 }
  })
  return { kind: 'walk', count, stride, body: { width: 40, height: 26 }, head: { width: 24, height: 8, front: [2, 4], back: [21, 4] }, tail: { width: 24, height: 8, front: [2, 4], back: [21, 4] }, legs }
}

export const WALKERS = { two: walker(2, 20, 26), four: walker(4, 24, 26), six: walker(6, 24, 32), eight: walker(8, 20, 32) }

const dark: Rgb = [44, 34, 58], fur: Rgb = [150, 92, 170], light: Rgb = [226, 178, 120], pale: Rgb = [250, 236, 190]
const within = (x: number, y: number, cx: number, cy: number, rx: number, ry: number): number => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2

/** A body seen from 50° above that looks right, lit from above, and one leg in two pieces. */
function pictures(): Record<string, Buffer> {
  const leg = (thin: boolean) => picture(24, 8, (x, y) => {
    const half = thin ? 2.6 - x * 0.07 : 3.2 - x * 0.03, dy = Math.abs(y - 4)
    return x < 1 || x > 22 || dy > half ? null : dy > half - 1 ? dark : x < 5 ? pale : thin ? light : fur
  })
  return {
    'trail-body.png': picture(40, 26, (x, y) => {
      const back = within(x, y, 14, 13, 13.5, 12.5), head = within(x, y, 30, 14, 9.5, 9)
      if (back > 1 && head > 1) return null
      if (head <= 1 && x > 33 && (Math.abs(y - 11) < 1.5 || Math.abs(y - 17) < 1.5)) return [250, 70, 60]
      if (Math.min(back, head) > 0.78) return dark
      return head <= 1 ? y < 12 ? pale : light : within(x, y, 13, 9, 7, 4) < 1 ? pale : fur
    }),
    'trail-head.png': leg(false),
    'trail-tail.png': leg(true)
  }
}

export interface WalkGame extends Omit<SnakeGame, 'asset' | 'pictures'> { asset?: object | null }

/** The snake's game and rooms with an enemy on legs in its place. */
export function writeWalkGame(root: string, game: WalkGame = {}): void {
  writeSnakeGame(root, { ...game, asset: game.asset === undefined ? WALKERS.six : game.asset, pictures: pictures() })
}
