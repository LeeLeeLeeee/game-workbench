extends SceneTree
## A game changes its picture's offset or position after add_actor (a new motion with another frame height, as the ink
## archive's play_motion does): the loader lifts from the new value instead of putting the old one back.
## Usage: Godot --headless --path <game> --script res://actor-offset.gd -- <room folder>

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	var MapLoader = load("res://addons/workbench_play/map.gd")
	var room = MapLoader.new()
	root.add_child(room)
	var opened: bool = room.open(OS.get_cmdline_user_args()[0])
	var actor := Node2D.new()
	actor.position = room.cell_center(Vector2i(7, 5))
	var picture := AnimatedSprite2D.new()
	picture.offset = Vector2(0, -10)
	actor.add_child(picture)
	room.add_actor(actor, 0, picture)
	await process_frame
	var lift: float = room.height_at(actor.position) * 1.5
	var rows := [[picture.position.y, picture.offset.y]]
	# The game's play_motion: the new motion's frames are taller, so its offset is -20.
	picture.offset = Vector2(0, -20)
	await process_frame
	await process_frame
	rows.append([picture.position.y, picture.offset.y])
	# The game moves the picture itself: its own base is 0, so a bob of 3px down sets 3.
	picture.position.y = 3
	await process_frame
	await process_frame
	rows.append([picture.position.y, picture.offset.y])
	# Off the raised floor the lift goes away and the game's last values stay.
	actor.position = room.cell_center(Vector2i(3, 9))
	await process_frame
	await process_frame
	rows.append([picture.position.y, picture.offset.y])
	print("RESULT " + JSON.stringify({"opened": opened, "lift": lift, "rows": rows}))
	quit()
