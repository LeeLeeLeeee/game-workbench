extends SceneTree

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	change_scene_to_file("res://room.tscn")
	await scene_changed
	var room: Node2D = current_scene.get("room")
	var hero: Node2D = current_scene.get("player")
	var body: Node = current_scene.get("side_body")
	if body != null:
		# Hold the exact foot height during checks on a jump.
		body.set_process(false)
	var objects: Node = current_scene.get("objects")
	var padded: Node2D = room.get_node("padded")
	var small: Node2D = room.get_node("small")
	var anchors := []
	for item: Node2D in [padded, small]:
		var picture: Node2D = item if item is Sprite2D else item.find_children("*", "Sprite2D", true, false)[0]
		anchors.append([item.position.x, item.position.y, room.to_local(picture.global_position).y])
	print("PICKUP_ANCHORS " + JSON.stringify(anchors))
	var axis := Vector2.DOWN
	if room.view == "side":
		axis = Vector2.RIGHT
	elif room.view == "quarter":
		# Projection of one unprojected pixel along a tile axis.
		axis = Vector2(0.5, 0.25)
	var positions: Array[Vector2] = [
		hero.position,
		padded.position + axis * 60,
		padded.position + axis * 17,
		padded.position + axis * 16,
		small.position + axis * 17,
		small.position + axis * 16,
	]
	if room.view == "side":
		positions.insert(3, padded.position + Vector2.UP * 17)
	var counts := []
	for at in positions:
		hero.position = at
		for frame in (26 if counts.is_empty() else 3):
			await physics_frame
		counts.append(objects.get("_taken"))
	print("PICKUP_RADIUS " + JSON.stringify(counts))
	quit()
