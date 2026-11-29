extends SceneTree

func _initialize() -> void:
	call_deferred("_capture")

func _capture() -> void:
	var args := OS.get_cmdline_user_args()
	var error := change_scene_to_file(args[0])
	if error != OK:
		quit(error)
		return
	await process_frame
	await process_frame
	await RenderingServer.frame_post_draw
	var image := root.get_texture().get_image()
	var saved := image.save_png(args[1])
	if saved != OK or args.size() < 3:
		quit(saved)
		return
	var scene := current_scene
	var player := scene.get("player") as Node2D
	var label := scene.get("exit_label") as Label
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
