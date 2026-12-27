extends SceneTree

const MapLoader = preload("res://addons/workbench_play/map.gd")
const RoomPreview = preload("res://addons/workbench_play/room_preview.gd")
const TILE := 32
const WALL_SIZE := Vector2(TILE, TILE * 2)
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
	check(room.open_data("res://", data, {"asset_root": "res://assets-%d" % tile, "outside_floor": false}), label)
	var shades := shade_sprites(room)
	var expected: Dictionary = fixture.expected
	var center := Vector2((cell[0] - cell[1] + rows) * tile / 2.0, (cell[0] + cell[1] + 1) * tile / 4.0)
	var frame: Sprite2D = room._exits.gate.sprite
	check(room._wall_pieces.size() == 1 and room._wall_pieces[0].rect.position == point(expected.wall)
		and room._wall_pieces[0].sort_y == center.y, label + " wall origin and sort point")
	check(shades.is_empty(), label + " skips the legacy shade sprite")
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
	var shades := shade_sprites(room)
	for y in table.size():
		for x in room.size.x:
			var code: String = table[y].substr(x * 2, 2)
			var cell := Vector2i(x, y)
			var center := Vector2((x - y + room.size.y) * TILE / 2.0, (x + y + 1) * TILE / 4.0)
			var left := center - Vector2(TILE / 2.0, TILE / 4.0)
			var label := "%s %s %s" % [fixture.folder, cell, code]
			if map.walls[y][x] != null:
				var col := code.substr(0, 1).hex_to_int()
				var row := code.substr(1).to_int()
				var region := Rect2(Vector2(col, row) * WALL_SIZE, WALL_SIZE)
				check(wall_index < room._wall_pieces.size() and room._wall_pieces[wall_index].region == region
					and room._wall_pieces[wall_index].rect == Rect2(left - Vector2(0, 48), WALL_SIZE)
					and room._wall_pieces[wall_index].sort_y == center.y, label + " bank, variant, origin and depth")
				wall_index += 1
	check(room._wall_pieces.size() == wall_index and shades.is_empty(), fixture.folder + " wall and shade count")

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

func check_front_hand(room: MapLoader, body: Sprite2D) -> void:
	var hand := Node2D.new()
	var front := RoomPreview.InFront.new()
	front.room = room
	front.body = body
	front.ahead = 0.01
	var picture := Sprite2D.new()
	picture.texture = body.texture
	front.holder.add_child(picture)
	hand.add_child(front)
	body.position = Vector2(36, 56)
	hand.position = body.position + Vector2.UP * 10
	room.add_actor(hand, 101, picture)
	await process_frame
	for direction in [Vector2.RIGHT, Vector2.DOWN, Vector2.LEFT, Vector2.UP]:
		body.position += direction * 2
		hand.position = body.position + Vector2.UP * 10
		await process_frame
		var expected := maxf(room._actor_sort(hand), room._actor_sort(body) + front.ahead)
		check(is_equal_approx(hand.position.y + front.position.y, expected), "Hand follows current sort when walking %s" % direction)
		check(picture.global_position.is_equal_approx(hand.global_position), "Sorting leaves the hand in place")
	hand.free()

func check_review_rooms() -> void:
	var viewport := SubViewport.new()
	viewport.world_2d = World2D.new()
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	viewport.size = Vector2i(160, 112)
	root.add_child(viewport)
	var room := MapLoader.new()
	room.position.y = 32
	viewport.add_child(room)
	var options := {"asset_root": "res://review-assets", "outside_floor": false}
	var data := review_map()
	# Force an exact tie. Reopening must leave the actor in front of both fixed sprites.
	data.props = [{"name": "fore_prop", "x": 3, "y": 1, "offset": [-16, -8]}]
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
		and wall.get_index() < prop.get_index() and prop.get_index() < actor.get_index(), "Wall, prop, actor sort at the same Y")
	var ghost: MapLoader.GhostMask = room._ghosts[actor]
	check(not ghost.visible, "Reopening keeps the equal-Y actor in front")
	var prop_pixel := Vector2i(prop.position + prop.offset + room.position) + Vector2i(2, 2)
	if capture:
		var tied := await save(viewport, "review-equal-y")
		check(tied.get_pixelv(prop_pixel) == Color8(180, 180, 180), "Equal-Y actor covers the prop and wall")
	# One pixel beyond the rear tip, the wall covers the actor but the prop still covers the tint.
	actor.position.y -= TILE / 4.0 + 1
	await process_frame
	await process_frame
	check(ghost.visible and ghost._wall_tints.size() == 1 and ghost._wall_tints[0].get_parent() == wall,
		"The silhouette behind the wall belongs to the wall canvas item")
	if capture:
		var enabled := await save(viewport, "review-behind")
		actor.set_meta("workbench_silhouette", false)
		var disabled := await save(viewport, "review-behind-off")
		check(enabled.get_pixelv(prop_pixel) == disabled.get_pixelv(prop_pixel)
			and enabled.get_pixelv(prop_pixel) == Color8(16, 198, 62), "Foreground prop keeps its colour over the silhouette")
		var wall_pixel := Vector2i(actor.position + room.position) + Vector2i(-6, -10)
		check(enabled.get_pixelv(wall_pixel) != disabled.get_pixelv(wall_pixel), "Wall draws silhouette away from the prop")
	data.props = review_map().props
	data["pass"][1] = "..#.."
	check(room.open_data("res://", data, options), "Blocked prop beside a wall")
	prop = room.get_node("Prop0")
	var center := room.cell_center(Vector2i(2, 1))
	check(prop.position + prop.offset == center + Vector2(0, 8) - Vector2(20, 24), "Prop stays anchored at bottom")
	for point in [Vector2.UP * 8, Vector2.DOWN * 8, Vector2.LEFT * 16, Vector2.RIGHT * 16,
			Vector2(-8, -4), Vector2(8, -4), Vector2(-8, 4), Vector2(8, 4)]:
		actor.position = center + point
		await process_frame
		check((room._actor_sort(actor) > prop.position.y) == (point.y >= 0), "Blocked prop edge or tip %s" % point)
	data["pass"][1] = ".###."
	data.props = [{"name": "long_prop", "x": 1, "y": 1}]
	check(room.open_data("res://", data, options), "Long prop opens")
	prop = room.get_node("Prop0")
	for point in [Vector2(68, 26), Vector2(124, 38), Vector2(68, 26)]:
		actor.position = point
		await process_frame
		check((room._actor_sort(actor) > prop.position.y) == (point.x < 96), "Long prop edge %s" % point)
		check(prop.position + prop.offset == Vector2(64, 24), "Sort changes keep long picture still")
	var rear := add_actor(room, Vector2i.ZERO)
	rear.position = Vector2(124, 38)
	var fixed := prop.position
	for point in [Vector2(68, 26), Vector2(96, 48), Vector2(68, 26)]:
		actor.position = point
		room._process(0)
		check(room._actor_sort(actor) > fixed.y and room._actor_sort(rear) < fixed.y and prop.position == fixed,
			"Two people stay on opposite sides of a stationary long prop")
		check(actor.position == point and rear.position == Vector2(124, 38), "Actor feet stay put")
	actor.position = Vector2(64, 25)
	for x in range(2, 64):
		rear.position = Vector2(x, 44.5)
		room._process(0)
		check(room._actor_sort(rear) > room._actor_sort(actor) and room._actor_sort(actor) > fixed.y,
			"Walking beside the long prop, the nearer person stays in front at x=%d" % x)
		check(rear.position == Vector2(x, 44.5) and actor.position == Vector2(64, 25), "Sorting leaves feet in place")
	actor.position = Vector2(128.98, 39.51)
	rear.position = Vector2(72.98, 31.51)
	room._process(0)
	check(room._actor_sort(actor) > room._actor_sort(rear), "Rounding on the rear edge extension leaves the foot free")
	# A tiny numerical difference can still compare equal in the canvas sort.
	if capture:
		actor.position = Vector2(64, 26)
		actor.modulate = Color.RED
		rear.position = Vector2(64, 25)
		rear.texture = actor.texture
		rear.offset = actor.offset
		var overlap := await save(viewport, "review-people")
		var pixel := overlap.get_pixel(58, 50)
		check(pixel.r > 0.5 and pixel.g < 0.05, "The nearer person covers the later sibling at the same edge")
		actor.modulate = Color.WHITE
	rear.free()
	await check_front_hand(room, actor)
	var against := review_map()
	against.props = [{"name": "long_prop", "x": 0, "y": 3}, {"name": "fore_prop", "x": 1, "y": 2, "pass": "walk"}]
	against["pass"][3] = "###.."
	check(room.open_data("res://", against, options), "Long prop against a wall and walkable prop")
	prop = room.get_node("Prop0")
	check(prop.position.y > room._wall_pieces[0].sort_y and prop.position.y > room.get_node("Prop1").position.y,
		"The 3×1 starts at row 3, in front of both neighbours on row 2")
	data["pass"][1] = "....."
	actor.queue_free()

	data.merge({"version": 3, "heightStep": 16, "heightFaces": "cliff",
		"heights": ["01000", "00000", "00000", "00000", "00000"], "props": [],
		"stairs": [{"cell": [1, 1], "up": "N"}],
		"wallShades": [{"at": [1, 0], "set": "stone_box", "piece": 0},
			{"at": [1, 1], "set": "stone_box", "piece": 1}, {"at": [3, 3], "set": "stone_box", "piece": 2}]}, true)
	var raised := data.duplicate(true)
	raised["pass"][0] = ".#..."
	raised.props = [{"name": "lamp_prop", "x": 1, "y": 0}]
	check(room.open_data("res://", raised, options), "Prop on a raised tile")
	prop = room.get_node("Prop0")
	check(prop.position.y > room.get_node("Height1_0").position.y, "The tile cannot cover its prop")
	check(room._lights.size() == 1 and room._lights[0].position == prop.position + prop.offset + Vector2(5, 3),
		"The light stays attached to the raised picture")
	check(room.open_data("res://", data, options) and room.problems.is_empty(), "Raised shade review room opens")
	check(shade_sprites(room).is_empty(), "Legacy shade entries have no sprites")
	# Opening a map with old shadow fields must produce the same raised floor pixels.
	var with_legacy: Image
	if capture:
		with_legacy = await save(viewport, "review-legacy-shades")
	data.erase("wallShades")
	check(room.open_data("res://", data, options) and room.problems.is_empty(), "Raised room reopens")
	if capture:
		var plain := await save(viewport, "review-without-shades")
		check(with_legacy.get_data() == plain.get_data(), "Platform and stair pixels ignore stored wall shadows")
		# The opaque wall at (2, 2) hides the stair and the ledge behind it.
		data.walls[2][2] = null
		data.wallPieces[2][2] = -1
		data["pass"][2] = "....."
		check(room.open_data("res://", data, options), "Open stair without foreground wall")
		var guide := preload("res://addons/workbench_play/stitch.gd").new()
		room.add_child(guide)
		guide.setup(room, {"color": "#00ffff", "width": 2})
		var dotted := await save(viewport, "raised-guide")
		for cell in [Vector2i(1, 1), Vector2i(1, 0)]:
			var midpoint := room.cell_center(cell)
			var near := Rect2i(Vector2i(midpoint + room.position - Vector2(0, room.height_at(midpoint))) - Vector2i(6, 6), Vector2i(12, 12))
			var found := false
			for y in range(near.position.y, near.end.y):
				for x in range(near.position.x, near.end.x):
					found = found or dotted.get_pixel(x, y) == Color.CYAN
			check(found, "Guide on raised floor and stair")
		# Compare every cyan pixel with the editor after the rendered test (quarter_box_walls.mjs).
		guide.thickness = 12
		guide.queue_redraw()
		await save(viewport, "wide-guide")
		FileAccess.open("res://wide-guide.json", FileAccess.WRITE).store_string(JSON.stringify(data))
		var thread := preload("res://addons/workbench_play/footpath.gd").new()
		thread.ground = room
		room.add_child(thread)
		thread.setup({"color": "#ff00ff", "width": 3}, 12.0, 32)
		var at := room.cell_center(Vector2i(1, 2))
		var top := room.cell_center(Vector2i(1, 0))
		while at != top:
			at = thread.walk(at, at.move_toward(top, 1.0))
		var marked := await save(viewport, "raised-path")
		for cell in [Vector2i(1, 1), Vector2i(1, 0)]:
			var midpoint := room.cell_center(cell)
			var pixel := midpoint + room.position - Vector2(1, room.height_at(midpoint) - 1)
			check(marked.get_pixelv(Vector2i(pixel)) == Color.MAGENTA, "Footpath on raised floor and stair")

		# One long segment must follow the same four treads, even without intermediate samples.
		thread.points.assign([top, room.cell_center(Vector2i(1, 4))])
		thread.thickness = 12
		thread.queue_redraw()
		var wide := await save(viewport, "wide-path")
		for i in 4:
			var tread := room._project(Vector2(1.625, 1.125 + i * 0.25), 16 - i * 4)
			var pixel := Vector2i(tread + room.position)
			check(wide.get_pixelv(pixel) == Color.MAGENTA, "Wide thread follows tread at %s" % pixel)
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
