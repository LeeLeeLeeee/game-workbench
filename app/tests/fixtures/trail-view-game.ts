import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { testSkill } from './character-game'
import { projectFiles } from './project-files'
import { picture, writeSnakeGame, type SnakeGame } from './snake-game'
import { writeWalkGame } from './walk-game'

const addon = join(__dirname, '../../../godot/addons/workbench_play')
const TILE = 32

interface ViewRoom {
  view: 'quarter' | 'side'
  /** # is closed, = a platform, . open; H the hero, S an enemy looking right, s one looking left. They stand on the bottom of their cell from the side, on its middle in a quarter room. */
  rows: string[]
  heights?: string[]
  stairs?: { cell: [number, number]; up: 'N' | 'W' }[]
}

const open = Array<string>(12).fill('............')
const put = (rows: string[], ...marks: [number, number, string][]): string[] =>
  rows.map((row, y) => [...row].map((own, x) => marks.find((mark) => mark[0] === x && mark[1] === y)?.[2] ?? own).join(''))

export const VIEW_ROOMS: Record<string, ViewRoom> = {
  quarter: { view: 'quarter', rows: put(open, [6, 5, 'S'], [10, 2, 'H']) },
  // A wall across the room with one way round it.
  corner: { view: 'quarter', rows: put(open, ...Array.from({ length: 9 }, (_, y): [number, number, string] => [6, y, '#']), [3, 4, 'S'], [9, 4, 'H']) },
  // The hero stands one level up; one stair leads there.
  raised: {
    view: 'quarter', rows: put(open, [8, 8, 'S'], [3, 3, 'H']),
    heights: Array.from({ length: 12 }, (_, y) => y < 6 ? '1'.repeat(12) : '0'.repeat(12)), stairs: [{ cell: [6, 6], up: 'N' }]
  },
  side: { view: 'side', rows: [...Array<string>(7).fill('.'.repeat(24)), '........S......H........', ...Array<string>(2).fill('#'.repeat(24))] },
  left: { view: 'side', rows: [...Array<string>(7).fill('.'.repeat(24)), '.......H......s.........', ...Array<string>(2).fill('#'.repeat(24))] },
  // A wall two cells ahead of it, the hero beyond.
  walled: { view: 'side', rows: [...Array<string>(6).fill('.'.repeat(24)), '...........#............', '........S..#.H..........', ...Array<string>(2).fill('#'.repeat(24))] },
  // It begins in the air over a platform.
  drop: { view: 'side', rows: ['.'.repeat(24), '..........S.............', ...Array<string>(3).fill('.'.repeat(24)), '........======..........', '.'.repeat(24), '.H......................', ...Array<string>(2).fill('#'.repeat(24))] }
}

/** The game of snake-game.ts or walk-game.ts with rooms seen from the side and in quarter view. */
export function writeViewGame(root: string, kind: 'snake' | 'walk', { rooms = Object.keys(VIEW_ROOMS), ...game }: SnakeGame = {}): void {
  if (kind === 'walk') writeWalkGame(root, { ...game, rooms: [] })
  else writeSnakeGame(root, { ...game, rooms: [] })
  const { write } = projectFiles(root)
  // From the side a blow is over the feet; from above top_fight.gd lays the same box on the floor.
  write('assets/skills/strike/skill.json', JSON.stringify(testSkill('strike', 'hero', {
    staging: { hitstop: 0, flash: 0, knockback: 40, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
    hitboxes: [{ id: 'front', from: 1, to: 1, group: 1, box: { x: 0, y: -40, width: 40, height: 40 } }]
  })))
  const { motions } = JSON.parse(readFileSync(join(root, 'assets/characters/snake/asset.json'), 'utf8')) as { motions: Record<string, { frameWidth: number; frameHeight: number }> }
  const still = motions.기준그림 ? '기준그림' : Object.keys(motions)[0], { frameWidth, frameHeight } = motions[still]
  // Parts made in aixel come with one still picture, so their attack uses that.
  if (game.character) write('assets/skills/bite/skill.json', JSON.stringify(testSkill('bite', 'snake', {
    motion: still, activeStart: 0, activeEnd: 0, hitFrame: 0, hitboxes: [{ id: 'front', from: 0, to: 0, group: 1, box: { x: 0, y: -12, width: 34, height: 24 } }]
  })))
  for (const name of rooms) {
    const { view, rows, heights, stairs } = VIEW_ROOMS[name]
    const size = [rows[0].length, rows.length], quarter = view === 'quarter'
    const ground = quarter ? [(size[0] + size[1]) * TILE / 2, (size[0] + size[1]) * TILE / 4] : [size[0] * TILE, size[1] * TILE]
    const at = (x: number, y: number) => quarter ? [(x - y + size[1]) * TILE / 2, (x + y + 1) * TILE / 4] : [x * TILE + TILE / 2, (y + 1) * TILE]
    const actors = rows.flatMap((row, y) => [...row].flatMap((mark, x) => 'HSs'.includes(mark) ? [{
      asset: mark === 'H' ? 'hero' : 'snake', at: at(x, y), tag: mark === 'H' ? 'player' : 'enemy',
      scale: mark === 'H' ? 1 : game.scale ?? 1, order: y * 100 + x, facing: mark === 's' ? 'left' : 'right'
    }] : []))
    const folder = `rooms/${name}`
    for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
    write(`${folder}/ground.png`, picture(ground[0], ground[1], (x, y) => {
      const cell = quarter ? [Math.floor(x / TILE + 2 * y / TILE - size[1] / 2), Math.floor(2 * y / TILE - x / TILE + size[1] / 2)] : [x >> 5, y >> 5]
      const mark = rows[cell[1]]?.[cell[0]]
      if (mark === undefined) return null
      if (mark === '#') return [30, 26, 36]
      if (mark === '=') return y % TILE < 6 ? [150, 130, 90] : [64, 56, 70]
      return cell[0] + cell[1] & 1 ? [70, 62, 76] : [64, 56, 70]
    }))
    write(`${folder}/room.tscn`, ['[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
      '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
    write(`${folder}/map.json`, JSON.stringify({
      version: heights ? 3 : 2, size, view, tileSize: TILE, assetRoot: 'res://assets', pass: rows.map((row) => row.replace(/[HSs]/g, '.')),
      ground: { file: 'ground.png', size: ground }, actors,
      ...(heights && { heights, stairs, heightStep: 16, heightFaces: '' }),
      actorAssets: {
        hero: { file: 'res://assets/characters/hero/기준그림.png', size: [32, 32], anchor: [16, 32] },
        snake: { file: `res://assets/characters/snake/${still}.png`, size: [frameWidth, frameHeight], anchor: [frameWidth / 2, frameHeight] }
      }
    }))
  }
}
