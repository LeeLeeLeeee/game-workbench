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
	var cuts := []
	for index in [2, 3]:
		var flow: AnimatedSprite2D = room.get_node("Prop%d" % index).find_children("*", "AnimatedSprite2D", true, false)[0]
		cuts.append(flow.sprite_frames.get_frame_texture(&"default", 1))
	assert(cuts[0].get_image().has_mipmaps())
	print("shared cuts:", cuts[0] == cuts[1])
	print("smooth:", _units(true), " dot:", _units(false))
	quit()

func _units(smooth: bool) -> float:
	ProjectSettings.set_setting("workbench_pixel_screen/smooth", smooth)
	root.size = Vector2i(960, 540)
	var screen := preload("res://pixel_screen.gd").new()
	screen.base = Vector2i(1920, 1080)
	root.add_child(screen)
	var units := screen.units()
	assert(root.min_size == (Vector2i(480, 270) if smooth else screen.base))
	assert(screen.ui_units() == (2.0 if smooth else 1.0))
	var label := Label.new()
	screen.style(label)
	assert(label.get_theme_font_size("font_size") == (22 if smooth else 11))
	label.free()
	screen.free()
	return units
