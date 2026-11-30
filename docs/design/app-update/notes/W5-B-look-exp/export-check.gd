extends Node

const SCENE := preload("room.tscn")

func _ready() -> void:
	check_export.call_deferred()

func check_export() -> void:
	var output := OS.get_cmdline_user_args()[0]
	var root := get_tree().root
	root.size = Vector2i(480, 270)
	root.content_scale_size = root.size
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	RenderingServer.set_default_clear_color(Color("#10121a"))
	if not OS.has_feature("template") or FileAccess.file_exists("res://palettes/game.gpl") \
			or FileAccess.file_exists("res://.workbench/settings.json"):
		push_error("Expected a packaged build without the project palette and settings")
		get_tree().quit(1)
		return
	var scene := SCENE.instantiate()
	scene.camera_mode = 0
	root.add_child(scene)
	var shadows := scene.get_node_or_null("Room/Shadows") as Node2D
	if shadows == null or not is_instance_valid(scene.player):
		push_error("The packed room did not load with shadows")
		get_tree().quit(1)
		return
	await get_tree().process_frame
	await RenderingServer.frame_post_draw
	var shaded := root.get_texture().get_image()
	shadows.hide()
	await get_tree().process_frame
	await RenderingServer.frame_post_draw
	var original := root.get_texture().get_image()
	var changed := 0
	for y in shaded.get_height():
		for x in shaded.get_width():
			if shaded.get_pixel(x, y) != original.get_pixel(x, y):
				changed += 1
	print("Packaged Archive room: ", changed, " pixels changed by palette shadows")
	get_tree().quit(0 if changed > 0 and shaded.save_png(output.path_join("export-shadows.png")) == OK else 1)
