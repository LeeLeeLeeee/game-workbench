import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import type { WalkTrail } from '../../src/shared/snakeTrail'
import { projectFiles } from './project-files'
import { picture, writeSnakeGame, type SnakeGame } from './snake-game'
import { writeWalkGame } from './walk-game'

const addon = join(__dirname, '../../../godot/addons/workbench_play')

/** Legs of a body of 40 by 26 px drawn from the side: every foot below it, the far one of a pair 2 px farther back. */
function sideWalker(count: WalkTrail['count'], stride: number): WalkTrail {
  const pairs = count / 2
  const legs = Array.from({ length: count }, (_, i): WalkTrail['legs'][number] => {
    const at = pairs === 1 ? 0 : 1 - 2 * Math.floor(i / 2) / (pairs - 1), x = Math.round(20 + at * 13) - (i % 2 ? 0 : 2)
    return { hip: [x, 18], foot: [x + Math.round(at * 10), 46], bend: at < 0 ? 1 : -1 }
  })
  return { kind: 'walk', count, stride, body: { width: 40, height: 26 }, head: { width: 24, height: 8, front: [2, 4], back: [21, 4] }, tail: { width: 24, height: 8, front: [2, 4], back: [21, 4] }, legs }
}
export const SIDE_WALKERS = { two: sideWalker(2, 24), four: sideWalker(4, 24), six: sideWalker(6, 20), eight: sideWalker(8, 16) }

/** Side rooms, a character a cell: # a block, = a platform, . air, H the hero, S an enemy looking right, s one looking left. */
export const SIDE_ROOMS: Record<string, { tile: number; rows: string[] }> = {
  flat: { tile: 32, rows: ['....................', '....................', '....................', '....................', '....................', '....................', '..........S......H..', '####################', '####################'] },
  // Low steps on both sides, a gap in the floor and a platform.
  steps: { tile: 16, rows: [
    '........................................', '........................................', '........................................', '........................................',
    '........................................', '........................................', '........................................', '......................................H.',
    '....................................####', '..............S.....................####', '####......#########.....====......######', '####......#########...............######',
    '#####....###########.............#######', '########################################', '########################################'] },
  ledge: { tile: 32, rows: ['....................', '....................', '....S...............', '########............', '########............', '########........==..', '########............', '########.........H..', '####################'] }
}

export interface SideGame extends Omit<SnakeGame, 'asset' | 'rooms'> { kind: 'snake' | 'walk'; asset?: object | null; rooms?: string[] }

/** The snake's or the walker's game in side rooms. */
export function writeSideGame(root: string, game: SideGame): void {
  const { write } = projectFiles(root)
  if (game.kind === 'walk') writeWalkGame(root, { ...game, asset: game.asset === undefined ? SIDE_WALKERS.six : game.asset, rooms: [] })
  else writeSnakeGame(root, { ...game, rooms: [] })
  for (const name of game.rooms ?? Object.keys(SIDE_ROOMS)) {
    const { tile, rows } = SIDE_ROOMS[name], size = [rows[0].length, rows.length], folder = `rooms/${name}`
    const actors = rows.flatMap((row, y) => [...row].flatMap((mark, x) => 'HSs'.includes(mark) ? [{
      asset: mark === 'H' ? 'hero' : 'snake', at: [x * tile + tile / 2, (y + 1) * tile], tag: mark === 'H' ? 'player' : 'enemy',
      scale: mark === 'H' ? 1 : game.scale ?? 1, order: y * 100 + x, facing: mark === 's' ? 'left' : 'right'
    }] : []))
    for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
    write(`${folder}/ground.png`, picture(size[0] * tile, size[1] * tile, (x, y) => {
      const mark = rows[Math.floor(y / tile)][Math.floor(x / tile)]
      return mark === '#' ? y % tile < 2 ? [120, 108, 122] : [70, 62, 76] : mark === '=' && y % tile < 5 ? [150, 120, 84] : [30, 30, 42]
    }))
    write(`${folder}/room.tscn`, ['[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
      '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
    write(`${folder}/map.json`, JSON.stringify({
      version: 2, size, view: 'side', tileSize: tile, assetRoot: 'res://assets', pass: rows.map((row) => row.replace(/[HSs]/g, '.')),
      ground: { file: 'ground.png', size: [size[0] * tile, size[1] * tile] }, actors,
      actorAssets: Object.fromEntries(['hero', 'snake'].map((asset) => [asset, { file: `res://assets/characters/${asset}/기준그림.png`, size: [32, 32], anchor: [16, 32] }]))
    }))
  }
}
