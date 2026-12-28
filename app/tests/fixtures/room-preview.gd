extends SceneTree

func _initialize() -> void:
	call_deferred("_run")

## W59a: the side camera follows the player with a whole-number zoom, showing only the room.
func _fits_room() -> bool:
	var canvas := root.get_canvas_transform()
	var visible := canvas.affine_inverse() * root.get_visible_rect()
	var zoom := canvas.get_scale().x
	return Rect2(0, 0, 1280, 192).grow(0.5).encloses(visible) and zoom >= 1.0 and is_equal_approx(zoom, roundf(zoom))

func _run() -> void:
	root.size = Vector2i(640, 360)
	var side := load("res://side/preview.tscn").instantiate() as Node2D
	root.add_child(side)
	await process_frame
	var side_player := side.get("player") as Sprite2D
	print("ACTOR_DEFAULT_FEET " + str(side_player.offset.y == -12))
	var before := _fits_room()
	root.size = Vector2i(320, 180)
	await process_frame
	print("SIDE_ROOM " + JSON.stringify([before, _fits_room()]))
	var side_room: Node2D = side.get("room")
	print("SIDE_WITHOUT_SHADOWS " + str(not side_room.has_node("Shadows")))
	side.free()

	# No player yet: the whole room fits the window, as before W59a.
	var empty := load("res://side-empty/preview.tscn").instantiate() as Node2D
	root.add_child(empty)
	var whole: Array[bool] = []
	for size in [Vector2i(640, 360), Vector2i(320, 180)]:
		root.size = size
		await process_frame
		var canvas := root.get_canvas_transform()
		var visible := root.get_visible_rect().grow(1.0)
		whole.append(visible.has_point(canvas * Vector2.ZERO) and visible.has_point(canvas * Vector2(1280, 192)))
	print("SIDE_EMPTY " + JSON.stringify(whole))
	empty.free()

	var top_down := load("res://top-down/preview.tscn").instantiate() as Node2D
	root.add_child(top_down)
	var player := top_down.get("player") as Sprite2D
	print("ACTOR_ROOM_FEET " + str(player.offset.y == -14))
	var start := player.position
	var key := InputEventKey.new()
	key.physical_keycode = KEY_RIGHT
	key.pressed = true
	Input.parse_input_event(key)
	for frame in range(5):
		await process_frame
	print("TOP_DOWN_WALK " + str(player.position.x > start.x and player.position.y == start.y))

	var top_room: Node2D = top_down.get("room")
	print("TOP_WITHOUT_SHADOWS " + str(not top_room.has_node("Shadows") and not top_room.has_node("WallFloor/WallShades")))
	# The lantern and a costume change affect neither the measured feet nor the old blocking radius.
	var pose := Image.create(80, 100, false, Image.FORMAT_RGBA8)
	pose.fill_rect(Rect2i(0, 0, 80, 75), Color.WHITE)
	for x in [26, 45, 62]:
		pose.fill_rect(Rect2i(x, 75, 14 if x == 62 else 9, 25), Color.WHITE)
	var stand := Sprite2D.new()
	stand.texture = ImageTexture.create_from_image(pose)
	stand.region_rect = Rect2(0, 0, 80, 100)
	stand.offset = Vector2(-40, -94)
	var shade := preload("res://character_shadow.gd").new()
	shade.setup(top_room, stand, false, true)
	stand.flip_h = true
	stand.texture = player.texture
	print("SMOOTH_FEET " + str(shade.radius == Vector2(20, 8) and shade.collision_radius == Vector2(30, 8)))
	var down := InputEventKey.new()
	down.physical_keycode = KEY_DOWN
	down.pressed = true
	Input.parse_input_event(down)
	Input.flush_buffered_events()
	stand.free()
	top_down.free()
	var quarter := load("res://quarter/preview.tscn").instantiate() as Node2D
	root.add_child(quarter)
	var ordinary := quarter.get("player") as Node2D
	var baked := quarter.find_child("baked", true, false)
	var shadow := &"workbench_shadow_footprint"
	var room: Node2D = quarter.get("room")
	var direct := Sprite2D.new()
	var texture := ImageTexture.create_from_image(Image.load_from_file("res://baked/actor.png"))
	texture.take_over_path("res://baked/actor.png")
	direct.texture = texture
	room.add_actor(direct)
	var lifted := Node2D.new()
	var animated := AnimatedSprite2D.new()
	var atlas := AtlasTexture.new()
	atlas.atlas = texture
	atlas.region = Rect2(0, 0, 16, 16)
	animated.sprite_frames = SpriteFrames.new()
	animated.sprite_frames.add_frame("default", atlas)
	lifted.add_child(animated)
	room.add_actor(lifted, 3, animated)
	print("ACTORS_WITHOUT_SHADOWS " + str(baked != null and ordinary != null
		and direct.get_parent() != null and lifted.get_parent() != null
		and not direct.has_meta(shadow) and not lifted.has_meta(shadow)
		and not ordinary.has_meta(shadow) and not baked.has_meta(shadow)
		and not room.has_node("Shadows") and not room.has_node("WallFloor/WallShades")))
	print("QUARTER_DEFAULT " + str(_walks_at(quarter, 1.0)))
	quarter.free()
	ProjectSettings.set_setting("workbench_movement/quarter_walk", true)
	for view in ["quarter", "top-down"]:
		var world := load("res://" + view + "/preview.tscn").instantiate() as Node2D
		root.add_child(world)
		print("WALK_" + view + " " + str(_walks_at(world, 2.0 if view == "quarter" else 1.0)))
		world.free()
	quit()

func _walks_at(world: Node2D, ratio: float) -> bool:
	var actor := world.get("player") as Node2D
	var start := actor.position
	world._process(0.05)
	var moved := actor.position - start
	return is_equal_approx(moved.x, moved.y * ratio) and is_equal_approx(moved.length(), world.get("walk_speed") * 0.05)
