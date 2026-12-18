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
	var data := room._read("res://cross/map.json")
	for cell in walls.get_used_cells():
		_check_that(walls.get_cell_atlas_coords(cell) == Vector2i(int(data.wallPieces[cell.y][cell.x]), (cell.x + cell.y) % 4), "Box variant at %s" % cell)
		_check_that(walls.get_cell_alternative_tile(cell) == 0, "Box wall never flips")
	_check_that(walls.get_cell_source_id(Vector2i.ZERO) == -1, "Skip the hidden box wall")
	_check_that(room.get_node("Collision").get_cell_source_id(Vector2i.ZERO) != -1, "Hidden box wall still collides")
	_check_that(not room.can_move(room.cell_center(Vector2i(3, 1)), room.cell_center(Vector2i(2, 1))), "A wall blocks movement")
	_check_that(shades.get_used_cells().size() == data.wallShades.size(), "Draw every shade")
	for shade: Dictionary in data.wallShades:
		var cell := Vector2i(int(shade.at[0]), int(shade.at[1]))
		_check_that(shades.get_cell_atlas_coords(cell) == Vector2i(int(shade.piece), 0), "Shade column at %s" % cell)
	if capture:
		await _save("cross.png")
	if not _open("doors"):
		quit(1)
		return
	var floor := room.get_node("WallFloor")
	_check_that(floor != walls.get_parent(), "Replacing the room removes the previous wall floor")
	for state: String in STATES:
		for id: String in room._exits:
			var entry: Dictionary = room._exits[id]
			entry.data["opens"] = "key" if state == "locked" else ""
			room.set_exit_open(id, state == "open")
			_check_that(entry.sprite.get_parent() == floor, "%s remains on the floor when %s" % [id, state])
		if capture:
			await _save("doors-%s.png" % state)
	if walk:
		await _walk()
	if not _open("mixed"):
		quit(1)
		return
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
	if not failed:
		print("BOX_WALLS_OK")
	quit(1 if failed else 0)

func _check_that(condition: bool, message: String) -> void:
	if not condition:
		push_error(message)
		failed = true

func _open(label: String) -> bool:
	var folder := "res://" + label
	if not room.open(folder, {"asset_root": "res://assets", "outside_floor": false, "shadows": false}):
		push_error("Cannot open " + label + ": " + str(room.problems))
		return false
	viewport.size = room.size * room.tile_size
	return true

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
	for id: String in room._exits:
		room.set_exit_open(id, true)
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
