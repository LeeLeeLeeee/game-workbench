extends SceneTree

var failures := 0

func _initialize() -> void:
	run.call_deferred()

func check(condition: bool, detail: String) -> void:
	if not condition:
		failures += 1
		push_error(detail)

func run() -> void:
	var args := OS.get_cmdline_user_args()
	var loader := load("res://addons/workbench_play/map.gd") as GDScript
	if loader == null:
		quit(1)
		return
	var mine := args[0] == "ember-miner"
	var room = loader.new()
	root.add_child(room)
	var folder := "res://assets/characters/" + ("mine_room" if mine else "archive_room")
	var options := {"side_boundaries": mine}
	if mine:
		options["platform_thickness"] = 9
	check(room.open(folder, options), "open room")
	var legacy := Node2D.new()
	legacy.set_script(load("res://scripts/mine_room.gd" if mine else "res://scripts/room.gd"))
	if mine:
		legacy.build("room_1")
	else:
		legacy.load_room("room_1")
	var data: Dictionary = legacy.spec if mine else legacy.room
	var origin: Vector2 = Vector2.ZERO if mine else legacy.map_origin
	var door_cell := to_cell(data.doors[0].cell)
	var actual_ground: Image = room.get_node("Ground").texture.get_image()
	var old_ground: Image = Image.load_from_file(args[1])
	actual_ground.convert(Image.FORMAT_RGBA8)
	old_ground.convert(Image.FORMAT_RGBA8)
	check(actual_ground.get_size() == old_ground.get_size() and actual_ground.get_data() == old_ground.get_data(), "ground RGBA")
	check(room.get_node("Ground").position == Vector2.ZERO, "ground origin")
	for y in room.size.y:
		for x in room.size.x:
			var cell := Vector2i(x, y)
			var center: Vector2 = room.cell_center(cell)
			check(room.cell_at(center) == cell, "cell round trip %s" % cell)
			var expected := "walk"
			if mine:
				for strip: Rect2 in legacy.passages:
					if center.x >= strip.position.x and center.x < strip.end.x and y * 32 == strip.position.y:
						expected = "platform" if strip.size.y == 9 else "block"
			else:
				check(center + origin == legacy.cell_center(cell), "archive cell center %s" % cell)
				expected = "walk" if legacy.walkable(center + origin) else "block"
			check(room.pass_at(cell) == expected, "pass %s, expected %s" % [cell, expected])
		var collision := room.get_node("Collision") as TileMapLayer
		for x in room.size.x:
			var cell := Vector2i(x, y)
			if room.pass_at(cell) != "walk":
				check(collision.position + collision.map_to_local(cell) == room.cell_center(cell), "collision projection %s" % cell)
	check(room.pass_at(Vector2i(-1, 0)) == "block", "outside pass")
	check(room.exit_at(room.cell_center(door_cell)) == "door", "exit cell")
	check(room.exit_at(room.cell_center(Vector2i.ZERO)) == "", "ordinary cell")
	var old_door: Vector2 = old_spot(legacy, data.doors[0].cell, mine)
	var door: Vector2 = room.exit_spot("door")
	check(door + origin == old_door, "door destination")
	check(room.spot("player") + origin == old_spot(legacy, data.playerStart, mine), "player spawn")
	var spawns: Array = room.spots("spawn")
	check(spawns.size() == data.spawnPoints.size(), "spawn count")
	for i in mini(spawns.size(), data.spawnPoints.size()):
		check(spawns[i] + origin == old_spot(legacy, data.spawnPoints[i], mine), "spawn order and position")
	var props: Array = legacy.props if mine else legacy.book_nodes
	for i in props.size():
		var prop := room.get_node("Prop%d" % i) as Sprite2D
		var old_top_left: Vector2 = props[i].at if mine else props[i].position + props[i].offset
		check(prop.position + prop.offset + origin == old_top_left, "prop position %d" % i)
	if mine:
		check_door_art(room, door, args[2], false)
		check_door_art(room, door, args[2], true)
	var points: Array[Vector2]
	if mine:
		points = [Vector2(889, 210), Vector2(888, 210), Vector2(892, 210), Vector2(912, 150), Vector2(940, 210)]
	else:
		points = [door + Vector2(12, 0), door + Vector2(13, 0), door + Vector2(0, 12), door + Vector2(14, 0), door + Vector2(18, 0)]
		check(room.cell_at(points[2]) != door_cell and room.cell_at(points[3]) == door_cell, "archive parity points cross the cell boundary")
	var outcomes := [true, false, true, mine, false]
	for i in points.size():
		check(reaches_exit(points[i] + origin, old_door, mine, true) == outcomes[i], "old exit edge %d" % i)
		check(reaches_exit(points[i], door, mine, true) == outcomes[i], "new exit edge %d" % i)
	room.set_exit_open("door", false)
	check(not reaches_exit(points[0], door, mine, false), "stand at closed exit")
	room.set_exit_open("door", true)
	check(reaches_exit(points[0], door, mine, true), "exit opens under player")
	check(not reaches_exit(points[4], door, mine, true) and reaches_exit(points[0], door, mine, true), "walk to open exit")
	if mine:
		await check_physics(room, legacy)
	legacy.free()
	var v1 = loader.new()
	root.add_child(v1)
	check(v1.open("res://d2-legacy"), "v1 opens for coordinates")
	check(v1.cell_center(Vector2i(1, 1)) == room.cell_center(Vector2i(1, 1)) and v1.get_child_count() == 0, "v1 projection only")
	print("%s: %d parity failures" % [args[0], failures])
	quit(1 if failures else 0)

func to_cell(at: Array) -> Vector2i:
	return Vector2i(int(at[0]), int(at[1]))

func old_spot(room: Node2D, cell: Array, mine: bool) -> Vector2:
	return room.cell_foot(cell) if mine else room.cell_center(to_cell(cell))

func reaches_exit(at: Vector2, door: Vector2, mine: bool, open: bool) -> bool:
	return open and (absf(at.x - door.x) < 24 if mine else at.distance_to(door) < 13)

func check_door_art(room: Node2D, at: Vector2, folder: String, open: bool) -> void:
	room.set_exit_open("door", open)
	var frame := room.get_node("door") as Sprite2D
	var state := "open" if open else "closed"
	var old := Image.load_from_file(folder + "/mine-door-" + state + ".png")
	var image := frame.texture.get_image()
	image.convert(Image.FORMAT_RGBA8)
	old.convert(Image.FORMAT_RGBA8)
	check(frame.position == at and frame.offset == Vector2(-17, -53), "door placement " + state)
	check(image.get_size() == old.get_size() and image.get_data() == old.get_data(), "door RGBA " + state)
	if open:
		check(image.get_data() != Image.load_from_file(folder + "/mine-door-closed.png").get_data(), "open door differs from closed door")

func probe(room: Node2D, at: Vector2) -> CharacterBody2D:
	var body := CharacterBody2D.new()
	var collision := CollisionShape2D.new()
	var shape := RectangleShape2D.new()
	shape.size = Vector2(8, 12)
	collision.shape = shape
	collision.position.y = -6
	body.add_child(collision)
	body.position = at
	body.collision_layer = 0
	body.collision_mask = 1
	room.add_actor(body)
	return body

func check_physics(room: Node2D, legacy: Node2D) -> void:
	var ledge := Rect2()
	for candidate: Rect2 in room.ledges():
		if candidate.position.y > 48 and candidate.position.y < 192 and candidate.size.x >= 32:
			ledge = candidate
			break
	check(ledge.has_area(), "ledge found")
	if not ledge.has_area():
		return
	var default_room: Node2D = room.get_script().new()
	root.add_child(default_room)
	check(default_room.open("res://assets/characters/mine_room"), "open with default platform thickness")
	check(default_room.ledge_at(ledge.position).size.y == room.tile_size, "default ledge is one tile thick")
	check_platform_polygon(default_room, room.tile_size)
	default_room.free()
	check(ledge.size.y == 9, "mine ledge is 9px thick")
	check_platform_polygon(room, 9)
	var x := ledge.get_center().x
	var y := ledge.position.y
	var body := probe(room, Vector2(x, y + 20))
	await physics_frame
	# Small moves exercise one-way shapes the same way a jump does, including crossings.
	for i in 9:
		body.move_and_collide(Vector2(0, -5))
	check(absf(body.position.y - (y - 25)) < 0.2, "jump through one-way from below")
	for i in 9:
		body.move_and_collide(Vector2(0, 5))
	check(absf(body.position.y - y) < 0.2, "land on one-way from above")
	check(room.ledge_at(body.position) == ledge, "ledge_at on platform")
	var foot := Vector2(ledge.end.x - 10, y)
	var old_strip := Rect2()
	for strip: Rect2 in legacy.passages:
		if strip.position.y == y and foot.x >= strip.position.x and foot.x <= strip.end.x:
			old_strip = strip
			break
	check(old_strip.has_area() and old_strip.end.x == room.ledge_at(foot).end.x, "patrol turns at same right edge")
	var crab := Node2D.new()
	crab.set_script(load("res://scripts/enemy.gd"))
	crab.room = legacy
	crab.add_child(crab.sprite)
	crab.position = foot
	crab.facing = 1
	crab._patrol(0.1)
	var old_patrol := crab.position
	var old_passages: Array[Rect2] = legacy.passages
	legacy.passages = room.ledges()
	crab.position = foot
	crab.facing = 1
	crab._patrol(0.1)
	check(crab.facing == -1 and crab.position == old_patrol, "original enemy patrol turns and moves left")
	legacy.passages = old_passages
	crab.free()
	for edge in [0.0, float(room.size.x) * 32]:
		var direction := -1.0 if edge == 0 else 1.0
		body.position = Vector2(edge - direction * 12, -42)
		body.move_and_collide(Vector2(direction * 48, 0))
		check((edge - body.position.x) * direction >= 3.9, "side boundary at %s" % edge)

func check_platform_polygon(room: Node2D, thickness: int) -> void:
	var collision := room.get_node("Collision") as TileMapLayer
	var atlas := collision.tile_set.get_source(0) as TileSetAtlasSource
	var platform := atlas.get_tile_data(Vector2i(1, 0), 0)
	var polygon := platform.get_collision_polygon_points(0, 0)
	var top: float = -room.tile_size / 2.0
	check(polygon[0].y == top and polygon[2].y == top + thickness, "platform polygon is %dpx thick from the tile top" % thickness)
	check(platform.is_collision_polygon_one_way(0, 0), "platform polygon is one-way")
