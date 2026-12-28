import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W59a: the room preview's player walks, falls and jumps in a side room (side_body.gd).
it('lets the side room player land, stop at walls, jump through platforms and come back after a fall', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-side-body-'))
  const writePng = (path: string, width: number, height: number) => {
    const png = new PNG({ width, height, fill: true })
    png.data.fill(255)
    writeFileSync(join(root, path), PNG.sync.write(png))
  }
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Side body test"\n')
    const addon = join(__dirname, '../../../godot/addons/workbench_play')
    for (const file of previewScripts) {
      if (existsSync(join(addon, file))) copyFileSync(join(addon, file), join(root, file))
    }
    copyFileSync(join(__dirname, '../fixtures/side-body.gd'), join(root, 'test.gd'))
    mkdirSync(join(root, 'hero'))
    writePng('hero/기준그림.png', 16, 16)
    writePng('hero/대기.png', 32, 16)
    writePng('hero/뛰기.png', 32, 16)
    writeFileSync(join(root, 'hero/asset.json'), JSON.stringify({
      version: 1, kind: 'character', motions: {
        기준그림: { frameWidth: 16, frameHeight: 16, frameCount: 1 },
        대기: { frameWidth: 16, frameHeight: 16, frameCount: 2, durations: [400, 400], loop: true },
        뛰기: { frameWidth: 16, frameHeight: 16, frameCount: 2, durations: [100, 100], loop: true }
      }
    }))
    mkdirSync(join(root, 'room'))
    writeFileSync(join(root, 'room/preview.tscn'), [
      '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://room_preview.gd" id="1"]',
      '', '[node name="Preview" type="Node2D"]', 'script = ExtResource("1")', ''
    ].join('\n'))
    // 16px cells: floor on row 9 with a hole at columns 17–18, a wall at column 14, a platform three cells up at
    // columns 6–8 and a block over column 2 that leaves 2 cells of head room.
    const pass = [
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '..#...===.....#.....',
      '..............#.....',
      '..............#.....',
      '#################..#'
    ]
    writeFileSync(join(root, 'room/map.json'), JSON.stringify({
      version: 2, size: [20, 10], view: 'side', tileSize: 16, pass,
      ground: { file: 'ground.png', size: [320, 160] },
      actors: [{ asset: 'hero', at: [72, 40], tag: 'player', scale: 1, order: 0 }],
      actorAssets: { hero: { file: 'res://hero/기준그림.png', size: [16, 16], anchor: [8, 16] } }
    }))
    writePng('room/ground.png', 320, 160)
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'],
      { encoding: 'utf8', timeout: 30_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(run.stderr).not.toContain('SCRIPT ERROR')
    const result = /SIDE_BODY (\{.*\})/.exec(output)
    expect(result, output).not.toBeNull()
    expect(JSON.parse(result![1])).toEqual({
      player: true, landed: [72, 144], wall: [220, 144], platform: [120, 96], stays: [120, 96],
      head: true, fell_back: [72, 144], faces_left: true, running: '뛰기', resting: '대기',
      '30': [[72, 117], 117, true], '60': [[72, 117], 117, true], off30: [78, 144], off60: [78, 144],
      camera_inside: true, hint: '← → 이동 · Space 점프'
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
