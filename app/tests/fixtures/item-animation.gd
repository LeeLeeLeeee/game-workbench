extends SceneTree
## tests/godot/item-animation.test.ts: which cut each placed item shows, sampled every 10 ms of play from its first frame.

func _initialize() -> void:
	call_deferred("_run")

func _picture(node: Node) -> Sprite2D:
	return node if node is Sprite2D else node.find_children("*", "Sprite2D", true, false)[0]

func _flashes(room: Node) -> Array:
	return room.get_children().filter(func(child: Node): return child is Node2D and child.z_index == 2 and child.get_child_count() > 0 and child.get_child(0) is Sprite2D)

func _run() -> void:
	change_scene_to_file("res://room.tscn")
	await scene_changed
	var room: Node2D = current_scene.get("room")
	var objects: Node = current_scene.get("objects")
	var result := {}
	for name: String in ["loop", "once", "still", "broken"]:
		var sprite := _picture(room.get_node(name))
		var player := sprite.get_node_or_null("ItemAnimation")
		result[name] = {"plays": player != null, "size": [sprite.get_rect().size.x, sprite.get_rect().size.y], "offset": [sprite.offset.x, sprite.offset.y], "cuts": []}
		if player != null:
			# From the start, whatever the scene change took.
			player._cut = 0
			player._ms = 0.0
			player.set_process(false)
			sprite.texture = player.cuts[0]
			for step in 40:
				result[name].cuts.append(int((sprite.texture as AtlasTexture).region.position.x / 16.0))
				player._process(0.01)
			player.set_process(true)
	var smooth := _picture(room.get_node("smooth"))
	var icon: Sprite2D = objects._item_sprite({"asset": "smooth", "at": [0, 0], "still": true}, objects.item_assets.smooth)
	result.smooth = [smooth.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS,
		smooth.get_node("ItemAnimation").cuts.all(func(cut: Texture2D) -> bool: return cut.get_width() == 16 and cut.get_image().has_mipmaps()),
		icon.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS, icon.texture.get_image().has_mipmaps() and icon.get_child_count() == 0]
	icon.free()
	# It also runs by itself.
	var loop := _picture(room.get_node("loop"))
	var seen := {}
	for frame in 60:
		await process_frame
		seen[(loop.texture as AtlasTexture).region.position.x] = true
	result.runs = seen.size()
	var once := _picture(room.get_node("once"))
	result.stays = (once.texture as AtlasTexture).region.position.x
	var hero: Node2D = current_scene.get("player")
	# Floating second cut has ink from (2,1) to (10,7), not at the floor or the icon center.
	loop.get_node("ItemAnimation").set_process(false)
	loop.texture = loop.get_node("ItemAnimation").cuts[1]
	var origin := loop.to_global(Vector2(-2, -12))
	hero.position = room.get_node("loop").position
	for frame in 5:
		await physics_frame
	result.taken = objects.get("_taken")
	result.flashes = [_flashes(room).size()]
	# A character placed as an item can look left.
	var mirrored := loop.duplicate() as Sprite2D
	loop.get_parent().add_child(mirrored)
	mirrored.flip_h = true
	result.mirrored = objects._pickup_center(mirrored) == mirrored.to_global(Vector2(2, -12))
	mirrored.free()
	result.smoothCenter = objects._pickup_center(smooth) == smooth.to_global(Vector2(0, -8))
	result.atItem = not _flashes(room).is_empty() and _flashes(room)[0].global_position == origin
	for name: String in ["once", "still"]:
		hero.position = room.get_node(name).position
		for frame in 3:
			await physics_frame
		result.flashes.append(_flashes(room).size())
	for frame in 60:
		await process_frame
	result.flashes.append(_flashes(room).size())
	if room.view == "side":
		result.landings = []
		for y in [96, 64]:
			hero.position = Vector2(40, y)
			for frame in 36:
				await physics_frame
			result.landings.append(_flashes(room).size())
		result.atFeet = not _flashes(room).is_empty() and _flashes(room)[0].global_position == hero.global_position
		hero.position = Vector2(80, 128)
		hero.scale = Vector2(10, 6)
		objects.hero_top = -96
		var pickup := {"node": smooth, "sprite": smooth}
		smooth.global_position = room.to_global(Vector2(144, 128))
		var touches := func(): return objects._pickup_distance_squared(pickup, hero.position) < INF
		result.reaches = [touches.call()]
		objects._touch_pickup = true
		smooth.global_position = room.to_global(Vector2(144, 96))
		result.reaches.append(touches.call())
		room._pass[3] = "...#...."
		result.reaches.append(touches.call())
		room._pass[3] = "........"
		# A platform keeps what lies on it from below, and what hangs under it from above.
		room._pass[2] = "========"
		smooth.global_position = room.to_global(Vector2(144, 64))
		result.reaches.append(touches.call())
		hero.position.y = 64
		smooth.global_position = room.to_global(Vector2(144, 76))
		result.reaches.append(touches.call())
		hero.position.y = 128
		room._pass[2] = "........"
		smooth.global_position = room.to_global(Vector2(144, 128))
		objects._touch_pickup = false
		objects.hero_picture.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
		result.reaches.append(touches.call())
		room._pass[3] = "...#...."
		result.reaches.append(touches.call())
		room._pass[3] = "....=..."
		smooth.global_position = room.to_global(Vector2(144, 96))
		result.reaches.append(touches.call())
		smooth.global_position = room.to_global(Vector2(144, 128))
		# A landing on the goal stops the game, and its effect still plays to the end.
		current_scene.get("ending").goal = {"item": null, "count": 0, "area": [0, 0, 8, 8]}
		hero.scale = Vector2.ONE
		hero.position = Vector2(40, 64)
		for frame in 60:
			await physics_frame
			if paused:
				break
		result.landed = [paused, _flashes(room).size()]
		for frame in 60:
			await process_frame
		result.landed.append(_flashes(room).size())
	else:
		# A tall smooth picture covers the floor behind it. Only what lies at its feet is touched.
		hero.scale = Vector2(6, 12)
		objects.hero_top = -192
		objects.hero_picture.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
		var pickup := {"node": smooth, "sprite": smooth}
		result.behind = []
		for up: float in [12, 100]:
			smooth.global_position = hero.global_position + Vector2(30, -up)
			result.behind.append(objects._pickup_distance_squared(pickup, hero.position) < INF)
	print("ITEM_ANIMATION " + JSON.stringify(result))
	quit()
