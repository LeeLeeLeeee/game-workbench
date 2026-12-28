extends SceneTree
## tests/godot/room-slip.test.ts: the edges of ice, a hit on ice, and what must wait while the hero sinks.

var scene: Node2D

func _initialize() -> void:
	call_deferred("_run")

func _wait(count: int) -> void:
	for i in count:
		await physics_frame
		await process_frame

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)
	Input.flush_buffered_events()

## Along a row of cells.
func _right(down: bool) -> void:
	_key(KEY_RIGHT, down)
	if scene.room.view == "quarter":
		_key(KEY_DOWN, down)

func _open(name: String) -> void:
	paused = false
	if scene != null:
		scene.free()
	scene = load("res://rooms/%s/room.tscn" % name).instantiate()
	root.add_child(scene)
	await _wait(3)
	scene.fight.enemies[0].rest_until = INF

func _put(x: int, y: int) -> void:
	scene.player.position = scene.room.cell_center(Vector2i(x, y))
	await _wait(2)

## Slowest speed seen while walking right over an edge, against the walking speed.
func _cross(x: int) -> float:
	await _put(x - 2, 3)
	_right(true)
	await _wait(25)
	var slowest := INF
	for i in 40:
		var before: Vector2 = scene.player.position
		await _wait(1)
		slowest = minf(slowest, scene.player.position.distance_to(before) * 60.0)
	_right(false)
	await _wait(30)
	return snappedf(slowest / scene.walk_speed, 0.01)

func _dash(x: int, held: bool) -> Array:
	await _put(x, 3)
	scene.fight.facing = (scene.room.cell_center(Vector2i(x + 1, 3)) - scene.room.cell_center(Vector2i(x, 3))).normalized()
	if held:
		_right(true)
	var from: Vector2 = scene.player.position
	scene.fight.player_attack()
	var play: Node2D = scene.fight.player_plays[0]
	var seen := []
	for i in 60:
		await _wait(1)
		if i in [16, 18, 20, 59]:
			seen.append(roundi(scene.player.position.distance_to(from)))
	_right(false)
	await _wait(60)
	return seen

func _run() -> void:
	var result := {}
	for name in ["room", "walk"]:
		await _open(name)
		result[name] = {"speed": scene.walk_speed, "strides": scene.character_motion.strides(), "on": await _cross(10), "off": await _cross(28)}
	await _open("room")
	result.dash = {"floor": await _dash(3, false), "ice": await _dash(12, false), "floor_held": await _dash(3, true), "ice_held": await _dash(12, true)}
	# A hit while gliding.
	await _put(12, 3)
	_right(true)
	await _wait(30)
	_right(false)
	await _wait(1)
	var play: Node2D = scene.fight.enemies[0].plays[0].play
	result.glide = scene._ice_velocity.length()
	scene.fight._on_player_hit(scene.player, {"damage": 1, "kind": "hit"}, play)
	var before: Vector2 = scene.player.position
	await _wait(10)
	result.after_hit = scene.player.position.distance_to(before)
	# Poisoned as it falls in; the poison ends under water.
	await _open("room")
	scene.life.max_hp = 50
	scene.life.hp = 50
	var status: Dictionary = scene.fight.player.status
	result.material_before = scene.life._picture.material == null
	preload("res://addons/workbench_play/status.gd").put(status, play_status(), status.clock)
	await _wait(4)
	result.tinted = scene.life._picture.material != null
	await _put(13, 5)
	result.sinking = scene.life.sinking
	await _wait(90)
	result.returned = not scene.life.sinking
	result.status_over = not status.has("status")
	result.material_after = scene.life._picture.material == null
	# The goal lies in the water.
	await _open("goal")
	await _put(13, 5)
	await _wait(8)
	result.goal_won = scene.ending.won
	await _wait(60)
	result.dry = [scene.life.sinking, scene.player.position == scene.walk_start]
	# The last heart: back at the start first, then down.
	await _open("room")
	scene.life.hp = 1
	await _put(13, 5)
	await _wait(60)
	result.last = [scene.life.down, scene.player.position == scene.walk_start, scene.player.scale == Vector2.ONE]
	print("ROOM_SLIP " + JSON.stringify(result))
	quit()

func play_status() -> Dictionary:
	return scene.fight.enemies[0].plays[0].play._core.rules.status
