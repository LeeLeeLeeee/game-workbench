extends SceneTree
## The add-on's display rule (W10-N0 2, N1) for one table of cases: each case builds a Sprite2D the way the add-on places a
## picture (baked_effects.gd place_display) and reads back the node's rectangle in game px and its filter. The app compares
## the rows with displayRect() before any pixel rounding.
## Input: {"cases": [{"display": "pixel"|"smooth", "resolution": n, "width": w, "height": h, "anchor": {"x", "y"},
##   "at": {"x", "y"}, "scale": s, "flip": bool}]}
## Prints {"rects": [{"x", "y", "width", "height", "filter": "nearest"|"linear"} | null, …]} in the order of the cases;
## null where the add-on refuses the display values.
## Usage: Godot --headless --path <game> --script res://display-table.gd -- <input.json>

const BakedEffects = preload("res://addons/workbench_play/baked_effects.gd")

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
		sprite.texture = ImageTexture.create_from_image(Image.create_empty(int(item.width), int(item.height), false, Image.FORMAT_RGBA8))
		sprite.position = Vector2(item.at.x, item.at.y)
		BakedEffects.place_display(sprite, display, Vector2(item.anchor.x, item.anchor.y), float(item.scale), bool(item.flip))
		root.add_child(sprite)
		var rect: Rect2 = (sprite.global_transform * sprite.get_rect()).abs()
		rects.append({"x": rect.position.x, "y": rect.position.y, "width": rect.size.x, "height": rect.size.y,
			"filter": "linear" if sprite.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS else "nearest"})
		sprite.queue_free()
	print(JSON.stringify({"rects": rects}))
	quit(0)
