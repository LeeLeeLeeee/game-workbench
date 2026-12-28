extends SceneTree

func _initialize() -> void:
	_check.call_deferred()

func _check() -> void:
	var room = preload("res://map.gd").new()
	root.add_child(room)
	if not room.open("res://", {"asset_root": "res://", "outside_floor": false}):
		quit(1)
		return
	var dot := room.get_node("Prop0") as Sprite2D
	var smooth := room.get_node("Prop1") as Sprite2D
	assert(dot.offset == smooth.offset)
	assert(not dot.has_node("FootShadow") and smooth.has_node("FootShadow"))
	assert(not dot.texture.get_image().has_mipmaps())
	assert(smooth.texture.get_image().has_mipmaps())
	assert(smooth.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS)
	print("smooth:", _units(true), " dot:", _units(false))
	quit()

func _units(smooth: bool) -> float:
	ProjectSettings.set_setting("workbench_pixel_screen/smooth", smooth)
	root.size = Vector2i(960, 540)
	var screen := preload("res://pixel_screen.gd").new()
	screen.base = Vector2i(1920, 1080)
	root.add_child(screen)
	var units := screen.units()
	screen.free()
	return units
