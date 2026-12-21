import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { setGameStartRoom } from '../../src/main/maker/roomMainScene'
import { previewScripts } from '../../src/main/maker/roomRuntime'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const repo = join(__dirname, '../../..')
const addon = join(repo, 'godot/addons/workbench_play')

const skill = {
  version: 2, id: 'skill-1', name: 'skill-1', description: '', character: 'knight', motion: 'attack', activeStart: 1, activeEnd: 3, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 3, group: 1, box: { x: 0, y: -12, width: 30, height: 24 } }]
}

// Prints what Godot's ▶ opened once the room has had a few frames, then quits.
const probe = `extends Node
func _ready() -> void:
	for i in 10:
		await get_tree().process_frame
	var scene := get_tree().current_scene
	var hero = scene.get("player") if scene != null else null
	var fight = scene.get("fight") if scene != null else null
	var start = scene.get("walk_start") if scene != null else null
	print("START %s %s %s %s" % [scene.scene_file_path if scene != null else "", str(hero != null), str(fight != null and fight.hint == "Z 공격"),
		str(hero != null and start != null and (hero as Node2D).position.distance_to(start) < 1.0)])
	if ProjectSettings.get_setting("workbench_pixel_screen/enabled", false):
		await verify_pixel_screen(scene)
	get_tree().quit()

func verify_pixel_screen(scene: Node) -> void:
	var screen: Node = scene.get("pixel_screen") if "pixel_screen" in scene else null
	assert(screen != null, "The game viewport must be separate from the window")
	var world: SubViewport = screen.world
	var root := get_tree().root
	var zoom := 2.0 if scene.room.view == "quarter" else 1.0
	assert(world.size == Vector2i(480, 270))
	assert(scene.room.get_viewport() == world)
	assert(scene.life._hearts.get_viewport() == world)
	assert(scene.exit_label.get_viewport() == root)
	assert(scene.info_label.get_viewport() == root)
	assert(world.get_camera_2d().zoom == Vector2.ONE * zoom)
	assert(screen._picture.texture_filter == CanvasItem.TEXTURE_FILTER_NEAREST)
	assert(world.snap_2d_transforms_to_pixel)
	root.size = Vector2i(1200, 800)
	screen._fit()
	scene._fit_info()
	assert(screen._picture.scale == Vector2(2, 2))
	assert(screen.text.position == Vector2(120, 130))
	assert(scene.exit_label.get_theme_font_size("font_size") == 22)
	assert(scene.exit_label.get_theme_constant("outline_size") == 4)
	scene.objects._total = 1
	scene.objects.attach(scene.info_label)
	var pickup: Label = scene.objects._label
	var cell: Vector2i = scene.room.cell_at(scene.player.position - Vector2(0, 0.001))
	var long_name := "동쪽 복도와 인쇄실을 연결하는 오래된 잠긴 문에서 활자와 종이를 보관하는 서쪽 창고로 들어가는 두 번째 출입구"
	for door_name: String in ["east", long_name, "east"]:
		scene.links._exits = {door_name: {"cell": [cell.x, cell.y]}}
		scene.links._closed = {door_name: "key"}
		for i in 5:
			await get_tree().process_frame
		assert(scene.exit_label.text.begins_with("열쇠 필요") and scene.exit_label.text.contains(door_name))
		assert(scene.info_label.text.contains("Z 공격"))
		assert(scene.exit_label.get_line_count() == (2 if door_name == long_name else 1))
		var door_rect: Rect2 = scene.exit_label.get_global_rect()
		var info_rect: Rect2 = scene.info_label.get_global_rect()
		assert(scene.exit_label.visible)
		assert(not door_rect.intersects(info_rect) and door_rect.end.y < info_rect.position.y,
			"Overlapping room HUD: door %s, keys %s" % [door_rect, info_rect])
		assert(pickup.text == "주운 것 0/1" and info_rect.end.y < pickup.get_global_rect().position.y)
	scene.links._closed.clear()
	for i in 5:
		await get_tree().process_frame
	assert(scene.exit_label.text.is_empty() and not scene.exit_label.visible)
	assert(is_equal_approx(scene.info_label.get_global_rect().position.y, screen.text.get_global_rect().position.y + 26.0 * screen.units()))
	print("PIXEL SCREEN OK")
`

// W62b: a room seen from above and a quarter-view room chosen as the start room open from Godot's ▶ like a side room.
it.skipIf(!existsSync(godot)).each([false, true])(
  'starts top, quarter and side rooms with pixel scaling %s', (pixelScreen) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-start-views-'))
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
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    cpSync(join(repo, 'examples/sprite-lab/assets/characters/knight'), join(root, 'assets/characters/knight'), { recursive: true })
    write('assets/skills/skill-1/skill.json', JSON.stringify(skill))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    write('probe.gd', probe)
    for (const file of previewScripts) write(`generated/rooms/_runtime/${file}`, readFileSync(join(addon, file)))
    const rooms = {
      lawn: { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], at: [72, 88] },
      yard: { view: 'quarter', size: [6, 6], tileSize: 32, ground: [192, 96], at: [96, 40] },
      hall: { view: 'side', size: [16, 10], tileSize: 16, ground: [256, 160], at: [72, 144] }
    }
    for (const [name, room] of Object.entries(rooms)) {
      png(`assets/maps/${name}/map-ground.png`, room.ground[0], room.ground[1])
      const map = {
        version: 2, size: room.size, view: room.view, tileSize: room.tileSize, assetRoot: 'res://assets/maps',
        pass: [...Array(room.size[1] - 1).fill('.'.repeat(room.size[0])),
          (room.view === 'side' ? '#'.repeat(room.size[0]) : '.'.repeat(room.size[0]))], ground: { file: 'map-ground.png', size: room.ground },
        actors: [{ asset: 'knight', at: room.at, tag: 'player', scale: 1, order: 0 }],
        actorAssets: { knight: { file: 'res://assets/characters/knight/idle.png', size: [80, 64], anchor: [40, 64] } }
      }
      write(`generated/rooms/${name}/published.tscn`, [
        '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://generated/rooms/_runtime/room_preview.gd" id="1"]',
        '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")',
        `map_folder = "res://assets/maps/${name}"`, `map_json = ${JSON.stringify(JSON.stringify(map))}`, ''
      ].join('\n'))
    }
    for (const name of Object.keys(rooms)) {
      const display = pixelScreen
        ? '\n[display]\nwindow/size/window_width_override=1440\nwindow/size/window_height_override=810\n\n[workbench_pixel_screen]\nenabled=true\n'
        : ''
      write('project.godot', '[application]\nconfig/name="Start room views"\n\n[autoload]\nProbe="*res://probe.gd"\n' + display)
      expect(setGameStartRoom(root, name, true)).toEqual({ ok: true })
      expect(readFileSync(join(root, 'project.godot'), 'utf8')).toContain(`run/main_scene="res://generated/rooms/${name}/published.tscn"`)
      const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60'], { encoding: 'utf8', timeout: 60_000 })
      const output = run.stdout + run.stderr
      expect(run.status, output).toBe(0)
      expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
      expect(output).toContain(`START res://generated/rooms/${name}/published.tscn true true true`)
      if (pixelScreen) expect(output).toContain('PIXEL SCREEN OK')
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
