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
	# The hero's hearts (W62a) sit on the screen, not in the room: the capture is compared with the app's room board.
	var life: Variant = preview.get("life")
	if life != null:
		(life.get("_hearts") as CanvasItem).visible = false
	await process_frame
	await process_frame
	# The camera goes up when the hero's head leaves the room (HeadRoom); the app's board has no camera, so put it back.
	var camera := root.get_camera_2d()
	if camera != null and camera.offset.y < 0.0:
		for child in preview.get_children():
			if child.get("camera") == camera:
				child.set_process(false)
		camera.offset.y = 0.0
		camera.force_update_scroll()
	await RenderingServer.frame_post_draw
	var image := root.get_texture().get_image()
	var saved := image.save_png(args[1])
	if saved != OK or args.size() < 3:
		quit(saved)
		return
	var player := preview.get("player") as Node2D
	var label := preview.get("exit_label") as Label
	if player == null or label == null:
		quit(ERR_DOES_NOT_EXIST)
		return
	var start := player.position
	var key := InputEventKey.new()
	key.physical_keycode = KEY_RIGHT
	key.pressed = true
	Input.parse_input_event(key)
	Input.flush_buffered_events()
	var reached_exit := false
	var deadline := Time.get_ticks_msec() + 1500
	while Time.get_ticks_msec() < deadline:
		await process_frame
		if label.text == args[2]:
			reached_exit = true
		if reached_exit and label.text.is_empty() and player.position.x > start.x + 32.0:
			quit()
			return
	push_error("The player did not walk through the exit")
	quit(ERR_CANT_CONNECT)
