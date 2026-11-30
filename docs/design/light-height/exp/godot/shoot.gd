extends Node2D
## Wave 6 B experiment: renders archive_room_3 with one light/height/occlusion variant and saves the viewport.
## Usage: Godot --path <game> res://exp/shoot.tscn -- --cell=7,9 --out=/abs/file.png --v=mood,candles

const MapLoader = preload("res://generated/rooms/archive_room_3/1/map.gd")
const ROOM := "res://generated/rooms/archive_room_3/1"
const FadeWalls = preload("res://exp/fade_walls.gd")
const SILHOUETTE := preload("res://exp/silhouette.gdshader")

var room: MapLoader
var player: Sprite2D
var args := {}
var variants: PackedStringArray = []

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		args[kv[0]] = kv[1] if kv.size() > 1 else ""
	variants = String(args.get("v", "")).split(",", false)
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(ROOM.path_join("map.json")))
	room = MapLoader.new()
	room.name = "Room"
	add_child(room)
	room.open(ROOM, {"asset_root": data.assetRoot, "shadows": true})
	var cell_arg := String(args.get("cell", "7,9")).split(",")
	var cell := Vector2i(int(cell_arg[0]), int(cell_arg[1]))
	var asset: Dictionary = data.actorAssets.archive_hero
	player = Sprite2D.new()
	player.name = "archive_hero"
	player.centered = false
	player.texture = load(asset.file)
	player.region_enabled = true
	player.region_rect = Rect2(0, 0, asset.size[0], asset.size[1])
	player.offset = -Vector2(asset.anchor[0], asset.anchor[1])
	player.position = room.cell_center(cell)
	room.add_actor(player, 1)
	if "candles" in variants or "candles_flat" in variants:
		_candles()
	if "mood" in variants:
		_modulate(Color(0.80, 0.72, 0.62))
	if "outside" in variants:
		_outside_floor()
	if "base_edge" in variants:
		_base_edge()
	if "dais" in variants:
		_dais(cell)
	if "silhouette" in variants or "outline" in variants:
		_silhouette("outline" in variants)
	if "fade" in variants:
		_fade_walls()
	var camera := MapLoader.QuarterCamera.new()
	add_child(camera)
	var ground_size := Vector2(data.ground.size[0], data.ground.size[1])
	var bounds := room.camera_bounds(ground_size)
	if "outside" in variants or "base_edge" in variants:
		bounds = bounds.grow_individual(0, 0, 0, 24)
	camera.follow(player, bounds, 2)
	camera.make_current()
	for i in 6:
		await RenderingServer.frame_post_draw
	var image := get_viewport().get_texture().get_image()
	image.save_png(args.get("out", "/tmp/shot.png"))
	get_tree().quit()

func _modulate(color: Color) -> void:
	var canvas := CanvasModulate.new()
	canvas.color = color
	add_child(canvas)

# Stand-in light props: a candle stand with a warm PointLight2D at its flame.
func _candles() -> void:
	_modulate(Color(0.50, 0.50, 0.58) if "candles" in variants else Color(1, 1, 1))
	var glow := GradientTexture2D.new()
	glow.fill = GradientTexture2D.FILL_RADIAL
	glow.fill_from = Vector2(0.5, 0.5)
	glow.fill_to = Vector2(1.0, 0.5)
	glow.width = 192
	glow.height = 192
	var gradient := Gradient.new()
	gradient.set_color(0, Color.WHITE)
	gradient.set_color(1, Color.BLACK)
	glow.gradient = gradient
	for cell in [Vector2i(9, 9), Vector2i(3, 5), Vector2i(11, 2)]:
		var sprite := Sprite2D.new()
		sprite.centered = false
		sprite.texture = ImageTexture.create_from_image(Image.load_from_file("res://assets/characters/exp_candle/exp_candle.png"))
		sprite.offset = -Vector2(8, 32)
		sprite.position = room._prop_foot(cell, Vector2(1, 1))
		room.add_actor(sprite, 0)
		if "candles_flat" in variants:
			continue
		var light := PointLight2D.new()
		light.texture = glow
		light.color = Color(1.0, 0.78, 0.45)
		light.energy = 1.1
		light.position = sprite.position + Vector2(0, -30)
		# Ground pools are elliptical in quarter view.
		light.scale = Vector2(1.0, 0.6)
		room.add_child(light)

# Floor continues outside the room, darker, so the front low wall stands on ground instead of a drop.
func _outside_floor() -> void:
	var ground: Texture2D = room.get_node("Ground").texture
	var step_x := Vector2(room.size.x * 16, room.size.x * 8)
	var step_y := Vector2(-room.size.y * 16, room.size.y * 8)
	for i in range(-1, 2):
		for j in range(-1, 2):
			if i == 0 and j == 0:
				continue
			var copy := Sprite2D.new()
			copy.centered = false
			copy.texture = ground
			copy.position = step_x * i + step_y * j
			copy.z_index = -4
			copy.modulate = Color(0.42, 0.42, 0.5)
			room.add_child(copy)

# A wall base: the outer faces of the front low walls get a darker plinth below, ending on a lit edge line.
func _base_edge() -> void:
	var line := Line2D.new()
	line.width = 1
	line.default_color = Color8(0x46, 0x59, 0x7d)
	line.z_index = -1
	var plinth := Polygon2D.new()
	plinth.color = Color8(0x1c, 0x22, 0x33)
	plinth.z_index = -1
	# Bottom outline of the room: left corner -> bottom corner -> right corner, pushed down by the plinth.
	var left := room.cell_center(Vector2i(0, room.size.y - 1)) + Vector2(-16, 0)
	var bottom := room.cell_center(Vector2i(room.size.x - 1, room.size.y - 1)) + Vector2(0, 8)
	var right := room.cell_center(Vector2i(room.size.x - 1, 0)) + Vector2(16, 0)
	var drop := Vector2(0, 10)
	plinth.polygon = PackedVector2Array([left, bottom, right, right + drop, bottom + drop, left + drop])
	line.points = PackedVector2Array([left + drop, bottom + drop, right + drop])
	room.add_child(plinth)
	room.add_child(line)

# Raised dais mock: a 3×3 block of low wall pieces with the floor texture lifted on top.
func _dais(player_cell: Vector2i) -> void:
	var walls: TileMapLayer = room.get_node("Walls")
	var source_id := -1
	for i in walls.tile_set.get_source_count():
		var id := walls.tile_set.get_source_id(i)
		var atlas := walls.tile_set.get_source(id) as TileSetAtlasSource
		if atlas != null and atlas.texture_region_size.y == 32:
			source_id = id
	var cells: Array[Vector2i] = []
	for x in range(9, 12):
		for y in range(3, 6):
			cells.append(Vector2i(x, y))
			# Only the front edge shows a face; back cells would only leak their wall tops past the floor.
			if x == 11 or y == 5:
				walls.set_cell(Vector2i(x, y), source_id, Vector2i(3, 0))
	var top := Polygon2D.new()
	var ground: Texture2D = room.get_node("Ground").texture
	top.texture = ground
	var a := room.cell_center(Vector2i(9, 3)) + Vector2(0, -8)
	var b := room.cell_center(Vector2i(11, 3)) + Vector2(16, 0)
	var c := room.cell_center(Vector2i(11, 5)) + Vector2(0, 8)
	var d := room.cell_center(Vector2i(9, 5)) + Vector2(-16, 0)
	var lift := Vector2(0, -16)
	top.uv = PackedVector2Array([a, b, c, d])
	top.polygon = PackedVector2Array([a + lift + Vector2(0, -1), b + lift + Vector2(1, 0), c + lift + Vector2(0, 1), d + lift + Vector2(-1, 0)])
	top.z_index = 1
	top.color = Color(1.12, 1.08, 1.0)
	room.add_child(top)
	# A lit rim on the front edges and a dark seam on the back edges show where the raised top ends.
	for edge in [[d + lift, c + lift, b + lift, Color8(0xe0, 0xb2, 0x7a)], [d + lift, a + lift, b + lift, Color8(0x3b, 0x2a, 0x1e)]]:
		var rim := Line2D.new()
		rim.points = PackedVector2Array([edge[0], edge[1], edge[2]])
		rim.width = 1
		rim.default_color = edge[3]
		rim.z_index = 1
		room.add_child(rim)
	if player_cell in cells:
		player.position += lift
		player.z_index = 2

func _silhouette(outline_only: bool) -> void:
	var ghost := Sprite2D.new()
	ghost.centered = false
	ghost.texture = player.texture
	ghost.region_enabled = true
	ghost.region_rect = player.region_rect
	ghost.offset = player.offset
	ghost.position = player.position
	ghost.z_index = 100
	var material := ShaderMaterial.new()
	material.shader = SILHOUETTE
	material.set_shader_parameter("outline_only", outline_only)
	ghost.material = material
	room.add_child(ghost)

func _fade_walls() -> void:
	var walls: TileMapLayer = room.get_node("Walls")
	walls.set_script(FadeWalls)
	walls.set("player", player)
	walls.set("room", room)
	walls.notify_runtime_tile_data_update()
