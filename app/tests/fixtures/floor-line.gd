extends SceneTree
## Walks right and reports the room Y of the hero's feet and of each picture's painted standing line.

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	root.size = Vector2i(480, 270)
	change_scene_to_file("res://rooms/source/room.tscn")
	await scene_changed
	var room: Node2D = current_scene.get("room")
	var hero: Node2D = current_scene.get("player")
	var lines: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://lines.json"))
	for i in 30:
		await process_frame
	var event := InputEventKey.new()
	event.physical_keycode = KEY_RIGHT
	event.pressed = true
	Input.parse_input_event(event)
	var rows := []
	for i in 6:
		for frame in 40:
			await process_frame
		var row := {"camera": room.get_node("Pictures").camera_top_left().x, "feet": room.to_local(hero.global_position).y}
		for id: String in lines:
			var sprite := room.get_node("Pictures/" + id) as Node2D
			row[id] = room.to_local(sprite.to_global(Vector2(0, lines[id]))).y
		rows.append(row)
	print("FLOOR_LINE " + JSON.stringify(rows))
	quit()
