extends SceneTree

func _initialize() -> void:
	call_deferred("_check")

func _snapshot(folder: String, key: String, image: Image, origin: Vector2, sort_y: float) -> Array:
	image.save_png(folder.path_join(key + ".png"))
	return [key, origin.x, origin.y, sort_y]

func _check() -> void:
	var output := {}
	for label: String in ["flat", "thin", "thick"]:
		var room = preload("res://map.gd").new()
		root.add_child(room)
		var folder := "res://" + label
		if not room.open(folder, {"outside_floor": false, "asset_root": "res://assets", "silhouettes": false}) or not room.problems.is_empty():
			print(room.problems)
			quit(1)
			return
		var floor_sprite := room.get_node("Ground") as Sprite2D
		floor_sprite.texture.get_image().save_png(folder.path_join("ground.png"))
		var pictures := []
		for wall: Dictionary in room._wall_pieces:
			pictures.append(_snapshot(folder, "wall", wall.texture.get_image().get_region(Rect2i(wall.region)), wall.rect.position, wall.sort_y))
		for piece in room._height_pieces:
			piece._ensure()
			pictures.append(_snapshot(folder, piece.name, piece._texture.get_image(), piece._origin, piece.position.y))
		var actors := []
		for y in [9, 11]:
			var actor := Node2D.new()
			actor.position = Vector2(12, y)
			room.add_actor(actor)
			actors.append(room._actor_sort(actor))
		output[label] = {"pictures": pictures, "actors": actors, "sort": room.y_sort_enabled, "z": floor_sprite.z_index}
		room.free()
	print("QUARTER_SIDES:" + JSON.stringify(output))
	quit()
