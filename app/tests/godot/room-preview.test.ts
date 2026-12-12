import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, expect, it } from 'vitest'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'

// R1e: the room-size checks (no scenes, input or frames) run first in the preview test's Godot, then the preview
// fixture as before; each test reads its own lines.
let root = ''
let run: SpawnSyncReturns<string>
const sizes = [[3, 2], null, {}, '3,2', [3], [3, 2, 1], [3, 0], [-3, 2], [3, 2.5], ['3', 2], [true, 2], [6, 5]]

beforeAll(() => {
  if (!existsSync(godot)) return
  root = mkdtempSync(join(tmpdir(), 'wb-room-preview-'))
  const writePng = (path: string, width: number, height: number) => {
    const png = new PNG({ width, height, fill: true })
    png.data.fill(255)
    writeFileSync(join(root, path), PNG.sync.write(png))
  }
  writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Room preview test"\n')
  const addon = join(__dirname, '../../../godot/addons/workbench_play')
  for (const file of ['map.gd', 'room_preview.gd', 'side_body.gd', 'side_fight.gd', 'room_links.gd', 'room_objects.gd']) copyFileSync(join(addon, file), join(root, file))
  copyFileSync(join(__dirname, '../fixtures/room-preview.gd'), join(root, 'preview-test.gd'))
  writePng('actor.png', 16, 16)
  for (const folder of ['side', 'top-down', 'side-empty']) {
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
      actors: folder === 'side-empty' ? [] : [{ asset: 'hero', at: [144, 80], tag: 'player', scale: 1, order: 0 }],
      actorAssets: { hero: { file: 'res://actor.png', size: [16, 16], anchor: [8, 12] } }
    }))
    writePng(`${folder}/ground.png`, 1280, 192)
  }

  // Room sizes (formerly room-size.test.ts): rooms in folders 0–11, missing, malformed and array.
  for (const [i, size] of sizes.entries()) {
    const room = join(root, String(i))
    mkdirSync(room)
    writeFileSync(join(room, 'map.json'), JSON.stringify({ size, version: 1, tileSize: 16, view: 'side' }))
  }
  mkdirSync(join(root, 'missing'))
  mkdirSync(join(root, 'malformed'))
  writeFileSync(join(root, 'malformed', 'map.json'), '{')
  mkdirSync(join(root, 'array'))
  writeFileSync(join(root, 'array', 'map.json'), '[]')
  const roomsToOpen = ['0', 'missing', 'malformed', 'array', ...sizes.slice(1).map((_, i) => String(i + 1))]
  writeFileSync(join(root, 'test.gd'), `extends "res://preview-test.gd"

func _initialize():
	var room = preload("res://map.gd").new()
	root.add_child(room)
	for i in ${JSON.stringify(roomsToOpen)}:
		var opened = room.open("res://%s" % i)
		print("ROOM:", JSON.stringify([opened, [room.size.x, room.size.y], room.problems]))
	room.free()
	super()
`)
  run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'],
    { encoding: 'utf8', timeout: 30_000 })
})
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }) })

it.skipIf(!existsSync(godot))('fills the window with a wide side room at both window sizes and lets top-down players walk', () => {
  const output = run.stdout + run.stderr
  expect(run.status, output).toBe(0)
  expect(run.stderr).not.toContain('SCRIPT ERROR')
  expect(output).toContain('SIDE_ROOM [true,true]')
  expect(output).toContain('SIDE_EMPTY [true,true]')
  expect(output).toContain('TOP_DOWN_WALK true')
})

it.skipIf(!existsSync(godot))('distinguishes missing, malformed and invalid-size maps while keeping the current room', () => {
  expect(run.status, run.stderr).toBe(0)
  const rooms = run.stdout.split('\n').filter((line) => line.startsWith('ROOM:')).map((line) => JSON.parse(line.slice(5)))
  expect(rooms).toEqual([
    [true, [3, 2], []],
    [false, [3, 2], [expect.stringMatching(/map\.json.*없/)]],
    [false, [3, 2], [expect.stringMatching(/map\.json.*JSON/)]],
    [false, [3, 2], [expect.stringMatching(/map\.json.*JSON/)]],
    ...sizes.slice(1, -1).map(() => [false, [3, 2], [expect.stringMatching(/map\.json.*size/)]]),
    [true, [6, 5], []]
  ])
  expect(run.stderr).not.toContain('SCRIPT ERROR')
})
