extends SceneTree
## W60f (tests/godot/room-objects.test.ts): side-room light and brightness, pickups, and a switch exit.

func _initialize() -> void:
	call_deferred("_run")

func _press(key: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = key
	event.pressed = pressed
	Input.parse_input_event(event)

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _tap(key: Key) -> void:
	_press(key, true)
	await _frames(3)
	_press(key, false)
	await _frames(3)

func _move(hero: Node2D, body: Node, at: Vector2) -> void:
	hero.position = at
	body.set("velocity", Vector2.ZERO)
	await _frames(6)

func _run() -> void:
	root.size = Vector2i(640, 360)
	change_scene_to_file("res://rooms/source/room.tscn")
	await scene_changed
	await _frames(3)
	var preview := current_scene
	var info := preview.get("info_label") as Label
	var room: Node2D = preview.get("room")
	var hero := preview.get("player") as Node2D
	var body: Node = preview.get("side_body")
	var line := preview.get("objects").get("_label") as Label
	var lights: Array = []
	for child in room.get_children():
		if child is PointLight2D:
			lights.append([child.scale.x, child.scale.y])
	var shade := room.get_node_or_null("Brightness") as CanvasModulate
	var result := {
		"hint": info.text.get_slice("\n", 0),
		"problem": info.text.contains("출구 「back」의 스위치가 방에 없어 문을 열어 둡니다"),
		"lights": lights, "brightness": snappedf(shade.color.r, 0.01) if shade != null else 1.0,
		"back_open": room.pass_at(Vector2i(0, 3)) == "walk",
		"count": line.text if line != null else "",
	}
	await _move(hero, body, Vector2(120, 64))
	result.first = line.text.get_slice("\n", 0)
	await _move(hero, body, Vector2(300, 64))
	result.both = line.text.get_slice("\n", 0)
	# Z far from the lever leaves the gate shut; at the lever it opens.
	await _tap(KEY_Z)
	result.closed_far = room.pass_at(Vector2i(23, 3)) == "block"
	await _move(hero, body, Vector2(200, 64))
	await _tap(KEY_Z)
	result.opened = room.pass_at(Vector2i(23, 3)) == "walk"
	result.notice = line.text.get_slice("\n", 1)
	print("ROOM_OBJECTS " + JSON.stringify(result))
	quit()
