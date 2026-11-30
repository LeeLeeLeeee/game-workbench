extends SceneTree

func _initialize() -> void:
	call_deferred("_capture")

func _capture() -> void:
	var args := OS.get_cmdline_user_args()
	var scene := load(args[0]) as PackedScene
	if scene == null:
		quit(ERR_CANT_OPEN)
		return
	var preview := scene.instantiate()
	# Compare the same room coordinates as the app's full-room board.
	preview.camera_mode = 0
	root.add_child(preview)
	await process_frame
	await process_frame
	await RenderingServer.frame_post_draw
	var image := root.get_texture().get_image()
	quit(image.save_png(args[1]))
