extends SceneTree
## Whether a new map.gd leaves the room's own cells as an older one drew them (astra W11-M1 P1, end criterion 3): opens the
## room with both loaders, composites each one's outside floor sprites in tree order and then the ground over them on the
## CPU, and compares every pixel whose cell (the outside floor contract's integer formula) is one of the room's cells.
## The project holds the add-on as res://addons/workbench_play/ and the older map.gd at the path given (for example from
## `git show <base commit>:godot/addons/workbench_play/map.gd`).
## Usage: Godot --headless --path <game> --script res://room-inside.gd -- <room folder (res://…)> <older map.gd (res://…)>
## Prints {"same": n, "differ": n, "outsideChanged": n, "examples": [[x, y, "old rgba", "new rgba"], …]} (up to 5 examples).

const NewLoader = preload("res://addons/workbench_play/map.gd")

func _composite(loader: Node2D, ground: Image) -> Image:
	var canvas := Image.create_empty(ground.get_width(), ground.get_height(), false, Image.FORMAT_RGBA8)
	for child in loader.get_children():
		if child is Sprite2D and child.has_meta(&"workbench_outside_floor"):
			var part: Image = child.texture.get_image()
			part.convert(Image.FORMAT_RGBA8)
			canvas.blend_rect(part, Rect2i(Vector2i.ZERO, part.get_size()), Vector2i(child.position))
	canvas.blend_rect(ground, Rect2i(Vector2i.ZERO, ground.get_size()), Vector2i.ZERO)
	return canvas

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	var room: String = args[0]
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(room.path_join("map.json")))
	var ground := Image.load_from_file(ProjectSettings.globalize_path(room.path_join(data.ground.file)))
	ground.convert(Image.FORMAT_RGBA8)
	var images: Array[Image] = []
	var old_loader = load(args[1])
	for script in [old_loader, NewLoader]:
		var options := {"asset_root": "res://none/"}
		if script == old_loader:
			options.shadow_palette = PackedColorArray()
		var loader = script.new()
		root.add_child(loader)
		if not loader.open(room, options):
			push_error("cannot open the room")
			quit(1)
			return
		images.append(_composite(loader, ground))
	var columns := int(data.size[0])
	var rows := int(data.size[1])
	var tile := int(data.tileSize)
	var same := 0
	var differ := 0
	var outside := 0
	var examples := []
	for y in ground.get_height():
		for x in ground.get_width():
			var cx := floori((2 * x + 4 * y + 3 - rows * tile) / float(2 * tile))
			var cy := floori((4 * y - 2 * x + 1 + rows * tile) / float(2 * tile))
			var old := images[0].get_pixel(x, y)
			var now := images[1].get_pixel(x, y)
			if cx < 0 or cy < 0 or cx >= columns or cy >= rows:
				if old != now:
					outside += 1
				continue
			if old == now:
				same += 1
				continue
			differ += 1
			if examples.size() < 5:
				examples.append([x, y, old.to_html(), now.to_html()])
	print(JSON.stringify({"same": same, "differ": differ, "outsideChanged": outside, "examples": examples}))
	quit(0)
