extends SceneTree

func _initialize():
	capture.call_deferred()

func capture():
	var viewport := SubViewport.new()
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(viewport)
	RenderingServer.set_default_clear_color(Color.BLACK)
	for sample in JSON.parse_string(FileAccess.get_file_as_string("res://samples.json")):
		var sprite := Sprite2D.new()
		sprite.texture = ImageTexture.create_from_image(Image.load_from_file(sample.source))
		sprite.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		sprite.hframes = sample.frames
		sprite.frame = sample.frame
		sprite.centered = false
		sprite.position = Vector2(sample.pad, sample.pad)
		sprite.material = load(sample.material)
		sprite.material.set_shader_parameter("fx_clock", sample.seconds)
		viewport.size = Vector2i(sample.width, sample.height)
		viewport.add_child(sprite)
		await RenderingServer.frame_post_draw
		await RenderingServer.frame_post_draw
		if viewport.get_texture().get_image().save_png(sample.output) != OK:
			quit(1)
			return
		sprite.free()
	quit()
