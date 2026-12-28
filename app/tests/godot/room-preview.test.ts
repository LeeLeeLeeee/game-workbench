import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('fills the window with a wide side room at both window sizes and lets top-down players walk', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-preview-'))
  const writePng = (path: string, width: number, height: number) => {
    const png = new PNG({ width, height, fill: true })
    png.data.fill(255)
    writeFileSync(join(root, path), PNG.sync.write(png))
  }
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Room preview test"\n')
    const addon = join(__dirname, '../../../godot/addons/workbench_play')
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, file))
    copyFileSync(join(__dirname, '../fixtures/room-preview.gd'), join(root, 'test.gd'))
    writePng('actor.png', 16, 16)
    mkdirSync(join(root, 'baked'))
    writePng('baked/actor.png', 16, 16)
    writeFileSync(join(root, 'baked/asset.json'), JSON.stringify({ bakedShadow: true }))
    for (const folder of ['side', 'top-down', 'side-empty', 'quarter']) {
      const view = folder === 'side-empty' ? 'side' : folder
      mkdirSync(join(root, folder))
      writeFileSync(join(root, folder, 'preview.tscn'), [
        '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://room_preview.gd" id="1"]',
        '', '[node name="Preview" type="Node2D"]', 'script = ExtResource("1")', ''
      ].join('\n'))
      writeFileSync(join(root, folder, 'map.json'), JSON.stringify({
        version: 2, size: [40, 6], view, tileSize: 32, pass: Array(6).fill('.'.repeat(40)),
        ground: { file: 'ground.png', size: [1280, 192] },
        // A side room before its player is placed still shows the whole room (review W59a 3).
        actors: folder === 'side-empty' ? [] : [
          { asset: 'hero', at: [144, 80], tag: 'player', scale: 1, order: 0 },
          ...(folder === 'quarter' ? [{ asset: 'baked', at: [176, 80], tag: 'enemy', scale: 1, order: 1 }] : [])
        ],
        ...(folder === 'top-down' ? { feet: { hero: [8, 14] } } : {}),
        shadowPalette: ["#101820"], wallShades: [{ at: [1, 1], set: "old", piece: 2 }],
        actorAssets: {
          hero: { file: 'res://actor.png', size: [16, 16], anchor: [8, 12] },
          baked: { file: 'res://baked/actor.png', size: [16, 16], anchor: [8, 12] }
        }
      }))
      writePng(`${folder}/ground.png`, 1280, 192)
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'],
      { encoding: 'utf8', timeout: 20_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(run.stderr).not.toContain('SCRIPT ERROR')
    expect(output).toContain('SIDE_ROOM [true,true]')
    expect(output).toContain('SIDE_EMPTY [true,true]')
    expect(output).toContain('TOP_DOWN_WALK true')
    expect(output).toContain('SMOOTH_FEET true')
    expect(output).toContain('QUARTER_DEFAULT true')
    expect(output).toContain('WALK_quarter true')
    expect(output).toContain('WALK_top-down true')
    expect(output).toContain('ACTOR_DEFAULT_FEET true')
    expect(output).toContain('ACTOR_ROOM_FEET true')
    expect(output).toContain('SIDE_WITHOUT_SHADOWS true')
    expect(output).toContain('TOP_WITHOUT_SHADOWS true')
    expect(output).toContain('ACTORS_WITHOUT_SHADOWS true')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
