extends Node2D

# The hand-written side-view room a game had before the workbench map loader. room_check.gd compares the loader's
# ground, props, passages and door with it, so keep its arithmetic as it is.
const TILE := 32
var spec: Dictionary = {}
var map_data: Dictionary = {}
var ground: Texture2D
var props: Array[Dictionary] = []
var passages: Array[Rect2] = []
var door_open := false

func build(room_id: String) -> void:
	var path := "res://data/rooms/%s.json" % room_id
	spec = _read_json(path)
	if spec.is_empty():
		return
	var asset_dir := "res://assets/characters/%s/" % spec.map
	var map_path := asset_dir + "map.json"
	map_data = _read_json(map_path)
	if map_data.is_empty():
		return
	props.clear()
	ground = _render_rock()
	for prop in map_data.props:
		var folder := "res://assets/characters/%s/" % prop.name
		var meta := _read_json(folder + "prop.json")
		var cols := int(meta.footprint[0])
		var rows := int(meta.footprint[1])
		# The app puts the anchor on the bottom centre of the whole footprint.
		var target := Vector2(int(prop.x) * TILE + cols * TILE / 2, (int(prop.y) + rows) * TILE)
		props.append({"texture": load(folder + prop.name + ".png"), "at": (target - Vector2(meta.anchor[0], meta.anchor[1])).floor()})
	passages.clear()
	var width := int(map_data.size[0])
	var height := int(map_data.size[1])
	for y in height:
		var start := -1
		for x in range(width + 1):
			var solid: bool = x < width and map_data.terrain[y][x] in spec.solid
			if solid and start < 0:
				start = x
			elif not solid and start >= 0:
				var ledge := y > 0 and y < height - 1
				var strip := Rect2(start * TILE, y * TILE, (x - start) * TILE, 9 if ledge else TILE)
				passages.append(strip)
				start = -1

func cell_foot(cell: Array) -> Vector2:
	return Vector2((float(cell[0]) + 0.5) * TILE, (int(cell[1]) + 1) * TILE)

func _read_json(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		push_error("방 파일을 찾을 수 없습니다: " + path)
		return {}
	var value = JSON.parse_string(FileAccess.get_file_as_string(path))
	return value if value is Dictionary else {}

func _box(x: float, y: float, w: float, h: float, ink: Color) -> void:
	draw_rect(Rect2(x, y, w, h), ink)

# Rock cells only: pixels that repeat the pure background tile stay transparent.
func _render_rock() -> Texture2D:
	var pairs := _read_json("res://data/tilesets.json")
	var cols := int(map_data.size[0])
	var rows := int(map_data.size[1])
	for name: String in pairs:
		var folder := "res://assets/characters/%s/" % name
		var meta := _read_json(folder + "tileset.json")
		if int(meta.get("layout", 0)) != 16 or meta.get("view") != "side" or int(meta.get("tileSize", 0)) != TILE:
			continue
		var upper: String = pairs[name].upper
		var atlas: Image = load(folder + "tiles.png").get_image()
		atlas.convert(Image.FORMAT_RGBA8)
		var tiles := {}
		for tile in meta.tiles:
			tiles[int(tile.bitmask)] = atlas.get_region(Rect2i(int(tile.atlas[0]) * TILE, int(tile.atlas[1]) * TILE, TILE, TILE))
		var background: Image = tiles[0].duplicate()
		for mask in tiles:
			var rock: Image = tiles[mask]
			for y in TILE:
				for x in TILE:
					if rock.get_pixel(x, y) == background.get_pixel(x, y):
						rock.set_pixel(x, y, Color(0, 0, 0, 0))
		# In side view the shifted layer covers every cell and hides the
		# per-cell tiles under it, so it alone is the picture.
		var layer := Image.create_empty(cols * TILE, rows * TILE, false, Image.FORMAT_RGBA8)
		for y in rows + 1:
			for x in cols + 1:
				var mask := 0
				for corner in [[-1, -1, 1], [0, -1, 2], [0, 0, 4], [-1, 0, 8]]:
					var cx := clampi(x + corner[0], 0, cols - 1)
					var cy := clampi(y + corner[1], 0, rows - 1)
					if map_data.terrain[cy][cx] == upper:
						mask += corner[2]
				layer.blend_rect(tiles[mask], Rect2i(0, 0, TILE, TILE), Vector2i(x * TILE - TILE / 2, y * TILE - TILE / 2))
		return ImageTexture.create_from_image(layer)
	push_error("%s has no 16-tile side-view tileset in data/tilesets.json" % spec.map)
	return null

func _draw_exit(foot: Vector2) -> void:
	var x := foot.x - 14
	var y := foot.y - 44
	_box(x-3,y-3,34,47,Color("#3e4045"))
	_box(x,y,28,44,Color("#192329"))
	for dx in [2,9,16,23]:
		_box(x+dx,y+3,2,37,Color("#41434a") if not door_open else Color("#28373b"))
	_box(x-2,y-5,32,4,Color("#756256"))
	_box(x+10,y-9,8,4,Color("#95e9c0") if door_open else Color("#da935e"))
