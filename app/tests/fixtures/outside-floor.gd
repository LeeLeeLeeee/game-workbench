extends SceneTree
## The add-on's outside floor for one quarter room (W11-M0, M1): opens the room with map.gd and joins the outside floor
## pieces it made into one PNG, so the app can compare roomOutsideFloor() over the same rectangle pixel by pixel.
## The rectangle is what the loader drew: camera_bounds() widened where the game screen is larger, plus one cell, in room pixels.
## Pixels hidden under the room's own opaque ground may be left empty (alpha 0); compare only where the ground is not opaque.
## Usage: Godot --headless --path <game> --script res://outside-floor.gd -- <room folder (res://…)> <out.png>
## Prints {"origin": [x, y], "size": [w, h], "pieces": n, "rule": "ground"|"copies", "cells": n}: the rectangle's top-left in
## room pixels, its size, how many pieces the loader made, which rule it used (copies = the old darker copies of the
## whole room, for rooms without plain floor cells or a tile size that is not a multiple of 4), and the plain cells found.

const MapLoader = preload("res://addons/workbench_play/map.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var args := OS.get_cmdline_user_args()
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(args[0].path_join("map.json")))
	var loader := MapLoader.new()
	root.add_child(loader)
	if not loader.open(args[0], {"asset_root": "res://none/", "shadows": false}):
		push_error("cannot open the room: %s" % [loader.problems])
		quit(1)
		return
	var pieces: Array[Sprite2D] = []
	for child in loader.get_children():
		if child is Sprite2D and child.has_meta(&"workbench_outside_floor"):
			pieces.append(child)
	if pieces.is_empty():
		push_error("no outside floor")
		quit(1)
		return
	var area := Rect2i(Vector2i(pieces[0].position), pieces[0].texture.get_size())
	for piece in pieces:
		area = area.merge(Rect2i(Vector2i(piece.position), piece.texture.get_size()))
	var image := Image.create_empty(area.size.x, area.size.y, false, Image.FORMAT_RGBA8)
	for piece in pieces:
		var part := piece.texture.get_image()
		part.convert(Image.FORMAT_RGBA8)
		image.blit_rect(part, Rect2i(Vector2i.ZERO, part.get_size()), Vector2i(piece.position) - area.position)
	image.save_png(args[1])
	var cells := MapLoader.outside_cells(data)
	var rule := "ground" if not cells.is_empty() and int(data.tileSize) % 4 == 0 else "copies"
	print(JSON.stringify({"origin": [area.position.x, area.position.y], "size": [area.size.x, area.size.y],
		"pieces": pieces.size(), "rule": rule, "cells": cells.size()}))
	quit(0)
