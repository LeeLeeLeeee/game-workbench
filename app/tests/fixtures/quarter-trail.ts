import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WalkTrail } from '../../src/shared/snakeTrail'
import { projectFiles } from './project-files'
import { picture, SNAKE, SNAKE_ROOMS, writeSnakeGame, type SnakeGame } from './snake-game'
import { writeWalkGame, type WalkGame } from './walk-game'

/** Legs of a body seen from 30° above: the feet of the far side stand higher on the picture than those of the near side. */
function walker(count: WalkTrail['count'], stride: number): WalkTrail {
  const pairs = count / 2
  const legs = Array.from({ length: count }, (_, i): WalkTrail['legs'][number] => {
    const at = pairs === 1 ? 0 : 1 - 2 * Math.floor(i / 2) / (pairs - 1), side = i % 2 ? 1 : -1
    return { hip: [Math.round(20 + at * 12), 16 + side * 4], foot: [Math.round(20 + at * 20), 34 + side * 7], bend: at < 0 ? 1 : -1 }
  })
  return { kind: 'walk', count, stride, body: { width: 40, height: 26 }, head: { width: 24, height: 8, front: [2, 4], back: [21, 4] }, tail: { width: 24, height: 8, front: [2, 4], back: [21, 4] }, legs }
}

export const QUARTER_WALKERS = { two: walker(2, 20), four: walker(4, 24), six: walker(6, 24), eight: walker(8, 20) }

/** Two levels joined by stairs, 0 and 1 the heights of the floor; H the hero, S the enemy, N and W stairs (of level 0). */
const STEPS = {
  marks: ['..............', '..............', '..............', '...S..........', '......W.......', '..............', '....N.........', '..............', '..........H...', '..............'],
  heights: ['00000000000000', '01111100000000', '01111100000000', '01111100000000', '01111100000000', '01111100000000', '00000000000000', '00000000000000', '00000000000000', '00000000000000']
}

const WIDE = Array.from({ length: 30 }, (_, y) => y === 15 ? '...............S..............' : y === 24 ? '.'.repeat(24) + 'H.....' : '.'.repeat(30))

export type QuarterGame = Omit<WalkGame & SnakeGame, 'asset'> & { kind: 'walk' | 'snake'; asset?: object | null }

/** The game of the rooms seen from above with quarter rooms in their place: open, wide, corner and steps. */
export function writeQuarterGame(root: string, { kind, rooms = ['open', 'wide', 'corner', 'steps'], ...game }: QuarterGame): void {
  if (kind === 'walk') writeWalkGame(root, { ...game, asset: game.asset === undefined ? QUARTER_WALKERS.six : game.asset, rooms: ['open'] })
  else writeSnakeGame(root, { ...game, asset: game.asset === undefined ? SNAKE : game.asset, rooms: ['open'] })
  const { write } = projectFiles(root)
  const { actorAssets } = JSON.parse(readFileSync(join(root, 'rooms/open/map.json'), 'utf8'))
  const scene = readFileSync(join(root, 'rooms/open/room.tscn'), 'utf8')
  for (const name of rooms) {
    const rows = name === 'steps' ? STEPS.marks : name === 'wide' ? WIDE : SNAKE_ROOMS[name]
    const [w, h] = [rows[0].length, rows.length], ground = [(w + h) * 16, (w + h) * 8]
    const actors = rows.flatMap((row, y) => [...row].flatMap((mark, x) => 'HSs'.includes(mark) ? [{
      asset: mark === 'H' ? 'hero' : 'snake', at: [(x - y + h) * 16, (x + y + 1) * 8], tag: mark === 'H' ? 'player' : 'enemy',
      scale: mark === 'H' ? 1 : game.scale ?? 1, order: y * 100 + x, facing: mark === 's' ? 'left' : 'right'
    }] : []))
    const folder = `rooms/quarter-${name}`
    write(`${folder}/ground.png`, picture(ground[0], ground[1], (px, py) => {
      const u = px / 32 + py / 16 - h / 2, v = py / 16 - px / 32 + h / 2, x = Math.floor(u), y = Math.floor(v)
      const mark = rows[y]?.[x]
      if (mark === undefined) return null
      if (mark === '#') return [34, 30, 40]
      if (mark === 'N' || mark === 'W') return Math.floor((mark === 'N' ? v : u) * 4) & 1 ? [150, 130, 90] : [120, 100, 70]
      const up = name === 'steps' && STEPS.heights[y][x] === '1' ? 34 : 0
      return (x + y) & 1 ? [70 + up, 62 + up, 76] : [64 + up, 56 + up, 70]
    }))
    write(`${folder}/room.tscn`, scene.replaceAll('res://rooms/open/', 'res://addons/workbench_play/'))
    write(`${folder}/map.json`, JSON.stringify({
      version: name === 'steps' ? 3 : 2, size: [w, h], view: 'quarter', tileSize: 32, assetRoot: 'res://assets',
      pass: rows.map((row) => row.replace(/[^#]/g, '.')), ground: { file: 'ground.png', size: ground }, actors, actorAssets,
      ...(name === 'steps' && {
        heightStep: 16, heightFaces: 'none', heights: STEPS.heights,
        stairs: rows.flatMap((row, y) => [...row].flatMap((up, x) => up === 'N' || up === 'W' ? [{ cell: [x, y], up }] : []))
      })
    }))
  }
}
