extends SceneTree

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	var room = preload("res://map.gd").new()
	root.add_child(room)
	if not room.open("res://animated", {"outside_floor": false}):
		quit(1)
		return
	var floor_sprite := room.get_node("Ground") as Node2D
	var motion := room.get_node_or_null("GroundMotion") as Node2D
	var shadows := room.get_node("Shadows") as Node2D
	if motion == null:
		print(room.problems)
		quit(2)
		return
	var output := {
		"order": [floor_sprite.z_index, motion.z_index, shadows.z_index,
			floor_sprite.get_index() + 1 == motion.get_index(), motion.get_index() < shadows.get_index()],
		"positions": [], "samples": []
	}
	for group: Dictionary in motion.get("groups"):
		var positions: Array = []
		for place: Vector3i in group.positions:
			positions.append([place.x, place.y, place.z])
		output.positions.append(positions)
	for i in 36:
		var groups: Array = motion.get("groups")
		output.samples.append({"elapsed": motion.get("elapsed_ms"), "cuts": groups.map(func(group: Dictionary) -> int: return group.cut)})
		await process_frame
	for name in ["still", "version", "extent", "unlisted", "timing", "rows", "places", "short", "missing"]:
		var opened: bool = room.open("res://" + name, {"outside_floor": false})
		output[name] = [opened, room.has_node("GroundMotion"), room.has_node("Ground"), room.problems.duplicate()]
	print("GROUND_MOTION:" + JSON.stringify(output))
	quit()
