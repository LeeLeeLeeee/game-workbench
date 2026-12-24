extends SceneTree
## How everybody moves in a game without sounds on cuts or room music (tests/godot/motion-sounds.test.ts).

var rows := []

func _initialize() -> void:
	_run.call_deferred()

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _wait(frames: int) -> void:
	for i in frames:
		await physics_frame
		await process_frame
		if i % 5 == 0:
			var row := []
			for one: Sprite2D in [current_scene.get("player")] + current_scene.get("fight").enemies.map(func(enemy: Dictionary) -> Sprite2D: return enemy.node):
				row.append("%.1f %.1f %d %s" % [one.position.x, one.position.y, one.frame, one.texture.resource_path.get_file()])
			rows.append(", ".join(row))

func _run() -> void:
	root.size = Vector2i(640, 360)
	for room in ["side", "top", "plain"]:
		change_scene_to_file("res://rooms/%s/room.tscn" % room)
		for i in 3:
			await process_frame
		seed(7)
		for step in [[KEY_RIGHT, 60], [KEY_LEFT, 150], [KEY_SPACE, 20], [KEY_UP, 40], [KEY_DOWN, 40]]:
			_key(step[0], true)
			await _wait(step[1])
			_key(step[0], false)
			await _wait(6)
		current_scene.get("character_motion").report_state("hit")
		await _wait(40)
	print("ROWS " + JSON.stringify(rows))
	print("AUDIO %d %s" % [root.find_children("*", "AudioStreamPlayer*", true, false).size(), root.has_meta(&"workbench_room_music")])
	quit()
