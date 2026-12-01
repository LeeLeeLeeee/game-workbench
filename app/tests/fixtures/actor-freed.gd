extends SceneTree
## A game frees actors it put in the room (an enemy dies): the loader drops their silhouette, shadow and lift
## without script errors. Usage: Godot --headless --path <game> --script res://actor-freed.gd -- <room folder>

func _initialize() -> void:
	call_deferred("_check")

func _sprite() -> Sprite2D:
	var picture := Sprite2D.new()
	picture.texture = ImageTexture.create_from_image(Image.create(4, 8, false, Image.FORMAT_RGBA8))
	return picture

func _check() -> void:
	var MapLoader = load("res://addons/workbench_play/map.gd")
	var room = MapLoader.new()
	root.add_child(room)
	var args := OS.get_cmdline_user_args()
	# "flat": a room opened without shadows (and, from the spec, without heights), where nothing else tidies the lists.
	var opened: bool = room.open(args[0], {"shadows": not (args.size() > 1 and args[1] == "flat")})
	var plain := _sprite()
	plain.position = room.cell_center(Vector2i(10, 5))
	room.add_actor(plain)
	var lifted := Node2D.new()
	lifted.position = room.cell_center(Vector2i(7, 5))
	var picture := _sprite()
	lifted.add_child(picture)
	room.add_actor(lifted, 0, picture)
	for i in 3:
		await process_frame
	plain.queue_free()
	lifted.queue_free()
	for i in 3:
		await process_frame
	# The lists are read before _shadow_casters(), which tidies them itself (W7-B0 astra review P3-4).
	print("RESULT " + JSON.stringify({"opened": opened, "ghosts": room._ghosts.size(), "lifted": room._lifted.size(),
		"actors": room._actors.size(), "shadow_nodes": room._shadow_nodes.size(), "casters": room._shadow_casters().size()}))
	quit()
