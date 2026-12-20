extends SceneTree
## Opens the shared height fixture rooms (app/tests/fixtures/height-room) with the add-on's loader and prints what the
## loader computes for expected.json, as JSON. Usage: Godot --headless --path <game> --script res://height-fixture.gd

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	var MapLoader = load("res://addons/workbench_play/map.gd")
	var room = MapLoader.new()
	root.add_child(room)
	var out := {"opened": room.open("res://room32")}
	var cell := func(at: Array) -> Vector2: return room._project(Vector2(at[0], at[1]))
	var expected: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://expected.json"))
	out.closedEdges = room.closed_edge_cells()
	out.heightSamples = expected.heightSamples.map(func(s: Dictionary) -> Dictionary: return {"at": s.at, "height": room.height_at(cell.call(s.at))})
	out.movements = expected.movements.map(func(m: Dictionary) -> Dictionary:
		return {"from": m.from, "to": m.to, "open": room.can_move(cell.call(m.from), cell.call(m.to)), "back": room.can_move(cell.call(m.to), cell.call(m.from))})
	# Actors as the preview scene adds them: a ground root and a lifted picture.
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://room32/map.json"))
	var actors := {}
	var order := []
	for mark: Dictionary in data.actors:
		var actor := Node2D.new()
		var picture := Sprite2D.new()
		actor.add_child(picture)
		actor.position = Vector2(mark.at[0], mark.at[1])
		room.add_actor(actor, int(mark.order), picture)
		var height: float = room.height_at(actor.position)
		var foot := actor.position - Vector2(0, height)
		actors[mark.asset] = {"foot": [foot.x, foot.y], "height": height, "sortY": room._actor_sort(actor)}
		order.append({"name": mark.asset, "sortY": room._actor_sort(actor), "rank": 1, "order": int(mark.order)})
	out.actors32 = actors
	var current_actor := Node2D.new()
	var legacy_actor := Node2D.new()
	room.add_actor(current_actor, 100, null)
	room.add_actor(legacy_actor, 101, null, true)
	out.actorCalls = [current_actor.get_parent() == room, legacy_actor.get_parent() == room]
	order.append({"name": "wall_3_8", "sortY": room.cell_center(Vector2i(3, 8)).y, "rank": 0, "order": 0})
	for piece in room._height_pieces:
		if piece.cell == Vector2i(3, 3):
			order.append({"name": "cliff_%d" % piece.position.y, "sortY": piece.position.y, "rank": 0, "order": 0})
		if piece.cell in [Vector2i(7, 5), Vector2i(7, 7)]:
			order.append({"name": ("plateau_%d_%d" if piece.stair.is_empty() else "stairs_%d_%d") % [piece.cell.x, piece.cell.y], "sortY": piece.position.y, "rank": 0, "order": 0})
	# Godot's y-sort: smaller y first; at equal y, nodes added earlier (pieces, then actors in order) first.
	order.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return a.sortY < b.sortY or (a.sortY == b.sortY and (a.rank < b.rank or (a.rank == b.rank and a.order < b.order))))
	out.drawingOrder32 = order.map(func(e: Dictionary) -> String: return e.name)
	var room18 = MapLoader.new()
	root.add_child(room18)
	out.opened18 = room18.open("res://room18")
	var painted := {}
	for piece in room18._height_pieces:
		piece.bounds()
		if piece._texture != null:
			var image: Image = piece._texture.get_image()
			for y in range(image.get_height()):
				for x in range(image.get_width()):
					var color := image.get_pixel(x, y)
					if color.a8 == 255:
						painted["#" + color.to_html(false)] = true
		if piece.cell == Vector2i(7, 7):
			out.treads18 = piece.tread_tops()
	out.heightFaceColors = painted.keys()
	print("RESULT " + JSON.stringify(out))
	quit()
