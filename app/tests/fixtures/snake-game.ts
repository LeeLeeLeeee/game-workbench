import { cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import type { TrailSettings } from '../../src/shared/characterSettings'
import { testSkill } from './character-game'
import { projectFiles } from './project-files'
import { TOP_WALL_SET, writeTopWallFixture } from './top-wall'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import { TOP_WALL_ROLES } from '../../src/shared/maker/topWalls'

const addon = join(__dirname, '../../../godot/addons/workbench_play')
type Rgb = [number, number, number]

export const SNAKE = {
  kind: 'snake', count: 9,
  head: { width: 32, height: 32, back: [2, 16] },
  body: { width: 20, height: 16, front: [18, 8], back: [2, 8] },
  tail: { width: 20, height: 16, front: [18, 8] }
}

/** The rooms, one character a cell of 32 px: # a wall, . the floor, H the hero, S a snake looking right, s one looking left. */
export const SNAKE_ROOMS: Record<string, string[]> = {
  open: ['....................', '....................', '....................', '....................', '............S.......', '....................', '....................', '.................H..', '....................', '....................'],
  corner: ['###############', '#.............#', '#.#######.###.#', '#.#.....#.#...#', '#.#.....#.#.#.#', '#......S....#.#', '#.#.....#.###.#', '#.#.....#....H#', '#.#######.###.#', '#.............#', '###############'],
  tight: ['########', '###S...#', '######.#', '#H.....#', '########'],
  crowd: ['....................', '.S.S.S..............', '....................', '.S.S.S..............', '....................', '.S.S.S..............', '....................', '.....S.........H....', '....................', '....................']
}

export interface SnakeGame {
  /** An installed character folder (asset.json, trail-*.png and its sheets) to use instead of the drawn one. */
  character?: string
  trail?: TrailSettings | null
  /** Written over SNAKE in asset.json. */
  asset?: object | null
  /** trail-*.png drawn over the snake's own. */
  pictures?: Record<string, Buffer>
  scale?: number
  settings?: object
  /** What the hero's strike puts on whom it hits. */
  status?: object
  /** Written over the snake's own skill. */
  bite?: Parameters<typeof testSkill>[2]
  rooms?: string[]
}

export function picture(width: number, height: number, at: (x: number, y: number) => Rgb | null): Buffer {
  const png = new PNG({ width, height })
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const rgb = at(x, y)
    png.data.set(rgb ? [...rgb, 255] : [0, 0, 0, 0], (y * width + x) * 4)
  }
  return PNG.sync.write(png)
}

/** Parts seen straight from above that look right, the same above and below the middle. */
function parts(): Record<string, Buffer> {
  const dark: Rgb = [22, 74, 66], green: Rgb = [88, 208, 180], pale: Rgb = [206, 240, 170]
  const round = (x: number, y: number, rx: number, ry: number) => (x / rx) ** 2 + (y / ry) ** 2
  return {
    'trail-head.png': picture(32, 32, (x, y) => {
      const dx = x - 15.5, dy = Math.abs(y - 15.5), far = round(dx, dy, 15.5, 12.5)
      if (far > 1) return null
      if (dx > 3 && dx < 8 && dy > 5 && dy < 9) return dx > 5 ? [20, 20, 24] : [245, 220, 90]
      return far > 0.78 ? dark : dx > 11 ? pale : green
    }),
    'trail-body.png': picture(20, 16, (x, y) => {
      const dy = Math.abs(y - 7.5)
      if (dy > 7) return null
      return dy > 5.6 ? dark : Math.abs(x - 9.5) + dy < 4 ? pale : green
    }),
    'trail-tail.png': picture(20, 16, (x, y) => {
      const dy = Math.abs(y - 7.5), half = 7 * x / 18
      return dy > half ? null : dy > half - 1.5 ? dark : green
    })
  }
}

/** Writes a game with a hero that strikes, a snake that bites and the rooms above. */
export function writeSnakeGame(root: string, game: SnakeGame = {}): void {
  const { write } = projectFiles(root)
  write('project.godot', '[application]\nconfig/name="Snake test"\n[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n[rendering]\nrenderer/rendering_method="gl_compatibility"\ntextures/canvas_textures/default_texture_filter=0\n')
  cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
  const frame = { frameWidth: 32, frameHeight: 32, frameCount: 3, durations: [100, 100, 100], loop: true }
  const motions = { 기준그림: { ...frame, frameCount: 1, durations: [100] }, 걷기: frame, 공격: { ...frame, loop: false }, 맞음: { ...frame, loop: false }, 쓰러짐: { ...frame, loop: false } }
  // Sheets of one loud colour, so a check sees it when a snake's own sheet is drawn too.
  for (const [name, rgb, extra] of [['hero', [240, 240, 250], {}], ['snake', [255, 0, 255], game.asset === null ? {} : { trail: game.asset ?? SNAKE }]] as [string, Rgb, object][]) {
    write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions, ...extra }))
    for (const [motion, { frameCount }] of Object.entries(motions)) {
      write(`assets/characters/${name}/${motion}.png`, picture(32 * frameCount, 32, (x) => x % 32 > 7 && x % 32 < 24 ? rgb : null))
    }
  }
  for (const [file, bytes] of Object.entries({ ...parts(), ...game.pictures })) write(`assets/characters/snake/${file}`, bytes)
  // What settings can put on the snake: a hand that looks right, and a sword that points up right in its picture.
  write('assets/characters/fist/asset.json', JSON.stringify({ version: 1, kind: 'character', motions: { 기준그림: { ...frame, frameWidth: 16, frameHeight: 16, frameCount: 1, durations: [100] } } }))
  write('assets/characters/fist/기준그림.png', picture(16, 16, (x, y) => y < 4 || y > 11 ? null : x > 11 ? [250, 240, 200] : x > 3 ? [220, 120, 60] : null))
  write('assets/characters/sword/asset.json', JSON.stringify({ version: 1, kind: 'item' }))
  write('assets/characters/sword/sword.poses.png', picture(64, 16, (x, y) => Math.abs(x % 16 + y - 15) < 2 && x % 16 > 1 && x % 16 < 14 ? x % 16 < 5 ? [130, 80, 40] : [235, 240, 250] : null))
  write('assets/characters/sword/item.json', JSON.stringify({ size: 16, poseSet: { version: 1, sheet: 'sword.poses.png', madeFor: 'hero',
    poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) => [pose, { cell, grip: [3, 12], tip: [13, 2], angle: WEAPON_POSE_ANGLES[pose] }])) } }))
  // Godot's .import files point to the original game's cache, which the test room doesn't share.
  if (game.character) cpSync(game.character, join(root, 'assets/characters/snake'), {
    recursive: true, filter: (file) => !file.endsWith('.import')
  })
  const meta = JSON.parse(readFileSync(join(root, 'assets/characters/snake/asset.json'), 'utf8'))
  const still = meta.motions.기준그림 ?? Object.values(meta.motions)[0]
  const stillName = meta.motions.기준그림 ? '기준그림' : Object.keys(meta.motions)[0]
  write('assets/skills/strike/skill.json', JSON.stringify(testSkill('strike', 'hero', {
    ...(game.status && { combat: { status: game.status } }),
    staging: { hitstop: 0, flash: 0, knockback: 40, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
    hitboxes: [{ id: 'front', from: 1, to: 1, group: 1, box: { x: 0, y: -12, width: 40, height: 24 } }]
  })))
  if (!game.character) write('assets/skills/bite/skill.json', JSON.stringify(testSkill('bite', 'snake', game.bite)))
  write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
  const trail = game.trail === undefined ? { enabled: true } : game.trail
  write('workbench-characters.json', JSON.stringify({ version: 1, characters: { hero: { hp: 99 }, snake: { ...game.settings, ...(trail && { trail }) } } }))
  writeTopWallFixture(root, 2)
  for (const name of game.rooms ?? Object.keys(SNAKE_ROOMS)) {
    const rows = SNAKE_ROOMS[name]
    const size = [rows[0].length, rows.length]
    const wall = (x: number, y: number) => rows[y]?.[x] === '#'
    const role = (x: number, y: number) => rows[y + 1]?.[x] !== undefined && !wall(x, y + 1) ? 'top' : 'bottom'
    const actors = rows.flatMap((row, y) => [...row].flatMap((mark, x) => 'HSs'.includes(mark) ? [{
      asset: mark === 'H' ? 'hero' : 'snake', at: [x * 32 + 16, y * 32 + 16], tag: mark === 'H' ? 'player' : 'enemy',
      scale: mark === 'H' ? 1 : game.scale ?? 1, order: y * 100 + x, facing: mark === 's' ? 'left' : 'right'
    }] : []))
    const folder = `rooms/${name}`
    for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
    write(`${folder}/ground.png`, picture(size[0] * 32, size[1] * 32, (x, y) => (x >> 5) + (y >> 5) & 1 ? [70, 62, 76] : [64, 56, 70]))
    write(`${folder}/room.tscn`, ['[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
      '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
    write(`${folder}/map.json`, JSON.stringify({
      version: 2, size, view: 'top-down', tileSize: 32, assetRoot: 'res://assets', pass: rows.map((row) => row.replace(/[^#]/g, '.')),
      ground: { file: 'ground.png', size: [size[0] * 32, size[1] * 32] },
      walls: rows.map((row, y) => [...row].map((_, x) => wall(x, y) ? TOP_WALL_SET : null)),
      wallPieces: rows.map((row, y) => [...row].map((_, x) => wall(x, y) ? TOP_WALL_ROLES.indexOf(role(x, y)) : -1)),
      wallSets: [{ name: TOP_WALL_SET, height: 64, lowHeight: 64 }],
      actors,
      actorAssets: {
        hero: { file: 'res://assets/characters/hero/기준그림.png', size: [32, 32], anchor: [16, 32] },
        snake: { file: `res://assets/characters/snake/${stillName}.png`, size: [still.frameWidth, still.frameHeight], anchor: [still.frameWidth / 2, still.frameHeight] }
      }
    }))
  }
}
