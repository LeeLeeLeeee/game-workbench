import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

const rooms = {
  // A wall at the right end, a ledge to its left, and floor below.
  side: { view: 'side', size: [40, 10], tileSize: 16, hero: [100, 128], enemy: [420, 128] },
  top: { view: 'top-down', size: [30, 20], tileSize: 16, hero: [100, 100], enemy: [300, 100] },
  quarter: { view: 'quarter', size: [20, 20], tileSize: 32, hero: [320, 120], enemy: [320, 220] }
} as const

// W201: a walk goes by how far the body went and a jump by its speed, so the planted foot stays where it is.
it('keeps the planted foot in place in three views, slowed, pushed, at a wall and walking backwards', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-stride-'))
  const { write, png } = projectFiles(root)
  try {
    write('project.godot', '[application]\nconfig/name="Stride test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/stride.gd'), join(root, 'test.gd'))
    copyFileSync(join(__dirname, '../fixtures/stride-cases.json'), join(root, 'cases.json'))
    const frame = { frameWidth: 16, frameHeight: 16, frameCount: 6, durations: Array(6).fill(100), loop: true }
    const base = { ...frame, frameCount: 1, durations: [100] }
    const strides = [14, 13, 8, 14, 13, 8]
    const jump = { ...frame, frameCount: 5, durations: [100, 80, 140, 100, 130], loop: false }
    const up = (of: string) => ({ ...frame, strides: [10, 10, 10, 10, 10, 10], of, dir: 'n' })
    const characters: Record<string, Record<string, object>> = {
      hero: { 기준그림: base, 대기: frame, 뛰기: { ...frame, strides }, 걷기: { ...frame, strides }, 위걷기: up('걷기'), 아래걷기: { ...up('걷기'), strides: [8, 8, 8, 8, 8, 8], dir: 's' }, 점프: { ...jump, grounded: [true, false, false, false, true] } },
      // No jump of its own: it runs in the air as games did before.
      runner: { 기준그림: base, 대기: frame, 뛰기: { ...frame, strides }, 걷기: { ...frame, strides } },
      enemy: { 기준그림: base, 대기: frame, 걷기: { ...frame, strides }, 위걷기: up('걷기') }
    }
    const directions = { set: 'top-down', base: 'e', drawn: ['e', 'n', 's'], flip: { w: 'e' } }
    for (const [name, motions] of Object.entries(characters)) {
      write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions, directions }))
      for (const [motion, entry] of Object.entries(motions)) png(`assets/characters/${name}/${motion}.png`, 16 * (entry as typeof frame).frameCount, 16)
    }
    write('workbench-characters.json', JSON.stringify({ version: 1, characters: { hero: { speed: 160 }, runner: { speed: 160 }, enemy: { speed: 80 } } }))
    for (const [name, room] of Object.entries(rooms)) {
      for (const hero of ['hero', 'runner']) for (const scale of [1, 2]) {
        const folder = `rooms/${name}_${hero}_${scale}`
        const [columns, rows] = room.size
        const ground = name === 'quarter' ? [640, 320] : [columns * room.tileSize, rows * room.tileSize]
        for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
        png(`${folder}/ground.png`, ground[0], ground[1])
        write(`${folder}/room.tscn`, [
          '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
          '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
        ].join('\n'))
        const pass = Array.from({ length: rows }, (_, y) => Array.from({ length: columns }, (_, x) => {
          if (name === 'side') return y >= 8 || x === 39 || y === 4 && x < 5 ? '#' : '.'
          return name === 'top' && x === 29 ? '#' : '.'
        }).join(''))
        const actor = (asset: string) => ({ file: `res://assets/characters/${asset}/기준그림.png`, size: [16, 16], anchor: [8, 16] })
        write(`${folder}/map.json`, JSON.stringify({
          version: 2, size: room.size, view: room.view, tileSize: room.tileSize, pass, ground: { file: 'ground.png', size: ground },
          actors: [{ asset: hero, at: room.hero, tag: 'player', scale, order: 0 }, { asset: 'enemy', at: room.enemy, tag: 'enemy', scale, order: 1 },
            ...(hero === 'runner' ? [{ asset: 'enemy', at: [room.enemy[0] + 5, room.enemy[1]], tag: 'enemy', scale, order: 2 }] : [])],
          actorAssets: { [hero]: actor(hero), enemy: actor('enemy') }
        }))
      }
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    expect(output).toContain('STRIDE_OK')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
