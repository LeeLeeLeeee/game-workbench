extends SceneTree

const ACTOR := Color("#44dbc5")
const OTHER := Color("#ffc65a")
const PROP := Color("#d44d96")
const WALL_SIDES := [Color("#909090"), Color("#7a7a7a")]
const LOW_TOP := Color("#a8a8a8")
const ORIGIN := Vector2(112, 96)

var room: Node2D
var hero: Sprite2D
var status: Label
var capture_dir := ""
var failures := 0
var exited := false

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var args := OS.get_cmdline_user_args()
	capture_dir = args[0] if not args.is_empty() else ""
	var loader := load("res://addons/workbench_play/map.gd") as GDScript
	room = loader.new()
	room.position = ORIGIN
	root.add_child(room)
	root.size = Vector2i(480, 270)
	root.content_scale_size = Vector2i(480, 270)
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	RenderingServer.set_default_clear_color(Color("#20272b"))
	if not room.open("res://assets/characters/test_room"):
		quit(1)
		return
	if not room.has_node("Walls"):
		push_error("missing wall layer")
		quit(1)
		return
	hero = actor(ACTOR)
	room.add_actor(hero)
	hero.position = room.cell_center(Vector2i(4, 4))
	room.set_exit_open("door", true)
	status = Label.new()
	status.position = Vector2(16, 224)
	status.add_theme_font_size_override("font_size", 14)
	root.add_child(status)
	status.text = "Arrow keys   Move to the open doorway"
	if capture_dir.is_empty():
		return
	layout_checks()
	if capture_dir != "--layout":
		await capture_checks()
	check(room.open("res://assets/characters/test_room", {"shadows": false}), "reopen room with shadows disabled")
	check(not room.has_node("Shadows"), "no shadow layer with opt-out")
	print("wall room: %d failures" % failures)
	quit(1 if failures else 0)

func _process(delta: float) -> bool:
	if hero and capture_dir.is_empty():
		move(delta)
	if Input.is_action_just_pressed("ui_cancel"):
		quit()
	return false

func move(delta: float) -> void:
	if exited:
		return
	var direction := Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
	var next := hero.position + direction * 60 * delta
	if room.pass_at(room.cell_at(next)) == "walk":
		hero.position = next
	if room.exit_at(hero.position) == "door":
		exited = true
		status.text = "Exit reached"

func actor(ink: Color) -> Sprite2D:
	var img := Image.create_empty(24, 40, false, Image.FORMAT_RGBA8)
	img.fill_rect(Rect2i(5, 0, 14, 10), ink)
	img.fill_rect(Rect2i(0, 10, 24, 18), ink)
	img.fill_rect(Rect2i(5, 28, 5, 12), ink)
	img.fill_rect(Rect2i(14, 28, 5, 12), ink)
	var sprite := Sprite2D.new()
	sprite.texture = ImageTexture.create_from_image(img)
	sprite.centered = false
	sprite.offset = Vector2(-12, -40)
	return sprite

func check(ok: bool, reason: String) -> void:
	if not ok:
		failures += 1
		push_error(reason)

func image(label: String = "") -> Image:
	# The wall/actor tie deliberately puts the actor on the wall's sort point.
	if hero.visible and label != "wall-equal-y":
		check(room.pass_at(room.cell_at(hero.position)) == "walk", "walkable capture spot " + label)
	await RenderingServer.frame_post_draw
	var snapshot := root.get_texture().get_image()
	if snapshot.get_size() != Vector2i(480, 270):
		snapshot.resize(480, 270, Image.INTERPOLATE_NEAREST)
	if not label.is_empty():
		check(snapshot.save_png(capture_dir.path_join(label + ".png")) == OK, "save " + label)
	return snapshot

func pixel(snapshot: Image, at: Vector2) -> Color:
	var p := Vector2i(ORIGIN + at)
	return snapshot.get_pixelv(p)

func low_wall_behind() -> Vector2:
	return room.cell_center(Vector2i(5, 4)) + Vector2(7, 1)

func low_wall_front() -> Vector2:
	return room.cell_center(Vector2i(7, 4)) + Vector2(-10, -1)

func layout_checks() -> void:
	var behind_cell: Vector2i = room.cell_at(low_wall_behind())
	var front_cell: Vector2i = room.cell_at(low_wall_front())
	check(behind_cell == Vector2i(5, 4) and room.pass_at(behind_cell) == "walk", "low wall behind spot is in walkable cell (5, 4)")
	check(front_cell == Vector2i(7, 4) and room.pass_at(front_cell) == "walk", "low wall front spot is in walkable cell (7, 4)")
	var walls := room.get_node("Walls") as TileMapLayer
	var shadows := room.get_node("Shadows") as Node2D
	check(room.get_node("Ground").z_index < shadows.z_index and shadows.z_index < walls.z_index
		and shadows.z_index < room.get_node("Prop0").z_index and shadows.z_index < hero.z_index, "shadows above ground and behind all pieces")
	check(room.y_sort_enabled and walls.y_sort_enabled and walls.visible, "visible walls sort with the room")
	check(walls.get_used_cells().size() == 20, "painted wall cells")
	for cell in walls.get_used_cells():
		check(walls.map_to_local(cell) + walls.position == room.cell_center(cell), "wall feet at cell center %s" % cell)
		check(room.pass_at(cell) == "block", "wall blocks movement %s" % cell)
	var high := Vector2i(3, 3)
	var low := Vector2i(6, 6)
	check(walls.get_cell_atlas_coords(high) == Vector2i(3, 0), "high piece number")
	check(walls.get_cell_atlas_coords(high) == walls.get_cell_atlas_coords(low), "same piece number at both heights")
	var high_atlas := walls.tile_set.get_source(walls.get_cell_source_id(high)) as TileSetAtlasSource
	var low_atlas := walls.tile_set.get_source(walls.get_cell_source_id(low)) as TileSetAtlasSource
	var high_bottom := high_atlas.texture_region_size.y / 2.0 - walls.get_cell_tile_data(high).texture_origin.y
	var low_bottom := low_atlas.texture_region_size.y / 2.0 - walls.get_cell_tile_data(low).texture_origin.y
	check(high_bottom == 8 and low_bottom == 8, "both wall textures end at the cell bottom")
	var doorway := room.get_node("door") as Sprite2D
	check(doorway.position == room.cell_center(Vector2i(4, 6)), "door feet at exit cell center")
	check(walls.get_index() < doorway.get_index(), "walls precede doorway at equal Y")
	var open_texture := doorway.texture
	room.set_exit_open("door", false)
	check(doorway.texture.get_image().get_data() != open_texture.get_image().get_data(), "open and closed doorway differ")
	room.set_exit_open("door", true)
	var prop := room.get_node("Prop0") as Sprite2D
	var earlier := actor(OTHER)
	room.add_actor(earlier, 1)
	earlier.position = prop.position
	var later := actor(ACTOR)
	room.add_actor(later, 3)
	later.position = prop.position
	check(walls.get_index() < earlier.get_index() and earlier.get_index() < prop.get_index() and prop.get_index() < later.get_index(), "equal-Y siblings follow placement order")
	room.remove_child(earlier)
	room.remove_child(later)
	earlier.queue_free()
	later.queue_free()
	hero.position = room.cell_center(Vector2i(2, 3))
	var start := hero.position
	Input.action_press("ui_right")
	Input.action_press("ui_down")
	for i in 20:
		move(1.0 / 60.0)
	Input.action_release("ui_right")
	Input.action_release("ui_down")
	check(hero.position != start and room.cell_at(hero.position) == Vector2i(2, 3), "test actor stops at blocked wall cell")
	walk_to_exit()
	exited = false

func walk_to_exit() -> void:
	hero.position = room.exit_spot("door") - Vector2(0, 12)
	Input.action_press("ui_down")
	for i in 20:
		move(1.0 / 60.0)
	Input.action_release("ui_down")
	check(exited and room.exit_at(hero.position) == "door", "walk out through doorway")

func capture_checks() -> void:
	await shadow_checks()
	hero.position = room.cell_center(Vector2i(4, 0)) + Vector2(-7, 0)
	status.text = "Behind the back wall"
	var snapshot := await image("wall-back-behind")
	check(pixel(snapshot, hero.position + Vector2(0, -18)) in [Color("#626262"), Color("#787878")], "back wall hides actor behind")
	hero.position = room.cell_center(Vector2i(4, 2)) + Vector2(7, 0)
	status.text = "In front of the back wall"
	snapshot = await image("wall-back-front")
	check(pixel(snapshot, hero.position + Vector2(0, -18)) == ACTOR, "actor visible in front of back wall")

	var center: Vector2 = room.cell_center(Vector2i(3, 3))
	var behind: Vector2 = room.cell_center(Vector2i(3, 2))
	var front: Vector2 = room.cell_center(Vector2i(4, 3))
	hero.position = behind + Vector2(-7, 0)
	status.text = "Behind the high wall"
	snapshot = await image("wall-behind")
	check(pixel(snapshot, hero.position + Vector2(0, -18)) in WALL_SIDES, "high wall hides actor behind")
	hero.position = front + Vector2(-7, 0)
	status.text = "In front of the high wall"
	snapshot = await image("wall-front")
	check(pixel(snapshot, hero.position + Vector2(0, -18)) == ACTOR, "actor in front of high wall")
	for n in [Vector2i(-1, 0), Vector2i(0, -1), Vector2i(1, 0), Vector2i(0, 1)]:
		hero.position = room.cell_center(Vector2i(3, 3) + n)
		var offset := Vector2(-8, -20) if hero.position.x > center.x else Vector2(8, -20)
		snapshot = await image()
		var visible_colors := [ACTOR] if n.x + n.y > 0 else WALL_SIDES
		check(pixel(snapshot, hero.position + offset) in visible_colors, "wall neighbour %s" % n)

	hero.position = low_wall_behind()
	status.text = "Low wall hides the feet"
	snapshot = await image("wall-low")
	check(pixel(snapshot, hero.position + Vector2(0, -34)) == ACTOR, "head over low wall")
	check(pixel(snapshot, hero.position + Vector2(0, -18)) == ACTOR, "torso over low wall")
	for x in [-5, 5]:
		check(pixel(snapshot, hero.position + Vector2(x, -2)) == LOW_TOP, "low wall hides foot at x=%d" % x)
	hero.position = low_wall_front()
	status.text = "In front of the low wall"
	snapshot = await image("wall-low-front")
	for x in [-5, 5]:
		check(pixel(snapshot, hero.position + Vector2(x, -2)) == ACTOR, "foot visible in front of low wall at x=%d" % x)

	hero.position = center
	status.text = "High wall and actor with equal feet height"
	snapshot = await image("wall-equal-y")
	var equal_actor_first := pixel(snapshot, hero.position + Vector2(0, -20)) != ACTOR
	print("equal Y, high wall in front: ", equal_actor_first)
	check(not equal_actor_first, "actor with equal feet height draws in front of wall")

	var prop_position: Vector2 = room.get_node("Prop0").position
	var earlier := actor(OTHER)
	room.add_actor(earlier, 1)
	earlier.position = prop_position - Vector2(5, 0)
	check(room.pass_at(room.cell_at(earlier.position)) == "walk", "walkable prop order capture spot")
	var later := actor(ACTOR)
	room.add_actor(later, 3)
	# This staged overlap puts actor 3 in a wall cell to test the equal-Y order.
	later.position = prop_position + Vector2(8, 0)
	hero.hide()
	status.text = "Equal feet height   Actor 1, prop 2, actor 3"
	snapshot = await image("wall-order")
	check(pixel(snapshot, prop_position + Vector2(-8, -20)) == PROP, "prop order 2 covers actor order 1")
	check(pixel(snapshot, prop_position + Vector2(8, -20)) == ACTOR, "actor order 3 covers prop order 2")
	earlier.hide()
	later.hide()
	hero.show()

	var door: Vector2 = room.exit_spot("door")
	hero.position = door - Vector2(0, 12)
	status.text = "The open doorway"
	snapshot = await image("wall-door")
	check(pixel(snapshot, door + Vector2(-14, -32)) == Color("#eeb74d"), "visible doorway")
	walk_to_exit()
	await image("wall-exit")

func shadow_checks() -> void:
	hero.position = room.cell_center(Vector2i(4, 4))
	status.text = "Ground shadows under the actor and prop"
	var prop := room.get_node("Prop0") as Sprite2D
	var original := prop.position
	prop.position = room.cell_center(Vector2i(2, 4))
	var shadows := room.get_node("Shadows") as Node2D
	var shaded := await image("wall-shadows")
	shadows.hide()
	var plain := await image()
	shadows.show()
	var ink := Color8(16, 24, 32)
	for foot in [hero.position, prop.position]:
		var sample: Vector2 = foot + Vector2(-5, 2)
		var actual := pixel(shaded, sample)
		var expected := pixel(plain, sample).lerp(ink, 96.0 / 255.0)
		var error := Vector3(actual.r - expected.r, actual.g - expected.g, actual.b - expected.b).abs()
		check(error[error.max_axis_index()] <= 1.0 / 255.0, "palette shadow at foot %s: %s, expected %s" % [foot, actual, expected])
		var outside: Vector2 = foot + Vector2(12, 2)
		check(pixel(shaded, outside) == pixel(plain, outside), "shadow stops inside the footprint")
	prop.position = original
