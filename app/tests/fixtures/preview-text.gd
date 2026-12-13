extends SceneTree
## Runs a room preview scene, holds an arrow key for a moment and prints the preview's info line, as JSON.
## Usage: Godot --headless --path <game> --script res://preview-text.gd -- <scene> <right|none>

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	# A quiet window (QUIET_WINDOW=1) is not frame-capped: frames 0.05 ms apart walk too little to reach the next cell
	# edge, so the last frame would show no 「막힘」. Hold the key at a normal frame rate instead.
	Engine.max_fps = 60
	var args := OS.get_cmdline_user_args()
	var preview: Node = (load(args[0]) as PackedScene).instantiate()
	root.add_child(preview)
	await process_frame
	if args[1] == "right":
		var key := InputEventKey.new()
		key.physical_keycode = KEY_RIGHT
		key.pressed = true
		Input.parse_input_event(key)
		Input.flush_buffered_events()
	for i in 30:
		await process_frame
	var label := preview.get("info_label") as Label
	if label == null:
		print("RESULT " + JSON.stringify({"text": null}))
	else:
		print("RESULT " + JSON.stringify({"text": label.text, "right": label.get_global_rect().end.x,
			"screen": root.get_visible_rect().size.x, "lines": label.get_line_count()}))
	quit()
