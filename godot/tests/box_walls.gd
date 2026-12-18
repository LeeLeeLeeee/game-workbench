extends SceneTree

const Room := preload("res://map.gd")
const STATES := ["closed", "open", "locked"]

var capture := OS.get_cmdline_user_args().has("capture")
var walk := OS.get_cmdline_user_args().has("walk")
var viewport := SubViewport.new()
var room := Room.new()
var failed := false

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(viewport)
	viewport.add_child(room)
	_check_that(Room.BOX_WALL_API == 1 and Room.TOP_WALL_API == 1, "Separate API markers")
	if not _open("cross"):
		quit(1)
		return
	_check_that(room.camera_bounds(Vector2(viewport.size)) == Rect2(Vector2.ZERO, Vector2(viewport.size)), "Box walls stay within the canvas")
	_check_that(not room.get_node("WallFloor").y_sort_enabled, "Box wall floor group is flat")
	var walls := room.get_node("WallFloor/BoxWalls") as TileMapLayer
	var shades := room.get_node("WallFloor/WallShades") as TileMapLayer
	var old_floor := room.get_node("WallFloor")
	var data := room._read("res://cross/map.json")
	_check_wall_cells("cross", 4)
	_check_that(walls.get_cell_source_id(Vector2i.ZERO) == -1, "Skip the hidden box wall")
	_check_that(room.get_node("Collision").get_cell_source_id(Vector2i.ZERO) != -1, "Hidden box wall still collides")
	_check_that(not room.can_move(room.cell_center(Vector2i(3, 1)), room.cell_center(Vector2i(2, 1))), "A wall blocks movement")
	_check_that(shades.get_used_cells().size() == data.wallShades.size(), "Draw every shade")
	for shade: Dictionary in data.wallShades:
		var cell := Vector2i(int(shade.at[0]), int(shade.at[1]))
		_check_that(shades.get_cell_atlas_coords(cell) == Vector2i(int(shade.piece), 0), "Shade column at %s" % cell)
	if capture:
		await _save("cross.png")
		for frame in 25:
			await process_frame
		await _save("cross-motion.png")
	if not _open("doors"):
		quit(1)
		return
	await process_frame
	await process_frame
	_check_that(not is_instance_valid(old_floor), "Replacing a room frees its wall floor")
	_check_that(not is_instance_valid(walls), "Replacing a room frees its box tiles")
	_check_that(not is_instance_valid(shades), "Replacing a room frees its shade tiles")
	var old_door := room.get_node("WallFloor/exit-1")
	await _check_doors()
	if not _open("mixed"):
		quit(1)
		return
	await process_frame
	await process_frame
	_check_that(not is_instance_valid(old_door), "Replacing a room frees its floor door")
	var upright := room.get_node("exit-3") as Sprite2D
	_check_that(upright.get_parent() == room, "A standing closed frame sorts with actors")
	for is_open in [true, false]:
		room._exits["exit-3"].data["opens"] = "" if is_open else "key"
		room.set_exit_open("exit-3", is_open)
		_check_that(upright.get_parent() == room, "Floor artwork does not move a standing door")
	room._exits["exit-3"].data["opens"] = ""
	room.set_exit_open("exit-3", false)
	_check_that(room.get_node("Walls").y_sort_enabled, "W93 walls still sort with actors")
	_add_actor(Vector2(112, 14))
	_add_actor(Vector2(208, 78))
	if capture:
		await _save("mixed.png")
	await _check_formats()
	if not failed:
		print("BOX_WALLS_OK")
	quit(1 if failed else 0)

func _check_that(condition: bool, message: String) -> void:
	if not condition:
		push_error(message)
		failed = true

func _open(label: String, local_assets := false) -> bool:
	var folder := "res://" + label
	var assets := folder.path_join("assets") if local_assets else "res://assets"
	if not room.open(folder, {"asset_root": assets, "outside_floor": false, "shadows": false}):
		push_error("Cannot open " + label + ": " + str(room.problems))
		return false
	viewport.size = room.size * room.tile_size
	return true

func _check_wall_cells(label: String, variants: int) -> void:
	var walls := room.get_node_or_null("WallFloor/BoxWalls") as TileMapLayer
	_check_that(walls != null, "%s has a box wall layer" % label)
	if walls == null:
		return
	var pieces: Array = room._read("res://%s/map.json" % label).wallPieces
	var used := 0
	for y in pieces.size():
		for x in pieces[y].size():
			var piece := int(pieces[y][x])
			if piece < 0:
				continue
			used += 1
			var cell := Vector2i(x, y)
			_check_that(walls.get_cell_atlas_coords(cell) == Vector2i(piece, (x + y) % variants), "%s tile at %s" % [label, cell])
			_check_that(walls.get_cell_alternative_tile(cell) == 0, "%s never flips at %s" % [label, cell])
	_check_that(walls.get_used_cells().size() == used, "%s draws exactly the mapped wall cells" % label)

func _check_doors() -> void:
	var floor := room.get_node("WallFloor")
	var inner := room.cell_center(Vector2i(3, 2))
	_check_that(room._exits.size() == 4, "The room has four doors")
	for state: String in STATES:
		var is_open := state == "open"
		for id: String in room._exits:
			var entry: Dictionary = room._exits[id]
			entry.data["opens"] = "key" if state == "locked" else ""
			room.set_exit_open(id, is_open)
			room.set_exit_blocked(id, not is_open)
			_check_that(entry.sprite.get_parent() == floor, "%s remains on the floor when %s" % [id, state])
			var spot := room.exit_spot(id)
			_check_that(room.can_move(inner, spot) == is_open, "%s admits entry into its cell only while open (%s)" % [id, state])
			_check_that(room.can_move(spot, inner) == is_open, "%s admits return into the room only while open (%s)" % [id, state])
		if capture:
			await _save("doors-%s.png" % state)
		if is_open and walk:
			await _walk()

func _check_formats() -> void:
	for variants in [1, 2, 3]:
		var label := "variants-%s" % variants
		if not _open(label, true):
			failed = true
			return
		_check_that(room.tile_size == 16, "%s uses 16px tiles" % label)
		_check_wall_cells(label, variants)
		_check_that(room.has_node("WallFloor/WallShades") == (variants > 1), "%s creates a shade layer only with shade entries" % label)
		if capture:
			await _save("%s.png" % label)
	for label in ["wrong-v1-box", "wrong-v2-box", "wrong-v3-missing-shape", "wrong-v3-other-shape"]:
		if not _open(label, true):
			failed = true
			return
		_check_that(not room.has_node("WallFloor"), "%s is rejected as a box set" % label)
		var standing := room.get_node("Walls") as TileMapLayer
		_check_that(standing.get_used_cells().is_empty(), "%s is also rejected as a standing set" % label)

func _add_actor(foot: Vector2) -> Node2D:
	var actor := Node2D.new()
	actor.position = foot
	var sprite := Sprite2D.new()
	sprite.name = "Picture"
	sprite.texture = room._texture("res://actor.png")
	sprite.hframes = 2
	sprite.offset = Vector2(0, -sprite.texture.get_height() / 2.0)
	actor.add_child(sprite)
	room.add_actor(actor)
	return actor

func _walk() -> void:
	var route := [Vector2(112, 16), Vector2(112, 80), Vector2(176, 80), Vector2(176, 112),
		Vector2(48, 112), Vector2(48, 80), Vector2(112, 80), Vector2(112, 16)]
	var actor := _add_actor(route[0])
	var index := 0
	for segment in route.size() - 1:
		var from: Vector2 = route[segment]
		var to: Vector2 = route[segment + 1]
		_check_that(room.can_move(from, to), "Walk through the room from %s to %s" % [from, to])
		for step in range(0, int(from.distance_to(to)), 8):
			actor.position = from.move_toward(to, step)
			actor.get_node("Picture").frame = index % 2
			await _save("walk-%03d.png" % index)
			index += 1
	actor.queue_free()

func _save(file: String) -> void:
	await process_frame
	await RenderingServer.frame_post_draw
	_check_that(viewport.get_texture().get_image().save_png("res://" + file) == OK, "Save " + file)
