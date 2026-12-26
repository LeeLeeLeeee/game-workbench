extends SceneTree
# Draws a character that holds a status made from an effect, at the moments of input.json (status-effect.test.ts).
const Look = preload("res://addons/workbench_play/status_look.gd")

func _initialize():
	run.call_deferred()

func run():
	var input: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://input.json"))
	var texture := ImageTexture.create_from_image(Image.load_from_file("res://body.png"))
	for i in input.places.size():
		var place: Dictionary = input.places[i]
		var view := SubViewport.new()
		view.size = Vector2i(200, 200)
		view.transparent_bg = true
		view.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		root.add_child(view)
		var sprite := Sprite2D.new()
		sprite.centered = false
		sprite.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		sprite.texture = texture
		sprite.offset = Vector2(-texture.get_width() / 2.0, -texture.get_height())
		sprite.flip_h = place.flip
		sprite.scale = Vector2.ONE * place.scale
		sprite.position = Vector2(100, 150)
		view.add_child(sprite)
		var status := {"look": place.status, "at": 0, "until": 99999, "since": 0, "move": "keep"}
		if place.has("ended"): status.endedAt = place.age
		var look := Look.new()
		look.setup(sprite, {"clock": place.age, "status": status}, {"texture": texture, "rect": Rect2(Vector2.ZERO, texture.get_size()), "anchor": Vector2(texture.get_width() / 2.0, texture.get_height())})
		root.add_child(look)
		for n in 3: await process_frame
		await RenderingServer.frame_post_draw
		view.get_texture().get_image().save_png("res://picture-%d.png" % i)
		look.queue_free()
		view.queue_free()
	quit()
