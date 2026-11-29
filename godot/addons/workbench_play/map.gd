extends Node2D
## Coordinates are local to the ground image. Actor origins are their feet.

const ASSETS := "res://assets/characters/"
const PASS_VALUES := {46: "walk", 35: "block", 61: "platform"}

var size := Vector2i.ZERO
var tile_size := 32
var view := ""
var _pass: Array = []
var _spawns: Array = []
var _exits: Dictionary = {}
var _ledges: Array[Rect2] = []
var _asset_root := ASSETS
var _room_nodes: Array[Node2D] = []

func open(directory: String, options: Dictionary = {}) -> bool:
	var folder := directory.path_join("map.json").get_base_dir()
	var data := _read(folder.path_join("map.json"))
	var dimensions := _point(data.get("size", [0, 0]))
	var width := int(data.get("tileSize", 0))
	var projection: String = data.get("view", "")
	var version := int(data.get("version", 0))
	if dimensions.x <= 0 or dimensions.y <= 0 or width <= 0 or projection not in ["quarter", "side", "top-down"] or version not in [1, 2]:
		push_error("Invalid map: " + folder)
		return false
	var rows: Array = data.get("pass", [])
	var ground: Texture2D
	var layer_number := int(options.get("collision_layer", 1))
	var platform_thickness := clampi(int(options.get("platform_thickness", width)), 1, width)
	if version == 2:
		var file: String = data.get("ground", {}).get("file", "")
		ground = _texture(folder.path_join(file)) if not file.is_empty() else null
		if ground == null or not _valid_pass(rows, dimensions, projection) or layer_number not in range(1, 33):
			push_error("Invalid ground, pass or collision layer: " + folder)
			return false
	for node in _room_nodes:
		remove_child(node)
		node.queue_free()
	_room_nodes.clear()
	_exits.clear()
	_ledges.clear()
	size = dimensions
	tile_size = width
	view = projection
	_asset_root = options.get("asset_root", ASSETS)
	_pass = rows if version == 2 else []
	_spawns = data.get("actors", []).duplicate() if version == 2 else []
	y_sort_enabled = view != "side"
	texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	if version == 1:
		push_warning("Map v1 has no ground image. Only coordinates are available: " + folder)
		return true
	var floor_sprite := Sprite2D.new()
	floor_sprite.name = "Ground"
	floor_sprite.centered = false
	floor_sprite.texture = ground
	floor_sprite.z_index = -3
	_add_room_node(floor_sprite)
	if view == "quarter":
		_build_walls(data)
	_build_collision(layer_number, platform_thickness)
	if view == "side":
		_build_ledges(platform_thickness)
		if options.get("side_boundaries", false):
			_build_side_boundaries(layer_number)
	var props: Array[Dictionary] = []
	for i in data.get("props", []).size():
		var prop: Dictionary = data.props[i].duplicate()
		prop["_index"] = i
		prop["order"] = prop.get("order", i)
		props.append(prop)
	props.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.order < b.order or (a.order == b.order and a._index < b._index))
	for prop in props:
		var sprite := Sprite2D.new()
		sprite.name = "Prop%d" % prop._index
		var meta := _set_prop(sprite, prop.name)
		var footprint := _point(meta.get("footprint", [1, 1]))
		sprite.position = _prop_foot(Vector2i(int(prop.x), int(prop.y)), footprint) + _point(prop.get("offset", [0, 0]))
		sprite.scale = Vector2.ONE * float(prop.get("scale", 1))
		sprite.z_index = (1 if prop.get("front", false) else -2) if view == "side" else 0
		sprite.set_meta("map_order", int(prop.order))
		_add_room_node(sprite)
	for exit: Dictionary in data.get("exits", []):
		var sprite := Sprite2D.new()
		sprite.name = "ExitFrame"
		sprite.set_meta("map_order", 9223372036854775807)
		sprite.z_index = -1 if view == "side" else 0
		_exits[exit.id] = {"data": exit, "sprite": sprite}
		sprite.position = exit_spot(exit.id).round()
		set_exit_open(exit.id, false)
		_add_room_node(sprite)
	return true

func cell_center(cell: Vector2i) -> Vector2:
	if view == "quarter":
		return Vector2((cell.x - cell.y + size.y) * tile_size / 2.0, (cell.x + cell.y + 1) * tile_size / 4.0)
	return (Vector2(cell) + Vector2(0.5, 0.5)) * tile_size

func cell_at(at: Vector2) -> Vector2i:
	var p := at / tile_size
	if view == "quarter":
		return Vector2i(floori(p.x + 2 * p.y - size.y / 2.0), floori(2 * p.y - p.x + size.y / 2.0))
	return Vector2i(p.floor())

func pass_at(cell: Vector2i) -> String:
	if _pass.is_empty() or not Rect2i(Vector2i.ZERO, size).has_point(cell):
		return "block"
	return PASS_VALUES[_pass[cell.y].unicode_at(cell.x)]

func exit_at(at: Vector2) -> String:
	var cell := cell_at(at)
	for id in _exits:
		if _point(_exits[id].data.cell) == Vector2(cell):
			return id
	return ""

func exit_spot(id: String) -> Vector2:
	if not _exits.has(id):
		return Vector2.ZERO
	var point := cell_center(Vector2i(_point(_exits[id].data.cell)))
	return point + Vector2(0, tile_size / 2.0) if view == "side" else point

func set_exit_open(id: String, is_open: bool) -> void:
	if not _exits.has(id):
		return
	var entry: Dictionary = _exits[id]
	var frame: String = entry.data.get("frame", "")
	if is_open:
		frame = entry.data.get("openFrame", frame)
	_set_prop(entry.sprite, frame)

func spot(tag: String) -> Vector2:
	var points := spots(tag)
	return points[0] if not points.is_empty() else Vector2.ZERO

func spots(tag: String) -> Array[Vector2]:
	var matches: Array[Dictionary] = []
	for mark: Dictionary in _spawns:
		if mark.get("tag") == tag:
			matches.append(mark)
	matches.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.order < b.order)
	var points: Array[Vector2] = []
	for mark in matches:
		points.append(_point(mark.at))
	return points

func add_actor(actor: Node2D, order: int = -1) -> void:
	add_child(actor)
	if order < 0:
		return
	actor.set_meta("map_order", order)
	for sibling in get_children():
		if int(sibling.get_meta("map_order", -1)) > order:
			move_child(actor, sibling.get_index())
			return

func ledges() -> Array[Rect2]:
	return _ledges.duplicate()

func ledge_at(at: Vector2) -> Rect2:
	for ledge in _ledges:
		if absf(ledge.position.y - at.y) <= 2 and at.x >= ledge.position.x and at.x <= ledge.end.x:
			return ledge
	return Rect2()

func _build_ledges(platform_thickness: int) -> void:
	for y in size.y:
		var start := -1
		for x in range(size.x + 1):
			var exposed := x < size.x and pass_at(Vector2i(x, y)) != "walk" and (y == 0 or pass_at(Vector2i(x, y - 1)) == "walk")
			if exposed and start < 0:
				start = x
			elif not exposed and start >= 0:
				var thickness := platform_thickness if pass_at(Vector2i(start, y)) == "platform" else tile_size
				_ledges.append(Rect2(start * tile_size, y * tile_size, (x - start) * tile_size, thickness))
				start = -1

func _build_walls(data: Dictionary) -> void:
	var walls: Array = data.get("walls", [])
	if walls.is_empty():
		return
	var layer := _tile_layer("Walls")
	layer.y_sort_enabled = true
	var sources := {}
	for wall_set: Dictionary in data.get("wallSets", []):
		var folder := _asset_root.path_join(wall_set.name)
		var meta := _read(folder.path_join("wall.json"))
		if meta.is_empty() or meta.get("tileWidth") != tile_size or meta.get("tileHeight") != tile_size / 2:
			push_warning("Missing or incompatible wall set: " + wall_set.name)
			continue
		for level in ["high", "low"]:
			var variant: Dictionary = meta.get(level, {})
			var texture := _texture(folder.path_join(variant.get("file", ""))) if variant.has("file") else null
			if texture == null:
				push_warning("Missing wall texture: %s %s" % [wall_set.name, level])
				continue
			var height := int(variant.height)
			var region_height := tile_size / 2 + height
			# Tile origins have integer offsets. Top padding keeps the bottom fixed.
			if height % 2 != 0:
				texture = _pad_wall_atlas(texture, region_height)
				if texture == null:
					push_warning("Cannot pad wall texture: %s %s" % [wall_set.name, level])
					continue
				region_height += 1
				height += 1
			var atlas := TileSetAtlasSource.new()
			atlas.texture = texture
			atlas.texture_region_size = Vector2i(tile_size, region_height)
			var pieces := {}
			for piece: Dictionary in meta.pieces:
				var cell := Vector2i(_point(piece.atlas))
				atlas.create_tile(cell)
				# Godot subtracts this from the centered texture's draw position.
				atlas.get_tile_data(cell, 0).texture_origin = Vector2i(0, floori(height / 2.0))
				pieces[int(piece.index)] = cell
			var key: String = wall_set.name + (":low" if level == "low" else "")
			sources[key] = {"id": layer.tile_set.add_source(atlas), "pieces": pieces}
	var pieces_grid: Array = data.get("wallPieces", [])
	for y in walls.size():
		for x in walls[y].size():
			var key = walls[y][x]
			if key == null or not sources.has(key):
				continue
			var source: Dictionary = sources[key]
			var piece := int(pieces_grid[y][x])
			if source.pieces.has(piece):
				layer.set_cell(Vector2i(x, y), source.id, source.pieces[piece])

func _pad_wall_atlas(texture: Texture2D, region_height: int) -> Texture2D:
	var image := texture.get_image()
	if image == null or image.is_empty():
		return null
	if image.is_compressed() and image.decompress() != OK:
		return null
	image.convert(Image.FORMAT_RGBA8)
	var rows := image.get_height() / region_height
	var padded := Image.create_empty(image.get_width(), rows * (region_height + 1), false, Image.FORMAT_RGBA8)
	for row in rows:
		var source := Rect2i(0, row * region_height, image.get_width(), region_height)
		padded.blit_rect(image, source, Vector2i(0, row * (region_height + 1) + 1))
	return ImageTexture.create_from_image(padded)

func _build_collision(layer_number: int, platform_thickness: int) -> void:
	var layer := _tile_layer("Collision")
	layer.hide()
	layer.tile_set.add_physics_layer(0)
	layer.tile_set.set_physics_layer_collision_layer(0, 1 << (layer_number - 1))
	layer.tile_set.set_physics_layer_collision_mask(0, 0)
	var dimensions := layer.tile_set.tile_size
	var atlas := TileSetAtlasSource.new()
	atlas.texture = ImageTexture.create_from_image(Image.create_empty(dimensions.x * 2, dimensions.y, false, Image.FORMAT_RGBA8))
	atlas.texture_region_size = dimensions
	layer.tile_set.add_source(atlas, 0)
	var half := Vector2(dimensions) / 2.0
	for i in 2:
		var tile := Vector2i(i, 0)
		atlas.create_tile(tile)
		var data := atlas.get_tile_data(tile, 0)
		var bottom := -half.y + platform_thickness if i == 1 else half.y
		var corners := PackedVector2Array([-half, Vector2(half.x, -half.y), Vector2(half.x, bottom), Vector2(-half.x, bottom)])
		if view == "quarter":
			corners = PackedVector2Array([Vector2(0, -half.y), Vector2(half.x, 0), Vector2(0, half.y), Vector2(-half.x, 0)])
		data.add_collision_polygon(0)
		data.set_collision_polygon_points(0, 0, corners)
		data.set_collision_polygon_one_way(0, 0, i == 1)
	for y in size.y:
		for x in size.x:
			var cell := Vector2i(x, y)
			var value := pass_at(cell)
			if value != "walk":
				layer.set_cell(cell, 0, Vector2i(int(value == "platform"), 0))

func _tile_layer(layer_name: String) -> TileMapLayer:
	var layer := TileMapLayer.new()
	layer.name = layer_name
	layer.tile_set = TileSet.new()
	layer.tile_set.tile_size = Vector2i(tile_size, tile_size)
	if view == "quarter":
		layer.tile_set.tile_size.y = tile_size / 2
		layer.tile_set.tile_shape = TileSet.TILE_SHAPE_ISOMETRIC
		layer.tile_set.tile_layout = TileSet.TILE_LAYOUT_DIAMOND_DOWN
	layer.position = cell_center(Vector2i.ZERO) - layer.map_to_local(Vector2i.ZERO)
	_add_room_node(layer)
	return layer

func _build_side_boundaries(layer_number: int) -> void:
	var body := StaticBody2D.new()
	body.name = "SideBoundaries"
	body.collision_layer = 1 << (layer_number - 1)
	body.collision_mask = 0
	for x in [-8, size.x * tile_size + 8]:
		var shape := RectangleShape2D.new()
		shape.size = Vector2(16, size.y * tile_size + 256)
		var collision := CollisionShape2D.new()
		collision.shape = shape
		collision.position = Vector2(x, size.y * tile_size / 2.0)
		body.add_child(collision)
	_add_room_node(body)

func _prop_foot(cell: Vector2i, footprint: Vector2) -> Vector2:
	if view == "quarter":
		var left := (cell.x - cell.y + size.y - footprint.y) * tile_size / 2.0
		var width := ceili((footprint.x + footprint.y) * tile_size / 2.0)
		return Vector2(left + floori(width / 2.0), (cell.x + cell.y + footprint.x + footprint.y) * floori(tile_size / 2.0) / 2.0).round()
	return Vector2(cell.x * tile_size + floori(footprint.x * tile_size / 2.0), (cell.y + footprint.y) * tile_size)

func _set_prop(sprite: Sprite2D, asset: String) -> Dictionary:
	sprite.texture = null
	sprite.centered = false
	sprite.offset = Vector2.ZERO
	if asset.is_empty():
		return {}
	var folder := _asset_root.path_join(asset)
	var meta := _read(folder.path_join("prop.json"))
	sprite.texture = _texture(folder.path_join(asset + ".png"))
	if sprite.texture == null or meta.is_empty():
		push_warning("Missing map prop: " + asset)
		return {}
	sprite.offset = -_point(meta.get("anchor", [0, 0]))
	return meta

func _add_room_node(node: Node2D) -> void:
	_room_nodes.append(node)
	add_child(node, true)

func _valid_pass(rows: Array, dimensions: Vector2, projection: String) -> bool:
	if rows.size() != int(dimensions.y):
		return false
	for row in rows:
		if not row is String or row.length() != int(dimensions.x):
			return false
		for x in row.length():
			if not PASS_VALUES.has(row.unicode_at(x)) or (projection != "side" and row[x] == "="):
				return false
	return true

func _point(pair: Array) -> Vector2:
	return Vector2(float(pair[0]), float(pair[1]))

func _read(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {}
	var data = JSON.parse_string(FileAccess.get_file_as_string(path))
	return data if data is Dictionary else {}

func _texture(path: String) -> Texture2D:
	if ResourceLoader.exists(path, "Texture2D"):
		return load(path) as Texture2D
	if not FileAccess.file_exists(path):
		return null
	var image := Image.load_from_file(path)
	return ImageTexture.create_from_image(image) if not image.is_empty() else null
