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
	_check(shadow._smooth == null, "pixel art keeps the original shadow")
	var ellipse: Image = shadow._ellipse(Vector2i(10, 3), true)
	var ground := Image.create_empty(960, 160, false, Image.FORMAT_RGBA8)
	ground.fill(Color.WHITE)
	ground.set_pixel(100, 128, Color8(0, 0, 0, 254))
	scene.room._shadow_floor = ground
	var clipped: Image = scene.room.surface_shadow(Vector2(100, 128), shadow.radius, ellipse).get_image()
	_check(clipped.get_pixel(10, 0).a8 == 0 and clipped.get_pixel(11, 0).a8 == 102, "only on opaque ground")
	_check(scene.room.surface_shadow(Vector2(100, 112), shadow.radius, ellipse).get_image().is_invisible(), "no shadow on air")
	_key(KEY_SPACE, true)
	await _frames(12)
	_key(KEY_SPACE, false)
	_check(hero.position.y < 110 and is_equal_approx(shadow.global_position.y, 128), "stays on the floor in a jump: %s %s" % [hero.position, shadow.global_position])
	_check(shadow._factor == 1.0 and shadow.self_modulate.a == 1.0, "old jump stays full size")
	scene.free()

	scene = load("res://rooms/jump/room.tscn").instantiate()
	root.add_child(scene)
	await _frames(4)
	hero = scene.get("player")
	shadow = _shadow(hero)
	_key(KEY_SPACE, true)
	await _frames(12)
	_key(KEY_SPACE, false)
	_check(hero.position.y < 110 and is_equal_approx(shadow.global_position.y, 128), "shadow stays on floor")
	_check(is_equal_approx(shadow._factor, 0.6) and shadow.self_modulate.a == 0.5, "limits even on a high jump")
	await _frames(75)
	_check(shadow._factor == 1.0 and shadow.self_modulate.a == 1.0, "full shadow after landing")
	scene.free()

	const FILE := "res://assets/characters/hero/asset.json"
	var asset: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(FILE))
	asset.display = "smooth"
	asset.motions["걷기"].lifts = [0.25, 0.25, 0.25]
	var file := FileAccess.open(FILE, FileAccess.WRITE)
	file.store_string(JSON.stringify(asset))
	file.close()
	scene = load("res://rooms/flat/room.tscn").instantiate()
	root.add_child(scene)
	await _frames(4)
	shadow = _shadow(scene.get("player"))
	_check(shadow.radius == Vector2(10, 3), "a side room keeps the width of its one picture: %s" % shadow.radius)
	scene.free()
	for name: String in ["top", "small", "quarter", "hop"]:
		scene = load("res://rooms/%s/room.tscn" % name).instantiate()
		root.add_child(scene)
		await _frames(4)
		hero = scene.get("player")
		_check(_shadow(hero) != null and _shadow(hero).global_position == hero.global_position, name + " shadow under the feet")
		var mask: Image = _shadow(hero)._smooth
		var edge := []
		for x in range(10, 20):
			edge.append(mask.get_pixel(x, 4).a8)
		_check(edge == [102, 102, 102, 102, 102, 102, 102, 97, 58, 7], name + " editor coverage " + str(edge))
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
		if name in ["top", "hop"]:
			hero.position = Vector2(300, 300)
			shadow = _shadow(hero)
			_key(KEY_RIGHT, true)
			await _frames(5)
			_check(is_equal_approx(shadow._factor, 0.8 if name == "hop" else 1.0), name + " cut height")
			_check(is_equal_approx(shadow.self_modulate.a, 0.75 if name == "hop" else 1.0), name + " cut opacity")
			_key(KEY_RIGHT, false)
			await _frames(12)
			_check(shadow._factor == 1.0 and shadow.self_modulate.a == 1.0, name + " full shadow on idle")
		if name == "hop":
			# A talk stops the game in the middle of a hop, and the pose on show stands on the floor.
			_key(KEY_RIGHT, true)
			await _frames(5)
			_key(KEY_RIGHT, false)
			paused = true
			var picture: Sprite2D = shadow.get_parent()
			var pose = load("res://rooms/hop/room_talk.gd").Pose.new()
			pose.begin({"sprite": picture, "file": "res://assets/characters/hero/기준그림.png", "room_feet": false, "anchor": Vector2(8, 16), "width": 16}, null, "기준그림", "top-down")
			_check(shadow._factor == 1.0 and shadow.self_modulate.a == 1.0, "a full shadow under a standing talk pose: %s" % shadow._factor)
			pose.restore()
			pose.free()
			_check(is_equal_approx(shadow._factor, 0.8), "and the hop's own again after it: %s" % shadow._factor)
			paused = false
			await _frames(12)
			shadow._motions.test = {"dir": "e"}
			shadow.get_parent().set_meta(&"workbench_motion", "test")
			shadow._process(0.05)
			_check(shadow.position == Vector2(2, 1) and shadow.radius == Vector2(14, 4), "halfway through a turn")
			shadow._process(0.05)
			_check(shadow.position == Vector2(4, 2) and shadow.radius == Vector2(18, 5), "side footprint")
			shadow.get_parent().flip_h = true
			shadow._process(0.1)
			_check(shadow.position.x == -4 and shadow.collision_radius == Vector2(10, 3), "mirror without widening collision")
		scene.free()
	scene = load("res://rooms/capped/room.tscn").instantiate()
	root.add_child(scene)
	await _frames(4)
	shadow = _shadow(scene.get("player"))
	_check(shadow.radius == Vector2(10, 4), "capped idle pose")
	shadow._motions.test = {"dir": "e"}
	shadow.get_parent().set_meta(&"workbench_motion", "test")
	shadow.get_parent().set_meta(&"workbench_lift", 0.25)
	for i in 10:
		shadow._process(0.01)
		_check(shadow.radius.y <= shadow.radius.x * 0.4 + 0.0001, "bounded through a turn")
		_check(is_equal_approx(shadow._factor, 0.8), "same shrink on both axes")
	_check(shadow.radius.is_equal_approx(Vector2(18, 7)), "capped side pose")
	_check(shadow.collision_radius == Vector2(10, 3), "unchanged collision")
	scene.life.sink(Vector2.RIGHT)
	await _frames(18)
	_check(scene.life.sinking and not shadow.visible, "hidden under water")
	await _frames(36)
	_check(not scene.life.sinking and shadow.visible, "back on dry ground")
	scene.life.time_up()
	for i in 10:
		await process_frame
		_check(scene.life.down and shadow.radius.y <= shadow.radius.x * 0.4 + 0.0001, "bounded after defeat")
	scene.free()
	print("SHADOW_OK")
	quit()
