extends SceneTree
## W62a: the hero's health, falling and starting the room again (tests/godot/player-life.test.ts).

const SOURCE := "res://rooms/source/room.tscn"
const BELL := "res://generated/rooms/bell/published.tscn"

var _fell := 0

func _initialize() -> void:
	call_deferred("_run")

func _press(key: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = key
	event.pressed = pressed
	Input.parse_input_event(event)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _pickups(scene: Node) -> String:
	var line := scene.find_child("PickupLine", true, false) as Label
	return line.text if line != null else ""

## Waits until the room scene was swapped for a fresh one.
func _fresh(old: Node, limit: int) -> Node:
	for i in limit:
		await process_frame
		if current_scene != old and current_scene != null and current_scene.get("player") != null:
			await _frames(2)
			return current_scene
	return null

func _run() -> void:
	root.size = Vector2i(640, 360)
	var result := {}
	change_scene_to_file(SOURCE)
	await scene_changed
	await _frames(2)
	var preview := current_scene
	var life = preview.get("life")
	var player: Node2D = preview.get("player")
	var start := player.position
	result.full = [life.hp, life.max_hp]
	life.fell.connect(func() -> void: _fell += 1)

	# The enemy next to the hero swings: one hit takes one heart, and the next moment is safe.
	for i in 600:
		await physics_frame
		if life.hp < 5:
			break
	result.enemy_hit = life.hp
	result.safe = [life.hit(1), life.hp]
	var fight = preview.get("fight")
	fight._defeat(fight.enemies[0])
	await _frames(70)
	life.hit(1)
	result.later_hit = life.hp

	# Changes in the room: the gem picked up, the hero moved on. Then the last hearts go.
	player.position = Vector2(300, 64)
	await _frames(3)
	result.picked = _pickups(preview)
	await _frames(70)
	life.hit(5)
	var info: Label = preview.get("info_label")
	result.fell = [life.down, _fell, life.hp]
	result.fell_text = info.text.begins_with("쓰러졌습니다")
	var spot := player.position
	_press(KEY_RIGHT, true)
	await _frames(60)
	_press(KEY_RIGHT, false)
	result.still = player.position == spot
	var picture := player as Sprite2D
	result.fall_frame = picture.region_rect.position.x
	result.waited = current_scene == preview

	# R: the room as it was at the start.
	_press(KEY_R, true)
	var fresh := await _fresh(preview, 30)
	_press(KEY_R, false)
	result.restarted = fresh != null and not is_instance_valid(preview)
	if fresh != null:
		var again: Node2D = fresh.get("player")
		var enemies := get_nodes_in_group("workbench_enemy")
		result.start = again.position.is_equal_approx(start)
		result.enemies = [enemies.size(), fresh.get("fight").enemy_hp(enemies[0]) if not enemies.is_empty() else 0]
		result.health = [fresh.get("life").hp, fresh.get("life").down]
		result.pickups = _pickups(fresh)

	# Came in by a door: falling there starts again at that door, by itself after a while.
	var hero := {"asset": "knight", "at": [0, 0], "tag": "player", "scale": 1, "order": 0}
	var hero_asset := {"file": "res://assets/characters/knight/기준그림.png", "size": [80, 64], "anchor": [40, 64]}
	set_meta(&"workbench_room_arrival", {"path": BELL, "exit": "west", "mark": hero, "asset": hero_asset})
	change_scene_to_file(BELL)
	await scene_changed
	await _frames(2)
	var bell := current_scene
	var door: Vector2 = bell.get("player").position
	result.arrived = door.x < 40.0
	bell.get("player").position.x = 200.0
	bell.get("life").hit(5)
	var back := await _fresh(bell, 240)
	result.door_restart = back != null
	result.door_start = back != null and back.get("player").position.is_equal_approx(door)
	print("PLAYER_LIFE " + JSON.stringify(result))
	quit()
