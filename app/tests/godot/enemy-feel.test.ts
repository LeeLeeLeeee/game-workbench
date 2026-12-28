import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

const skill = (id: string, character: string) => ({
  version: 2, id, name: id, description: '', character, motion: '공격', activeStart: 1, activeEnd: 1, hitFrame: 1,
  damage: 1, cooldownMs: 1200, staging: { hitstop: 0, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 400, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 1, group: 1, box: { x: 0, y: -12, width: 34, height: 24 } }]
})

const views = {
  side: { view: 'side', size: [24, 6], tileSize: 16, ground: [384, 96], hero: [100, 64], enemy: [120, 64] },
  top: { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], hero: [72, 88], enemy: [92, 88] },
  quarter: { view: 'quarter', size: [10, 10], tileSize: 32, ground: [320, 160], hero: [160, 72], enemy: [180, 72] }
} as const

const WIDTH = 32, HEIGHT = 48
const body = (box: object) => [{ id: 'body', from: 0, to: 0, box: { x: -8, width: 16, ...box } }]
/** `rows`: the first painted row of the 48px canvas. The body's head is at row 20 in all of them. */
const enemies = {
  plain: { rows: 20 },
  smooth: { rows: 8, hurtboxes: body({ y: -28, height: 28 }) },
  spear: { rows: 8, hurtboxes: body({ y: -28, height: 28 }) },
  tight: { rows: 3, hurtboxes: body({ y: -28, height: 28 }) },
  floor: { rows: 20, hurtboxes: body({ y: -8, height: 16, turn: false }) },
  acting: { rows: 20, idle: true }
}

// W190: the health bar and the damage numbers are over the body, and an enemy stands again when its attack's picture is over.
it('puts the health bar and the damage numbers over the body and lets an enemy stand once its attack has been shown, in three views', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-enemy-feel-'))
  const { write } = projectFiles(root)
  const png = (path: string, width: number, height: number, top = 0) => {
    const image = new PNG({ width, height })
    image.data.fill(255, top * width * 4)
    if (path.includes('/smooth/')) image.data[3] = 1 // A speck nobody sees, over the head.
    write(path, PNG.sync.write(image))
  }
  try {
    write('project.godot', '[application]\nconfig/name="Enemy feel test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/enemy-feel.gd'), join(root, 'test.gd'))
    const frame = { frameWidth: WIDTH, frameHeight: HEIGHT, frameCount: 3, durations: [100, 100, 100], loop: true }
    const characters = { hero: { rows: 20 }, ...enemies }
    for (const [name, made] of Object.entries(characters)) {
      const motions = {
        기준그림: { ...frame, frameCount: 1, durations: [100], ...('hurtboxes' in made && { hurtboxes: made.hurtboxes }) },
        공격: { ...frame, loop: false }, ...('idle' in made && { 대기: frame, 걷기: frame })
      }
      write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'character', display: name === 'smooth' ? 'smooth' : undefined, motions }))
      for (const [motion, entry] of Object.entries(motions)) png(`assets/characters/${name}/${motion}.png`, WIDTH * entry.frameCount, HEIGHT, made.rows)
      write(`assets/skills/skill-${name}/skill.json`, JSON.stringify(skill(`skill-${name}`, name)))
    }
    write('workbench-screen.json', JSON.stringify({ version: 1, health: { at: { left: 8, top: 8 }, style: 'bar' }, damageNumbers: true }))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    for (const [name, room] of Object.entries(views)) {
      for (const [enemy, scale] of [...Object.keys(enemies).map((key) => [key, 1] as const), ['spear', 2] as const]) {
        const folder = `rooms/${name}_${enemy}${scale === 1 ? '' : '_big'}`
        for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
        png(`${folder}/ground.png`, room.ground[0], room.ground[1])
        write(`${folder}/room.tscn`, [
          '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
          '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
        ].join('\n'))
        const [columns, rows] = room.size
        const actor = (asset: string) => ({ file: `res://assets/characters/${asset}/기준그림.png`, size: [WIDTH, HEIGHT], anchor: [WIDTH / 2, HEIGHT] })
        write(`${folder}/map.json`, JSON.stringify({
          version: 2, size: room.size, view: room.view, tileSize: room.tileSize,
          pass: Array.from({ length: rows }, (_, y) => (room.view === 'side' && y >= 4 ? '#' : '.').repeat(columns)),
          ground: { file: 'ground.png', size: room.ground },
          actors: [{ asset: 'hero', at: room.hero, tag: 'player', scale: 1, order: 0 }, { asset: enemy, at: room.enemy, tag: 'enemy', scale, order: 1 }],
          actorAssets: { hero: actor('hero'), [enemy]: actor(enemy) }
        }))
      }
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    expect(output).toContain('ENEMY_FEEL_OK')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
