extends Node2D

# The hand-written quarter-view room a game had before the workbench map loader. room_check.gd compares the loader's
# ground, cells, props and pass with it, so keep its arithmetic as it is.
const MapTiles = preload("res://scripts/map_tiles.gd")

var room: Dictionary
var map_data: Dictionary
var map_origin: Vector2
var ground: Texture2D
var size: Vector2i
var tile_width: float
var blocked_props: Dictionary
var book_nodes: Array[Node2D] = []

func load_room(id: String) -> void:
	room = JSON.parse_string(FileAccess.get_file_as_string("res://data/rooms/%s.json" % id))
	var folder := "res://assets/characters/%s/" % room.map
	map_data = JSON.parse_string(FileAccess.get_file_as_string(folder + "map.json"))
	size = Vector2i(int(map_data.size[0]), int(map_data.size[1]))
	tile_width = float(map_data.tileSize)
	var canvas := Vector2(tile_width / 2, tile_width / 4) * (size.x + size.y)
	map_origin = ((Vector2(480, 270) - canvas) / 2).floor()
	ground = ImageTexture.create_from_image(MapTiles.render(map_data, MapTiles.load_tilesets(int(tile_width))))
	for book in book_nodes:
		remove_child(book)
		book.queue_free()
	book_nodes.clear()
	blocked_props.clear()
	for prop in map_data.props:
		var cell := Vector2i(int(prop.x), int(prop.y))
		var book := book_sprite(prop.name)
		book.position = cell_center(cell)
		# The app puts the anchor on the bottom centre of the whole footprint.
		var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://assets/characters/%s/prop.json" % prop.name))
		var footprint := Vector2i(int(data.footprint[0]), int(data.footprint[1]))
		for dy in footprint.y:
			for dx in footprint.x:
				blocked_props[cell + Vector2i(dx, dy)] = true
		book.position = map_origin + MapTiles.prop_foot(map_data, cell, footprint, Vector2i(int(data.anchor[0]), int(data.anchor[1])))
		add_child(book)
		book_nodes.append(book)

func book_sprite(prop_name: String) -> Node2D:
	var folder := "res://assets/characters/%s/" % prop_name
	var image_path := folder + prop_name + ".png"
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(folder + "prop.json"))
	var sprite := Sprite2D.new()
	sprite.texture = load(image_path)
	sprite.centered = false
	sprite.offset = -Vector2(data.anchor[0], data.anchor[1])
	return sprite

func cell_center(cell: Vector2i) -> Vector2:
	return map_origin + Vector2((cell.x - cell.y + size.y) * tile_width / 2, (cell.x + cell.y + 1) * tile_width / 4)

func cell_at(pos: Vector2) -> Vector2i:
	var p := (pos - map_origin) / tile_width
	return Vector2i(floori(p.x + 2 * p.y - size.y / 2.0), floori(2 * p.y - p.x + size.y / 2.0))

func walkable(pos: Vector2) -> bool:
	var cell := cell_at(pos)
	if cell.x < 0 or cell.y < 0 or cell.x >= size.x or cell.y >= size.y:
		return false
	# A door is an opening in the border, even where the map paints solid ground.
	for door in room.doors:
		if cell == Vector2i(int(door.cell[0]), int(door.cell[1])):
			return true
	return not blocked_props.has(cell) and not room.solid.has(map_data.terrain[cell.y][cell.x])
