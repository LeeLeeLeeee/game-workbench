import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

const skill = (id: string, character: string) => ({
  version: 2, id, name: id, description: '', character, motion: '공격', activeStart: 1, activeEnd: 2, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 2, group: 1, box: { x: 0, y: -12, width: 34, height: 24 } }]
})

const views = {
  side: { view: 'side', size: [24, 6], tileSize: 16, ground: [384, 96], hero: [100, 64], enemy: [170, 64] },
  top: { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], hero: [72, 88], enemy: [136, 88] },
  quarter: { view: 'quarter', size: [10, 10], tileSize: 32, ground: [320, 160], hero: [160, 72], enemy: [224, 72] },
  // The hero stands above the enemy, which has its own picture for walking up.
  north: { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], hero: [72, 40], enemy: [72, 104] }
} as const

// W154 A1: enemies walk, flinch and fall with their own pictures, as the hero does.
it('shows enemies walking, being hit and falling in three views, and leaves enemies without those motions as they were', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-enemy-motion-'))
  const write = (path: string, content: string | Buffer) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const png = (path: string, width: number, height: number) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(255)
    write(path, PNG.sync.write(image))
  }
  try {
    write('project.godot', '[application]\nconfig/name="Enemy motion test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/enemy-motion.gd'), join(root, 'test.gd'))
    const frame = { frameWidth: 16, frameHeight: 16, frameCount: 3, durations: [100, 100, 100], loop: true }
    const base = { ...frame, frameCount: 1, durations: [100] }
    const still = { 기준그림: base, 공격: { ...frame, loop: false } }
    const moving = { ...still, 대기: frame, 뛰기: frame, 걷기: frame, 맞기: { ...frame, loop: false },
      쓰러지기: { ...frame, durations: [200, 200, 200], loop: false } }
    const characters: Record<string, { motions: Record<string, object>, directions?: object }> = {
      hero: { motions: still }, still: { motions: still }, moving: { motions: moving },
      facing: { motions: { ...moving, 위걷기: { ...frame, of: '걷기', dir: 'n' } }, directions: { set: 'top-down', base: 's', drawn: ['s', 'n'], flip: {} } }
    }
    for (const [name, asset] of Object.entries(characters)) {
      write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'character', ...asset }))
      for (const [motion, entry] of Object.entries(asset.motions)) png(`assets/characters/${name}/${motion}.png`, 16 * (entry as typeof frame).frameCount, 16)
      write(`assets/skills/skill-${name}/skill.json`, JSON.stringify(skill(`skill-${name}`, name)))
    }
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    for (const [name, room] of Object.entries(views)) {
      for (const enemy of name === 'north' ? ['facing'] : ['moving', 'still']) {
        const folder = `rooms/${name}_${enemy}`
        for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
        png(`${folder}/ground.png`, room.ground[0], room.ground[1])
        write(`${folder}/room.tscn`, [
          '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
          '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
        ].join('\n'))
        const [columns, rows] = room.size
        const actor = (asset: string) => ({ file: `res://assets/characters/${asset}/기준그림.png`, size: [16, 16], anchor: [8, 16] })
        write(`${folder}/map.json`, JSON.stringify({
          version: 2, size: room.size, view: room.view, tileSize: room.tileSize,
          pass: Array.from({ length: rows }, (_, y) => (room.view === 'side' && y >= 4 ? '#' : '.').repeat(columns)),
          ground: { file: 'ground.png', size: room.ground },
          actors: [{ asset: 'hero', at: room.hero, tag: 'player', scale: 1, order: 0 }, { asset: enemy, at: room.enemy, tag: 'enemy', scale: 1, order: 1 }],
          actorAssets: { hero: actor('hero'), [enemy]: actor(enemy) }
        }))
      }
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    expect(output).toContain('ENEMY_MOTION_OK')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
