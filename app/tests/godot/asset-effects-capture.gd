extends SceneTree

func _initialize():
	capture.call_deferred()

func capture():
	var viewport := SubViewport.new()
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(viewport)
	RenderingServer.set_default_clear_color(Color.BLACK)
	for sample in JSON.parse_string(FileAccess.get_file_as_string("res://samples.json")):
		var texture := ImageTexture.create_from_image(Image.load_from_file(sample.source))
		var node: Node2D
		var size := Vector2(texture.get_width() / sample.frames, texture.get_height())
		var origin := Vector2(sample.pad, sample.pad)
		if sample.has("rectScale"):
			# Restore the source pixel grid after drawing at a different local size.
			node = Node2D.new()
			node.scale = Vector2.ONE / sample.rectScale
			node.draw.connect(func():
				node.draw_texture_rect_region(texture, Rect2(Vector2.ZERO, size * sample.rectScale),
					Rect2(Vector2(sample.frame * size.x, 0), size)))
		elif sample.get("animated", false):
			var atlas := AtlasTexture.new()
			atlas.atlas = texture
			var trim := Vector2(sample.get("trimLeft", 0), 0)
			atlas.region = Rect2(Vector2(sample.frame * size.x, 0) + trim, size - trim)
			atlas.margin = Rect2(trim, trim)
			var animated := AnimatedSprite2D.new()
			animated.sprite_frames = SpriteFrames.new()
			animated.sprite_frames.add_frame("default", atlas)
			animated.flip_h = sample.flipH
			animated.flip_v = sample.flipV
			animated.offset = Vector2(11, -3)
			origin += size / 2 - animated.offset
			node = animated
		else:
			var sprite := Sprite2D.new()
			sprite.texture = texture
			sprite.hframes = sample.frames
			sprite.frame = sample.frame
			sprite.centered = false
			sprite.flip_h = sample.get("flipH", false)
			sprite.flip_v = sample.get("flipV", false)
			node = sprite
		node.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		node.scale *= sample.scale
		node.position = origin * sample.scale
		node.material = load(sample.material).duplicate()
		if sample.get("rectScale", 1) > 1:
			node.material.set_shader_parameter("fx_rect_scale", Vector2.ONE * sample.rectScale)
		node.material.set_shader_parameter("fx_clock", sample.seconds)
		viewport.size = Vector2i(sample.width, sample.height)
		viewport.add_child(node)
		await RenderingServer.frame_post_draw
		await RenderingServer.frame_post_draw
		if viewport.get_texture().get_image().save_png(sample.output) != OK:
			quit(1)
			return
		node.free()
	quit()
