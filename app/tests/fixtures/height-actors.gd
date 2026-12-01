extends SceneTree
## Adds three-argument actors to a room with heights and prints where their pictures are drawn, as JSON.
## Usage: Godot --headless --path <game> --script res://height-actors.gd -- <v3 room> <v2 room>

func _initialize() -> void:
	call_deferred("_check")

## The picture's foot (the point that was its origin before lifting) and its sort point, in room coordinates. The sort
## point is the item the actor root sorts: the picture, or the loader's node it is wrapped in (W7-B1 review).
func _drawn(room: Node2D, picture: Sprite2D, offset: Vector2) -> Dictionary:
	var to_room: Transform2D = room.global_transform.affine_inverse() * picture.global_transform
	var foot := to_room * (picture.offset - offset)
	var item: Node2D = picture
	while item.get_parent().get_parent() != room:
		item = item.get_parent()
	return {"foot": [foot.x, foot.y], "sortY": (room.global_transform.affine_inverse() * item.global_transform).origin.y}

func _check() -> void:
	var args := OS.get_cmdline_user_args()
	var MapLoader = load("res://addons/workbench_play/map.gd")
	var room = MapLoader.new()
	root.add_child(room)
	var out := {"opened": room.open(args[0])}
	var texture := ImageTexture.create_from_image(Image.create(12, 24, false, Image.FORMAT_RGBA8))
	# A root at twice the size on the raised cell (3, 3): its picture is a child at scale 1.
	var big := Node2D.new()
	big.scale = Vector2(2, 2)
	big.position = room.cell_center(Vector2i(3, 3))
	var picture := Sprite2D.new()
	picture.texture = texture
	picture.centered = false
	picture.offset = Vector2(-6, -24)
	big.add_child(picture)
	room.add_actor(big, 0, picture)
	out.ground = [big.position.x, big.position.y]
	out.scaled = _drawn(room, picture, Vector2(-6, -24))
	# A root whose first sprite is a shadow and whose second is the body passed as the picture.
	var body_root := Node2D.new()
	body_root.position = room.cell_center(Vector2i(3, 2))
	var shade := Sprite2D.new()
	shade.texture = texture
	body_root.add_child(shade)
	var body := Sprite2D.new()
	body.texture = texture
	body_root.add_child(body)
	room.add_actor(body_root, 1, body)
	out.silhouetteSource = room._ghost_source(body_root) == body
	await process_frame
	# The same loader opens a room without heights, then the room with heights again.
	out.openedFlat = room.open(args[1])
	out.flat = _drawn(room, picture, Vector2(-6, -24))
	await process_frame
	out.flatAfterFrame = _drawn(room, picture, Vector2(-6, -24))
	out.reopened = room.open(args[0])
	out.raisedAgain = _drawn(room, picture, Vector2(-6, -24))
	print("RESULT " + JSON.stringify(out))
	quit()
