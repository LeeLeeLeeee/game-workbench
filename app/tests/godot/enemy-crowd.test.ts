import { spawn } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

const skill = (id: string, character: string, delivery: object) => ({
  version: 2, id, name: id, description: '', character, motion: '공격', activeStart: 1, activeEnd: 2, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 0, flash: 0, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 0, recoveryMs: 0, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery },
  hitboxes: [{ id: 'front', from: 1, to: 2, group: 1, box: { x: 0, y: -12, width: 24, height: 24 } }]
})

type Point = [number, number]
const range = (count: number, at: (i: number) => Point) => Array.from({ length: count }, (_, i) => at(i))
/** A wall two cells thick across the middle of each room, with the hero and one enemy that shoots on either side. */
const views = {
  side: { view: 'side', size: [30, 6], tileSize: 16, ground: [480, 96], wall: (x: number, y: number) => y >= 4 || x === 10 || x === 11,
    floor: (_x: number, y: number) => y >= 4, hero: [120, 64], shooter: [232, 64], crowd: range(20, i => [146 + i * 5, 64]) },
  top: { view: 'top-down', size: [24, 12], tileSize: 16, ground: [384, 192], wall: (x: number) => x === 10 || x === 11,
    floor: (x: number, y: number) => x === 12 && y !== 6, hero: [120, 104], shooter: [232, 104], crowd: range(20, i => [150 + (i % 5) * 9, 72 + Math.floor(i / 5) * 9]) },
  quarter: { view: 'quarter', size: [12, 12], tileSize: 32, ground: [384, 192], wall: (x: number, y: number) => x - y === 1 || x - y === 2,
    floor: (x: number, y: number) => x - y === 4 && y !== 4, hero: [160, 96], shooter: [272, 96], crowd: range(20, i => [200 + (i % 5) * 9, 80 + Math.floor(i / 5) * 5]) }
} as const

// W154 E4: enemies do not shoot at a wall, and many of them come at the hero without piling up on one spot.
it.concurrent.each(Object.entries(views))('keeps enemies from shooting through walls and from piling up (%s)', async (name, room) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-enemy-crowd-'))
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
    write('project.godot', '[application]\nconfig/name="Enemy crowd test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/enemy-crowd.gd'), join(root, 'test.gd'))
    const frame = { frameWidth: 16, frameHeight: 16, frameCount: 3, durations: [100, 100, 100], loop: true }
    const motions = { 기준그림: { ...frame, frameCount: 1, durations: [100] }, 공격: { ...frame, loop: false }, 걷기: frame }
    for (const who of ['hero', 'shooter', 'biter']) {
      write(`assets/characters/${who}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions }))
      for (const [motion, entry] of Object.entries(motions)) png(`assets/characters/${who}/${motion}.png`, 16 * entry.frameCount, 16)
    }
    write('assets/skills/shot/skill.json', JSON.stringify(skill('shot', 'shooter', { kind: 'projectile', speed: 160, radius: 4, lifetimeMs: 1600, pierce: false })))
    write('assets/skills/bite/skill.json', JSON.stringify(skill('bite', 'biter', { kind: 'melee' })))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    const [columns, rows] = room.size
    const rooms = {
      walled: { closed: room.wall, enemies: [room.shooter], who: 'shooter' },
      open: { closed: (_x: number, y: number) => room.view === 'side' && y >= 4, enemies: [room.shooter], who: 'shooter' },
      crowd: { closed: room.floor, enemies: room.crowd, who: 'biter' }
    }
    for (const [check, { closed, enemies, who }] of Object.entries(rooms)) {
      const folder = `rooms/${check}`
      for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
      png(`${folder}/ground.png`, room.ground[0], room.ground[1])
      write(`${folder}/room.tscn`, [
        '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
        '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
      ].join('\n'))
      const actor = (asset: string) => ({ file: `res://assets/characters/${asset}/기준그림.png`, size: [16, 16], anchor: [8, 16] })
      write(`${folder}/map.json`, JSON.stringify({
        version: 2, size: room.size, view: room.view, tileSize: room.tileSize,
        pass: Array.from({ length: rows }, (_, y) => Array.from({ length: columns }, (_, x) => closed(x, y) ? '#' : '.').join('')),
        ground: { file: 'ground.png', size: room.ground },
        actors: [{ asset: 'hero', at: room.hero, tag: 'player', scale: 1, order: 0 },
          ...enemies.map((at, i) => ({ asset: who, at, tag: 'enemy', scale: 1, order: i + 1 }))],
        actorAssets: { hero: actor('hero'), [who]: actor(who) }
      }))
    }
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--quit-after', '3000', '--script', 'res://test.gd'], { timeout: 60_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    expect(output, name).toContain('ENEMY_CROWD_OK')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
