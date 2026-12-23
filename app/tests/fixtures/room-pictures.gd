extends SceneTree
## Captures a room from several camera corners, for pictures that move on their own.
## Usage: -- <scene> <output prefix> <x,x,…>  writes <prefix><index>.png and prints {"zoom": the camera's own}.

func _initialize() -> void:
	call_deferred("_capture")

func _capture() -> void:
	var args := OS.get_cmdline_user_args()
	var preview: Node = (load(args[0]) as PackedScene).instantiate()
	root.add_child(preview)
	await process_frame
	await process_frame
	var camera := root.get_camera_2d()
	print(JSON.stringify({"zoom": camera.zoom.x}))
	preview.process_mode = Node.PROCESS_MODE_DISABLED
	var pictures: Node = preview.room.get_node_or_null("Pictures")
	if pictures != null:
		pictures.process_mode = Node.PROCESS_MODE_ALWAYS
	camera.zoom = Vector2.ONE
	camera.anchor_mode = Camera2D.ANCHOR_MODE_FIXED_TOP_LEFT
	camera.limit_enabled = false
	var corners := args[2].split(",")
	for index in corners.size():
		camera.global_position = Vector2(float(corners[index]), 0)
		camera.force_update_scroll()
		await process_frame
		await process_frame
		await RenderingServer.frame_post_draw
		root.get_texture().get_image().save_png("%s%d.png" % [args[1], index])
	quit()
