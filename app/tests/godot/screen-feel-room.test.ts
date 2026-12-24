import { execFile } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

const skill = {
  version: 2, id: 'skill-hero', name: 'hero', description: '', character: 'hero', motion: '공격', activeStart: 1, activeEnd: 2, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 0, knockback: 0, shake: 9, shakeMs: 400, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 0, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 2, group: 1, box: { x: 0, y: -12, width: 34, height: 24 } }]
}
// Each room is the size of the screen or larger, with the hero at one end of it.
const views = {
  side: { view: 'side', size: [24, 9], tileSize: 16, ground: [384, 144], hero: [24, 112], enemy: [50, 112] },
  top: { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], hero: [24, 24], enemy: [50, 24] },
  quarter: { view: 'quarter', size: [10, 10], tileSize: 32, ground: [320, 160], hero: [160, 40], enemy: [186, 40] }
} as const

// W201: with the pixel screen and without it.
it.each([true, false])('shakes a room by whole px at its very end and leaves the HUD (pixel screen %s)', async (pixel) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-feel-room-'))
  const { write } = projectFiles(root)
  const picture = (file: string, width: number, height: number): void => {
    const png = new PNG({ width, height })
    let seed = width * 7 + height
    for (let i = 0; i < png.data.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; png.data[i] = i % 4 === 3 ? 255 : seed >> 16 & 255 }
    write(file, '')
    writeFileSync(join(root, file), PNG.sync.write(png))
  }
  try {
    write('project.godot', `config_version=5\n[application]\nconfig/name="Screen feel room"\n[display]\nwindow/size/viewport_width=240\nwindow/size/viewport_height=136\n${pixel ? '[workbench_pixel_screen]\nenabled=true\nown_size=true\n' : ''}[rendering]\nrenderer/rendering_method="gl_compatibility"\ntextures/canvas_textures/default_texture_filter=0\n`)
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/screen-feel-room.gd'), join(root, 'test.gd'))
    const frame = { frameWidth: 16, frameHeight: 16, frameCount: 3, durations: [100, 100, 100], loop: false }
    const motions = { 기준그림: { ...frame, frameCount: 1, durations: [100] }, 공격: frame }
    for (const name of ['hero', 'foe']) {
      write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions }))
      for (const [motion, { frameCount }] of Object.entries(motions)) picture(`assets/characters/${name}/${motion}.png`, 16 * frameCount, 16)
    }
    write('assets/skills/skill-hero/skill.json', JSON.stringify(skill))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    const actor = (asset: string) => ({ file: `res://assets/characters/${asset}/기준그림.png`, size: [16, 16], anchor: [8, 16] })
    for (const [name, room] of Object.entries(views)) {
      for (const file of previewScripts) write(`rooms/${name}/${file}`, readFileSync(join(addon, file)))
      picture(`rooms/${name}/ground.png`, room.ground[0], room.ground[1])
      write(`rooms/${name}/room.tscn`, `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://rooms/${name}/room_preview.gd" id="1"]\n\n[node name="RoomPreview" type="Node2D"]\nscript = ExtResource("1")\n`)
      write(`rooms/${name}/map.json`, JSON.stringify({ version: 2, size: room.size, view: room.view, tileSize: room.tileSize,
        pass: Array.from({ length: room.size[1] }, (_, y) => (room.view === 'side' && y >= 7 ? '#' : '.').repeat(room.size[0])), ground: { file: 'ground.png', size: room.ground },
        actors: [{ asset: 'hero', at: room.hero, tag: 'player', scale: 1, order: 0 }, { asset: 'foe', at: room.enemy, tag: 'enemy', scale: 1, order: 1 }],
        actorAssets: { hero: actor('hero'), foe: actor('foe') } }))
    }
    const { stdout, stderr } = await promisify(execFile)(godot, ['--path', root, '--fixed-fps', '60', '--script', 'res://test.gd', '--', ...Object.keys(views)], { timeout: 60_000 })
    expect(stdout + stderr).not.toMatch(/SCRIPT ERROR|SHADER ERROR|Parse Error/)
    const seen = JSON.parse(/ROOM_FEEL (.*)/.exec(stdout)?.[1] ?? 'null') as Record<string, { hud: number }>
    for (const name of Object.keys(views)) expect(seen[name], `${name} ${JSON.stringify(seen)}`).toMatchObject({ hit: true, moved: true, wrong: 0 })
    for (const { hud } of Object.values(seen)) expect(hud, JSON.stringify(seen)).toBeGreaterThan(100)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
