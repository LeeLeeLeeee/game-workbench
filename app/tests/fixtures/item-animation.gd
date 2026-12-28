extends SceneTree
## tests/godot/item-animation.test.ts: which cut each placed item shows, sampled every 10 ms of play from its first frame.

func _initialize() -> void:
	call_deferred("_run")

func _picture(node: Node) -> Sprite2D:
	return node if node is Sprite2D else node.find_children("*", "Sprite2D", true, false)[0]

func _run() -> void:
	change_scene_to_file("res://room.tscn")
	await scene_changed
	var room: Node2D = current_scene.get("room")
	var objects: Node = current_scene.get("objects")
	var result := {}
	for name: String in ["loop", "once", "still", "broken"]:
		var sprite := _picture(room.get_node(name))
		var player := sprite.get_node_or_null("ItemAnimation")
		result[name] = {"plays": player != null, "size": [sprite.get_rect().size.x, sprite.get_rect().size.y], "offset": [sprite.offset.x, sprite.offset.y], "cuts": []}
		if player != null:
			# From the start, whatever the scene change took.
			player._cut = 0
			player._ms = 0.0
			player.set_process(false)
			sprite.texture = player.cuts[0]
			for step in 40:
				result[name].cuts.append(int((sprite.texture as AtlasTexture).region.position.x / 16.0))
				player._process(0.01)
			player.set_process(true)
	var smooth := _picture(room.get_node("smooth"))
	var icon: Sprite2D = objects._item_sprite({"asset": "smooth", "at": [0, 0], "still": true}, objects.item_assets.smooth)
	result.smooth = [smooth.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS,
		smooth.get_node("ItemAnimation").cuts.all(func(cut: Texture2D) -> bool: return cut.get_width() == 16 and cut.get_image().has_mipmaps()),
		icon.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS, icon.texture.get_image().has_mipmaps() and icon.get_child_count() == 0]
	icon.free()
	# It also runs by itself.
	var loop := _picture(room.get_node("loop"))
	var seen := {}
	for frame in 60:
		await process_frame
		seen[(loop.texture as AtlasTexture).region.position.x] = true
	result.runs = seen.size()
	var once := _picture(room.get_node("once"))
	result.stays = (once.texture as AtlasTexture).region.position.x
	var hero: Node2D = current_scene.get("player")
	hero.position = room.get_node("loop").position
	for frame in 5:
		await physics_frame
	result.taken = objects.get("_taken")
	print("ITEM_ANIMATION " + JSON.stringify(result))
	quit()
