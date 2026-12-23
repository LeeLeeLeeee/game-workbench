extends SceneTree
## W155 E7: shadows and the top of a room (tests/godot/character-shadow.test.ts). Pictures are 16×16 and all painted.

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _shadow(node: Node) -> Node2D:
	return node.find_child("Shadow", true, false)

func _run() -> void:
	root.size = Vector2i(640, 360)
	var scene: Node2D = load("res://rooms/side/room.tscn").instantiate()
	root.add_child(scene)
	await _frames(4)
	var hero: Node2D = scene.get("player")
	var enemies: Array = scene.get("fight").enemies
	_check(_shadow(enemies[1].node) == null, "no shadow without the setting")
	var shadow := _shadow(hero)
	_check(shadow != null, "a shadow with it")
	if shadow == null:
		quit()
		return
	_check(shadow.radius == Vector2(10, 3) and shadow.show_behind_parent, "its size follows the feet: %s" % shadow.radius)
	_check(shadow.global_position == hero.global_position, "under the feet")
	_check(_shadow(enemies[0].node).visible and is_equal_approx(_shadow(enemies[0].node).global_position.y, 128), "on the floor under a flying enemy: %s" % _shadow(enemies[0].node).global_position)
	_key(KEY_SPACE, true)
	await _frames(12)
	_key(KEY_SPACE, false)
	_check(hero.position.y < 110 and is_equal_approx(shadow.global_position.y, 128), "stays on the floor in a jump: %s %s" % [hero.position, shadow.global_position])
	scene.free()

	for name: String in ["top", "small", "quarter"]:
		scene = load("res://rooms/%s/room.tscn" % name).instantiate()
		root.add_child(scene)
		await _frames(4)
		hero = scene.get("player")
		_check(_shadow(hero) != null and _shadow(hero).global_position == hero.global_position, name + " shadow under the feet")
		var before := root.get_canvas_transform()
		await _frames(2)
		_check(root.get_canvas_transform() == before, name + " a still hero, a still camera")
		var top: Vector2 = root.get_canvas_transform().affine_inverse() * Vector2.ZERO
		# The highest open spot of the room.
		hero.position = Vector2(100, 1) if name != "quarter" else Vector2(320, 5)
		await _frames(3)
		var head: Vector2 = root.get_canvas_transform() * (hero.global_position - Vector2(0, 16))
		_check(head.y >= 0.0, "%s the head is seen at the top: %s (feet %s, before %s)" % [name, head, hero.global_position, top])
		_check(head.y < 3.0, "%s and the camera goes no further than that: %s" % [name, head])
		scene.free()
	print("SHADOW_OK")
	quit()
