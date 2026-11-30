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
	var opened: bool = room.open(OS.get_cmdline_user_args()[0])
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
	print("RESULT " + JSON.stringify({"opened": opened, "ghosts": room._ghosts.size(), "lifted": room._lifted.size(),
		"casters": room._shadow_casters().size()}))
	quit()
