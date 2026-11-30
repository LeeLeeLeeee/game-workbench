extends SceneTree
func _initialize() -> void:
	call_deferred("_go")
func _go() -> void:
	var MapLoader = load("res://addons/workbench_play/map.gd")
	var room = MapLoader.new()
	root.add_child(room)
	room.open("res://room", {"shadows": true, "silhouettes": false, "outside_floor": false})
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://room/map.json"))
	var texture := ImageTexture.create_from_image(Image.load_from_file("res://actor.png"))
	for mark: Dictionary in data.actors:
		var actor := Node2D.new()
		var picture := Sprite2D.new()
		picture.centered = false
		picture.texture = texture
		picture.offset = -Vector2(1, 3)
		actor.add_child(picture)
		actor.position = Vector2(mark.at[0], mark.at[1])
		room.add_actor(actor, int(mark.order), picture)
	var camera := Camera2D.new()
	camera.position = Vector2(448, 224) / 2.0
	root.add_child(camera)
	camera.make_current()
	for i in 4:
		await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(OS.get_cmdline_user_args()[0])
	quit()
