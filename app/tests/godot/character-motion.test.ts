import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('connects the room hero’s pictures in three views and lets handwritten games opt in', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-character-motion-'))
  const write = (path: string, data: string) => writeFileSync(join(root, path), data)
  const png = (path: string, width: number, height: number, tone = 255) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(255)
    for (let pixel = 0; pixel < image.data.length; pixel += 4) image.data[pixel] = tone
    writeFileSync(join(root, path), PNG.sync.write(image))
  }
  const frame = { frameWidth: 16, frameHeight: 16, frameCount: 2, durations: [30, 200] }
  const base = { ...frame, frameCount: 1, durations: [100] }
  const attack = { ...frame, durations: [30, 800], directionGroundY: 10, partRig: {
    version: 1, weapon: { partId: 'sword', tipId: 'weapon' },
    frames: [5, 13].map(x => ({ parts: [{ id: 'sword', tips: { weapon: [x, 3] } }] }))
  } }
  try {
    write('project.godot', '[application]\nconfig/name="Character motion test"\n')
    const addon = join(__dirname, '../../../godot/addons/workbench_play')
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, file))
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures/character-motion.gd'), join(root, 'test.gd'))
    mkdirSync(join(root, 'assets/skills/strike'), { recursive: true })
    const strike = newSkill('strike', 'Strike', 'hero', '휘두르기', 2, 1, 'melee')
    write('assets/skills/strike/skill.json', JSON.stringify(skillDefinition({ ...strike, effects: [
      { effect: 'spark', at: 'frame', frame: 1, when: 'always', attach: 'weapon', offsetX: 0, offsetY: 0, scale: 1, flip: false }
    ] })))
    for (const folder of ['top-down', 'quarter', 'side', 'missing', 'missing-side', 'jump', 'fall']) {
      mkdirSync(join(root, folder))
      const view = folder === 'missing' ? 'top-down' : ['missing-side', 'jump', 'fall'].includes(folder) ? 'side' : folder
      const actor = folder.startsWith('missing') ? 'missing' : folder === 'jump' || folder === 'fall' ? 'jumper' : 'hero'
      const directions = view === 'quarter' ? { set: view, base: 'se', drawn: ['se', 'ne', 'sw', 'nw'], flip: {} }
        : view === 'top-down' ? { set: view, base: 's', drawn: ['s', 'e', 'n', 'w'], flip: {} } : undefined
      const heroMotions = {
        기준그림: base, 뛰기: frame,
        걷기: { ...frame, directionGroundY: 11 }, 맞음: { ...frame, frameWidth: 20, directionGroundY: 9 }, 쓰러짐: frame, 쏘기: frame,
        위걷기: { ...frame, of: '걷기', dir: 'n', directionGroundY: 9 },
        대각걷기: { ...frame, of: '걷기', dir: 'ne', directionGroundY: 8 },
        휘두르기: attack, 달리기: frame, 비틀림: frame, 베기: { ...frame, directionGroundY: 10 },
        ...(view === 'top-down' ? { 동쪽기준: { ...base, of: '기준그림', dir: 'e' } } : {}),
        ...(view === 'quarter' ? { 대각맞음: { ...frame, of: '맞음', dir: 'ne' } } : {}),
        ...(view !== 'side' ? {
          방향휘두르기: { ...attack, of: '휘두르기', dir: view === 'quarter' ? 'ne' : 'e', directionGroundY: 12, partRig: { ...attack.partRig, groundY: 14,
            frames: [4, 11].map(x => ({ parts: [{ id: 'sword', tips: { weapon: [x, 3] } }] })) },
            hand: { version: 1, source: 'marked', frames: [4, 11].map(x => ({ at: [x, 3], pose: 'side', layer: 'front' })) } }
        } : {})
      }
      const motion = actor === 'hero' ? heroMotions : actor === 'jumper' ? { 기준그림: base, 뛰기: frame, 맞음: frame, 점프: { ...frame, loop: false }, 착지: { ...frame, durations: [60, 60], loop: false }, ...(folder === 'fall' ? { 떨어지기: frame } : {}) } : { 기준그림: view === 'side' ? base : { ...base, anchor: [6, 13], directionGroundY: 11, partRig: { groundY: 10 } }, ...(view === 'side' ? { 뛰기: frame } : {}) }
      write(`${folder}/asset.json`, JSON.stringify({ motions: motion, directions }))
      for (const [name, entry] of Object.entries(motion)) {
        if (name === '베기') {
          const image = new PNG({ width: 32, height: 16 })
          // First cut: planted foot on row 10, sword tip on row 15. Second cut: airborne foot on row 7.
          image.data.set([255, 255, 255, 255], (10 * 32 + 6) * 4)
          image.data.set([255, 0, 0, 255], (15 * 32 + 11) * 4)
          image.data.set([255, 255, 255, 255], (7 * 32 + 22) * 4)
          writeFileSync(join(root, folder, name + '.png'), PNG.sync.write(image))
          continue
        }
        png(`${folder}/${name}.png`, entry.frameWidth * entry.frameCount, entry.frameHeight, name === '동쪽기준' ? 0 : 255)
      }
      png(`${folder}/ground.png`, 128, view === 'quarter' ? 64 : 128)
      write(`${folder}/preview.tscn`, [
        '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://room_preview.gd" id="1"]',
        '', '[node name="Preview" type="Node2D"]', 'script = ExtResource("1")', ''
      ].join('\n'))
      write(`${folder}/map.json`, JSON.stringify({
        version: 2, size: [8, 8], view, tileSize: 16,
        pass: [...Array(7).fill('........'), view === 'side' ? '########' : '........'],
        ground: { file: 'ground.png', size: [128, view === 'quarter' ? 64 : 128] },
        actors: [{ asset: actor, at: [64, view === 'quarter' ? 32 : view === 'side' ? 112 : 64], tag: 'player', scale: 1, order: 0 }],
        ...(view === 'quarter' ? { feet: { hero: [6, 13] } } : {}),
        actorAssets: { [actor]: { file: `res://${folder}/기준그림.png`, size: [16, 16], anchor: [6, folder === 'missing' ? 13 : 16] } }
      }))
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'],
      { encoding: 'utf8', timeout: 15_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(run.stderr).not.toContain('SCRIPT ERROR')
    expect(output).toContain('CHARACTER_MOTION_OK')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
