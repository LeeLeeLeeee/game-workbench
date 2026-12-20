extends SceneTree

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	var room = preload("res://map.gd").new()
	root.add_child(room)
	if not room.open("res://", {"asset_root": "res://", "outside_floor": false}):
		quit(1)
		return
	var water := room.get_node("Prop0") as Sprite2D
	var torch := room.get_node("Prop1") as Sprite2D
	var still := room.get_node("Prop2") as Sprite2D
	var broken := room.get_node("Prop3") as Sprite2D
	var water_raise := water.get_node_or_null("Raise") as Node2D
	var torch_raise := torch.get_node_or_null("Raise") as Node2D
	if water_raise == null or torch_raise == null:
		quit(2)
		return
	var flow := water_raise.get_child(0) as AnimatedSprite2D
	var spray := water_raise.get_child(1) as AnimatedSprite2D
	var start := [flow.frame, spray.frame]
	var observed := [[], []]
	for frame in 24:
		for index in 2:
			var current := flow.frame if index == 0 else spray.frame
			if current not in observed[index]:
				observed[index].append(current)
		await process_frame
	var material := spray.material as CanvasItemMaterial
	var third := flow.sprite_frames.get_frame_texture(&"default", 2) as AtlasTexture
	var bounds: Rect2 = room.camera_bounds(Vector2(48, 32))
	var ground_foot: Vector2 = room.cell_center(Vector2i(1, 0)) + Vector2(0, room.tile_size / 4.0)
	var output := {
		"torchRaise": absf(torch_raise.position.y),
		"loop": [flow.frame == start[0], spray.frame == start[1]],
		"sequences": observed,
		"atlasSecondRow": third.region == Rect2(0, 24, 36, 24),
		"additive": material.blend_mode == CanvasItemMaterial.BLEND_MODE_ADD and material.light_mode == CanvasItemMaterial.LIGHT_MODE_UNSHADED,
		"normal": flow.material == null,
		"firstCutAlpha": water.self_modulate.a,
		"staticFirstCut": still.self_modulate.a == 1 and still.get_node_or_null("Raise") == null,
		"brokenFirstCut": broken.self_modulate.a == 1 and broken.get_node_or_null("Raise") == null,
		"sameHeight": is_equal_approx(torch_raise.position.y + torch_raise.get_child(0).position.y, torch.offset.y - 24),
		# One level is the map's heightStep (W99 g3): the sort share is half of it, the layers reach up the level and its share.
		"sameSortPosition": room.y_sort_enabled and not torch.y_sort_enabled and torch.position.y == ground_foot.y + room._height_step * 0.5,
		"bounds": bounds.position.x <= -24 and bounds.position.y < -24 - room._height_step * 1.5,
		"brightness": room.get_node("Brightness").color.r as float
	}
	output.brightness = snappedf(output.brightness, 0.01)
	print("PROP_LAYERS:" + JSON.stringify(output))
	quit()
