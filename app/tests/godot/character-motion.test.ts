import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const hasGodot = godot.includes('/') ? existsSync(godot) : spawnSync(godot, ['--version']).status === 0

it.skipIf(!hasGodot)('connects the room hero’s pictures in three views and lets handwritten games opt in', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-character-motion-'))
  const write = (path: string, data: string) => writeFileSync(join(root, path), data)
  const png = (path: string, width: number, height: number) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(255)
    writeFileSync(join(root, path), PNG.sync.write(image))
  }
  const frame = { frameWidth: 16, frameHeight: 16, frameCount: 2, durations: [30, 200] }
  const base = { ...frame, frameCount: 1, durations: [100] }
  try {
    write('project.godot', '[application]\nconfig/name="Character motion test"\n')
    const addon = join(__dirname, '../../../godot/addons/workbench_play')
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, file))
    copyFileSync(join(__dirname, '../fixtures/character-motion.gd'), join(root, 'test.gd'))
    for (const folder of ['top-down', 'quarter', 'side', 'missing']) {
      mkdirSync(join(root, folder))
      const view = folder === 'missing' ? 'top-down' : folder
      const directions = view === 'quarter' ? { set: view, base: 'se', flip: { sw: 'se' } }
        : view === 'top-down' ? { set: view, base: 'e', flip: { w: 'e' } } : undefined
      const motion = folder === 'missing' ? { 기준그림: base } : {
        기준그림: base, 걷기: { ...frame, directionGroundY: 11 }, 맞음: frame, 쓰러짐: frame, 쏘기: frame,
        위걷기: { ...frame, of: '걷기', dir: 'n', directionGroundY: 9 },
        대각걷기: { ...frame, of: '걷기', dir: 'ne', directionGroundY: 8 },
        휘두르기: frame, 뛰기: frame, 달리기: frame, 비틀림: frame
      }
      write(`${folder}/asset.json`, JSON.stringify({ motions: motion, directions }))
      for (const [name, entry] of Object.entries(motion)) png(`${folder}/${name}.png`, 16 * entry.frameCount, 16)
      png(`${folder}/ground.png`, 128, view === 'quarter' ? 64 : 128)
      write(`${folder}/preview.tscn`, [
        '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://room_preview.gd" id="1"]',
        '', '[node name="Preview" type="Node2D"]', 'script = ExtResource("1")', ''
      ].join('\n'))
      write(`${folder}/map.json`, JSON.stringify({
        version: 2, size: [8, 8], view, tileSize: 16,
        pass: [...Array(7).fill('........'), view === 'side' ? '########' : '........'],
        ground: { file: 'ground.png', size: [128, view === 'quarter' ? 64 : 128] },
        actors: [{ asset: 'hero', at: [64, view === 'quarter' ? 32 : view === 'side' ? 112 : 64], tag: 'player', scale: 1, order: 0 }],
        ...(view === 'quarter' ? { feet: { hero: [6, 13] } } : {}),
        actorAssets: { hero: { file: `res://${folder}/기준그림.png`, size: [16, 16], anchor: [6, 16] } }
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
