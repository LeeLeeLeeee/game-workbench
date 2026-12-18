extends SceneTree

const Room := preload("res://map.gd")

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	var args := OS.get_cmdline_user_args()
	var capture := args.has("capture")
	var layered := args.has("layers")
	for label in ["h1", "h2", "quarter"]:
		var viewport := SubViewport.new()
		viewport.size = Vector2i(160, 192)
		viewport.transparent_bg = true
		viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		root.add_child(viewport)
		var room := Room.new()
		room.position.y = 32
		viewport.add_child(room)
		var folder: String = "res://" + label
		var assets := "res://assets" if label == "quarter" else folder.path_join("assets")
		if not room.open(folder, {"asset_root": assets, "outside_floor": false, "shadows": false}):
			quit(1)
			return
		var walls := room.get_node("Walls") as TileMapLayer
		if label != "quarter":
			if walls.get_used_cells().size() != 14 or walls.get_cell_source_id(Vector2i(2, 2)) != -1:
				push_error("Expected 14 drawn top-down walls and one hidden wall")
				quit(1)
				return
			if room.get_node("Collision").get_cell_source_id(Vector2i(2, 2)) == -1 or room.can_move(Vector2(48, 80), Vector2(80, 80)):
				push_error("Hidden wall must still block movement and physics")
				quit(1)
				return
			# TileMapLayer registers shapes in a deferred update before the first physics tick.
			await process_frame
			await physics_frame
			await physics_frame
			var query := PhysicsPointQueryParameters2D.new()
			query.position = Vector2(80, 112)
			if viewport.world_2d.direct_space_state.intersect_point(query).is_empty():
				push_error("Hidden wall lacks a physics collider")
				quit(1)
				return
			if room.camera_bounds(Vector2(160, 160)).position.y != (-1 if label == "h2" else 32):
				push_error("Camera bounds must include raised north walls")
				quit(1)
				return
			_add_actor(room, Vector2(48, 42))
			_add_actor(room, Vector2(112, 135))
			# In the south half of the north doorway, the actor overlaps both neighboring front faces.
			_add_actor(room, Vector2(80, 24))
			room.set_exit_open("north", true)
		var side := room.get_node("side") as Sprite2D
		var state_frames := ["closed", "open", "locked", "open"]
		for state: String in state_frames:
			if state == "locked":
				room._exits.side.data.opens = "key"
			room.set_exit_open("side", state == "open")
			var expected: String = room._exits.side.data.get("openFrame" if state == "open" else "frame")
			if state == "locked":
				expected = room._exits.side.data.lockedFrame
			var prop := room._read(assets.path_join("%s/prop.json" % expected))
			var offset := Vector2(0, 16) if label != "quarter" else Vector2.ZERO
			var expected_offset := offset - Vector2(side.texture.get_width() - prop.anchor[0], prop.anchor[1])
			var expected_pixel := room._texture(assets.path_join("%s/%s.png" % [expected, expected])).get_image().get_data()
			if not side.flip_h or side.offset != expected_offset or side.texture.get_image().get_data() != expected_pixel:
				push_error("Exit %s %s needs its mirrored image at the original anchor" % [label, state])
				quit(1)
				return
			if layered:
				var artwork := side.get_node_or_null("Raise") as Node2D
				if artwork == null or artwork.get_child_count() != 1 or side.self_modulate.a != 0.0:
					push_error("Expected one visible artwork layer for %s %s" % [label, state])
					quit(1)
					return
				var layer := artwork.get_child(0) as Node2D
				var corner := offset + Vector2(prop.anchor[0] - 2, 8 - prop.anchor[1])
				if layer.to_global(Vector2.ZERO) != side.to_global(corner) or layer.to_global(Vector2(6, 0)) != side.to_global(corner - Vector2(6, 0)):
					push_error("Layer of %s %s needs its image mirrored about the original anchor" % [label, state])
					quit(1)
					return
			if label == "quarter":
				var light_at := side.position + offset + Vector2(prop.anchor[0] - prop.light.at[0], prop.light.at[1] - prop.anchor[1])
				if room._exits.side.light.position != light_at:
					push_error("Mirrored door light must move with the image")
					quit(1)
					return
			if capture:
				await process_frame
				await RenderingServer.frame_post_draw
				var result := viewport.get_texture().get_image().save_png(folder.path_join(state + ".png"))
				if result != OK:
					quit(result)
					return
		viewport.free()
	print("TOP_WALLS_OK")
	quit()

func _add_actor(room: Node2D, foot: Vector2) -> void:
	var actor := Node2D.new()
	actor.position = foot
	var sprite := Sprite2D.new()
	sprite.texture = room._texture("res://actor.png")
	sprite.centered = false
	sprite.offset = Vector2(-22, -24)
	actor.add_child(sprite)
	room.add_actor(actor, -1, sprite)
