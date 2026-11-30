extends SceneTree
## Opens a room snapshot scene, puts its player at a cell and saves the 2× follow-camera view.
func _initialize() -> void:
	call_deferred("_go")
func _go() -> void:
	var args := OS.get_cmdline_user_args()
	var preview: Node = (load(args[0]) as PackedScene).instantiate()
	root.add_child(preview)
	await process_frame
	var cell := Vector2i(int(args[2]), int(args[3]))
	preview.player.position = preview.room.cell_center(cell)
	for i in 6:
		await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(args[1])
	quit()
