extends RefCounted

# Draws a registered quarter-view map's ground the way the app's map preview
# does (game-workbench tools/make/map_geometry.py render), without props:
# each cell gets its material's pure tile, every 16-tile corner whose four
# cells belong to one tileset pair gets the corner tile (NW=1 NE=2 SE=4 SW=8,
# shifted half a tile), and corners the tilesets cannot join stay colour blocks.
#
# The registered map names terrains but not tilesets, and a registered tileset
# does not name its two materials, so data/tilesets.json copies the pair from
# each tileset's art/make/<name>/spec.json.

const PAIRS := "res://data/tilesets.json"


static func load_tilesets(tile_size: int) -> Array[Dictionary]:
	var sets: Array[Dictionary] = []
	if not FileAccess.file_exists(PAIRS):
		return sets
	var pairs: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(PAIRS))
	for name: String in pairs:
		var folder := "res://assets/characters/%s/" % name
		if not FileAccess.file_exists(folder + "tileset.json") or not ResourceLoader.exists(folder + "tiles.png"):
			continue
		var meta: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(folder + "tileset.json"))
		if int(meta.layout) != 16 or meta.view != "quarter" or int(meta.tileSize) != tile_size:
			push_warning("%s is not a 16-tile quarter-view tileset of %dpx" % [name, tile_size])
			continue
		var atlas: Image = load(folder + "tiles.png").get_image()
		atlas.convert(Image.FORMAT_RGBA8)
		var tiles := {}
		for tile in meta.tiles:
			var region := Rect2i(int(tile.atlas[0]) * int(meta.tileWidth), int(tile.atlas[1]) * int(meta.tileHeight), int(meta.tileWidth), int(meta.tileHeight))
			tiles[int(tile.bitmask)] = atlas.get_region(region)
		sets.append({"name": name, "upper": pairs[name].upper, "lower": pairs[name].lower, "tiles": tiles})
	return sets


static func render(map_data: Dictionary, sets: Array[Dictionary]) -> Image:
	var cols := int(map_data.size[0])
	var rows := int(map_data.size[1])
	var w := int(map_data.tileSize)
	var h := ceili(w / 2.0)
	var terrain: Array = map_data.terrain
	var image := Image.create_empty(ceili((cols + rows) * w / 2.0), ceili((cols + rows) * h / 2.0), false, Image.FORMAT_RGBA8)
	var pairs := {}
	var pure := {}
	for ts in sets:
		pairs[_pair_key([ts.upper, ts.lower])] = ts
		if not pure.has(ts.upper):
			pure[ts.upper] = ts.tiles[15]
		if not pure.has(ts.lower):
			pure[ts.lower] = ts.tiles[0]
	var blocked := {}
	for y in rows + 1:
		for x in cols + 1:
			var around := _around(x, y, cols, rows)
			var ids := _ids(terrain, around)
			var joined := ids.size() <= 2 and (ids.size() < 2 or pairs.has(_pair_key(ids)))
			if not joined:
				for c in around:
					blocked[c] = true
	var colors := {}
	for t in map_data.terrains:
		colors[t.id] = _block(Color(t.color), w, h)
	for y in rows:
		for x in cols:
			var id: String = terrain[y][x]
			var tile: Image = colors[id] if blocked.has(Vector2i(x, y)) or not pure.has(id) else pure[id]
			image.blend_rect(tile, Rect2i(Vector2i.ZERO, tile.get_size()), _position(x, y, rows, w, h))
	var field: Image = image.duplicate()
	var layer := Image.create_empty(image.get_width(), image.get_height(), false, Image.FORMAT_RGBA8)
	var drawn := false
	for y in rows + 1:
		for x in cols + 1:
			var around := _around(x, y, cols, rows)
			if around.any(func(c): return blocked.has(c)):
				continue
			var ids := _ids(terrain, around)
			var ts = pairs.get(_pair_key(ids))
			if ids.size() == 1:
				ts = null
				for candidate in sets:
					if ids[0] in [candidate.upper, candidate.lower]:
						ts = candidate
						break
			if ts == null:
				continue
			var mask := 0
			for corner in [[-1, -1, 1], [0, -1, 2], [0, 0, 4], [-1, 0, 8]]:
				if _cell(terrain, x + corner[0], y + corner[1]) == ts.upper:
					mask += corner[2]
			var tile: Image = ts.tiles[mask]
			layer.blend_rect(tile, Rect2i(Vector2i.ZERO, tile.get_size()), _corner_position(x, y, rows, w, h))
			drawn = true
	if not drawn:
		return image
	# Clip the shifted layer to the diamond field, then lay it on the cells.
	for py in layer.get_height():
		for px in layer.get_width():
			var c := layer.get_pixel(px, py)
			var limit := field.get_pixel(px, py).a
			if c.a > limit:
				c.a = limit
				layer.set_pixel(px, py, c)
	image.blend_rect(layer, Rect2i(Vector2i.ZERO, layer.get_size()), Vector2i.ZERO)
	return image


# Screen position for a prop sprite whose offset is -anchor: the anchor lands
# on the bottom centre of the footprint's projected box (map_geometry prop_position).
static func prop_foot(map_data: Dictionary, cell: Vector2i, footprint: Vector2i, anchor: Vector2i) -> Vector2:
	var w := int(map_data.tileSize)
	var h := ceili(w / 2.0)
	var rows := int(map_data.size[1])
	var left := (cell.x - cell.y + rows - footprint.y) * w / 2.0
	var width := ceili((footprint.x + footprint.y) * w / 2.0)
	var bottom := (cell.x + cell.y + footprint.x + footprint.y) * h / 2.0
	var target := Vector2(left + floori(width / 2.0), bottom)
	return Vector2(floorf(target.x - anchor.x + 0.5), floorf(target.y - anchor.y + 0.5)) + Vector2(anchor)


static func _position(x: int, y: int, rows: int, w: int, h: int) -> Vector2i:
	return Vector2i(floori((x - y + rows - 1) * w / 2.0 + 0.5), floori((x + y) * h / 2.0 + 0.5))


static func _corner_position(x: int, y: int, rows: int, w: int, h: int) -> Vector2i:
	return Vector2i(floori((x - y + rows - 1) * w / 2.0 + 0.5), floori((x + y - 1) * h / 2.0 + 0.5))


static func _around(x: int, y: int, cols: int, rows: int) -> Array[Vector2i]:
	var cells: Array[Vector2i] = []
	for d in [Vector2i(-1, -1), Vector2i(0, -1), Vector2i(0, 0), Vector2i(-1, 0)]:
		var c := Vector2i(clampi(x + d.x, 0, cols - 1), clampi(y + d.y, 0, rows - 1))
		if not c in cells:
			cells.append(c)
	return cells


static func _ids(terrain: Array, cells: Array[Vector2i]) -> Array:
	var ids := []
	for c in cells:
		var id: String = terrain[c.y][c.x]
		if not id in ids:
			ids.append(id)
	return ids


static func _cell(terrain: Array, x: int, y: int) -> String:
	return terrain[clampi(y, 0, terrain.size() - 1)][clampi(x, 0, terrain[0].size() - 1)]


static func _pair_key(ids: Array) -> String:
	var sorted := ids.duplicate()
	sorted.sort()
	return "\n".join(sorted)


static func _block(color: Color, w: int, h: int) -> Image:
	var block := Image.create_empty(w, h, false, Image.FORMAT_RGBA8)
	color.a = 1.0
	for y in h:
		for x in w:
			if absf((x + 0.5) * 2 / w - 1) + absf((y + 0.5) * 2 / h - 1) <= 1:
				block.set_pixel(x, y, color)
	return block
