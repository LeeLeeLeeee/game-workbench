extends SceneTree

var preview: Node2D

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

func _at() -> Array:
	var player := preview.get("player") as Node2D
	return [roundi(player.position.x), roundi(player.position.y)]

func _teleport(at: Vector2) -> void:
	var body: Node = preview.get("side_body")
	(preview.get("player") as Node2D).position = at
	body.set("velocity", Vector2.ZERO)

func _report(result: Dictionary) -> void:
	print("SIDE_BODY " + JSON.stringify(result))
	quit()

func _run() -> void:
	root.size = Vector2i(576, 356)
	preview = load("res://room/preview.tscn").instantiate() as Node2D
	root.add_child(preview)
	await process_frame
	var result := {"player": preview.get("player") != null and preview.get("side_body") != null}
	if not result.player:
		_report(result)
		return
	var player := preview.get("player") as Sprite2D
	await _frames(60)
	result.landed = _at()
	result.resting = preview.get("side_body").get("motion")

	_teleport(Vector2(200, 144))
	_key(KEY_RIGHT, true)
	await _frames(40)
	result.wall = _at()
	result.running = preview.get("side_body").get("motion")
	_key(KEY_RIGHT, false)
	await _frames(2)

	_teleport(Vector2(120, 144))
	_key(KEY_SPACE, true)
	await _frames(2)
	_key(KEY_SPACE, false)
	await _frames(90)
	result.platform = _at()
	await _frames(30)
	result.stays = _at()

	_teleport(Vector2(40, 144))
	_key(KEY_UP, true)
	var highest := 144.0
	for i in 60:
		await process_frame
		highest = minf(highest, player.position.y)
	_key(KEY_UP, false)
	await _frames(2)
	# The block's bottom is at y 112 and the body is 0.9 cells (14.4px) tall: the feet never rise above 126.4, though a
	# free jump lifts them 52px (to 92).
	result.head = highest >= 126.39 and highest < 130.0 and _at() == [40, 144]

	_teleport(Vector2(288, 100))
	await _frames(90)
	result.fell_back = _at()

	_key(KEY_LEFT, true)
	await _frames(5)
	_key(KEY_LEFT, false)
	result.faces_left = player.flip_h
	await _frames(2)

	var canvas := root.get_canvas_transform()
	var visible := canvas.affine_inverse() * root.get_visible_rect()
	result.camera_inside = Rect2(0, 0, 320, 160).grow(0.5).encloses(visible) and visible.size.x >= 100.0
	result.hint = (preview.get("info_label") as Label).text.get_slice("\n", 0)
	# After checking the unchanged cell room, place a ledge between grid rows.
	var room = preview.get("room")
	room._prop_metadata["roof"] = {"anchor": [8, 16], "footprint": [1, 1]}
	room._map_data.props = [{"name": "roof", "x": 4, "y": 7, "pass": "platform", "standLine": [4, 14, 5]}]
	room._ledges.clear()
	room._build_ledges(16)
	var shadow = preload("res://character_shadow.gd").new()
	shadow._room = room
	for hz in [30, 60]:
		_teleport(Vector2(72, 144))
		var body = preview.get("side_body")
		body.on_floor = true
		for i in hz * 2:
			body.step(1.0 / hz, 0, i == 0, true)
		result[str(hz)] = [_at(), shadow._floor_under(player.position), room.stand_top(Vector2(78, 116), 119) == INF]
		_teleport(Vector2(78, 117))
		for i in hz:
			body.step(1.0 / hz, 0, false, true)
		result["off" + str(hz)] = _at()
	shadow.free()
	_report(result)
