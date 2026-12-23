extends SceneTree
## W62a: the hero's health, falling and starting the room again (tests/godot/player-life.test.ts).

const SOURCE := "res://rooms/source/room.tscn"
const BELL := "res://generated/rooms/bell/published.tscn"
const YARD := "res://generated/rooms/yard/published.tscn"
const ARRIVAL := &"workbench_room_arrival"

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

func _spot(node: Node) -> Array:
	var at: Vector2 = node.get("player").position
	return [at.x, at.y]

## Puts the hero on a door and waits for the room behind it.
func _through(scene: Node, at: Vector2) -> Node:
	scene.get("player").position = at
	for i in 30:
		await process_frame
		if current_scene != scene and current_scene != null and current_scene.get("player") != null:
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
	set_meta(ARRIVAL, {"path": BELL, "exit": "west", "mark": hero, "asset": hero_asset, "run": {"hp": 99}})
	change_scene_to_file(BELL)
	await scene_changed
	await _frames(2)
	var bell := current_scene
	result.arrived = _spot(bell)
	result.capped = bell.get("life").hp
	bell.get("player").position.x = 200.0
	bell.get("life").hit(5)
	var back := await _fresh(bell, 240)
	result.door_restart = back != null
	result.door_start = _spot(back) if back != null else []
	if back == null:
		print("PLAYER_LIFE " + JSON.stringify(result))
		quit()
		return

	# On through the bell's east door into the yard, where the shaman by the door hits the hero's last heart with a big
	# push toward the open west door. The hero stays down where the hit found it, in the yard.
	back.get("life").hit(2)
	var yard := await _through(back, Vector2(376, 64))
	result.carried = yard.get("life").hp if yard != null else -1
	result.yard = [yard != null and yard.scene_file_path == YARD, _spot(yard) if yard != null else [], has_meta(ARRIVAL)]
	if yard == null:
		print("PLAYER_LIFE " + JSON.stringify(result))
		quit()
		return
	var yard_life = yard.get("life")
	yard_life.hp = 1
	for i in 300:
		await physics_frame
		if not is_instance_valid(yard_life) or yard_life.down:
			break
	if not is_instance_valid(yard_life):
		result.pushed_down = "left the yard"
		print("PLAYER_LIFE " + JSON.stringify(result))
		quit()
		return
	var fell_at: Vector2 = yard.get("player").position
	result.pushed_down = [yard_life.down, yard_life.hp]
	await _frames(40)
	var stayed := is_instance_valid(yard) and current_scene == yard
	result.after_fall = [stayed, stayed and yard.get("player").position == fell_at, yard_life.hp if stayed else -1]
	if not stayed:
		print("PLAYER_LIFE " + JSON.stringify(result))
		quit()
		return
	# By itself it starts again at the yard's west door: the bell's earlier arrival is not used.
	var yard_again := await _fresh(yard, 240)
	result.yard_again = _spot(yard_again) if yard_again != null else []
	result.refilled = yard_again.get("life").hp if yard_again != null else -1
	if yard_again == null:
		print("PLAYER_LIFE " + JSON.stringify(result))
		quit()
		return

	# Back through the yard's west door: the bell again, this time at its east door.
	var east := await _through(yard_again, Vector2(8, 64))
	result.bell_east = [east != null and east.scene_file_path == BELL, _spot(east) if east != null else [], has_meta(ARRIVAL)]
	if east == null:
		print("PLAYER_LIFE " + JSON.stringify(result))
		quit()
		return
	# Down, then R, the timer and a direct call all at once: the room starts again once, at the east door.
	var made := [0]
	var count := func(node: Node) -> void:
		if node.get_parent() == root and node.scene_file_path == BELL:
			made[0] += 1
	node_added.connect(count)
	var east_life = east.get("life")
	east_life.hit(5)
	east_life._down_left = 0.0
	_press(KEY_R, true)
	east_life.restart()
	var last := await _fresh(east, 30)
	await _frames(30)
	_press(KEY_R, false)
	node_added.disconnect(count)
	result.once = [made[0], last != null and current_scene == last, _spot(last) if last != null else [],
		last.get("life").down if last != null else true]
	print("PLAYER_LIFE " + JSON.stringify(result))
	quit()
