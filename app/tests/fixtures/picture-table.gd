extends SceneTree
## The add-on loader's room pictures (W10-N0 4, N3) for one table of cases. Each case writes a small version 2 room
## (8×4 cells of 16px, blank ground) and blank picture PNGs of the given size to user://, opens it with map.gd, then
## moves a top-left-anchored Camera2D (zoom 1) to each camera point and reads every picture node the loader made: its
## rectangle in room coordinates, filter, mipmaps and z_index. The app compares the rows with pictureAt() and its size and
## z rules.
## Input: {"cases": [{"view": "side"|"quarter", "pictures": [{"id", "width", "height", "at": [x, y], "display"?,
##   "resolution"?, "layer": "back"|"front", "order", "parallax"?, "file"?}], "cameras": [[x, y], …]}]}
##   width and height are picture px; file defaults to pictures/<id>.png (give another to test a refusal).
## Prints {"cases": [{"problems": [...], "cameras": [[{"id", "x", "y", "width", "height", "filter", "mipmaps", "z"}, …], …]}]}
## with one list per camera. Pictures come in the order the loader added them, which is the drawing order within a layer:
## by order, then input position. z is −4 for back and 8 for front. A picture the loader refused is missing and has a
## line in problems. filter is "nearest", "linear" (with mipmaps) or "other-<enum value>".
## Usage: Godot --headless --path <game> --script res://picture-table.gd -- <input.json>

const MapLoader = preload("res://addons/workbench_play/map.gd")
const FILTERS := {CanvasItem.TEXTURE_FILTER_NEAREST: "nearest", CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS: "linear"}
const COLUMNS := 8
const ROWS := 4
const TILE := 16

func _initialize() -> void:
	call_deferred("_run")

func _room(folder: String, item: Dictionary) -> void:
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(folder.path_join("pictures")))
	var quarter: bool = item.view == "quarter"
	var ground := Vector2i((COLUMNS + ROWS) * TILE / 2, (COLUMNS + ROWS) * TILE / 4) if quarter else Vector2i(COLUMNS * TILE, ROWS * TILE)
	Image.create_empty(ground.x, ground.y, false, Image.FORMAT_RGBA8).save_png(folder.path_join("map-ground.png"))
	var pictures: Array = []
	for picture: Dictionary in item.pictures:
		var entry := picture.duplicate()
		entry.erase("width")
		entry.erase("height")
		if not entry.has("file"):
			entry.file = "pictures/%s.png" % picture.id
		var image := Image.create_empty(int(picture.width), int(picture.height), false, Image.FORMAT_RGBA8)
		image.fill(Color(1, 1, 1, 0.5))
		image.save_png(folder.path_join("pictures/%s.png" % picture.id))
		pictures.append(entry)
	var rows: Array = []
	for _y in ROWS:
		rows.append(".".repeat(COLUMNS))
	var data := {"version": 2, "size": [COLUMNS, ROWS], "tileSize": TILE, "view": item.view, "ground": {"file": "map-ground.png", "size": [ground.x, ground.y]},
		"pass": rows, "props": [], "exits": [], "actors": [], "walls": [], "wallPieces": [], "wallSets": [], "pictures": pictures}
	var file := FileAccess.open(folder.path_join("map.json"), FileAccess.WRITE)
	file.store_string(JSON.stringify(data))
	file.close()

func _run() -> void:
	var input: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0]))
	var camera := Camera2D.new()
	camera.anchor_mode = Camera2D.ANCHOR_MODE_FIXED_TOP_LEFT
	root.add_child(camera)
	camera.make_current()
	var results: Array = []
	for i in input.cases.size():
		var item: Dictionary = input.cases[i]
		var folder := "user://picture-table/%d" % i
		_room(folder, item)
		var loader := MapLoader.new()
		root.add_child(loader)
		if not loader.open(folder):
			results.append({"problems": loader.problems.duplicate(), "cameras": []})
			loader.free()
			continue
		var layer := loader.get_node_or_null("Pictures")
		var cameras: Array = []
		for point: Array in item.cameras:
			camera.position = Vector2(point[0], point[1])
			camera.force_update_scroll()
			await process_frame
			var row: Array = []
			if layer != null:
				for sprite: Sprite2D in layer.get_children():
					var rect: Rect2 = (sprite.global_transform * sprite.get_rect()).abs()
					row.append({"id": String(sprite.name), "x": rect.position.x, "y": rect.position.y, "width": rect.size.x, "height": rect.size.y,
						"filter": FILTERS.get(sprite.texture_filter, "other-%d" % sprite.texture_filter),
						"mipmaps": sprite.texture.get_image().has_mipmaps(), "z": sprite.z_index})
			cameras.append(row)
		results.append({"problems": loader.problems.duplicate(), "cameras": cameras})
		loader.free()
	print(JSON.stringify({"cases": results}))
	quit(0)
