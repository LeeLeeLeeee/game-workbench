extends SceneTree

const MapLoader = preload("res://addons/workbench_play/map.gd")
const RoomPreview = preload("res://addons/workbench_play/room_preview.gd")
const TILE := 32
const WALL_SIZE := Vector2(TILE, TILE * 2)
const SHADE_SIZE := Vector2(TILE, TILE / 2)
var failures := 0
var tested_cells := 0
var capture := false
var walk := false

func _initialize() -> void:
	capture = "capture" in OS.get_cmdline_user_args()
	walk = "walk" in OS.get_cmdline_user_args()
	call_deferred("run")

func check(ok: bool, description: String) -> void:
	if not ok:
		failures += 1
		push_error(description)

func point(pair: Array) -> Vector2:
	return Vector2(pair[0], pair[1])

func read_json(path: String) -> Dictionary:
	return JSON.parse_string(FileAccess.get_file_as_string("res://" + path))

func run() -> void:
	var cases := read_json("cases.json")
	check(MapLoader.BOX_WALL_API == 2, "Quarter box wall API")
	for position: Dictionary in cases.positions:
		check_position(position)
	for fixture: Dictionary in cases.rooms:
		await check_room(fixture)
	await check_review_rooms()
	await check_camera_modes()
	print("Tested %s logical and physical cell pairs" % tested_cells)
	if failures == 0:
		print("QUARTER_BOX_WALLS_OK")
	quit(0 if failures == 0 else 1)

func shade_sprites(room: MapLoader) -> Array[Sprite2D]:
	var shades: Array[Sprite2D] = []
	for node: Node2D in room._room_nodes:
		var sprite := node as Sprite2D
		if sprite != null and sprite.z_index == -2 and sprite.region_enabled:
			shades.append(sprite)
	return shades

func check_position(fixture: Dictionary) -> void:
	var tile := int(fixture.tileSize)
	var rows := int(fixture.rows)
	var cell := [int(fixture.u), int(fixture.v)]
	var walls := []
	var pieces := []
	for y in rows:
		walls.append([])
		pieces.append([])
		for x in rows:
			var at := [x, y] == cell
			walls[y].append("stone_box" if at else null)
			pieces[y].append(0 if at else -1)
	var room := MapLoader.new()
	root.add_child(room)
	var data := {
		"version": 2, "view": "quarter", "tileSize": tile, "size": [rows, rows],
		"pass": ["...", "...", "..."], "ground": {"file": "ground-%d.png" % tile, "size": [rows * tile, ceili(rows * tile / 2.0)]},
		"walls": walls, "wallPieces": pieces, "wallSets": [{"name": "stone_box"}],
		"wallShades": [{"at": cell, "set": "stone_box", "piece": 0}],
		"exits": [{"id": "gate", "cell": cell, "frame": "door-high-closed"}],
	}
	var label := "T%d at %s" % [tile, cell]
	check(room.open_data("res://", data, {"asset_root": "res://assets-%d" % tile, "outside_floor": false, "shadows": false}), label)
	var shades := shade_sprites(room)
	var expected: Dictionary = fixture.expected
	var center := Vector2((cell[0] - cell[1] + rows) * tile / 2.0, (cell[0] + cell[1] + 1) * tile / 4.0)
	var frame: Sprite2D = room._exits.gate.sprite
	check(room._wall_pieces.size() == 1 and room._wall_pieces[0].rect.position == point(expected.wall)
		and room._wall_pieces[0].sort_y == center.y, label + " wall origin and sort point")
	check(shades.size() == 1 and shades[0].position + shades[0].offset == point(expected.shade), label + " shade origin")
	check(frame.texture != null and frame.position == center and frame.position + frame.offset == point(expected.frame), label + " door origin and sort point")
	room.free()

func check_room(fixture: Dictionary) -> void:
	var folder: String = fixture.folder
	var map := read_json(folder + "/map.json")
	var ground := point(map.ground.size)
	var viewport := SubViewport.new()
	viewport.world_2d = World2D.new()
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	var full_size := Vector2i(ground) + Vector2i(24, 78)
	viewport.size = full_size
	root.add_child(viewport)
	var preview := RoomPreview.new()
	preview.map_folder = "res://" + folder
	preview.shadows = false
	preview.camera_mode = 0
	viewport.add_child(preview)
	var room := preview.room
	check(room.has_quarter_box_walls and room.problems.is_empty(), folder + " loads the W96 art")
	if folder == "rect-low":
		check(preview.player != null, folder + " loads the player with the fixed camera")
	check_table(room, fixture, map)
	var bounds := room.camera_bounds(ground)
	var wall_top := -32.0 if folder.begins_with("cross") else -48.0
	check(bounds.position.y <= wall_top - 1.0, folder + " camera bounds include the highest atlas origin")
	viewport.size = Vector2i(160, 128)
	await process_frame
	check_viewport(viewport, bounds, folder)
	viewport.size = full_size
	await process_frame
	check_viewport(viewport, bounds, folder)
	if map.exits.is_empty():
		await check_pass(room, map, false, folder)
	else:
		for blocked in [false, true, false]:
			for exit: Dictionary in map.exits:
				room.set_exit_open(exit.id, not blocked)
				room.set_exit_blocked(exit.id, blocked)
				var sprite: Sprite2D = room._exits[exit.id].sprite
				var art: String = exit.frame if blocked else exit.openFrame
				var expected := Image.load_from_file("res://assets/%s/%s.png" % [art, art])
				var cell := Vector2i(point(exit.cell))
				var top_left := Vector2((cell.x - cell.y + room.size.y - 1) * TILE / 2.0, (cell.x + cell.y) * TILE / 4.0 - 48.0)
				check(sprite.texture != null and sprite.texture.get_image().get_data() == expected.get_data()
					and sprite.position == room.cell_center(cell) and sprite.position + sprite.offset == top_left
					and sprite.z_index == 0 and not sprite.flip_h, folder + " frame art, depth and state: " + art)
				var inside := Vector2i(clampi(cell.x, 1, room.size.x - 2), clampi(cell.y, 1, room.size.y - 2))
				check(room.can_move(room.cell_center(inside), room.cell_center(cell)) != blocked, folder + " movement at " + exit.id)
			await check_pass(room, map, blocked, folder)
			if capture and blocked and folder == "rect-high":
				await save(viewport, "rect-closed")
	if capture:
		await save(viewport, folder)
	if folder == "cross-high":
		await check_silhouette(viewport, room)
	if walk and folder == "rect-low" and preview.player != null:
		await walk_room(viewport, room, preview.player)
	viewport.free()

func check_viewport(viewport: SubViewport, bounds: Rect2, folder: String) -> void:
	var top_left := viewport.canvas_transform * bounds.position
	var bottom_right := viewport.canvas_transform * bounds.end
	check(top_left.x >= -0.01 and top_left.y >= -0.01
		and bottom_right.x <= viewport.size.x + 0.01 and bottom_right.y <= viewport.size.y + 0.01,
		"%s fits %s inside viewport %s (screen %s – %s)" % [folder, bounds, viewport.size, top_left, bottom_right])

func check_table(room: MapLoader, fixture: Dictionary, map: Dictionary) -> void:
	var table: Array = fixture.table
	var wall_index := 0
	var shade_index := 0
	var shades := shade_sprites(room)
	for y in table.size():
		for x in room.size.x:
			var code: String = table[y].substr(x * 2, 2)
			var cell := Vector2i(x, y)
			var center := Vector2((x - y + room.size.y) * TILE / 2.0, (x + y + 1) * TILE / 4.0)
			var left := center - Vector2(TILE / 2.0, TILE / 4.0)
			var label := "%s %s %s" % [fixture.folder, cell, code]
			if code.begins_with("s"):
				var region := Rect2(Vector2(code.substr(1).to_int() * TILE, 0), SHADE_SIZE)
				check(shade_index < shades.size() and shades[shade_index].region_rect == region
					and shades[shade_index].position + shades[shade_index].offset == left, label + " floor shade")
				shade_index += 1
			elif map.walls[y][x] != null:
				var col := code.substr(0, 1).hex_to_int()
				var row := code.substr(1).to_int()
				var region := Rect2(Vector2(col, row) * WALL_SIZE, WALL_SIZE)
				check(wall_index < room._wall_pieces.size() and room._wall_pieces[wall_index].region == region
					and room._wall_pieces[wall_index].rect == Rect2(left - Vector2(0, 48), WALL_SIZE)
					and room._wall_pieces[wall_index].sort_y == center.y, label + " bank, variant, origin and depth")
				wall_index += 1
	check(room._wall_pieces.size() == wall_index and shades.size() == shade_index, fixture.folder + " wall and shade count")

func check_pass(room: MapLoader, map: Dictionary, blocked: bool, label: String) -> void:
	await physics_frame
	await physics_frame
	var doors := {}
	for exit: Dictionary in map.exits:
		doors[Vector2i(point(exit.cell))] = true
	var query := PhysicsPointQueryParameters2D.new()
	var space := room.get_world_2d().direct_space_state
	for y in room.size.y:
		for x in room.size.x:
			var cell := Vector2i(x, y)
			var expected: bool = map.pass[y][x] == "#" or (blocked and doors.has(cell))
			query.position = room.to_global(room.cell_center(cell))
			check((room.pass_at(cell) == "block") == expected, "%s logical collision at %s" % [label, cell])
			check((not space.intersect_point(query).is_empty()) == expected, "%s physics collision at %s" % [label, cell])
			tested_cells += 1

func save(viewport: SubViewport, name: String) -> Image:
	await process_frame
	await RenderingServer.frame_post_draw
	var image := viewport.get_texture().get_image()
	check(image.save_png("res://" + name + ".png") == OK, "Capture " + name)
	return image

func add_actor(room: MapLoader, cell: Vector2i) -> Sprite2D:
	var actor := Sprite2D.new()
	actor.texture = ImageTexture.create_from_image(Image.load_from_file("res://actor.png"))
	actor.centered = false
	actor.offset = Vector2(-16, -40)
	actor.position = room.cell_center(cell)
	room.add_actor(actor)
	return actor

func check_silhouette(viewport: SubViewport, room: MapLoader) -> void:
	var actor := add_actor(room, Vector2i(4, 1))
	actor.set_meta("workbench_silhouette", false)
	await process_frame
	await process_frame
	check(not room._ghosts[actor].visible, "Silhouette off behind the bent wall")
	var occluded: Image
	if capture:
		occluded = await save(viewport, "cross-occlusion")
	actor.set_meta("workbench_silhouette", true)
	await process_frame
	await process_frame
	check(room._ghosts[actor].visible, "Silhouette finds a front wall over the actor in the cross")
	if capture:
		var visible := await save(viewport, "cross-silhouette")
		check(visible.get_data() != occluded.get_data(), "Bent wall actually draws the silhouette")

func walk_room(viewport: SubViewport, room: MapLoader, actor: Node2D) -> void:
	var index := 0
	for y in range(1, 9):
		var start := room.cell_center(Vector2i(7, y - 1))
		var end := room.cell_center(Vector2i(7, y))
		check(room.can_move(start, end), "Walk through the open gates, row %d" % y)
		for step in 4:
			actor.position = start.lerp(end, step / 4.0)
			await save(viewport, "walk-%03d" % index)
			index += 1
	actor.position = room.cell_center(Vector2i(7, 8))
	await save(viewport, "walk-%03d" % index)

func review_map() -> Dictionary:
	var walls := []
	var pieces := []
	for y in 5:
		walls.append([])
		pieces.append([])
		for x in 5:
			var wall := Vector2i(x, y) == Vector2i(2, 2)
			walls[y].append("stone_box" if wall else null)
			pieces[y].append(0 if wall else -1)
	return {
		"version": 2, "view": "quarter", "tileSize": 32, "size": [5, 5],
		"ground": {"file": "review-ground.png", "size": [160, 80]},
		"pass": [".....", ".....", "..#..", ".....", "....."],
		"walls": walls, "wallPieces": pieces, "wallSets": [{"name": "stone_box"}],
		"props": [{"name": "fore_prop", "x": 2, "y": 1}],
	}

func check_review_rooms() -> void:
	var viewport := SubViewport.new()
	viewport.world_2d = World2D.new()
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	viewport.size = Vector2i(160, 112)
	root.add_child(viewport)
	var room := MapLoader.new()
	room.position.y = 32
	viewport.add_child(room)
	var options := {"asset_root": "res://review-assets", "outside_floor": false, "shadows": false}
	var data := review_map()
	check(room.open_data("res://", data, options), "Equal-Y review room opens")
	var actor := Sprite2D.new()
	actor.texture = ImageTexture.create_from_image(Image.load_from_file("res://review-actor.png"))
	actor.centered = false
	actor.offset = Vector2(-12, -36)
	actor.position = room.cell_center(Vector2i(2, 2))
	room.add_actor(actor)
	await process_frame
	check(not room._ghosts[actor].visible, "An actor added after an equal-Y wall stays in front")
	check(room.open_data("res://", data, options), "Equal-Y room reopens with existing actor")
	await process_frame
	await process_frame
	var prop: Sprite2D = room.get_node("Prop0")
	var wall: Sprite2D = room._wall_pieces[0].wall
	check(prop.position.y == wall.position.y and wall.position.y == actor.position.y
		and actor.get_index() < wall.get_index() and wall.get_index() < prop.get_index(), "Actor, wall, prop sort at the same Y")
	var ghost: MapLoader.GhostMask = room._ghosts[actor]
	check(ghost.visible and ghost._wall_tints.size() == 1 and ghost._wall_tints[0].get_parent() == wall,
		"Reopen places the equal-Y silhouette on the wall canvas item")
	if capture:
		var enabled := await save(viewport, "review-equal-y")
		actor.set_meta("workbench_silhouette", false)
		var disabled := await save(viewport, "review-equal-y-off")
		var prop_pixel := Vector2i(prop.position + prop.offset + room.position) + Vector2i(2, 2)
		check(enabled.get_pixelv(prop_pixel) == disabled.get_pixelv(prop_pixel)
			and enabled.get_pixelv(prop_pixel) == Color8(16, 198, 62), "Same-Y foreground prop keeps its colour")
		var wall_pixel := Vector2i(actor.position + room.position) + Vector2i(3, -10)
		check(enabled.get_pixelv(wall_pixel) != disabled.get_pixelv(wall_pixel), "Same-Y wall draws silhouette away from the prop")
	actor.queue_free()

	data.merge({"version": 3, "heightStep": 16, "heightFaces": "cliff",
		"heights": ["01000", "00000", "00000", "00000", "00000"], "props": [],
		"stairs": [{"cell": [1, 1], "up": "N"}],
		"wallShades": [{"at": [1, 0], "set": "stone_box", "piece": 0},
			{"at": [1, 1], "set": "stone_box", "piece": 1}, {"at": [3, 3], "set": "stone_box", "piece": 2}]}, true)
	check(room.open_data("res://", data, options) and room.problems.is_empty(), "Raised shade review room opens")
	check(shade_sprites(room).size() == 1, "Only the flat cell has a shade sprite at its ground origin")
	for cell in [Vector2i(1, 0), Vector2i(1, 1)]:
		var heights := {}
		for piece: MapLoader.HeightPiece in room._pieces_by_cell[cell]:
			piece._ensure()
			var image := piece._texture.get_image()
			var surfaces := piece._surfaces()
			for pixel in piece._owner.size():
				if piece._owner[pixel] < 0:
					continue
				var offset := Vector2i(pixel % image.get_width(), pixel / image.get_width())
				var colour := image.get_pixelv(offset)
				if colour.r8 < 70 and colour.g8 >= 118:
					heights[surfaces[piece._owner[pixel]].height] = true
		if cell.y == 0:
			check(heights.has(16), "Wall shade is blended on the 16px platform")
		else:
			check(heights.size() >= 2, "Wall shade follows multiple distinct stair treads")
	viewport.free()

func check_camera_modes() -> void:
	for mode in [0, 1, 2]:
		var viewport := SubViewport.new()
		viewport.world_2d = World2D.new()
		viewport.size = Vector2i(816, 540)
		root.add_child(viewport)
		var preview := RoomPreview.new()
		preview.camera_mode = mode
		preview.map_folder = "res://camera-map"
		preview.shadows = false
		viewport.add_child(preview)
		check(preview.room.has_quarter_box_walls and preview.player != null, "Camera fixture opens an inhabited W96 room")
		await process_frame
		var camera := viewport.get_camera_2d()
		if mode == 0:
			check_viewport(viewport, preview.room.camera_bounds(Vector2(4096, 2048)), "128×128 fixed camera")
		else:
			check(camera is MapLoader.QuarterCamera and camera.zoom == Vector2.ONE * mode, "Follow %d× keeps its controller and zoom" % mode)
			var before := camera.get_screen_center_position()
			preview.player.position += Vector2(320, 0)
			await process_frame
			await process_frame
			check(camera.get_screen_center_position().x - before.x >= 300.0, "Follow %d× pans when the actor moves" % mode)
		viewport.free()
