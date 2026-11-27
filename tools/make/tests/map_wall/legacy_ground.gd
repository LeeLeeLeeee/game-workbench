extends SceneTree

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	var mine := args[0] == "ember-miner"
	var room: Node2D
	var texture: Texture2D
	if mine:
		room = load("res://scripts/mine_room.gd").new()
		room.build("room_1")
		texture = room.ground
	else:
		room = load("res://scripts/room.gd").new()
		room.load_room("room_1")
		texture = room.ground
	var result := texture.get_image().save_png(args[1])
	room.free()
	quit(result)
