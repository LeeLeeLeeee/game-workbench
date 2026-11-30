extends SceneTree
## Opens a room snapshot scene as it is (actors where map.json puts them) and saves the 2× follow-camera view.
func _initialize() -> void:
	call_deferred("_go")
func _go() -> void:
	var args := OS.get_cmdline_user_args()
	root.add_child((load(args[0]) as PackedScene).instantiate())
	for i in 6:
		await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(args[1])
	quit()
