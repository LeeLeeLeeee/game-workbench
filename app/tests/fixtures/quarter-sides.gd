extends SceneTree

func _initialize() -> void:
	call_deferred("_check")

func _actor(room: Node2D, foot: Vector2, offset: Vector2, path: String) -> Node2D:
	var actor := Node2D.new()
	actor.position = foot
	var picture := Sprite2D.new()
	picture.texture = ImageTexture.create_from_image(Image.load_from_file(path))
	picture.centered = false
	picture.position = offset
	actor.add_child(picture)
	room.add_actor(actor, -1, picture)
	return actor

func _check() -> void:
	var output := {}
	for label: String in ["curved", "thin", "thick", "along", "cross", "lip", "mixed", "soil", "tint"]:
		var step := label in ["along", "cross", "lip", "mixed", "soil", "tint"]
		var flat := label == "curved" or step
		var viewport := SubViewport.new()
		viewport.size = Vector2i(256, 128 if label in ["soil", "tint"] else 136) if step else Vector2i(24, 15 if flat else 30)
		viewport.transparent_bg = true
		viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		root.add_child(viewport)
		var room := preload("res://map.gd").new()
		room.position = Vector2(0, 0 if flat else 12)
		viewport.add_child(room)
		var folder := "res://" + label
		if not room.open(folder, {"outside_floor": false, "asset_root": "res://assets", "silhouettes": false}) or not room.problems.is_empty():
			print(room.problems)
			quit(1)
			return
		if not flat:
			var actor := _actor(room, Vector2(12, 10), Vector2(-2, -4), "res://actor.png")
			_actor(room, Vector2(12, 2), Vector2(0, -4), "res://raised-actor.png")
			var bands := []
			for piece in room._height_pieces:
				bands.append(piece.position.y)
			output[label] = {"wall": room._wall_pieces[0].sort_y, "actor": room._actor_sort(actor), "bands": bands}
		await process_frame
		await process_frame
		await RenderingServer.frame_post_draw
		var result := viewport.get_texture().get_image().save_png(folder.path_join("composition.png"))
		if result != OK:
			quit(result)
			return
		viewport.free()
	print("QUARTER_SIDES:" + JSON.stringify(output))
	quit()
