extends SceneTree
## W60g (tests/godot/room-hazards.test.ts): hazard cells, tall blocking props, enemies on the floor, shots in walls and
## exits in a room seen from above.

const HALL := "res://generated/rooms/hall/published.tscn"

func _initialize() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _at(node: Node2D) -> Array:
	return [roundi(node.position.x), roundi(node.position.y)]

func _at_point(at: Vector2) -> Array:
	return [roundi(at.x), roundi(at.y)]

## The picture's colour Godot draws at a room point: through the sprite's own transform (a negative x scale mirrors it)
## to the texture pixel under it. Headless runs render nothing, so this reads the drawing from the node.
func _drawn(sprite: Sprite2D, to_room: Transform2D, at: Vector2) -> String:
	var local := (to_room * sprite.get_global_transform()).affine_inverse() * at - sprite.offset
	return sprite.texture.get_image().get_pixelv(Vector2i(local.floor())).to_html(false)

func _run() -> void:
	root.size = Vector2i(640, 360)
	change_scene_to_file("res://rooms/side/room.tscn")
	await scene_changed
	await _frames(3)
	var side := current_scene
	var room: Node2D = side.get("room")
	var hero := side.get("player") as Node2D
	var result := {
		"hazard_walk": room.pass_at(Vector2i(10, 3)) == "walk" and room.hazard_at(Vector2i(10, 3)),
		"door": [room.pass_at(Vector2i(20, 0)), room.pass_at(Vector2i(20, 1)), room.pass_at(Vector2i(20, 2)), room.pass_at(Vector2i(20, 3))],
		"post": [room.pass_at(Vector2i(22, 0)), room.pass_at(Vector2i(22, 1)), room.pass_at(Vector2i(22, 2)), room.pass_at(Vector2i(22, 3))],
		"door_mirrored": (room.find_child("Prop0", true, false) as Sprite2D).scale.x < 0.0,
	}
	# W60e: a link that names only the room tells the player instead of leaving.
	var links: Node = side.get("links")
	links.call("_follow", "", {"room": "bell", "roomTitle": "종탑"})
	result.waiting_notice = links.get("_notice")
	hero.position = Vector2(168, 64)
	side.get("side_body").set("velocity", Vector2.ZERO)
	await _frames(3)
	result.side_back = _at(hero)
	await _frames(60)
	var fight: Node = side.get("fight")
	result.enemy_feet = roundi(fight.get("enemies")[0].node.position.y)
	var play: Node2D = fight.get("player_play")
	result.shot_in_wall = play != null and play.blocked(200.0, 88.0, 4.0)
	result.shot_in_air = play != null and play.blocked(200.0, 30.0, 4.0)
	# W60g review 2: a shot made at the feet sits on the floor's top edge, which is not inside the floor.
	result.shot_on_floor = play != null and play.blocked(200.0, 64.0, 4.0)
	result.fight_ready = play != null
	# W60g review 3: a return spot in a hazard moves to the nearest safe floor (here the start is the same hazard).
	result.side_safe = _at_point(room.safe_spot(Vector2(168, 64), Vector2(168, 64)))
	if OS.get_environment("ROOM_HAZARDS_SIDE_ONLY") == "1":
		print("ROOM_HAZARDS " + JSON.stringify(result))
		quit()
		return

	change_scene_to_file("res://rooms/top/room.tscn")
	await scene_changed
	await _frames(3)
	var top := current_scene
	var walker := top.get("player") as Node2D
	walker.position = Vector2(40, 72)
	await _frames(2)
	result.top_back = _at(walker)
	var hazard: Vector2 = top.get("room").cell_center(Vector2i(2, 4))
	# The player can walk into the hazard. A pursuer goes around it and can leave if pushed into it.
	var floor_map: Node2D = top.get("room")
	var west := Vector2(24, 72)
	var east := Vector2(56, 72)
	result.hazard_crossing = floor_map.can_move(west, east)
	result.pursuit = _at_point(floor_map.next_step(west, east, true))
	result.pushed = _at_point(floor_map.next_step(hazard, east, true))
	result.top_safe_start = _at_point(top.get("room").safe_spot(hazard, Vector2(72, 72)))
	result.top_safe_near = _at_point(top.get("room").safe_spot(hazard, hazard))
	var objects: Node = top.get("objects")
	var ice: Sprite2D = floor_map.placed_prop(0).sprite
	var picture := ice.texture
	walker.position = floor_map.cell_center(Vector2i(6, 3))
	objects._elapsed = 1.9
	await _frames(2)
	result.warned = ice.modulate != Color.WHITE and not floor_map.hazard_at(Vector2i(3, 3))
	var clock: float = objects._elapsed
	paused = true
	await _frames(6)
	result.clock_stopped = objects._elapsed == clock
	paused = false
	await _frames(8)
	result.changed = ice.modulate == Color.WHITE and ice.texture != picture and floor_map.hazard_at(Vector2i(3, 3)) and floor_map.hazard_at(Vector2i(5, 3))
	result.waited = floor_map.pass_at(Vector2i(6, 3))
	walker.position = Vector2(72, 72)
	await _frames(2)
	result.closed = floor_map.pass_at(Vector2i(6, 3))
	var up := InputEventKey.new()
	up.physical_keycode = KEY_UP
	up.pressed = true
	Input.parse_input_event(up)
	# Take a step on ice, release, then interrupt the glide as a conversation would.
	Input.flush_buffered_events()
	top._process(0.05)
	up.pressed = false
	Input.parse_input_event(up)
	Input.flush_buffered_events()
	var before := walker.position
	top._process(0.05)
	result.coast = walker.position.y < before.y
	paused = true
	paused = false
	before = walker.position
	top._process(0.05)
	result.stopped = walker.position == before
	up.pressed = true
	Input.parse_input_event(up)
	for i in 200:
		await process_frame
		if current_scene != null and current_scene != top and current_scene.scene_file_path == HALL:
			break
	up.pressed = false
	Input.parse_input_event(up)
	result.arrived = current_scene != null and current_scene.scene_file_path == HALL
	if result.arrived:
		await _frames(3)
		var hall: Node2D = current_scene.get("room")
		var cell: Vector2i = hall.cell_at(current_scene.get("player").position)
		result.arrived_still = current_scene.get("_ice_velocity") == Vector2.ZERO
		result.arrived_cell = [cell.x, cell.y]
	# R1e: a lamp facing left in a quarter room, its picture and light in room pixels.
	change_scene_to_file("res://rooms/quarter/room.tscn")
	await scene_changed
	await _frames(3)
	var quarter: Node2D = current_scene.get("room")
	var lamp := quarter.find_child("Prop0", true, false) as Sprite2D
	var light := quarter.find_child("Light", true, false) as Node2D
	var to_room := quarter.get_global_transform().affine_inverse()
	var box := to_room * lamp.get_global_transform() * lamp.get_rect()
	result.lamp = {"foot": _at_point(to_room * lamp.global_position), "picture": [roundi(box.position.x), roundi(box.end.x), roundi(box.position.y)],
		"light": _at_point(to_room * light.global_position) if light != null else null,
		"drawn": [_drawn(lamp, to_room, Vector2(100.5, 50.5)), _drawn(lamp, to_room, Vector2(139.5, 50.5))]}
	print("ROOM_HAZARDS " + JSON.stringify(result))
	quit()
