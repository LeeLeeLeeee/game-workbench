import { execFile } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { newEffectLayer } from '../../src/shared/playAssets'
import { STATUS_SAMPLES } from '../../src/shared/status/status'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')
const WIDTH = 32, HEIGHT = 48
const views = {
  side: { view: 'side', size: [24, 6], tileSize: 16, ground: [384, 96], hero: [100, 64], enemy: [124, 64] },
  top: { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], hero: [100, 88], enemy: [124, 88] },
  quarter: { view: 'quarter', size: [10, 10], tileSize: 32, ground: [320, 160], hero: [160, 72], enemy: [184, 72] }
} as const

const skill = (character: string, status: unknown) => ({
  version: 2, id: `skill-${character}`, name: character, description: '', character, motion: '공격', activeStart: 1, activeEnd: 1, hitFrame: 1,
  damage: 1, cooldownMs: 1200, staging: { hitstop: 0, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 400, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' }, status },
  hitboxes: [{ id: 'front', from: 1, to: 1, group: 1, box: { x: 0, y: -12, width: 34, height: 24 } }]
})

it.concurrent.each(Object.keys(views) as (keyof typeof views)[])('a skill puts its status on an enemy, a boss and the hero in a %s room', async (name) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-status-')), room = views[name]
  const { write } = projectFiles(root)
  const png = (path: string, width: number, height: number, top = 0, [from, to] = [8, 24]) => {
    const image = new PNG({ width, height })
    for (let y = top; y < height; y++) for (let x = 0; x < width; x++) if (height !== HEIGHT || x % WIDTH > from && x % WIDTH < to) image.data.fill(200, (y * width + x) * 4, (y * width + x) * 4 + 4)
    for (let i = 3; i < image.data.length; i += 4) if (image.data[i]) image.data[i] = 255
    write(path, PNG.sync.write(image))
  }
  try {
    write('project.godot', '[application]\nconfig/name="Room status test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/room-status.gd'), join(root, 'test.gd'))
    write('workbench-statuses.json', JSON.stringify({ version: 1, statuses: { 'status-1': { ...STATUS_SAMPLES.ice, name: '얼림', ms: 1500 } } }))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    const frame = { frameWidth: WIDTH, frameHeight: HEIGHT, frameCount: 3, durations: [100, 100, 100], loop: true }
    for (const [id, status] of [['hero', 'status-1'], ['foe', STATUS_SAMPLES.fire], ['aside', STATUS_SAMPLES.fire]] as const) {
      const motions = { 기준그림: { ...frame, frameCount: 1, durations: [100] }, 공격: { ...frame, loop: false }, 대기: frame, 걷기: frame, 맞음: { ...frame, loop: false } }
      write(`assets/characters/${id}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions }))
      for (const [motion, entry] of Object.entries(motions)) png(`assets/characters/${id}/${motion}.png`, WIDTH * entry.frameCount, HEIGHT, 12, id === 'aside' ? [3, 16] : undefined)
      write(`assets/skills/skill-${id}/skill.json`, JSON.stringify(skill(id, status)))
    }
    const actor = (asset: string) => ({ file: `res://assets/characters/${asset}/기준그림.png`, size: [WIDTH, HEIGHT], anchor: [WIDTH / 2, HEIGHT] })
    const layers = (['front', 'back'] as const).map((id) => {
      png(`assets/effects/aura/layers/${id}.png`, 32, 16)
      return { ...newEffectLayer(id, { style: 'sheet', sheet: { file: `layers/${id}.png`, frameWidth: 16, frameHeight: 16, frameCount: 2, durations: [50, 50], loop: false, anchor: { x: 8, y: 8 } } }), order: id === 'back' ? -1 : 1, lasts: 'once' }
    })
    write('assets/effects/aura/effect.json', JSON.stringify({ version: 2, id: 'aura', name: '기운', layers }))
    expect(bakeEffect(root, { effectId: 'aura', seed: 1, sampleMs: 20 })).toMatchObject({ ok: true })
    for (const [kind, tag, foe] of [['enemy', 'enemy', 'foe'], ['boss', 'boss', 'foe'], ['effect', 'enemy', 'aside']]) {
      const folder = `rooms/${name}_${kind}`, [columns, rows] = room.size
      for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
      png(`${folder}/ground.png`, room.ground[0], room.ground[1])
      write(`${folder}/room.tscn`, ['[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
        '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
      write(`${folder}/map.json`, JSON.stringify({
        version: 2, size: room.size, view: room.view, tileSize: room.tileSize,
        pass: Array.from({ length: rows }, (_, y) => (room.view === 'side' && y >= 4 ? '#' : '.').repeat(columns)),
        ground: { file: 'ground.png', size: room.ground },
        actors: [{ asset: 'hero', at: room.hero, tag: 'player', scale: 1, order: 0 }, { asset: foe, at: room.enemy, tag, scale: 1, order: 1 }],
        actorAssets: { hero: actor('hero'), [foe]: actor(foe) }
      }))
    }
    const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd', '--', name], { timeout: 90_000 })
    expect(stdout + stderr).not.toMatch(/SCRIPT ERROR|Parse Error/)
    expect(stdout).toContain('ROOM_STATUS_OK')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
