extends SceneTree

func _initialize() -> void:
	call_deferred("_run")

func _fits_room() -> bool:
	var canvas := root.get_canvas_transform()
	var visible := root.get_visible_rect().grow(1.0)
	return visible.has_point(canvas * Vector2.ZERO) and visible.has_point(canvas * Vector2(1280, 192))

func _run() -> void:
	root.size = Vector2i(640, 360)
	var side := load("res://side/preview.tscn").instantiate() as Node2D
	root.add_child(side)
	await process_frame
	var before := _fits_room()
	root.size = Vector2i(320, 180)
	await process_frame
	print("SIDE_ROOM " + JSON.stringify([before, _fits_room()]))
	side.free()

	var top_down := load("res://top-down/preview.tscn").instantiate() as Node2D
	root.add_child(top_down)
	var player := top_down.get("player") as Node2D
	var start := player.position
	var key := InputEventKey.new()
	key.physical_keycode = KEY_RIGHT
	key.pressed = true
	Input.parse_input_event(key)
	for frame in range(5):
		await process_frame
	print("TOP_DOWN_WALK " + str(player.position.x > start.x and player.position.y == start.y))
	quit()
