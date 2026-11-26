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
		if sample.get("half_rect", false):
			# sprite-lab's arena draws a cell into a half-sized rect. A 2x node transform
			# restores the original pixel grid so both backends can be compared directly.
			node = Node2D.new()
			var size := Vector2(texture.get_width() / sample.frames, texture.get_height())
			node.scale = Vector2(2, 2)
			node.draw.connect(func():
				node.draw_texture_rect_region(texture, Rect2(Vector2.ZERO, size / 2),
					Rect2(Vector2(sample.frame * size.x, 0), size)))
		else:
			var sprite := Sprite2D.new()
			sprite.texture = texture
			sprite.hframes = sample.frames
			sprite.frame = sample.frame
			sprite.centered = false
			sprite.flip_h = sample.get("flip", false)
			node = sprite
		node.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		node.position = Vector2(sample.pad, sample.pad)
		node.material = load(sample.material)
		node.material.set_shader_parameter("fx_clock", sample.seconds)
		if sample.get("half_rect", false):
			node.material.set_shader_parameter("fx_rect_scale", Vector2(0.5, 0.5))
		if sample.get("flip", false):
			node.material.set_shader_parameter("fx_rect_scale", Vector2(-1, 1))
		viewport.size = Vector2i(sample.width, sample.height)
		viewport.add_child(node)
		await RenderingServer.frame_post_draw
		await RenderingServer.frame_post_draw
		if viewport.get_texture().get_image().save_png(sample.output) != OK:
			quit(1)
			return
		node.free()
	quit()
