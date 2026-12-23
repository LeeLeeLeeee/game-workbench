import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

// Puts the hero in the corners of the room and prints where the middle of the view is.
const script = `extends SceneTree
func _initialize() -> void:
	call_deferred("_run")
func _run() -> void:
	var scene := load("res://room/room.tscn").instantiate() as Node2D
	root.size = Vector2i(int(OS.get_cmdline_user_args()[0]), int(OS.get_cmdline_user_args()[1]))
	root.add_child(scene)
	var ground := Vector2(int(OS.get_cmdline_user_args()[2]), int(OS.get_cmdline_user_args()[3]))
	var seen := []
	for at: Vector2 in [Vector2(20, 60), Vector2(ground.x - 20, ground.y - 40)]:
		await process_frame
		scene.player.position = at
		await process_frame
		await process_frame
		var center: Vector2 = scene.side_camera.get_screen_center_position()
		seen.append([center.x, center.y])
	print("CAMERA " + JSON.stringify(seen))
	quit()
`

// W194: a side room less than one tile larger than the screen does not move that way.
it.each([
  { name: 'a little taller stands on the floor side', pixel: true, tile: 32, size: [30, 17], screen: [960, 540], seen: [[480, 274], [480, 274]] },
  { name: 'a little wider stands in the middle', pixel: true, tile: 16, size: [30, 16], screen: [474, 256], seen: [[240, 128], [240, 128]] },
  { name: 'one tile taller follows the hero', pixel: true, tile: 16, size: [30, 17], screen: [480, 256], seen: [[240, 128], [240, 144]] },
  { name: 'the same without the pixel screen', pixel: false, tile: 16, size: [30, 17], screen: [480, 270], seen: [[240, 137], [240, 137]] }
])('$name', ({ pixel, tile, size: [cols, rows], screen, seen }) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-side-camera-'))
  const ground = [cols * tile, rows * tile]
  const png = (path: string, width: number, height: number) => writeFileSync(join(root, path), PNG.sync.write(new PNG({ width, height, fill: true })))
  try {
    writeFileSync(join(root, 'project.godot'), `[application]\nconfig/name="Side camera"\n[display]\nwindow/size/viewport_width=${screen[0]}\nwindow/size/viewport_height=${screen[1]}\n` +
      (pixel ? '[workbench_pixel_screen]\nenabled=true\nown_size=true\n' : ''))
    mkdirSync(join(root, 'room'))
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, 'room', file))
    writeFileSync(join(root, 'test.gd'), script)
    png('room/ground.png', ground[0], ground[1])
    png('hero.png', 16, 16)
    writeFileSync(join(root, 'room/room.tscn'), '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://room/room_preview.gd" id="1"]\n\n[node name="RoomPreview" type="Node2D"]\nscript = ExtResource("1")\n')
    writeFileSync(join(root, 'room/map.json'), JSON.stringify({
      version: 2, size: [cols, rows], view: 'side', tileSize: tile, pass: Array.from({ length: rows }, (_, y) => (y < rows - 2 ? '.' : '#').repeat(cols)),
      ground: { file: 'ground.png', size: ground }, actors: [{ asset: 'hero', at: [40, (rows - 2) * tile], tag: 'player', scale: 1, order: 0 }],
      actorAssets: { hero: { file: 'res://hero.png', size: [16, 16], anchor: [8, 16] } }
    }))
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--quit-after', '600', '--script', 'res://test.gd', '--', ...[...screen, ...ground].map(String)], { encoding: 'utf8', timeout: 30_000 })
    const output = run.stdout + run.stderr
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    expect(JSON.parse(/CAMERA (.*)/.exec(output)?.[1] ?? 'null'), output).toEqual(seen)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
