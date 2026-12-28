import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { setGameStartRoom } from '../../src/main/maker/roomMainScene'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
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
	if OS.get_cmdline_user_args().has("own-screen"):
		await verify_own_screen(scene)
	elif ProjectSettings.get_setting("workbench_pixel_screen/enabled", false):
		if OS.get_cmdline_user_args().is_empty():
			await verify_pixel_screen(scene)
		else:
			await verify_review(scene, OS.get_cmdline_user_args()[0])
	get_tree().quit()

# A game that sets [display] itself has no pixel screen.
func verify_own_screen(scene: Node) -> void:
	assert(scene.pixel_screen == null)
	var camera := get_viewport().get_camera_2d()
	var view := get_viewport().get_visible_rect().size
	assert(view == Vector2(480, 270))
	var name: String = scene.map_folder.get_file()
	if name == "lawn":
		assert(not "_player" in camera and camera.get_screen_center_position() == Vector2(128, 80), "A room smaller than the screen keeps its still camera")
	elif name == "field":
		for at: Vector2 in [Vector2(72, 88), Vector2(480, 320), Vector2(950, 630)]:
			scene.player.position = at
			for i in 3:
				await get_tree().process_frame
			var center := camera.get_screen_center_position()
			assert(Rect2(center - view / 2.0, view).has_point(at), "The hero left the screen at %s" % at)
			assert(center == at.clamp(view / 2.0, Vector2(960, 640) - view / 2.0), "The view must stop at the room's edge: %s" % center)
	print("OWN SCREEN OK ", name, " ", camera.zoom, " ", camera.get_screen_center_position())

func verify_review(scene: Node, check: String) -> void:
	var screen: Node = scene.pixel_screen
	var world: SubViewport = screen.world
	var camera := world.get_camera_2d()
	match check:
		"fixed", "follow", "top":
			assert(screen.camera_zoom(scene.room.camera_bounds(Vector2(224, 128) if check == "top" else Vector2(192, 96))) == 2,
				"The test room must be small enough for automatic 2×")
			assert(camera.zoom == Vector2.ONE, "This camera must stay at 1×")
			if check != "top":
				assert(("_player" in camera) == (check == "follow"))
		"coordinates":
			get_tree().root.size = Vector2i(1200, 800)
			screen._fit()
			camera.force_update_scroll()
			assert(scene.has_method("screen_to_game"), "The room must expose window-to-game coordinates")
			var center: Vector2 = scene.screen_to_game(Vector2(600, 400))
			assert(center.is_equal_approx(camera.get_screen_center_position()))
			var offset: Vector2 = scene.screen_to_game(Vector2(648, 432)) - center
			assert(offset.is_equal_approx(Vector2(12, 8)), "Both integer scaling and 2× camera zoom must be undone")
		"content":
			var content := world.get_node_or_null("UserContent")
			assert(content != null, "User content must be instantiated inside the game viewport")
			assert(content.get_meta("viewport_at_ready") == world, "User nodes must see the game viewport from _ready")
	print("PIXEL REVIEW OK ", check)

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
		scene.room._exits[door_name] = {"data": {"cell": [cell.x, cell.y]}, "cells": [cell]}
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
	var info_top := 26.0
	if scene.room.view == "quarter":
		# With the walk keys the text now reaches the magnified hero. Leave two world pixels below it.
		assert(scene.info_label.text.contains("↑ ↓ ← → 이동"))
		var picture: Sprite2D = scene.objects.hero_picture
		var hero_rect := picture.get_global_transform_with_canvas() * picture.get_rect()
		info_top = hero_rect.end.y + 2.0
	assert(is_equal_approx(scene.info_label.get_global_rect().position.y, screen.text.get_global_rect().position.y + info_top * screen.units()))
	scene.links._exits = {long_name: {"cell": [cell.x, cell.y]}}
	scene.links._closed = {long_name: "key"}
	scene.links._show_key_notice(long_name)
	var notice: Label = scene.links._key_notice
	for window_size: Vector2i in [Vector2i(1440, 810), Vector2i(1200, 800)]:
		root.size = window_size
		screen._fit()
		scene._fit_info()
		for i in 5:
			await get_tree().process_frame
		var units := 3 if window_size.x == 1440 else 2
		assert(screen.units() == units)
		assert(notice.visible and notice.text == "열쇠 필요" and notice.get_viewport() == root)
		assert(notice.get_parent() == scene.exit_label.get_parent(), "The key notice must share the HUD rows")
		assert(notice.get_theme_font_size("font_size") == 11 * units)
		var outline := notice.get_theme_constant("outline_size")
		assert(outline == 2 * units)
		var door_rect: Rect2 = scene.exit_label.get_global_rect()
		var notice_rect := notice.get_global_rect()
		var keys_rect: Rect2 = scene.info_label.get_global_rect()
		assert(door_rect.end.y < notice_rect.position.y and notice_rect.end.y < keys_rect.position.y)
		assert(scene.exit_label.get_line_count() >= 2)
		assert(screen.text.get_global_rect().encloses(notice_rect.grow(outline)))
	print("PIXEL SCREEN OK")
`

// W62b: a room seen from above and a quarter-view room chosen as the start room open from Godot's ▶ like a side room.
it.each([
  { pixelScreen: false, review: '' }, { pixelScreen: true, review: '' },
  ...['fixed', 'follow', 'top', 'coordinates', 'content'].map(review => ({ pixelScreen: true, review })),
  { pixelScreen: false, review: 'own-screen' }
])('starts rooms with pixel scaling $pixelScreen $review', ({ pixelScreen, review }) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-start-views-'))
  const { write, png } = projectFiles(root)
  try {
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    cpSync(join(repo, 'examples/sprite-lab/assets/characters/knight'), join(root, 'assets/characters/knight'), { recursive: true })
    write('assets/skills/skill-1/skill.json', JSON.stringify(skill))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    write('probe.gd', probe)
    for (const file of previewScripts) write(`generated/rooms/_runtime/${file}`, readFileSync(join(addon, file)))
    if (review === 'content') {
      write('custom.gd', 'extends Node2D\nfunc _ready() -> void:\n\tset_meta("viewport_at_ready", get_viewport())\n')
      write('custom.tscn', '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://custom.gd" id="1"]\n' +
        '[node name="UserContent" type="Node2D"]\nscript = ExtResource("1")\n')
    }
    const rooms = {
      lawn: review === 'top'
        ? { view: 'top-down', size: [14, 8], tileSize: 16, ground: [224, 128], at: [72, 88] }
        : { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], at: [72, 88] },
      ...(review === 'own-screen' && { field: { view: 'top-down', size: [60, 40], tileSize: 16, ground: [960, 640], at: [72, 88] } }),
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
      if (review && review !== 'own-screen' && name !== (review === 'top' ? 'lawn' : 'yard')) continue
      write(`generated/rooms/${name}/published.tscn`, [
        '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://generated/rooms/_runtime/room_preview.gd" id="1"]',
        ...(review === 'content' ? ['[ext_resource type="PackedScene" path="res://custom.tscn" id="2"]'] : []),
        '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")',
        ...(review === 'content' ? ['game_content = ExtResource("2")'] : []),
        ...(review === 'fixed' ? ['camera_mode = 0'] : review === 'follow' ? ['camera_mode = 1'] : []),
        `map_folder = "res://assets/maps/${name}"`, `map_json = ${JSON.stringify(JSON.stringify(map))}`, ''
      ].join('\n'))
    }
    for (const name of Object.keys(rooms)) {
      if (review && review !== 'own-screen' && name !== (review === 'top' ? 'lawn' : 'yard')) continue
      const display = pixelScreen
        ? '\n[display]\nwindow/size/window_width_override=1440\nwindow/size/window_height_override=810\n\n[workbench_pixel_screen]\nenabled=true\n'
        : review === 'own-screen' ? '\n[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\nwindow/stretch/mode="viewport"\n' : ''
      write('project.godot', '[application]\nconfig/name="Start room views"\n\n[autoload]\nProbe="*res://probe.gd"\n' + display)
      expect(setGameStartRoom(root, name, true)).toEqual({ ok: true })
      expect(readFileSync(join(root, 'project.godot'), 'utf8')).toContain(`run/main_scene="res://generated/rooms/${name}/published.tscn"`)
      const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', ...(review ? ['--', review] : [])], { encoding: 'utf8', timeout: 60_000 })
      const output = run.stdout + run.stderr
      expect(run.status, output).toBe(0)
      expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
      expect(output).toContain(`START res://generated/rooms/${name}/published.tscn true true true`)
      if (review === 'own-screen') {
        expect(output).toContain(`OWN SCREEN OK ${name} `)
        // Side and quarter rooms look the same as before rooms seen from above began to follow the hero, except that the
        // yard's camera goes up from 60 by the 8 pixels of the hero's head it cut off (W155 E7).
        const unchanged = { yard: '(2.0, 2.0) (96.0, 52.0)', hall: '(2.0, 2.0) (120.0, 92.5)' }
        if (name === 'yard' || name === 'hall') expect(output).toContain(unchanged[name])
      } else if (review) expect(output).toContain(`PIXEL REVIEW OK ${review}`)
      else if (pixelScreen) expect(output).toContain('PIXEL SCREEN OK')
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
