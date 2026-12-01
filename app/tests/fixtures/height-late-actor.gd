extends SceneTree
## An actor that moves itself in its own _process up the west stair (9, 5) of the shared room, and the loader's shadow
## and lift for it at the end of each frame. Prints them as JSON.
## Usage: Godot --headless --path <game> --script res://height-late-actor.gd -- <room folder>

class Walker extends Node2D:
	func _process(_delta: float) -> void:
		position += Vector2(-2, -1)

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	var MapLoader = load("res://addons/workbench_play/map.gd")
	var room = MapLoader.new()
	root.add_child(room)
	var out := {"opened": room.open(OS.get_cmdline_user_args()[0]), "frames": []}
	var walker := Walker.new()
	walker.position = room.cell_center(Vector2i(10, 5))
	var picture := Sprite2D.new()
	picture.texture = ImageTexture.create_from_image(Image.create(4, 8, false, Image.FORMAT_RGBA8))
	walker.add_child(picture)
	room.add_actor(walker, 0, picture)
	for i in 12:
		# process_frame comes before this frame's _process calls: positions are where the last frame left them.
		await process_frame
		var feet: Array = room._casters.map(func(caster: Dictionary) -> Array: return [caster.foot.x, caster.foot.y])
		var foot := Vector2i((walker.position + Vector2(0.5, 0.5)).floor())
		out.frames.append({"actor": [foot.x, foot.y], "casters": feet, "lift": picture.global_position.y + picture.offset.y - walker.global_position.y, "height": room.height_at(walker.position)})
	print("RESULT " + JSON.stringify(out))
	quit()
