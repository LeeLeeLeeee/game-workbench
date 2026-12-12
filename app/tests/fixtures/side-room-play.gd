extends SceneTree
## W59 together (tests/godot/side-room-play.test.ts): walk, Z attack, the 「적을 다 잡으면」 exit and the next room.

const DESTINATION := "res://generated/rooms/bell/published.tscn"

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
	await _frames(2)
	_press(key, false)

func _fights(scene: Node) -> int:
	return scene.get_children().filter(func(child: Node) -> bool: return child.get_script() == scene.get("fight").get_script()).size()

## The picture's columns hold the foot point (x 0), whichever way it faces and whatever sheet it shows.
func _on_feet(sprite: Sprite2D) -> bool:
	var rect := sprite.get_rect()
	return rect.position.x <= 0.0 and rect.end.x >= 0.0

func _report(result: Dictionary) -> void:
	print("SIDE_ROOM_PLAY " + JSON.stringify(result))
	quit()

func _run() -> void:
	root.size = Vector2i(640, 360)
	change_scene_to_file("res://rooms/source/room.tscn")
	await scene_changed
	await _frames(2)
	var preview := current_scene
	var result := {"hint": (preview.get("info_label") as Label).text.get_slice("\n", 0), "fights": _fights(preview)}
	var hero := preview.get("player") as Sprite2D
	var fight: Node = preview.get("fight")
	var room: Node = preview.get("room")

	# Turning left in the middle of a swing keeps the picture on the hero's feet (review W59a 2).
	_tap(KEY_Z)
	await _frames(2)
	var turned := true
	_press(KEY_LEFT, true)
	for i in 3:
		await process_frame
		turned = turned and (fight.get("player").sheet.is_empty() or _on_feet(hero))
	_press(KEY_LEFT, false)
	turned = turned and hero.flip_h
	_press(KEY_RIGHT, true)
	await _frames(3)
	_press(KEY_RIGHT, false)
	result.turned_in_swing = turned

	# After the swing the hero shows its 「대기」 frames again, never an empty cut of the placed picture (review W59a 1).
	for i in 60:
		if fight.get("player").sheet.is_empty():
			break
		await process_frame
	var shown := true
	for i in 40:
		await process_frame
		shown = shown and hero.texture != null and hero.region_enabled and hero.region_rect.end.x <= hero.texture.get_width()
	result.picture_after_swing = shown

	for i in 20:
		if get_nodes_in_group("workbench_enemy").is_empty():
			break
		hero.position = Vector2(100, 64)
		_tap(KEY_Z)
		await _frames(40)
	await _frames(30)
	result.cleared = get_nodes_in_group("workbench_enemy").is_empty()
	result.opened = room.pass_at(Vector2i(23, 3)) == "walk"

	hero.position = Vector2(330, 64)
	preview.get("side_body").set("velocity", Vector2.ZERO)
	_press(KEY_RIGHT, true)
	for i in 200:
		await process_frame
		if current_scene != null and current_scene != preview and current_scene.scene_file_path == DESTINATION:
			break
	_press(KEY_RIGHT, false)
	result.arrived = current_scene != null and current_scene.scene_file_path == DESTINATION
	if not result.arrived:
		_report(result)
		return
	await _frames(5)
	var bell := current_scene
	var arriving := bell.get("player") as Node2D
	var body: Node = bell.get("side_body")
	result.arrived_hint = (bell.get("info_label") as Label).text.get_slice("\n", 0)
	result.arrived_fights = _fights(bell)
	var start: Vector2 = body.get("start")
	result.start = [roundi(start.x), roundi(start.y)]
	var before := arriving.position.x
	_press(KEY_RIGHT, true)
	await _frames(15)
	_press(KEY_RIGHT, false)
	await _frames(2)
	result.moves = arriving.position.x > before + 8.0
	# Out of the bottom of the room: back at the door it came in by.
	arriving.position = Vector2(200, 200)
	body.set("velocity", Vector2.ZERO)
	await _frames(5)
	result.fell_back = [roundi(arriving.position.x), roundi(arriving.position.y)]
	_report(result)
