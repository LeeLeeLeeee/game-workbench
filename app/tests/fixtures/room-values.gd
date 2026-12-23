extends SceneTree
## W159: what a room's new values do in play (tests/godot/room-values.test.ts). The first argument names the part to run.

var scene: Node2D

func _initialize() -> void:
	call_deferred("_run")

func _key(code: Key, down: bool) -> void:
	var key := InputEventKey.new()
	key.physical_keycode = code
	key.pressed = down
	Input.parse_input_event(key)

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _open(room: String) -> void:
	if scene != null:
		scene.free()
	scene = load("res://%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	await _frames(5)

func _run() -> void:
	root.size = Vector2i(480, 270)
	var result: Dictionary = await call("_" + OS.get_cmdline_user_args()[0])
	print("VALUES " + JSON.stringify(result))
	quit()

## Runs right from left of the door and jumps before it. Where the hero ends up.
func _jump_over() -> float:
	var hero: Node2D = scene.get("player")
	hero.position = Vector2(110, 144)
	_key(KEY_RIGHT, true)
	await _frames(4)
	_key(KEY_SPACE, true)
	await _frames(90)
	_key(KEY_SPACE, false)
	_key(KEY_RIGHT, false)
	await _frames(2)
	return hero.position.x

func _tall() -> Dictionary:
	var result := {}
	for room: String in ["low", "tall"]:
		await _open(room)
		result[room] = await _jump_over()
	scene.get("links").open_exit("gate")
	await _frames(2)
	result.opened = await _jump_over()
	await _open("roofed")
	result.cells = range(0, 9).filter(func(y: int) -> bool: return y != 5 and scene.get("room").pass_at(Vector2i(10, y)) == "block")
	return result
