extends SceneTree
## The add-on's display rule (W10-N0 2, N1) for one table of cases: each case builds a Sprite2D the way the add-on places a
## picture (baked_effects.gd place_display) and reads back the node's rectangle in game px, its filter and whether the
## texture it draws has mipmaps. The texture starts without mipmaps and goes through display_texture(), as an imported PNG
## does. The app compares the rows with displayRect() before any pixel rounding.
## Input: {"cases": [{"display": "pixel"|"smooth", "resolution": n, "width": w, "height": h, "anchor": {"x", "y"},
##   "at": {"x", "y"}, "scale": s, "flip": bool}]}
## Prints {"rects": [{"x", "y", "width", "height", "filter", "mipmaps": bool} | null, …]} in the order of the cases;
## null where the add-on refuses the display values. filter is "nearest" (TEXTURE_FILTER_NEAREST), "linear"
## (TEXTURE_FILTER_LINEAR_WITH_MIPMAPS) or "other-<enum value>" for any other filter, so a wrong filter cannot pass as either.
## Usage: Godot --headless --path <game> --script res://display-table.gd -- <input.json>

const BakedEffects = preload("res://addons/workbench_play/baked_effects.gd")
const FILTERS := {CanvasItem.TEXTURE_FILTER_NEAREST: "nearest", CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS: "linear"}

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var input: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0]))
	var rects: Array = []
	for item: Dictionary in input.cases:
		var display := BakedEffects.display_of(item)
		if display.is_empty():
			rects.append(null)
			continue
		var sprite := Sprite2D.new()
		var source := ImageTexture.create_from_image(Image.create_empty(int(item.width), int(item.height), false, Image.FORMAT_RGBA8))
		sprite.texture = BakedEffects.display_texture(source, display.smooth)
		sprite.position = Vector2(item.at.x, item.at.y)
		BakedEffects.place_display(sprite, display, Vector2(item.anchor.x, item.anchor.y), float(item.scale), bool(item.flip))
		root.add_child(sprite)
		var rect: Rect2 = (sprite.global_transform * sprite.get_rect()).abs()
		# ImageTexture.has_mipmaps() answers false even with mipmaps; the image it holds tells.
		rects.append({"x": rect.position.x, "y": rect.position.y, "width": rect.size.x, "height": rect.size.y,
			"filter": FILTERS.get(sprite.texture_filter, "other-%d" % sprite.texture_filter),
			"mipmaps": sprite.texture.get_image().has_mipmaps()})
		sprite.queue_free()
	print(JSON.stringify({"rects": rects}))
	quit(0)
