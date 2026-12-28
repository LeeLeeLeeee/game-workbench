extends SceneTree

const SOURCE := "res://source/preview.tscn"
const HOME := "res://generated/rooms/source/published.tscn"
const OTHER := "res://generated/rooms/other/published.tscn"

func _initialize() -> void:
	call_deferred("_run")

func _frames(count: int = 4) -> void:
	for frame in count:
		await process_frame

func _key(code: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = pressed
	Input.parse_input_event(event)

func _press(pressed: bool, code: Key = KEY_Z) -> void:
	_key(code, pressed)
	await _frames()

func _go(at: Vector2) -> void:
	current_scene.get("player").position = at
	await _frames()

func _room() -> Node2D:
	return current_scene.get("room")

func _keys() -> int:
	return int(current_scene.get("links").get("_key_run").count)

func _shade(id: String) -> int:
	var door := _room().get_node(id) as Sprite2D
	return roundi(door.texture.get_image().get_pixel(0, 0).r * 255.0)

func _notice_on_screen(notice: Label) -> bool:
	var bounds := Rect2(Vector2.ZERO, notice.size).grow(notice.get_theme_constant("outline_size"))
	return notice.get_viewport_rect().encloses(notice.get_global_transform_with_canvas() * bounds)

func _notice_at_high_zoom(camera: Camera2D, notice: Label) -> void:
	var gate: Vector2 = _room().exit_spot("gate")
	camera.position = gate + Vector2(200, 0)
	camera.force_update_scroll()
	await _frames()
	assert(not notice.visible, "A door off screen must not leave a notice at the edge")
	camera.position = gate
	camera.zoom = Vector2(5.0, 5.0)
	camera.force_update_scroll()
	await _frames()
	assert(notice.visible and notice.get_line_count() > 1, "An on-screen door shows a wrapped notice at high zoom")
	assert(_notice_on_screen(notice), "Wrapped text and its outline must fit")

func _run() -> void:
	change_scene_to_file(SOURCE)
	await scene_changed
	await _frames()
	assert(_room().pass_at(Vector2i(5, 2)) == "block" and _shade("gate") == 128)
	assert(_shade("spare") == 0)
	assert(_room().pass_at(Vector2i(5, 0)) == "block" and _room().pass_at(Vector2i(5, 1)) == "block")
	assert(_room().exit_at(Vector2(88, 56)) == "switch")
	assert(_room().door_distance_squared(Vector2(72, 8), "gate", true) == 0.25)
	var hud: Label = current_scene.get("exit_label")
	await _go(Vector2(74, 55))
	assert(hud.text == "스위치 필요 · 「switch」 문", "The switch condition uses the exit HUD")
	await _go(Vector2(74, 41))
	assert(hud.text == "열쇠 필요 · 「gate」 문", "The key condition uses the exit HUD before pressing Z")
	await _press(true, KEY_UP)
	await _go(Vector2(72, 45))
	await _press(true)
	assert(_room().pass_at(Vector2i(5, 3)) == "walk", "Out of keys, the switch beside the door goes first")
	await _press(false)
	await _press(true)
	var notice := current_scene.get("links").get("_key_notice") as Label
	assert(notice != null, "Z needs to reach the key door while Up is held")
	assert(notice.text == "열쇠 필요" and notice.position.y < _room().exit_spot("gate").y)
	assert(_notice_on_screen(notice), "The right-wall notice and its outline must fit")
	var camera := _room().get_viewport().get_camera_2d()
	var camera_start := camera.position
	camera.position += Vector2(80, 16)
	camera.force_update_scroll()
	await _frames()
	assert(_notice_on_screen(notice), "The notice must also fit at the left and top after the camera moves")
	var zoom_start := camera.zoom
	await _notice_at_high_zoom(camera, notice)
	camera.zoom = zoom_start
	camera.position = camera_start
	camera.force_update_scroll()
	assert(_room().pass_at(Vector2i(5, 2)) == "block")
	await _press(false, KEY_UP)
	await _press(false)
	await _go(Vector2(24, 24))
	assert(_keys() == 1)
	await _go(Vector2(56, 40))
	assert(_keys() == 2)
	await _go(Vector2(72, 40))
	_key(KEY_UP, true)
	_key(KEY_Z, true)
	await _frames()
	assert(_keys() == 1 and _room().pass_at(Vector2i(5, 2)) == "walk" and _shade("gate") == 255)
	await _press(false, KEY_UP)
	await _go(Vector2(40, 24))
	assert(_keys() == 1 and _room().pass_at(Vector2i(2, 0)) == "block")
	await _press(false)

	current_scene.get("life").hit(2)
	await _go(Vector2(88, 8))
	assert(current_scene.scene_file_path == OTHER)
	assert(current_scene.get("life").hp == 3, "The health left goes through the door")
	assert(_keys() == 1 and _room().pass_at(Vector2i(0, 2)) == "block")
	assert(_room().has_node("key"))
	await _go(Vector2(40, 40))
	assert(_keys() == 2)
	await _go(Vector2(24, 40))
	await _press(true)
	await _press(false)
	assert(_keys() == 1 and _shade("gate") == 255)

	await _go(_room().exit_spot("gate"))
	assert(current_scene.scene_file_path == HOME)
	assert(current_scene.get("life").hp == 3, "and back again")
	assert(_keys() == 1 and _shade("gate") == 255)
	await _go(Vector2(24, 24))
	assert(_keys() == 1)
	await _go(Vector2(24, 40))
	assert(_keys() == 2, "The other key with the same order should still be here")
	current_scene.get("life").restart()
	await _frames()
	assert(_keys() == 0 and _shade("gate") == 128 and _room().has_node("key"))
	assert(current_scene.get("life").hp == 5, "Starting again fills the health")
	await _go(Vector2(24, 24))
	assert(_keys() == 1)
	current_scene.get("life").hit(1)
	change_scene_to_file(SOURCE)
	await scene_changed
	await _frames()
	assert(current_scene.get("life").hp == 5, "A new run starts with full health")
	assert(_keys() == 0 and _shade("gate") == 128 and _room().has_node("key"))
	for view in ["side", "quarter"]:
		change_scene_to_file("res://generated/rooms/%s/published.tscn" % view)
		await scene_changed
		await _frames()
		assert(_room().view == view)
		# Control the camera directly to cover the same viewport edges as the top-view test.
		current_scene.set_process(false)
		var view_camera := Camera2D.new()
		current_scene.add_child(view_camera)
		view_camera.make_current()
		var links: Node = current_scene.get("links")
		links._show_key_notice("gate")
		var view_notice := links.get("_key_notice") as Label
		await _notice_at_high_zoom(view_camera, view_notice)
		if view == "side":
			var gate: Vector2 = _room().exit_spot("gate")
			var sprite := _room().get_node("gate") as Sprite2D
			var frame := sprite.get_viewport_rect()
			view_camera.zoom = Vector2.ONE
			view_camera.position = gate - Vector2(0, frame.size.y / 2.0 + 2.0)
			view_camera.force_update_scroll()
			await _frames()
			assert(not frame.has_point(_room().get_global_transform_with_canvas() * gate))
			assert(frame.intersects(sprite.get_global_transform_with_canvas() * sprite.get_rect()))
			assert(view_notice.visible and _notice_on_screen(view_notice), "A partially visible door keeps the notice on screen")
	await _walk_to_gate()
	await _approach()
	print("KEY_DOORS_OK")
	quit()

## Out of keys, the chest holding the key opens before the door says it needs one.
func _chest_beside_door() -> void:
	change_scene_to_file("res://generated/rooms/chest/published.tscn")
	await scene_changed
	await _frames()
	await _go(_room().cell_center(Vector2i(4, 2)))
	await _press(true)
	await _press(false)
	assert(current_scene.get("objects")._changing[0].done, "The chest beside the door opens")
	assert(_shade("gate") == 0 and current_scene.get("links").get("_key_notice") == null)
	var pad := InputEventJoypadButton.new()
	var key := InputEventKey.new()
	key.physical_keycode = KEY_E
	InputMap.add_action(&"interact")
	InputMap.action_add_event(&"interact", pad)
	InputMap.action_add_event(&"interact", key)
	change_scene_to_file("res://generated/rooms/chest/published.tscn")
	await scene_changed
	await _frames()
	current_scene.get("links").take_key("red")
	await _go(_room().cell_center(Vector2i(4, 2)))
	assert(current_scene.get("exit_label").text == "E로 열기 · 「gate」 문", "A key is named before a pad button")
	await _press(true, KEY_E)
	await _press(false, KEY_E)
	assert(_keys() == 0 and _shade("gate") == 255, "With a key the door goes first")
	InputMap.erase_action(&"interact")

func _approach() -> void:
	change_scene_to_file("res://generated/rooms/approach-side/published.tscn")
	await scene_changed
	await _frames()
	var links: Node = current_scene.get("links")
	links.take_key("red")
	await _go(Vector2(72, 48))
	var hud: Label = current_scene.get("exit_label")
	assert(hud.text == "Z로 열기 · 「gate」 문")
	assert(links._nearby_key_door(Vector2(40, 48)) == "gate")
	assert(links._nearby_key_door(Vector2(56, 48)) == "gate")
	assert(links._nearby_key_door(Vector2(56, 32)) == "")
	assert(links._nearby_key_door(Vector2(34, 48)) == "other")
	await _press(true)
	await _press(false)
	assert(_keys() == 0 and _shade("gate") == 255, "Open from the right")
	await _chest_beside_door()
	var event := InputEventKey.new()
	event.physical_keycode = KEY_X
	InputMap.add_action(&"interact")
	InputMap.action_add_event(&"interact", event)
	for view in ["top-down", "quarter"]:
		change_scene_to_file("res://generated/rooms/approach-%s/published.tscn" % view)
		await scene_changed
		await _frames()
		links = current_scene.get("links")
		hud = current_scene.get("exit_label")
		var room := _room()
		var door := Vector2i(3, 2)
		for step: Vector2i in [Vector2i.UP, Vector2i.DOWN, Vector2i.RIGHT, Vector2i.LEFT]:
			assert(links._nearby_key_door(room.cell_center(door + step)) == "gate")
		var corner: Vector2 = room.cell_center(Vector2i(4, 1))
		assert(links._nearby_key_door(corner) == ("gate" if view == "quarter" else ""))
		assert(links._nearby_key_door(room.cell_center(Vector2i(5, 2))) == "")
		room._pass[2] = "....#."
		assert(links._nearby_key_door(room.cell_center(Vector2i(4, 2))) == "")
		if view == "quarter":
			assert(links._nearby_key_door(corner) == "gate", "One path around the corner")
			room._pass[1] = "...#.."
			assert(links._nearby_key_door(corner) == "", "Both paths blocked")
			room._pass[1] = "......"
		room._pass[2] = "......"
		for row in 4:
			room._levels.append(PackedByteArray([0, 0, 0, 0, 1, 0]))
		assert(links._nearby_key_door(room.cell_center(Vector2i(4, 2))) == "")
		assert(links._nearby_key_door(corner) == "", "Different floor")
		room._levels[1][4] = 0
		room._levels[1][3] = 1
		assert(links._nearby_key_door(corner) == "", "Both routes cross a drop")
		links.take_key("red")
		links.take_key("blue")
		var between: Vector2 = room.cell_center(Vector2i(2, 2)).lerp(room.cell_center(Vector2i(1, 2)), 0.25)
		await _go(between)
		assert(hud.text == "X로 열기 · 「other」 문", hud.text)
		await _press(true)
		await _press(false)
		assert(_keys() == 2, "A remapped key replaces Z")
		await _press(true, KEY_X)
		await _press(false, KEY_X)
		assert(_keys() == 1 and _shade("gate") == 0 and _shade("other") == 255, "Only the nearest door")
	InputMap.erase_action(&"interact")
	change_scene_to_file("res://generated/rooms/approach-quarter/published.tscn")
	await scene_changed
	await _frames()
	current_scene.get("links").take_key("red")
	var at: Vector2 = _room().cell_center(Vector2i(2, 1))
	await _go(at.lerp(_room().cell_center(Vector2i(3, 2)), 0.25))
	assert(current_scene.get("exit_label").text == "Z로 열기 · 「gate」 문")
	await _press(true)
	await _press(false)
	assert(_keys() == 0 and _shade("gate") == 255 and _shade("other") == 0, "Two corners, one key")

## Screen axes reach the diamond's corners, paired arrows reach its edges.
func _walk_to_gate() -> void:
	var door := Vector2i(4, 4)
	for keys in [
		[KEY_UP], [KEY_DOWN], [KEY_LEFT], [KEY_RIGHT],
		[KEY_UP, KEY_LEFT], [KEY_DOWN, KEY_RIGHT], [KEY_UP, KEY_RIGHT], [KEY_DOWN, KEY_LEFT]
	]:
		change_scene_to_file("res://generated/rooms/hall/published.tscn")
		await scene_changed
		await _frames()
		current_scene.get("links").take_key("red")
		var direction := Vector2(int(KEY_RIGHT in keys) - int(KEY_LEFT in keys), int(KEY_DOWN in keys) - int(KEY_UP in keys))
		await _go(_room().cell_center(door) - direction * 14)
		for code in keys:
			_key(code, true)
		await _frames(18)
		for code in keys:
			_key(code, false)
		await _frames()
		var cell: Vector2i = _room().cell_at(current_scene.get("player").position)
		var offset := (cell - door).abs()
		assert(offset == Vector2i.ONE if keys.size() == 1 else offset.x + offset.y == 1, str(cell))
		assert(_room().pass_at(door) == "block" and _keys() == 1)
		assert(current_scene.get("exit_label").text == "Z로 열기 · 「gate」 문", str(cell))
		await _press(true)
		await _press(false)
		assert(_keys() == 0 and _shade("gate") == 255 and _room().pass_at(door) == "walk", str(cell))
