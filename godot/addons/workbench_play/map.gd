extends Node2D
## Coordinates are local to the ground image. Actor origins are their feet.

const ASSETS := "res://assets/characters/"
## "!" is a hazard cell: ground everyone walks on like ".", which hazard_at() names; play sends the player back.
const PASS_VALUES := {46: "walk", 35: "block", 61: "platform", 33: "walk"}
const SIDE_BOX := Vector2(0.5, 0.9)
const PASS_MARKS := {"walk": ".", "block": "#", "platform": "=", "hazard": "!"}

# Kept in sync with app/src/shared/maker/roomLightRules.json by the room light rule test.
const OUTSIDE_FLOOR := 0.42
# The floor outside a quarter room: the room's own plain floor cells continued on the same 2:1 grid, darker away
# from the room. OUTSIDE_FADE is 0.08 + 0.5·e^(−d/3) at d = 0..10 cells, read between points in a straight line and the
# last value past 10. Kept in sync with app/src/shared/maker/roomLightRules.json (outsideFade) and roomOutsideFloor().
const OUTSIDE_API := 1
const OUTSIDE_FADE: Array[float] = [0.58, 0.4383, 0.3367, 0.2639, 0.2118, 0.1744, 0.1477, 0.1285, 0.1147, 0.1049, 0.0978]
const PROP_BLOCK_API := 1
const FLIP_BLOCK_API := 1
const BRIGHT_OUTSIDE_API := 1
# Draws the outside floor under the translucent edge of a smooth ground (ground.smoothOutside).
const SMOOTH_OUTSIDE_API := 1
const SMOOTH_CLIFF_API := 1
const BRIGHT_OUTSIDE_FADE: Array[float] = [0.68, 0.6176, 0.573, 0.5409, 0.518, 0.5016, 0.4898, 0.4813, 0.4753, 0.471, 0.4678]
const OUTSIDE_HASH := Vector2i(92821, 68917)
# The app refuses to put a dimmed or lit room into a game whose map.gd is older (roomLight.ts ROOM_LIGHT_API).
const LIGHT_API := 1
const PROP_LIGHT_API := 1
const LIGHT_ENERGY := 1.1
const LIGHT_FLATTEN := 0.6
# Raised floors and stairs (map version 3, design.md 7). Kept in sync with app/src/shared/maker/heightRules.json.
const HEIGHT_API := 1
const HEIGHT_MAX_LEVEL := 3
const HEIGHT_TREADS := 4
const HEIGHT_SORT_RATIO := 0.5
const STAIR_UP := {"N": Vector2i(0, -1), "W": Vector2i(-1, 0)}
# Background and foreground pictures. Kept in sync with app/src/shared/maker/map.ts readMapPictures and
# app/src/shared/display.ts pictureAt.
const PICTURE_API := 1
# Values a newer room can hold: backdrop, a picture's lit, an exit's tall, an enemy's lunge, box or blank height faces. The app asks for it only when a room uses one.
const ROOM_VALUES_API := 4
const PROP_LAYER_API := 1
const GROUND_MOTION_API := 1
# The room's goal and items laid out as decoration (room_end.gd, room_objects.gd).
const ROOM_GOAL_API := 3
const TASK_API := 2
const ROOM_EFFECTS_API := 1
# The room's ambience, pickupSound and goal.collectedSound are heard (room_music.gd, room_objects.gd).
const ROOM_SOUND_API := 2
const ACTION_EFFECT_API := 1
const QUARTER_FLOOR_API := 1
const TOP_WALL_API := 1
const BOX_WALL_API := 2
const SHADOW_FREE_ROOM_API := 1
const STAND_LINE_API := 1
const TOUCH_PICKUP_API := 1
const SHADOW_LIFT_API := 1
const FLAT_SHADOW_API := 1
const SLIP_API := 1
const TIMED_PROPS_API := 1
# An enemy set to trail is drawn as a snake that follows its own way (snake_trail.gd).
const TRAIL_API := 1
# Or as one that walks on legs of its own (walk_trail.gd).
const WALK_API := 1
# Both kinds of movement work in quarter and side rooms as well.
const TRAIL_VIEWS_API := 1
const STITCH_API := 1

signal passage_changed
const PICTURE_ID := "^[a-z][a-z0-9-]{0,47}$"
const PICTURE_EDGE := 4096
# Back pictures sit right behind the ground (−3), over the outside floor (−5) and a game's own backdrop (ember miner −5).
const PICTURE_BACK_Z := -4
const PICTURE_FRONT_Z := 8
const PICTURE_FRONT_SPEED := 2.5
const BACKDROP_Z := -6
## Where a raised prop or actor stands on the ground; its node sits lower, at its sort position.
const OUTSIDE := &"workbench_outside_floor"
const ACTOR := &"workbench_actor"
const LIFT := &"workbench_lift"
const FIXED := &"workbench_fixed" # A wall piece or prop that _order_depth put in its place.
## Set this meta to false on an actor to keep its hidden parts hidden.
const SILHOUETTE := &"workbench_silhouette"
const LIES := &"workbench_lies"
const SILHOUETTE_TINT := Color(0.78, 0.82, 0.91, 0.6)
const SILHOUETTE_DARK_TINT := Color(0.11, 0.13, 0.2, 0.6)
# The silhouette mask redraws the wall pieces drawn in front of an actor; where a wall pixel covers the actor's picture
# it paints a tint over it, dark on pale walls and pale on dark ones. Room scenes copy only map.gd, so the shader lives here.
const SILHOUETTE_SHADER := """
shader_type canvas_item;
render_mode unshaded;
uniform sampler2D actor_tex : filter_nearest;
uniform vec2 tex_size;
uniform vec2 region_pos;
uniform vec2 region_size;
uniform vec2 top_left;
uniform bool flip_h;
uniform bool flip_v;
uniform vec2 inv_x;
uniform vec2 inv_y;
uniform vec2 inv_o;
uniform vec4 tint : source_color;
uniform vec4 dark_tint : source_color;
varying vec2 here;
void vertex() {
	// Canvas coordinates: each piece mask sits at its own sort position, so local vertices differ between masks.
	here = (MODEL_MATRIX * vec4(VERTEX, 0.0, 1.0)).xy;
}
void fragment() {
	vec4 wall = texture(TEXTURE, UV);
	if (wall.a < 0.5) discard;
	vec2 uv = (inv_x * here.x + inv_y * here.y + inv_o - top_left) / region_size;
	if (uv.x < 0.0 || uv.y < 0.0 || uv.x >= 1.0 || uv.y >= 1.0) discard;
	if (flip_h) uv.x = 1.0 - uv.x;
	if (flip_v) uv.y = 1.0 - uv.y;
	if (texture(actor_tex, (region_pos + uv * region_size) / tex_size).a < 0.5) discard;
	COLOR = dot(wall.rgb, vec3(0.2126, 0.7152, 0.0722)) > 0.55 ? dark_tint : tint;
}
"""

var size := Vector2i.ZERO
var tile_size := 32
var view := ""
var has_quarter_box_walls := false
var hazard: Dictionary = {}
var _slip := {}
var _pass: Array = []
var _shadow_floor: Image
var _spawns: Array = []
var _exits: Dictionary = {}
var _door_at := {}
var _blocked_exits: Dictionary = {}
var _collision_layer := 1
var _prop_blocks := {}
var _expanded_blocks := {}
var _prop_passages := {} # Exits and painted cells, where no prop closes the way.
var _tight := {} # By feet, then by pair of cells: whether a prop stops those feet between the two centres.
var hero_radius := Vector2.ZERO
var _side_blocks: Array[Rect2] = []
var _stand_lines: Array[Rect2] = []
var _ledges: Array[Rect2] = []
## The placed props by their index in map.json: {sprite, spot (the ground point), offset (the picture's own)}.
var _placed_props: Dictionary = {}
var _prop_metadata := {}
var _state_pictures := {}
var _smooth_props: Dictionary = {}
var _depth_grid := {}
var _foot_depths := {}
var _sort_items := {}
## What change_prop works the passage out from again: the open map, its rows before tall props, and the ledge thickness.
var _map_data: Dictionary = {}
var _saved_rows: Array = []
var _platform_thickness := 0
var _asset_root := ASSETS
var _room_nodes: Array[Node2D] = []
var _wall_top := 0.0
var _wall_floor: Node2D
var _silhouettes := false
var _silhouette_shader: Shader
# Actor (Node2D) → GhostMask. Untyped like _lifted: a game frees its actors (an enemy dies) and a typed dictionary
# cannot look up or drop a freed key.
var _ghosts := {}
var _wall_pieces: Array[Dictionary] = []
var _floor_thickness := 0
var _floor_styles := {}
var _hidden_floor := {}
var _brightness := 1.0
## Whether this room is darkened and lit: quarter and side rooms, and top-down rooms with a backdrop.
var _lit := false
var _outside_below := 0.0
var _lights: Array[PointLight2D] = []
var _levels: Array[PackedByteArray] = []
# next_step's shared way: the goal cell it was searched for, and each cell's next cell towards it.
var _flows := {} # By feet, the goal and its ways: enemies of different sizes take turns every frame.
var _flow := {}
var _flow_searches := 0
var _stairs: Dictionary[Vector2i, String] = {}
var _height_step := 0
var _closed_edges: Array[PackedVector2Array] = []
var _closed_edge_cells: Array = []
var _height_pieces: Array[HeightPiece] = []
var _actors: Array[Node2D] = []
var _pieces_by_cell: Dictionary[Vector2i, Array] = {}
# Actor (Node2D) → its picture, first position and offset.
var _lifted := {}
## Problems the last open() met in a room with heights, one Korean line each, for the preview screen (also printed in
## English to the output).
var problems: Array[String] = []

## The loader's _process runs after nodes at the default priority 0, such as actors that move themselves in their own
## _process, so their lift uses this frame's position. A game can still set
## another priority after creating the loader.
func _init() -> void:
	process_priority = 1000
	child_exiting_tree.connect(_forget)

## Remove an actor from tracking when it leaves the room.
func _forget(node: Node) -> void:
	_actors.erase(node)
	_foot_depths.erase(node)
	_release_canvas(node, true)
	# The picture goes back where the game had it, after this removal (the parent may be busy now).
	if _lifted.has(node):
		_unwrap.call_deferred(_lifted[node])
		_lifted.erase(node)

func open(directory: String, options: Dictionary = {}) -> bool:
	var path := directory.path_join("map.json")
	# Every refusal below leaves its reason in problems, in Korean, for the game to show.
	problems.clear()
	if not FileAccess.file_exists(path):
		push_error("Missing map.json: " + path)
		problems.append("맵 파일(map.json)이 없습니다.")
		return false
	var map_file := FileAccess.open(path, FileAccess.READ)
	if map_file == null:
		push_error("Cannot open map.json: " + path)
		problems.append("맵 파일(map.json)을 읽지 못했습니다.")
		return false
	var json := JSON.new()
	if json.parse(map_file.get_as_text()) != OK:
		push_error("Invalid map.json at line %d (%s): %s" % [json.get_error_line(), json.get_error_message(), path])
		problems.append("맵 파일(map.json)의 JSON 형식이 올바르지 않습니다.")
		return false
	if not json.data is Dictionary:
		push_error("Expected a JSON object in map.json: " + path)
		problems.append("맵 파일(map.json)의 JSON은 객체여야 합니다.")
		return false
	return open_data(directory, json.data, options)

func open_data(folder: String, data: Dictionary, options: Dictionary = {}) -> bool:
	problems.clear()
	var raw_size: Variant = data.get("size")
	if not _valid_size(raw_size):
		push_error("Invalid map.json size: " + folder)
		problems.append("맵 파일(map.json)의 크기(size)는 양의 정수 두 개여야 합니다.")
		return false
	var dimensions := _point(raw_size)
	var width := int(data.get("tileSize", 0))
	var projection: String = data.get("view", "")
	var version := int(data.get("version", 0))
	if width <= 0 or projection not in ["quarter", "side", "top-down"] or (version not in [1, 2, 3] and not (version == 4 and projection == "side")):
		push_error("Invalid map: " + folder)
		problems.append("맵 파일(map.json)의 타일 크기, 보기, 판(1–4)이 맞지 않습니다.")
		return false
	for prop in data.get("props", []):
		if prop is Dictionary and prop.has("standLine"):
			var line: Variant = prop.standLine
			if version != 4 or prop.get("pass") != "platform" or not line is Array or line.size() != 3 or not _layer_int(line[0], 0, 65535) or not _layer_int(line[1], line[0] + 1, 65536) or not _layer_int(line[2], 0, 65535):
				problems.append("소품의 밟는 선이 잘못되었습니다.")
				return false
	var rows: Array = data.get("pass", [])
	var ground: Texture2D
	var layer_number := int(options.get("collision_layer", 1))
	var platform_thickness := clampi(int(options.get("platform_thickness", width)), 1, width)
	if version >= 2:
		var file: String = data.get("ground", {}).get("file", "")
		ground = _texture(folder.path_join(file)) if not file.is_empty() else null
		if ground == null or not _valid_pass(rows, dimensions, projection) or layer_number not in range(1, 33):
			push_error("Invalid ground, pass or collision layer: " + folder)
			if ground == null:
				problems.append("바닥 그림(%s)을 읽지 못했습니다. Godot에서 프로젝트를 열어 가져오기를 마치세요." % (file if not file.is_empty() else "map-ground.png"))
			if not _valid_pass(rows, dimensions, projection):
				problems.append("통행(pass) 줄이 방 크기와 맞지 않습니다.")
			if layer_number not in range(1, 33):
				problems.append("충돌 레이어 번호가 1–32가 아닙니다.")
			return false
	if version == 3:
		var problem := ["the view is not quarter", "쿼터뷰 방이 아닙니다"] if projection != "quarter" else _height_problem(data, dimensions, width)
		if not problem.is_empty():
			push_error("Invalid heights or stairs: %s (%s)" % [folder, problem[0]])
			problems.append("높이 정보가 맞지 않아 방을 열지 못했습니다: " + problem[1])
			return false
	for node in _room_nodes:
		node.get_parent().remove_child(node)
		node.queue_free()
	_room_nodes.clear()
	hero_radius = Vector2.ZERO
	_wall_floor = null
	_wall_top = 0.0
	has_quarter_box_walls = false
	_lights.clear()
	_wall_pieces.clear()
	# Actors stay registered across rooms; their pictures take the new room's heights right below.
	_drop_unlifted()
	_brightness = 1.0
	_outside_below = 0.0
	_exits.clear()
	_door_at.clear()
	_blocked_exits.clear()
	_collision_layer = layer_number
	_stand_lines.clear()
	_ledges.clear()
	size = dimensions
	tile_size = width
	view = projection
	_silhouettes = view in ["quarter", "top-down"] and bool(options.get("silhouettes", true))
	_reset_ghosts()
	_asset_root = options.get("asset_root", ASSETS)
	_pass = rows if version >= 2 else []
	_placed_props.clear()
	_prop_metadata.clear()
	_state_pictures.clear()
	_smooth_props.clear()
	_depth_grid.clear()
	_foot_depths.clear()
	for actor in _sort_items.keys():
		_release_canvas(actor)
	_map_data = data
	hazard = data.get("hazard", {})
	_slip.clear()
	if view != "side" and data.has("terrain"):
		for terrain: Dictionary in data.get("terrains", []):
			if terrain.get("pass", "walk") == "walk" and terrain.get("slip", 0) > 0:
				_slip[terrain.id] = terrain.slip / 100.0
	_saved_rows = _pass.duplicate()
	_platform_thickness = platform_thickness
	_spawns = data.get("actors", []).duplicate() if version >= 2 else []
	_read_heights(data if version == 3 else {})
	_flows.clear()
	for actor in _lifted.keys():
		_lift(actor)
	y_sort_enabled = view != "side"
	texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	if version == 1:
		push_warning("Map v1 has no ground image. Only coordinates are available: " + folder)
		return true
	var floor_sprite := Sprite2D.new()
	floor_sprite.name = "Ground"
	floor_sprite.centered = false
	_shadow_floor = null
	floor_sprite.texture = ground
	if data.ground.get("display", "") == "smooth":
		floor_sprite.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
	floor_sprite.z_index = -3
	_add_room_node(floor_sprite)
	var floor_data: Dictionary = data.ground
	if floor_data.has("motion"):
		var motion := _ground_motion(folder, data, ground)
		if motion == null:
			problems.append("바닥 물결 그림을 읽지 못해 멈춘 채로 보입니다")
		else:
			_add_room_node(motion)
	if view == "quarter":
		_read_floor(data)
		_build_walls(data)
		_build_heights(data, floor_sprite)
	elif view == "top-down":
		_build_walls(data)
	var backdrop = data.get("backdrop")
	var has_backdrop: bool = backdrop is String and backdrop.begins_with("#") and Color.html_is_valid(backdrop)
	_lit = view != "top-down" or has_backdrop
	if _lit:
		_build_brightness(data)
	if has_backdrop:
		var empty := Backdrop.new()
		empty.name = "Backdrop"
		empty.color = Color.html(backdrop)
		empty.z_index = BACKDROP_Z
		_add_room_node(empty)
	if view == "side":
		_block_tall_props(data)
	_build_prop_blocks(data)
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
	var boxes: Array[DepthBox] = []
	var shadows := {}
	for prop in props:
		var sprite := Sprite2D.new()
		sprite.name = "Prop%d" % prop._index
		var meta := _set_prop(sprite, prop.name)
		_prop_metadata[prop.name] = meta
		if prop.has("timedChange") and prop.get("change", prop.timedChange).has("seconds"):
			_state_picture(prop.name, prop.timedChange.to, meta)
		var footprint := _placed_footprint(prop, meta)
		var cell := Vector2i(int(prop.x), int(prop.y))
		sprite.position = _prop_foot(cell, footprint) + _point(prop.get("offset", [0, 0]))
		sprite.scale = Vector2.ONE * float(prop.get("scale", 1))
		if prop.get("facing") == "left":
			# 「보는 쪽: 왼쪽」: mirrored about the anchor; layers and light follow the scale.
			sprite.scale.x = -sprite.scale.x
		if data.get("footShadows", false) and not prop.get("noFootShadow", false) and _on_floor(sprite.position, prop):
			if not shadows.has(prop.name):
				shadows[prop.name] = _foot_shadow(meta, sprite)
			if not shadows[prop.name].is_empty():
				var shade := Sprite2D.new()
				shade.name = "FootShadow"
				_put_foot_shadow(sprite, shade, shadows[prop.name], sprite.position)
				shade.show_behind_parent = true
				sprite.add_child(shade)
		var placed := {"sprite": sprite, "spot": sprite.position, "offset": sprite.offset}
		_placed_props[prop._index] = placed
		var height := _level(cell) * _height_step
		if view == "quarter":
			boxes.append(_depth_box(placed, cell, Vector2i(footprint), height))
		sprite.z_index = (1 if prop.get("front", false) else -2) if view == "side" else 0
		var switch_light = prop.get("change", {}).get("light")
		if (_lit or switch_light != null) and sprite.texture != null:
			var light := _add_light(sprite, meta.get("light"))
			if light != null:
				light.position.y -= height
				if switch_light != null:
					placed.light = light
					light.enabled = switch_light == "off"
		sprite.set_meta("map_order", int(prop.order))
		_add_room_node(sprite)
	if not boxes.is_empty():
		_order_depth(boxes)
	for exit: Dictionary in data.get("exits", []):
		var sprite := Sprite2D.new()
		sprite.name = exit.id
		sprite.set_meta("map_order", 9223372036854775807)
		sprite.z_index = -1 if view == "side" else 0
		_exits[exit.id] = {"data": exit, "sprite": sprite}
		sprite.position = exit_spot(exit.id).round()
		set_exit_open(exit.id, false)
		var frame: String = exit.get("frame", "")
		var closed := _read(_asset_root.path_join(frame).path_join("prop.json")) if not frame.is_empty() else {}
		if closed.get("exitFrame") == true and closed.get("exitLayer") == "floor" and not _quarter_box_frame(closed):
			sprite.z_index = 0
			_add_room_node(sprite, _flat_wall_floor())
		else:
			_add_room_node(sprite)
		var door_cell := Vector2i(_point(exit.cell))
		if not _door_at.has(door_cell): # Of two exits on one cell the first leads out.
			_door_at[door_cell] = exit.id
	for id in _exits:
		_exits[id].cells = _door_span(id)
	_build_pictures(folder, data.get("pictures", []))
	# Last, so the walls and props that widen the camera's room are known.
	if view == "quarter" and options.get("outside_floor", true):
		_build_outside_floor(ground, data, bool(options.get("outside_floor_copies", false)))
	return true

func cell_center(cell: Vector2i) -> Vector2:
	if view == "quarter":
		return Vector2((cell.x - cell.y + size.y) * tile_size / 2.0, (cell.x + cell.y + 1) * tile_size / 4.0)
	return (Vector2(cell) + Vector2(0.5, 0.5)) * tile_size

# Round the diamond's origin once. Its geometric centre is used separately for sorting.
func _quarter_floor_at(cell: Vector2i) -> Vector2:
	return (cell_center(cell) - Vector2(tile_size / 2.0, tile_size / 4.0)).round()

func cell_at(at: Vector2) -> Vector2i:
	return Vector2i(_cell_point(at).floor())

## Squared distance in cell units from a room point to the cell, zero inside the cell.
func cell_distance_squared(at: Vector2, cell: Vector2i) -> float:
	var point := _cell_point(at)
	var origin := Vector2(cell)
	return point.distance_squared_to(point.clamp(origin, origin + Vector2.ONE))

## Height (px) of the ground at a room point: the raised floor under it, or between the two levels on a stair.
func height_at(at: Vector2) -> float:
	var point := _cell_point(at)
	var cell := Vector2i(point.floor())
	var level := _level(cell)
	if not _stairs.has(cell):
		return level * _height_step
	var inside := point - Vector2(cell)
	var climb := 1.0 - (inside.y if _stairs[cell] == "N" else inside.x)
	return (level + clampf(climb, 0.0, 1.0)) * _height_step

## Whether an actor can walk in a straight line from one room point to another (design.md 7-5): every cell edge it
## crosses must be open, and a crossing exactly through a cell corner needs both L-shaped routes open. A move that starts
## or ends exactly on a corner is checked as if it went on through it, so a walk split there stops where one move would
## and the answer is the same both ways.
func can_move(from: Vector2, to: Vector2, radius := Vector2.ZERO) -> bool:
	return blocked_by(from, to, radius).is_empty()

## The point to walk to next on the way from `from` to `to`: the centre of the first neighbouring cell on the
## shortest way through open cell edges (the can_move rules: stairs lead up and down; cliffs, stair sides and blocked
## cells do not). `to` itself once in its cell, or when there is no way or it is outside the room. Near a corner, where
## the straight move to that centre is closed, a point the actor can reach first (the middle of an edge of its cell).
## The way is searched once backwards from the goal cell and shared by every caller until the goal cell changes or
## another room opens. An actor that can go straight can be sent straight by the game.
## A pursuer can stay put when there is no route, instead of heading straight for the closed edge.
func next_step(from: Vector2, to: Vector2, stop_if_unreachable := false, radius := Vector2.ZERO) -> Vector2:
	var start := Vector2i(_cell_point(from).floor())
	var goal := Vector2i(_cell_point(to).floor())
	var bounds := Rect2i(Vector2i.ZERO, size)
	if not bounds.has_point(start) or not bounds.has_point(goal):
		return to
	# The flow never crosses a partial cell. Join it from the open part at either end.
	if _partial(start, radius) or _partial(goal, radius):
		if blocked_by(from, to, radius, true).is_empty():
			return to
		if _partial(goal, radius):
			goal = _open_neighbour(to, radius)
			if _partial(goal, radius):
				return from
		if _partial(start, radius):
			_flow_to(goal, radius)
			var exit := _open_neighbour(from, radius, true)
			return from if exit == start else cell_center(exit)
		if start == goal:
			return cell_center(goal)
	elif start == goal:
		return to
	_flow_to(goal, radius)
	if not _flow.has(start):
		return from if stop_if_unreachable else to
	var next: Vector2i = _flow[start]
	var own := cell_center(start)
	var candidates: Array[Vector2] = [cell_center(next), (own + cell_center(next)) / 2.0, own]
	for step in [Vector2i.RIGHT, Vector2i.DOWN, Vector2i.LEFT, Vector2i.UP]:
		candidates.append((own + cell_center(start + step)) / 2.0)
	for point in candidates:
		if blocked_by(from, point, radius, true).is_empty():
			return point
	return cell_center(next)

func _open_neighbour(at: Vector2, radius: Vector2, on_route := false) -> Vector2i:
	var cell := cell_at(at)
	var best := cell
	var distance := INF
	for step in [Vector2i.RIGHT, Vector2i.DOWN, Vector2i.LEFT, Vector2i.UP]:
		var other: Vector2i = cell + step
		if _partial(other, radius) or (on_route and not _flow.has(other)):
			continue
		var point := cell_center(other)
		var d := at.distance_squared_to(point)
		if d < distance and blocked_by(at, point, radius, true).is_empty():
			best = other
			distance = d
	return best

## Every cell's next cell on its shortest way to `goal` (the goal maps to itself; cells with no way are absent).
func _flow_to(goal: Vector2i, radius := Vector2.ZERO) -> void:
	if _prop_blocks.is_empty():
		radius = Vector2.ZERO
	if _flows.has(radius) and _flows[radius][0] == goal:
		_flow = _flows[radius][1]
		return
	_flow = {goal: goal}
	_flows[radius] = [goal, _flow]
	_flow_searches += 1
	var bounds := Rect2i(Vector2i.ZERO, size)
	var queue: Array[Vector2i] = [goal]
	while not queue.is_empty():
		var cell: Vector2i = queue.pop_front()
		# A pushed enemy can leave a hazard, however deep in it, but nobody routes through one.
		var wet := hazard_at(cell)
		for step in [Vector2i.RIGHT, Vector2i.DOWN, Vector2i.LEFT, Vector2i.UP]:
			var other: Vector2i = cell + step
			if _flow.has(other) or not bounds.has_point(other) or _partial(other, radius) or not _edge_open(other, cell) or _too_tight(other, cell, radius):
				continue
			if wet and not hazard_at(other):
				continue
			_flow[other] = cell
			queue.append(other)

## A cell the ways leave out for these feet: a prop's area is in it, or reaches its centre.
func _partial(cell: Vector2i, radius: Vector2) -> bool:
	return _prop_blocks.has(cell) or _too_tight(cell, cell, radius)

func _too_tight(a: Vector2i, b: Vector2i, radius: Vector2) -> bool:
	if _prop_blocks.is_empty() or radius == Vector2.ZERO:
		return false
	if not _tight.has(radius):
		_tight[radius] = {}
	var known: Dictionary = _tight[radius]
	var key := Rect2i(a, b - a)
	if not known.has(key):
		known[key] = hits_prop(cell_center(a), cell_center(b), radius)
	return known[key]

## Why can_move(from, to) is false: "blocked" (a cell that is not walkable), "cliff" (a height step without a stair),
## "stair_side" (the side or wrong end of a stair); "" when the move is open.
## avoid_hazards: stepping from safe ground onto a hazard is "blocked" too.
func blocked_by(from: Vector2, to: Vector2, radius := Vector2.ZERO, avoid_hazards := false) -> String:
	var a := _cell_point(from)
	var b := _cell_point(to)
	var cell := Vector2i(a.floor())
	if pass_at(cell) != "walk" or pass_at(Vector2i(b.floor())) != "walk" or hits_prop(from, to, radius):
		return "blocked"
	var crossings: Array[Vector3] = []
	for axis in 2:
		var start := a[axis]
		var end := b[axis]
		# Any change counts: a tiny move across a cell line still crosses that edge.
		if start == end:
			continue
		var step := 1 if end > start else -1
		var line := floori(start) + (1 if step > 0 else 0)
		while (step > 0 and line <= end) or (step < 0 and line > end):
			crossings.append(Vector3((line - start) / (end - start), axis, step))
			line += step
	crossings.sort_custom(func(p: Vector3, q: Vector3) -> bool: return p.x < q.x)
	var i := 0
	while i < crossings.size():
		var here := crossings[i]
		if i + 1 < crossings.size() and is_equal_approx(crossings[i + 1].x, here.x) and int(crossings[i + 1].y) != int(here.y):
			var dx := Vector2i(int(here.z) if int(here.y) == 0 else int(crossings[i + 1].z), 0)
			var dy := Vector2i(0, int(here.z) if int(here.y) == 1 else int(crossings[i + 1].z))
			var corner := cell + dx + dy
			if avoid_hazards and hazard_at(corner) and not hazard_at(cell):
				return "blocked"
			var reason := _routes_closed(cell, corner)
			if not reason.is_empty():
				return reason
			cell = corner
			i += 2
			continue
		var next := cell + (Vector2i(int(here.z), 0) if int(here.y) == 0 else Vector2i(0, int(here.z)))
		if avoid_hazards and hazard_at(next) and not hazard_at(cell):
			return "blocked"
		if not _edge_open(cell, next):
			return _edge_reason(cell, next)
		cell = next
		i += 1
	var end := _corner_closed(a, b)
	return end if not end.is_empty() else _corner_closed(b, a)

## The end b of a move lying exactly on a cell corner: if going on in the same direction would cross the corner diagonally,
## both L-shaped routes between the cell before it and the cell after it must be open. Returns
## the reason it is closed, or "".
func _corner_closed(a: Vector2, b: Vector2) -> String:
	if a == b or not (is_equal_approx(b.x, roundf(b.x)) and is_equal_approx(b.y, roundf(b.y))):
		return ""
	var corner := Vector2(roundf(b.x), roundf(b.y))
	var direction := (b - a).normalized() * 0.001
	var before := Vector2i((corner - direction).floor())
	var after := Vector2i((corner + direction).floor())
	if before.x == after.x or before.y == after.y:
		return ""
	return _routes_closed(before, after)

## Diagonal neighbours: both L-shaped routes between them must be open. The first closed edge's reason, or "".
func _routes_closed(from: Vector2i, to: Vector2i) -> String:
	var side_x := Vector2i(to.x, from.y)
	var side_y := Vector2i(from.x, to.y)
	for edge in [[from, side_x], [side_x, to], [from, side_y], [side_y, to]]:
		if not _edge_open(edge[0], edge[1]):
			return _edge_reason(edge[0], edge[1])
	return ""

## Why the edge between two neighbouring cells is closed (blocked_by's words).
func _edge_reason(a: Vector2i, b: Vector2i) -> String:
	if pass_at(a) != "walk" or pass_at(b) != "walk":
		return "blocked"
	return "stair_side" if _stairs.has(a) or _stairs.has(b) else "cliff"

## The closed edges as cell pairs [[x, y], [x', y']], in row order (the shared fixture's form).
func closed_edge_cells() -> Array:
	return _closed_edge_cells.duplicate(true)

## Segments (room points) of the closed edges between two walkable cells: cliffs and stair sides.
func closed_edges() -> Array[PackedVector2Array]:
	return _closed_edges.duplicate()

func slip_at(cell: Vector2i) -> float:
	if _slip.is_empty() or pass_at(cell) != "walk" or hazard_at(cell):
		return 0.0
	return _slip.get(_map_data.terrain[cell.y][cell.x], 0.0)

func pass_at(cell: Vector2i) -> String:
	if _blocked_exits.has(cell):
		return "block"
	return _ground_pass_at(cell)

func _ground_pass_at(cell: Vector2i) -> String:
	if _pass.is_empty() or not Rect2i(Vector2i.ZERO, size).has_point(cell):
		return "block"
	return PASS_VALUES[_pass[cell.y].unicode_at(cell.x)]

## Ignore only the lock on the destination. An adjacent wall or a drop still separates the two cells.
func can_reach_door(cell: Vector2i, door: Vector2i) -> bool:
	if _ground_pass_at(door) != "walk":
		return false
	if cell == door:
		return true
	var delta := (door - cell).abs()
	if _level(cell) != _level(door):
		return false
	if delta.x + delta.y == 1:
		return (view != "side" or delta.y == 0) and pass_at(cell) == "walk" and _height_edge_open(cell, door)
	if view != "quarter" or delta != Vector2i.ONE:
		return false
	# A screen axis meets the diamond at a corner. Either route around it must be open.
	for via in [Vector2i(cell.x, door.y), Vector2i(door.x, cell.y)]:
		if _edge_open(cell, via) and _height_edge_open(via, door):
			return true
	return false

## Side rooms: a prop whose pass is "block" also blocks the rows its picture reaches above its footprint (the
## prop's 「위쪽 여유」), so a tall door cannot be jumped over. The picture counts at the room's 「배치 배율」 (walk check G1).
## Only plain walk cells change; exits stay passable.
func _block_tall_props(data: Dictionary) -> void:
	var exits := {}
	for exit: Dictionary in data.get("exits", []):
		exits[Vector2i(int(exit.cell[0]), int(exit.cell[1]))] = true
	var rows: Array = _pass.duplicate()
	for prop: Dictionary in data.get("props", []):
		if prop.get("pass") != "block":
			continue
		var folder := _asset_root.path_join(str(prop.name))
		var meta := _read(folder.path_join("prop.json"))
		if prop.get("blockBy") == "collision" and meta.has("collision"):
			continue
		for cell in cells_above(prop, meta):
			if exits.has(cell) or rows[cell.y].unicode_at(cell.x) != 46:
				continue
			rows[cell.y] = rows[cell.y].substr(0, cell.x) + "#" + rows[cell.y].substr(cell.x + 1)
	_pass = rows

## The cells a side room's prop also blocks: those its picture covers above its footprint.
func cells_above(prop: Dictionary, meta: Dictionary) -> Array[Vector2i]:
	var cells: Array[Vector2i] = []
	var texture := _texture(_asset_root.path_join(str(prop.name)).path_join(str(prop.name) + ".png"))
	if meta.is_empty() or texture == null:
		return cells
	var footprint := Vector2i(_point(meta.get("footprint", [1, 1])))
	var above := roundi(texture.get_height() * float(prop.get("scale", 1)) / float(tile_size)) - footprint.y
	for y in range(maxi(int(prop.y) - above, 0), int(prop.y)):
		for x in range(int(prop.x), mini(int(prop.x) + footprint.x, size.x)):
			cells.append(Vector2i(x, y))
	return cells

# The saved pass rows hold the ground. Only movement tests the precise shape.
# Clip at cell edges so an exit or a painted passage overrides just its own cell.
func _build_prop_blocks(data: Dictionary) -> void:
	_prop_blocks.clear()
	_side_blocks.clear()
	_expanded_blocks.clear()
	_tight.clear()
	var excluded := {}
	for edit: Dictionary in data.get("passEdits", []):
		excluded[Vector2i(int(edit.x), int(edit.y))] = true
	for door: Dictionary in data.get("exits", []):
		excluded[Vector2i(_point(door.cell))] = true
	_prop_passages = excluded
	for prop: Dictionary in data.get("props", []):
		if prop.get("blockBy") != "collision" or prop.get("pass", "block") != "block":
			continue
		var meta := _read(prop_file(prop.name))
		var box: Dictionary = meta.get("collision", {})
		if box.is_empty():
			# A replacement picture can lose its rectangle. Fall back to ordinary cell walls.
			_pass = _pass.duplicate()
			for cell in prop_cells(prop):
				if not excluded.has(cell):
					_pass[cell.y] = _pass[cell.y].substr(0, cell.x) + "#" + _pass[cell.y].substr(cell.x + 1)
			continue
		var foot := _prop_foot(Vector2i(int(prop.x), int(prop.y)), _placed_footprint(prop, meta)) + _point(prop.get("offset", [0, 0]))
		var scale_by := Vector2(-1 if prop.get("facing") == "left" else 1, 1) * float(prop.get("scale", 1))
		var at := foot + (Vector2(box.x, box.y) - _point(meta.anchor)) * scale_by
		var rect := Rect2(at, Vector2(box.width, box.height) * scale_by).abs()
		var corners := _box_outline(rect)
		var low := Vector2(size)
		var high := Vector2.ZERO
		for corner in corners:
			var point := _cell_point(corner)
			low = low.min(point)
			high = high.max(point)
		for y in range(maxi(0, floori(low.y)), mini(size.y, ceili(high.y))):
			for x in range(maxi(0, floori(low.x)), mini(size.x, ceili(high.x))):
				var cell := Vector2i(x, y)
				if excluded.has(cell):
					continue
				for piece in Geometry2D.intersect_polygons(corners, _cell_outline(cell)):
					_add_prop_piece(cell, piece)

func _box_outline(rect: Rect2) -> PackedVector2Array:
	return PackedVector2Array([rect.position, Vector2(rect.end.x, rect.position.y), rect.end, Vector2(rect.position.x, rect.end.y)])

func _cell_outline(cell: Vector2i) -> PackedVector2Array:
	if view != "quarter":
		return _box_outline(Rect2(Vector2(cell) * tile_size, Vector2.ONE * tile_size))
	var at := cell_center(cell)
	var dx := Vector2(tile_size / 2.0, 0)
	var dy := Vector2(0, tile_size / 4.0)
	return PackedVector2Array([at - dy, at + dx, at + dy, at - dx])

func _add_prop_piece(cell: Vector2i, piece: PackedVector2Array) -> void:
	if not _prop_blocks.has(cell):
		_prop_blocks[cell] = []
	_prop_blocks[cell].append(piece)
	if view == "side":
		var rect := Rect2(piece[0], Vector2.ZERO)
		for point in piece:
			rect = rect.expand(point)
		_side_blocks.append(rect)

## Footprints are fixed for a whole walk, even if the animation changes width.
## A diamond clipped by a passage may leave a sloping edge. Keep it when adding the feet.
func _expanded(radius: Vector2) -> Dictionary:
	if radius == Vector2.ZERO:
		return _prop_blocks
	if not _expanded_blocks.has(radius):
		_expanded_blocks[radius] = {}
	return _expanded_blocks[radius]

func hits_prop(from: Vector2, to: Vector2, radius := Vector2.ZERO) -> bool:
	if _prop_blocks.is_empty():
		return false
	var blocks := _expanded(radius)
	var a := _cell_point(from)
	var b := _cell_point(to)
	var pad := (Vector2.ONE * (radius.x + 2.0 * radius.y) if view == "quarter" else radius) / tile_size
	var low := (a.min(b) - pad).floor()
	var high := (a.max(b) + pad).floor()
	for y in range(int(low.y), int(high.y) + 1):
		for x in range(int(low.x), int(high.x) + 1):
			var cell := Vector2i(x, y)
			if not _prop_blocks.has(cell):
				continue
			if not blocks.has(cell):
				blocks[cell] = []
				for piece: PackedVector2Array in _prop_blocks[cell]:
					var corners := PackedVector2Array()
					for point in piece:
						corners.append_array(_box_outline(Rect2(point - radius, 2.0 * radius)))
					blocks[cell].append_array(_beside_passages(cell, Geometry2D.convex_hull(corners)))
			for piece: PackedVector2Array in blocks[cell]:
				# Match the cell convention: the right and bottom edges belong to the next pixel.
				var bounds := Rect2(piece[0], Vector2.ZERO)
				for point in piece:
					bounds = bounds.expand(point)
				if from.min(to).x >= bounds.end.x or from.min(to).y >= bounds.end.y:
					continue
				if bounds.has_point(to) and Geometry2D.is_point_in_polygon(to, piece):
					return true
				for i in piece.size():
					if Geometry2D.segment_intersects_segment(from, to, piece[i - 1], piece[i]) != null:
						return true
	return false

## Feet as wide as a cell must still fit through an exit or a painted cell: nothing is widened toward one.
func _beside_passages(cell: Vector2i, piece: PackedVector2Array) -> Array[PackedVector2Array]:
	var pieces: Array[PackedVector2Array] = [piece]
	var outline := _cell_outline(cell)
	var steps: Array[Vector2i] = [Vector2i.UP, Vector2i.RIGHT, Vector2i.DOWN, Vector2i.LEFT]
	for i in 4:
		if not _prop_passages.has(cell + steps[i]):
			continue
		var a := outline[i]
		var along := (outline[(i + 1) % 4] - a) * 100.0
		var away := (cell_center(cell + steps[i]) - cell_center(cell)) * 100.0
		var beyond := PackedVector2Array([a - along, a + along, a + along + away, a - along + away])
		var rest: Array[PackedVector2Array] = []
		for part in pieces:
			rest.append_array(Geometry2D.clip_polygons(part, beyond))
		pieces = rest
	return pieces

func prop_stops_body(actor: Node2D, from: Vector2, to: Vector2) -> bool:
	if view == "side":
		return side_prop_top(to_local(to), SIDE_BOX) < INF
	return hits_prop(to_local(from), to_local(to), actor.get_meta("foot_radius", Vector2.ZERO))

func side_prop_top(at: Vector2, box_cells: Vector2) -> float:
	var top := INF
	var body_size := box_cells * tile_size
	var body := Rect2(at - Vector2(body_size.x / 2.0, body_size.y), body_size)
	for rect in _side_blocks:
		if rect.intersects(body):
			top = minf(top, rect.position.y)
	return top

func prop_file(asset: String) -> String:
	return _asset_root.path_join(asset).path_join("prop.json")

func placed_prop(index: int) -> Dictionary:
	return _placed_props.get(index, {})

func _placed_footprint(prop: Dictionary, meta: Dictionary) -> Vector2:
	var cells := _point(meta.get("footprint", [1, 1]))
	return Vector2(cells.y, cells.x) if view == "quarter" and prop.get("swapFootprint") == true else cells

## The cells a placed prop stands on.
func prop_cells(prop: Dictionary) -> Array[Vector2i]:
	var meta: Dictionary = _prop_metadata[prop.name] if _prop_metadata.has(prop.name) else _read(prop_file(prop.name))
	var footprint := Vector2i(_placed_footprint(prop, meta))
	var cells: Array[Vector2i] = []
	for y in range(int(prop.y), mini(int(prop.y) + footprint.y, size.y)):
		for x in range(int(prop.x), mini(int(prop.x) + footprint.x, size.x)):
			cells.append(Vector2i(x, y))
	return cells

## Turns a placed prop into its other state for good (map.json props[].change): the state's picture when the prop
## has it, else the picture stays, and the passage it leaves.
func change_prop(index: int) -> void:
	change_props([index])

## Commit the whole wave before rebuilding collision, heights and navigation once.
func change_props(indices: Array[int]) -> void:
	var touched := {}
	var props: Array = _map_data.props.duplicate()
	for index in indices:
		var prop: Dictionary = props[index]
		var change: Dictionary = prop.change
		show_prop_state(index, change.to)
		var pass_name: Variant = change.get("pass", "walk" if change.to == "broken" else null)
		if pass_name == null:
			continue
		props[index] = prop.merged({"pass": pass_name}, true)
		for cell in prop_cells(prop):
			touched[cell] = true
	if touched.is_empty():
		return
	_map_data = _map_data.duplicate()
	_map_data.props = props
	var cells: Array[Vector2i] = []
	cells.assign(touched.keys())
	_pass_again(cells)

func _state_picture(asset: String, state: String, meta: Dictionary) -> Texture2D:
	var path := _asset_root.path_join(asset).path_join("states/%s.png" % state)
	if not _state_pictures.has(path):
		_state_pictures[path] = _prop_texture(path, meta.get("display") == "smooth") if meta.get("states", {}).has(state) else null
	return _state_pictures[path]

## Arrival is visual only. Leave the switch, loot, passage and saved state alone.
func show_prop_state(index: int, state: String) -> void:
	var prop: Dictionary = _map_data.props[index]
	var sprite: Sprite2D = _placed_props[index].sprite
	var meta: Dictionary = _prop_metadata[prop.name]
	var picture := _state_picture(prop.name, state, meta)
	if picture != null:
		sprite.texture = picture
		var light: PointLight2D = _placed_props[index].get("light")
		if light != null and prop.change.to == state:
			light.enabled = prop.change.light == "on"
		var shade := sprite.get_node_or_null("FootShadow") as Sprite2D
		if shade != null:
			var pictures := _foot_shadow(meta, sprite)
			shade.visible = not pictures.is_empty()
			if shade.visible:
				_put_foot_shadow(sprite, shade, pictures, _placed_props[index].spot)

## Works the passage of these cells out again as the map maker did (tools/map/map_geometry.py pass_rows), and with it
## the collision, the ledges and the cliffs.
func _pass_again(cells: Array[Vector2i]) -> void:
	var values := {}
	var terrains := {}
	for terrain: Dictionary in _map_data.terrains:
		terrains[terrain.id] = terrain.get("pass", "walk")
	for cell in cells:
		values[cell] = terrains[_map_data.terrain[cell.y][cell.x]]
	for prop: Dictionary in _map_data.props:
		var value: Variant = prop.get("pass", null if view == "side" else "block")
		if value == null or (value == "platform" and prop.has("standLine")) or (value == "block" and prop.get("blockBy") == "collision"):
			continue
		for cell in prop_cells(prop):
			if values.has(cell):
				values[cell] = value
	for edit: Dictionary in _map_data.get("passEdits", []):
		var cell := Vector2i(int(edit.x), int(edit.y))
		if values.has(cell):
			values[cell] = edit.pass
	for cell in cells:
		if _map_data.get("walls", []).size() > cell.y and _map_data.walls[cell.y][cell.x] != null:
			values[cell] = "block"
	for exit: Dictionary in _map_data.get("exits", []):
		var cell := Vector2i(_point(exit.cell))
		if values.has(cell):
			values[cell] = "walk"
	for cell: Vector2i in values:
		_saved_rows[cell.y] = _saved_rows[cell.y].substr(0, cell.x) + PASS_MARKS[values[cell]] + _saved_rows[cell.y].substr(cell.x + 1)
	var before := _pass
	_pass = _saved_rows.duplicate()
	_build_prop_blocks(_map_data)
	if view == "side":
		_block_tall_props(_map_data)
	# The room itself, as it was built: a closed exit keeps its own block over it.
	var closed := _blocked_exits
	_blocked_exits = {}
	var layer := get_node("Collision") as TileMapLayer
	for y in size.y:
		for x in size.x:
			if before[y][x] != _pass[y][x]:
				_set_collision(layer, Vector2i(x, y))
	if view == "side":
		_ledges.clear()
		_build_ledges(_platform_thickness)
	if not _levels.is_empty():
		_read_heights(_map_data)
		_build_height_edges()
	_blocked_exits = closed
	_flows.clear()
	passage_changed.emit()

func _set_collision(layer: TileMapLayer, cell: Vector2i) -> void:
	var value := pass_at(cell)
	if value == "walk":
		layer.erase_cell(cell)
	else:
		layer.set_cell(cell, 0, Vector2i(int(value == "platform"), 0))

## A hazard cell (pass "!"): walkable, but touching it in play sends the player back to where it came in.
func hazard_at(cell: Vector2i) -> bool:
	if _pass.is_empty() or not Rect2i(Vector2i.ZERO, size).has_point(cell):
		return false
	return _pass[cell.y].unicode_at(cell.x) == 33

func _safe_cell(cell: Vector2i) -> bool:
	return pass_at(cell) == "walk" and not hazard_at(cell)

func _standing_cell(cell: Vector2i, radius := hero_radius) -> bool:
	if not _safe_cell(cell) or (not _prop_blocks.is_empty() and not _clear_at(_feet(cell), radius)):
		return false
	if view != "side":
		return true
	var below := cell + Vector2i.DOWN
	return below.y < size.y and pass_at(below) in ["block", "platform"]

## From above, only precise prop blocks also test the width of the feet. In side rooms keep the whole SideBody box clear.
func _clear_at(at: Vector2, radius := hero_radius) -> bool:
	if view != "side":
		return _safe_cell(cell_at(at)) and not hits_prop(at, at, radius)
	if side_prop_top(at, SIDE_BOX) < INF:
		return false
	var half := SIDE_BOX.x * tile_size / 2.0
	var first := cell_at(at - Vector2(half, SIDE_BOX.y * tile_size))
	var last := cell_at(at + Vector2(half - 0.0001, -0.0001))
	for y in range(maxi(0, first.y), last.y + 1):
		for x in range(first.x, last.x + 1):
			var cell := Vector2i(x, y)
			if pass_at(cell) == "block" or hazard_at(cell):
				return false
	return last.y >= 0

func _feet(cell: Vector2i) -> Vector2:
	return cell_center(cell) + (Vector2(0, tile_size / 2.0) if view == "side" else Vector2.ZERO)

## Keep an intact fire's exact coordinates. Otherwise prefer the side the player came from.
## No safe neighbour means the previous checkpoint must stay in force.
func campfire_spot(at: Vector2, player: Vector2) -> Vector2:
	var cell := cell_at(at - Vector2(0, 0.001 if view == "side" else 0.0))
	if _clear_at(at) and _standing_cell(cell):
		return at
	var best := Vector2.INF
	for y in range(cell.y - 1, cell.y + 2):
		for x in range(cell.x - 1, cell.x + 2):
			var near := Vector2i(x, y)
			if not _standing_cell(near):
				continue
			var feet := _feet(near)
			if not _levels.is_empty() and not can_move(player, feet):
				continue
			if feet.distance_squared_to(player) < best.distance_squared_to(player):
				best = feet
	return best

## Check again after doors close, including on arrival and on the way back from a hazard.
func safe_spot(at: Vector2, fallback: Vector2) -> Vector2:
	if _clear_at(at):
		return at
	if _clear_at(fallback):
		return fallback
	var own := cell_at(at - Vector2(0, 0.001))
	if view == "side" and _standing_cell(own): # Only a shoulder is in a wall: as far aside as the body needs.
		var feet := _feet(own)
		var slack := (1.0 - SIDE_BOX.x) * tile_size / 2.0
		var aside := Vector2(clampf(at.x, feet.x - slack, feet.x + slack), feet.y)
		return aside if side_prop_top(aside, SIDE_BOX) == INF else feet
	return _nearest_standing(at, at, _blocked_exits.has(own))

## A normal drop onto a floor or a ledge is intentional. A drop into a hazard or
## out of the room would reset the player to the same air cell forever.
func entry_spot(door: Vector2, at: Vector2) -> Vector2:
	if _clear_at(at):
		if view != "side":
			return at
		var cell := cell_at(at - Vector2(0, 0.001))
		for y in range(cell.y + 1, size.y):
			var below := Vector2i(cell.x, y)
			if pass_at(below) in ["block", "platform"]:
				return at
			if hazard_at(below):
				break
	return _nearest_standing(door, spot("player"), true)

func _nearest_standing(at: Vector2, fallback: Vector2, door: bool, radius := hero_radius) -> Vector2:
	var best := fallback
	# On a door a tie goes to the side toward the middle of the room.
	var nearest := Vector2(INF, INF)
	for y in size.y:
		for x in size.x:
			var cell := Vector2i(x, y)
			if not _standing_cell(cell, radius):
				continue
			var spot := _feet(cell)
			var away := Vector2(spot.distance_squared_to(at), cell_distance_squared(cell_center(size / 2), cell) if door else 0.0)
			if away < nearest:
				nearest = away
				best = spot
	return best

# Reserve every door centre first. Grow along the wall, alternating sides until both stop.
func _door_span(id: String) -> Array[Vector2i]:
	var door: Dictionary = _exits[id].data
	var center := Vector2i(_point(door.cell))
	var cells: Array[Vector2i] = [center]
	var width := int(door.get("width", 1))
	var axis := Vector2i.DOWN if view != "side" and center.x in [0, size.x - 1] else Vector2i.RIGHT
	var sides := [-axis, axis]
	var step := 1
	while cells.size() < width and not sides.is_empty():
		for direction: Vector2i in sides.duplicate():
			var next := center + direction * step
			if _door_at.has(next) or not _safe_cell(next):
				sides.erase(direction)
				continue
			_door_at[next] = id
			cells.append(next)
			if cells.size() == width:
				break
		step += 1
	return cells

func exit_at(at: Vector2) -> String:
	return _door_at.get(cell_at(at), "")

func door_distance_squared(at: Vector2, id: String, unlocking := false) -> float:
	var cell := cell_at(at - Vector2(0, 0.001) if view == "side" else at)
	var best := INF
	for door in _exits[id].cells:
		if unlocking and not can_reach_door(cell, door):
			continue
		best = minf(best, cell_distance_squared(at, door))
	return best

func exit_spot(id: String) -> Vector2:
	if not _exits.has(id):
		return Vector2.ZERO
	var point := cell_center(Vector2i(_point(_exits[id].data.cell)))
	return point + Vector2(0, tile_size / 2.0) if view == "side" else point

## The top of an exit's frame picture in the room; its spot without a picture.
func exit_picture_top(id: String) -> float:
	var sprite: Sprite2D = _exits[id].sprite if _exits.has(id) else null
	if sprite == null or sprite.texture == null:
		return exit_spot(id).y
	return (sprite.get_transform() * sprite.get_rect()).position.y

func exit_picture_bounds_on_screen(id: String) -> Rect2:
	if not _exits.has(id):
		return Rect2()
	var sprite: Sprite2D = _exits[id].sprite
	if not sprite.is_visible_in_tree() or sprite.texture == null:
		return Rect2()
	return sprite.get_global_transform_with_canvas() * sprite.get_rect()

func _quarter_box_frame(meta: Dictionary) -> bool:
	return view == "quarter" and meta.get("exitFrame") == true and meta.get("exitWallHeight") in ["high", "low"]

func set_exit_open(id: String, is_open: bool) -> void:
	if not _exits.has(id):
		return
	var entry: Dictionary = _exits[id]
	var frame: String = entry.data.get("frame", "")
	if is_open:
		frame = entry.data.get("openFrame", frame)
	elif entry.data.get("opens") == "key":
		frame = entry.data.get("lockedFrame", frame)
	var picture_offset := Vector2.ZERO
	if view == "top-down" and entry.data.get("framePosition") == "cell":
		var cell := Vector2i(_point(entry.data.cell))
		picture_offset = _prop_foot(cell, Vector2.ONE) - exit_spot(id).round()
	var sprite: Sprite2D = entry.sprite
	var meta := _set_prop(sprite, frame, picture_offset)
	var box_frame := _quarter_box_frame(meta)
	var spot := exit_spot(id)
	sprite.position = spot if box_frame else spot.round()
	if box_frame:
		var cell := Vector2i(_point(entry.data.cell))
		sprite.offset += _quarter_floor_at(cell) + Vector2(tile_size / 2.0, roundf(tile_size / 4.0)) - spot
	sprite.flip_h = not box_frame and bool(entry.data.get("frameFlip", false))
	# Layer children use the original offsets and need their own reflection.
	var artwork := sprite.get_node_or_null("Raise") as Node2D
	if sprite.flip_h and artwork != null:
		artwork.position.x = 2 * picture_offset.x
		artwork.scale.x = -1.0
	if sprite.flip_h and sprite.texture != null:
		# Mirror the picture around its anchor while keeping the exit's sort point.
		sprite.offset.x = 2 * picture_offset.x - sprite.offset.x - sprite.texture.get_width()
	# A light-giving door frame shines while it is the frame on show.
	if entry.has("light"):
		_lights.erase(entry.light)
		_room_nodes.erase(entry.light)
		entry.light.queue_free()
		entry.erase("light")
	if _lit:
		var light := _add_light(entry.sprite, meta.get("light"))
		if light != null:
			entry.light = light

## A closed gate blocks both pass_at() movers and physics bodies.
func set_exit_blocked(id: String, blocked: bool) -> void:
	if not _exits.has(id):
		return
	var changed := false
	for cell in _exit_cells(id):
		if blocked == _blocked_exits.has(cell):
			continue
		_block_cell(cell, blocked)
		changed = true
	if changed:
		passage_changed.emit()

## What a closed exit blocks: its cell, and with "tall" in a side room the cells over it up to the first blocked
## one or another exit, so nobody jumps or flies over the door.
func _exit_cells(id: String) -> Array[Vector2i]:
	var cells: Array[Vector2i] = _exits[id].cells.duplicate()
	var tall = _exits[id].data.get("tall")
	if view != "side" or not (tall is bool and tall):
		return cells
	for cell in _exits[id].cells:
		for y in range(cell.y - 1, -1, -1):
			var above := Vector2i(cell.x, y)
			if _ground_pass_at(above) == "block" or _door_at.has(above):
				break
			cells.append(above)
	return cells

func _block_cell(cell: Vector2i, blocked: bool) -> void:
	_flows.clear() # next_step's ways change with the gate.
	if not blocked:
		var previous: StaticBody2D = _blocked_exits[cell]
		previous.collision_layer = 0
		previous.queue_free()
		_room_nodes.erase(previous)
		_blocked_exits.erase(cell)
		return
	var body := StaticBody2D.new()
	body.position = cell_center(cell)
	body.collision_layer = 1 << (_collision_layer - 1)
	body.collision_mask = 0
	var shape: Shape2D
	if view == "quarter":
		var diamond := ConvexPolygonShape2D.new()
		diamond.points = PackedVector2Array([Vector2(0, -tile_size / 4.0), Vector2(tile_size / 2.0, 0), Vector2(0, tile_size / 4.0), Vector2(-tile_size / 2.0, 0)])
		shape = diamond
	else:
		var square := RectangleShape2D.new()
		square.size = Vector2.ONE * tile_size
		shape = square
	var collision := CollisionShape2D.new()
	collision.shape = shape
	body.add_child(collision)
	_add_room_node(body)
	_blocked_exits[cell] = body

func spot(tag: String) -> Vector2:
	var points := spots(tag)
	return points[0] if not points.is_empty() else Vector2.ZERO

func spots(tag: String) -> Array[Vector2]:
	var points: Array[Vector2] = []
	for mark in _marks(tag):
		points.append(_point(mark.at))
	return points

## Which way the character at each spots(tag) point looks, in the same order: -1 is left (draw the picture mirrored,
## for example with flip_h), 1 is right (the picture as drawn). A room saved before the editor had 「보는 쪽」 answers 1.
func facings(tag: String) -> Array[int]:
	var sides: Array[int] = []
	for mark in _marks(tag):
		sides.append(-1 if mark.get("facing", "right") == "left" else 1)
	return sides

func _marks(tag: String) -> Array[Dictionary]:
	var matches: Array[Dictionary] = []
	for mark: Dictionary in _spawns:
		if mark.get("tag") == tag:
			matches.append(mark)
	matches.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.order < b.order)
	return matches

## add_actor(actor) and add_actor(actor, order) keep the node where the game puts it. In a room with heights, pass the
## picture too: add_actor(root, order, picture). root stays on the ground point the game moves; the loader moves only the
## picture (a Sprite2D or AnimatedSprite2D under root) to the sort position and draws it at the floor's height (design.md 7-7).
## The fourth argument is accepted for older callers and has no effect.
func add_actor(actor: Node2D, order: int = -1, picture: Node2D = null, _legacy_baked_shadow: Variant = null) -> void:
	actor.set_meta(ACTOR, true)
	if not _actors.has(actor):
		_actors.append(actor)
	if picture != null and (picture is Sprite2D or picture is AnimatedSprite2D) and actor.is_ancestor_of(picture):
		actor.y_sort_enabled = true
		if _lifted.has(actor):
			_unwrap(_lifted[actor])
		_unwrap_stale(picture)
		_lifted[actor] = _wrap(picture)
	add_child(actor)
	_add_ghost(actor)
	_lift(actor)
	if order < 0:
		return
	actor.set_meta("map_order", order)
	for sibling in get_children():
		# Pixel snapping can tie an actor with the wall or prop it stands against. It is in front of it then.
		if int(sibling.get_meta("map_order", -1)) > order and not sibling.has_meta(FIXED):
			move_child(actor, sibling.get_index())
			return

func _process(_delta: float) -> void:
	if not _depth_grid.is_empty():
		_sort_people()
		for actor in _actors:
			if not _lifted.has(actor):
				_sort_canvas(actor)
	_drop_unlifted()
	for actor in _lifted.keys():
		_lift(actor)
	if not _levels.is_empty():
		_drop_gone()
		for child in _actors:
			if child.get_parent() == self and not _lifted.has(child) and not child.has_meta(&"workbench_warned") and height_at(child.position) > 0.0:
				child.set_meta(&"workbench_warned", true)
				push_warning("%s stands on a raised floor but was added without its picture; use add_actor(root, order, picture) to draw it at that height." % child.name)
	for actor in _ghosts.keys():
		if is_instance_valid(actor) and actor.get_parent() == self:
			_sync_ghost(actor, _ghosts[actor])
			continue
		# Typed, so the empty list is an Array[Dictionary]: a call through the untyped _ghosts passes a plain Array.
		var gone: GhostMask = _ghosts[actor]
		gone.set_pieces([])
		gone.queue_free()
		_ghosts.erase(actor)

func _reset_ghosts() -> void:
	for ghost: GhostMask in _ghosts.values():
		ghost.set_pieces([])
		ghost.queue_free()
	_ghosts.clear()
	for child in get_children():
		if child.has_meta(ACTOR):
			_add_ghost(child)

## Every actor gets a mask now; a picture attached to it later is picked up on the next frame.
func _add_ghost(actor: Node2D) -> void:
	if not _silhouettes or (view == "top-down" and not actor.has_meta(LIES)):
		return
	if _silhouette_shader == null:
		_silhouette_shader = Shader.new()
		_silhouette_shader.code = SILHOUETTE_SHADER
	var material := ShaderMaterial.new()
	material.shader = _silhouette_shader
	material.set_shader_parameter("tint", SILHOUETTE_TINT)
	material.set_shader_parameter("dark_tint", SILHOUETTE_DARK_TINT)
	var mask := GhostMask.new()
	mask.name = "Silhouette"
	# Each wall piece's tint is drawn right after that piece in the y-sort, so a door frame or an actor in front of the
	# wall still covers it.
	mask.y_sort_enabled = true
	mask.material = material
	add_child(mask, true)
	_ghosts[actor] = mask
	_sync_ghost(actor, mask)

## In a room seen from above only an actor that lies flat on the floor needs this, as a high wall can cover all of it:
## the silhouette of `picture`, which is under the actor.
func show_behind_walls(actor: Node2D, picture: Node2D) -> void:
	actor.set_meta(LIES, picture)
	_add_ghost(actor)

func _ghost_source(actor: Node2D) -> Node2D:
	if actor.has_meta(LIES):
		return actor.get_meta(LIES)
	# A three-argument actor shows the picture it was added with.
	if _lifted.has(actor) and is_instance_valid(_lifted[actor].picture):
		return _lifted[actor].picture
	if actor is Sprite2D or actor is AnimatedSprite2D:
		return actor
	# owned = false: games often attach the picture in code, without an owner.
	for child in actor.find_children("*", "Node2D", true, false):
		if child is Sprite2D or child is AnimatedSprite2D:
			return child
	return null

func _sync_ghost(actor: Node2D, mask: GhostMask) -> void:
	var source := _ghost_source(actor)
	mask.set_active(source != null and source.is_visible_in_tree() and actor.get_meta(SILHOUETTE, true))
	if not mask.visible:
		return
	var texture: Texture2D
	var region := Rect2()
	if source is Sprite2D:
		var sprite := source as Sprite2D
		texture = sprite.texture
		if texture == null:
			mask.set_active(false)
			return
		region = sprite.region_rect if sprite.region_enabled else Rect2(Vector2.ZERO, texture.get_size())
		var cell := region.size / Vector2(sprite.hframes, sprite.vframes)
		region = Rect2(region.position + Vector2(sprite.frame % sprite.hframes, sprite.frame / sprite.hframes) * cell, cell)
	else:
		var animated := source as AnimatedSprite2D
		texture = animated.sprite_frames.get_frame_texture(animated.animation, animated.frame) if animated.sprite_frames else null
		if texture == null:
			mask.set_active(false)
			return
		region = Rect2(Vector2.ZERO, texture.get_size())
	if texture is AtlasTexture:
		region.position += (texture as AtlasTexture).region.position
		texture = (texture as AtlasTexture).atlas
	var top_left: Vector2 = source.get("offset") - (region.size / 2.0 if source.get("centered") else Vector2.ZERO)
	var to_room := global_transform.affine_inverse() * source.global_transform
	# Wall pieces sort at their cell centre; Godot draws the ones below the actor's foot after it.
	var bounds := to_room * Rect2(top_left, region.size)
	var front: Array[Dictionary] = []
	var sort_y := _actor_sort(actor)
	for piece in _wall_pieces:
		var wall: Sprite2D = piece.get("wall")
		var after_actor: bool = piece.sort_y > sort_y or (
			wall != null and piece.sort_y == sort_y and wall.get_index() > actor.get_index())
		if after_actor and piece.rect.intersects(bounds):
			front.append(piece)
	for piece: HeightPiece in _pieces_near(bounds):
		if piece.position.y > sort_y and piece.bounds().intersects(bounds):
			front.append({"sort_y": piece.position.y, "paint": piece.paint})
	mask.set_pieces(front)
	mask.set_active(not front.is_empty())
	if not mask.visible:
		return
	var inverse := source.global_transform.affine_inverse()
	var material := mask.material as ShaderMaterial
	for parameter in [["actor_tex", texture], ["tex_size", texture.get_size()], ["region_pos", region.position],
			["region_size", region.size], ["top_left", top_left], ["flip_h", source.get("flip_h")], ["flip_v", source.get("flip_v")],
			["inv_x", inverse.x], ["inv_y", inverse.y], ["inv_o", inverse.origin]]:
		material.set_shader_parameter(parameter[0], parameter[1])

## Room brightness from map.json (10–100 percent). 100 or missing adds nothing, so unlit rooms draw as before.
func _build_brightness(data: Dictionary) -> void:
	var percent = data.get("brightness", 100)
	if not (percent is float or percent is int) or percent >= 100 or percent < 10:
		return
	_brightness = percent / 100.0
	var modulate := CanvasModulate.new()
	modulate.name = "Brightness"
	modulate.color = Color(_brightness, _brightness, _brightness)
	_add_room_node(modulate)

## A light prop (prop.json "light": color, radius, at in the prop picture) shines from that point: a flat ellipse in
## quarter rooms, a circle in the others.
func _add_light(sprite: Sprite2D, light: Variant) -> PointLight2D:
	if not light is Dictionary or not light.get("at") is Array or light.at.size() != 2 or not Color.html_is_valid(str(light.get("color", ""))):
		return null
	var radius := int(light.get("radius", 0))
	if radius < 2:
		return null
	var glow := GradientTexture2D.new()
	glow.fill = GradientTexture2D.FILL_RADIAL
	glow.fill_from = Vector2(0.5, 0.5)
	glow.fill_to = Vector2(1.0, 0.5)
	glow.width = radius * 2
	glow.height = radius * 2
	var gradient := Gradient.new()
	gradient.set_color(0, Color.WHITE)
	gradient.set_color(1, Color.BLACK)
	glow.gradient = gradient
	var point := PointLight2D.new()
	point.name = "Light"
	point.texture = glow
	point.color = Color.html(light.color)
	point.energy = LIGHT_ENERGY
	var light_at := _point(light.at)
	if sprite.flip_h:
		light_at.x = sprite.texture.get_width() - light_at.x
	point.position = sprite.position + (sprite.offset + light_at) * sprite.scale
	# The radius is the room's, not the picture's: a prop placed larger lights the same area.
	# Quarter rooms lie on the floor (a flat ellipse); side rooms face the camera (a circle).
	point.scale = Vector2(1, LIGHT_FLATTEN if view == "quarter" else 1.0)
	_lights.append(point)
	_add_room_node(point)
	return point

func camera_bounds(ground_size: Vector2) -> Rect2:
	# With the outside floor the camera may show a little of it below the front low wall (design.md 3-3).
	var bounds := Rect2(Vector2(0, _wall_top), ground_size + Vector2(0, _outside_below - _wall_top))
	for node in _room_nodes:
		var sprite := node as Sprite2D
		if sprite == null or sprite.texture == null or sprite.has_meta(OUTSIDE):
			continue
		var raise := sprite.get_node_or_null("Raise") as Node2D
		if raise != null:
			var layers: Rect2 = raise.get_meta("layer_bounds")
			bounds = bounds.merge(sprite.transform * (raise.transform * layers))
		else:
			bounds = bounds.expand(Vector2(bounds.position.x, minf(bounds.position.y, (sprite.transform * sprite.get_rect()).position.y)))
	# Leave one pixel above artwork at the upper clamp.
	if bounds.position.y < 0.0:
		bounds = bounds.expand(bounds.position - Vector2(0, 1))
	return Rect2(global_position + bounds.position, bounds.size)

## The floor continues, darker, in the eight rooms around this one, so front low walls stand on ground instead of a drop.
## copies: draw the old darker copies of the whole room even where the new rule applies, as a game whose own map.gd lacks
## OUTSIDE_API does (the app's room review scene asks for it then).
func _build_outside_floor(ground: Texture2D, data: Dictionary, copies := false) -> void:
	var source := ground.get_image()
	if source == null or source.is_empty() or (source.is_compressed() and source.decompress() != OK):
		return
	source.convert(Image.FORMAT_RGBA8)
	_outside_below = tile_size * 0.75
	var cells := outside_cells(data)
	var bright: bool = data.get("brightOutside") == true
	if not copies and not cells.is_empty() and tile_size % 4 == 0:
		var smooth: bool = data.ground.get("smoothOutside") == true
		_build_outside_ground(source, cells, BRIGHT_OUTSIDE_FADE if bright else OUTSIDE_FADE, smooth)
		if not smooth:
			_build_outside_overlap(source)
		return
	_build_outside_copies(source, BRIGHT_OUTSIDE_FADE[0] if bright else OUTSIDE_FLOOR)

## Room cells whose floor can continue outside: the base terrain (the walkable terrain on most cells, the first listed on a
## tie, as the app's emptyRoom picks it) where all eight neighbours are the same terrain inside the room, so no join to
## another terrain is drawn in them; level 0 in a room with heights. Sorted by row, then column.
static func outside_cells(data: Dictionary) -> Array[Vector2i]:
	var cells: Array[Vector2i] = []
	var rows: Array = data.get("terrain", [])
	var counts := {}
	for row: Array in rows:
		for id in row:
			counts[id] = int(counts.get(id, 0)) + 1
	var base := ""
	for terrain: Dictionary in data.get("terrains", []):
		if terrain.get("pass") == "walk" and int(counts.get(terrain.id, 0)) > int(counts.get(base, 0)):
			base = terrain.id
	if base.is_empty():
		return cells
	var heights: Array = data.get("heights", [])
	for y in range(1, rows.size() - 1):
		for x in range(1, (rows[y] as Array).size() - 1):
			if not heights.is_empty() and String(heights[y])[x] != "0":
				continue
			var plain := true
			for dy in range(-1, 2):
				for dx in range(-1, 2):
					if rows[y + dy][x + dx] != base:
						plain = false
			if plain:
				cells.append(Vector2i(x, y))
	return cells

## The outside floor colour at a room pixel (px, py) as RGBA bytes, the same rule as the app's roomOutsideFloor: the cell the
## pixel's centre falls in takes one of `cells` by a hash of its coordinates, the pixel is read at the same place in that
## cell of the plain ground, and darkened by the pixel's distance from the room. Exposed for the app's table test.
static func outside_pixel(source: Image, cells: Array[Vector2i], columns: int, rows: int, tile: int, px: int, py: int, bright := false) -> PackedByteArray:
	var curve := BRIGHT_OUTSIDE_FADE if bright else OUTSIDE_FADE
	var twice := 2 * tile
	# 2T × the cell coordinates of the pixel's centre (app mapCellAt), integers.
	var u := 2 * px + 4 * py + 3 - rows * tile
	var v := 4 * py - 2 * px + 1 + rows * tile
	var cell := Vector2i(floori(u / float(twice)), floori(v / float(twice)))
	var out := PackedByteArray([0, 0, 0, 0])
	# The room's own cells keep what the old rule drew there: this layer is clear on them.
	if cell.x >= 0 and cell.y >= 0 and cell.x < columns and cell.y < rows:
		return out
	var pick: Vector2i = cells[(((cell.x * OUTSIDE_HASH.x) ^ (cell.y * OUTSIDE_HASH.y)) & 0xffff) % cells.size()]
	var sx := px + (pick.x - pick.y - cell.x + cell.y) * tile / 2
	var sy := py + (pick.x + pick.y - cell.x - cell.y) * tile / 4
	if sx < 0 or sy < 0 or sx >= source.get_width() or sy >= source.get_height():
		return out
	var color := source.get_pixel(sx, sy)
	if color.a8 == 0:
		return out
	var d := maxi(0, maxi(maxi(-u, u - columns * twice), maxi(-v, v - rows * twice)))
	var at := d / twice
	var fade: float = curve[curve.size() - 1]
	if at < curve.size() - 1:
		fade = curve[at] + (curve[at + 1] - curve[at]) * (float(d - at * twice) / twice)
	out[0] = roundi(color.r8 * fade)
	out[1] = roundi(color.g8 * fade)
	out[2] = roundi(color.b8 * fade)
	out[3] = color.a8
	return out

## The outside floor over what a camera kept to the room can show: camera_bounds(), widened on an axis where the game
## screen is larger (the camera centres there) and by one cell for camera shake; as pieces of at most 2048 px. The same bytes as outside_pixel() at every
## pixel: cells ten or more cells from the room all have the last fade, so they are copied from darkened cells through the
## shape every cell has on the grid; only the band nearer the room is worked out pixel by pixel.
func _build_outside_ground(source: Image, cells: Array[Vector2i], curve: Array[float], smooth := false) -> void:
	var view := Vector2(float(ProjectSettings.get_setting("display/window/size/viewport_width", 480)),
		float(ProjectSettings.get_setting("display/window/size/viewport_height", 270)))
	# A game that lets its viewport grow with the window (stretch aspect expand) shows more; take the size it has now.
	# Growing the window after the room opened is not followed.
	if is_inside_tree():
		view = view.max(get_viewport().get_visible_rect().size)
	var bounds := camera_bounds(Vector2(source.get_size()))
	bounds.position -= global_position
	var grow := Vector2(maxf(0.0, view.x - bounds.size.x), maxf(0.0, view.y - bounds.size.y)) / 2.0 + Vector2.ONE * tile_size
	var area := Rect2i(Vector2i((bounds.position - grow).floor()), Vector2i((bounds.size + grow * 2.0).ceil()) + Vector2i.ONE)
	var half := tile_size / 2
	var quarter := tile_size / 4
	var twice := 2 * tile_size
	var steps := curve.size() - 1
	var last: float = curve[steps]
	# The pixels whose centres fall in cell (0, 0), from its top-left; every cell has this shape.
	var shape: Array[Vector2i] = []
	var origin := Vector2i((size.y - 1) * half, 0)
	for y in range(-1, half + 1):
		for x in range(-1, tile_size + 1):
			var u := 2 * (origin.x + x) + 4 * (origin.y + y) + 3 - size.y * tile_size
			var v := 4 * (origin.y + y) - 2 * (origin.x + x) + 1 + size.y * tile_size
			if floori(u / float(twice)) == 0 and floori(v / float(twice)) == 0:
				shape.append(Vector2i(x, y))
	var box := Rect2i(-1, -1, tile_size + 2, half + 2)
	var mask := Image.create_empty(box.size.x, box.size.y, false, Image.FORMAT_RGBA8)
	for at in shape:
		mask.set_pixel(at.x - box.position.x, at.y - box.position.y, Color.WHITE)
	var far := {}
	var band: Array = []
	# The fade at every distance inside the band, worked out once with the same steps as outside_pixel().
	var fades := PackedFloat64Array()
	for d in steps * twice:
		var step := d / twice
		fades.append(curve[step] + (curve[step + 1] - curve[step]) * (float(d - step * twice) / twice))
	# A mirrored half-tile rectangle repeats every two diamonds. Cache both
	# phases so even the distant cells can use the same fast masked copies.
	if smooth:
		var mid := cells[cells.size() / 2]
		var start := Vector2i((mid.x - mid.y + size.y) * half - quarter, (mid.x + mid.y) * quarter + quarter / 2)
		var center := source.get_pixelv(start + Vector2i(quarter, quarter / 2))
		var pair := Image.create_empty(tile_size * 2, half, false, Image.FORMAT_RGBA8)
		for phase in 2:
			for at in shape:
				var x := (at.x + (phase + size.y - 1) * half) % tile_size
				var y := (at.y + phase * quarter) % half
				var offset := Vector2i(mini(x, tile_size - 1 - x), mini(y, half - 1 - y))
				# Whole numbers, halves up, as Math.round in the app: lerp() and set_pixel() cut the fraction off.
				var c := source.get_pixelv(start + offset)
				pair.set_pixel(at.x + phase * tile_size, at.y, Color8((c.r8 + 3 * center.r8 + 2) / 4,
					(c.g8 + 3 * center.g8 + 2) / 4, (c.b8 + 3 * center.b8 + 2) / 4, c.a8))
		source = pair
	var data := source.get_data()
	var sw := source.get_width()
	var sh := source.get_height()
	var image := Image.create_empty(area.size.x, area.size.y, false, Image.FORMAT_RGBA8)
	# The cells that reach the area: u and v are straight lines, so the area's corners give their range.
	var low := Vector2i(1 << 30, 1 << 30)
	var high := -low
	for corner in [area.position, Vector2i(area.end.x, area.position.y), Vector2i(area.position.x, area.end.y), area.end]:
		var cu := floori((2 * corner.x + 4 * corner.y + 3 - size.y * tile_size) / float(twice))
		var cv := floori((4 * corner.y - 2 * corner.x + 1 + size.y * tile_size) / float(twice))
		low = Vector2i(mini(low.x, cu), mini(low.y, cv))
		high = Vector2i(maxi(high.x, cu), maxi(high.y, cv))
	for cy in range(low.y - 1, high.y + 2):
		for cx in range(low.x - 1, high.x + 2):
			var top_left := Vector2i((cx - cy + size.y - 1) * half, (cx + cy) * quarter)
			if not Rect2i(top_left + box.position, box.size).intersects(area):
				continue
			var pick: Vector2i = cells[(((cx * OUTSIDE_HASH.x) ^ (cy * OUTSIDE_HASH.y)) & 0xffff) % cells.size()]
			var from := Vector2i((pick.x - pick.y + size.y - 1) * half, (pick.x + pick.y) * quarter)
			if smooth:
				from = Vector2i(((cx + cy) & 1) * tile_size, 0)
			# Continue beneath the translucent rim so linear filtering never exposes a gap.
			if cx >= 0 and cy >= 0 and cx < size.x and cy < size.y:
				if not smooth or (cx > 0 and cy > 0 and cx < size.x - 1 and cy < size.y - 1):
					continue
			# Ten or more cells away the whole cell has the last fade.
			var away := maxi(maxi(-cx - 1, cx - size.x), maxi(-cy - 1, cy - size.y))
			if away >= steps:
				var fade := last
				var key := from if smooth else pick
				if not far.has(key):
					var tile := Image.create_empty(box.size.x, box.size.y, false, Image.FORMAT_RGBA8)
					for at in shape:
						var c := source.get_pixelv(from + at)
						if c.a8 > 0:
							tile.set_pixel(at.x - box.position.x, at.y - box.position.y,
								Color8(roundi(c.r8 * fade), roundi(c.g8 * fade), roundi(c.b8 * fade), c.a8))
					far[key] = tile
				image.blit_rect_mask(far[key], mask, Rect2i(Vector2i.ZERO, box.size), top_left + box.position - area.position)
				continue
			band.append([top_left, from, Vector2i(cx, cy)])
	# The band near the room, pixel by pixel into the bytes of the copied far cells. Each cell walks the same shape, so the
	# steps of u, v and of the byte offsets within it are worked out once.
	var out := image.get_data()
	var width := area.size.x
	var du := PackedInt32Array()
	var dv := PackedInt32Array()
	var ds := PackedInt32Array()
	var dout := PackedInt32Array()
	for at in shape:
		du.append(2 * at.x + 4 * at.y)
		dv.append(4 * at.y - 2 * at.x)
		ds.append((at.y * sw + at.x) * 4)
		dout.append((at.y * width + at.x) * 4)
	var limit_u := size.x * twice
	var limit_v := size.y * twice
	var inner := area.grow_individual(-box.position.x, -box.position.y, -box.end.x, -box.end.y)
	for item: Array in band:
		var top_left: Vector2i = item[0]
		var from: Vector2i = item[1]
		var u0 := 2 * top_left.x + 4 * top_left.y + 3 - size.y * tile_size
		var v0 := 4 * top_left.y - 2 * top_left.x + 1 + size.y * tile_size
		var s0 := (from.y * sw + from.x) * 4
		var o0 := ((top_left.y - area.position.y) * width + top_left.x - area.position.x) * 4
		var whole := inner.has_point(top_left)
		# Beside one side of the room only one term of the distance counts (left of the room d = −u, and so on), so the
		# distance is one line there; past a corner it is the larger of two, worked out in full.
		var cell: Vector2i = item[2]
		var su := -1 if cell.x < 0 else (1 if cell.x >= size.x else 0)
		var sv := -1 if cell.y < 0 else (1 if cell.y >= size.y else 0)
		var side := (su == 0) != (sv == 0)
		var shift := (limit_u if su > 0 else 0) + (limit_v if sv > 0 else 0)
		for k in shape.size():
			if not whole and not area.has_point(top_left + shape[k]):
				continue
			var s := s0 + ds[k]
			if data[s + 3] == 0:
				continue
			var u := u0 + du[k]
			var v := v0 + dv[k]
			var d := su * u + sv * v - shift if side else maxi(0, maxi(maxi(-u, u - limit_u), maxi(-v, v - limit_v)))
			if su == 0 and sv == 0 and mini(mini(u, limit_u - u), mini(v, limit_v - v)) > 9:
				continue
			var fade := fades[d] if d < fades.size() else last
			var o := o0 + dout[k]
			out[o] = roundi(data[s] * fade)
			out[o + 1] = roundi(data[s + 1] * fade)
			out[o + 2] = roundi(data[s + 2] * fade)
			out[o + 3] = data[s + 3]
	image = Image.create_from_data(area.size.x, area.size.y, false, Image.FORMAT_RGBA8, out)
	const PIECE := 2048
	for top in range(0, area.size.y, PIECE):
		for left in range(0, area.size.x, PIECE):
			var piece := Sprite2D.new()
			piece.name = "OutsideFloor"
			piece.centered = false
			piece.texture = ImageTexture.create_from_image(image.get_region(Rect2i(left, top, mini(PIECE, area.size.x - left), mini(PIECE, area.size.y - top))))
			piece.position = Vector2(area.position + Vector2i(left, top))
			if smooth:
				piece.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
			piece.z_index = -5
			piece.set_meta(OUTSIDE, true)
			_add_room_node(piece)

## Inside the room the outside floor stays what the old rule drew: the darker copies of the room around
## it only reach the room's own cells where the ground has pixels outside its cells (an edge pixel the tileset drew past the
## cell line). Those pixels are drawn here, each copy as its own sprite in the old order, so the room inside blends as before.
func _build_outside_overlap(source: Image) -> void:
	var half := tile_size / 2
	var quarter := tile_size / 4
	var twice := 2 * tile_size
	var rows_tile := size.y * tile_size
	# Ground pixels outside the room's cells, which only happen right at its edge: the pixels of the two rings of cells
	# around the room that fall inside the ground picture.
	var origin := Vector2i((size.y - 1) * half, 0)
	var shape: Array[Vector2i] = []
	for y in range(-1, half + 1):
		for x in range(-1, tile_size + 1):
			var p := origin + Vector2i(x, y)
			if floori((2 * p.x + 4 * p.y + 3 - rows_tile) / float(twice)) == 0 and floori((4 * p.y - 2 * p.x + 1 + rows_tile) / float(twice)) == 0:
				shape.append(Vector2i(x, y))
	var data := source.get_data()
	var sw := source.get_width()
	var sh := source.get_height()
	var overhang: Array[Vector2i] = []
	for cy in range(-2, size.y + 2):
		for cx in range(-2, size.x + 2):
			if cx >= 0 and cy >= 0 and cx < size.x and cy < size.y:
				continue
			var top_left := Vector2i((cx - cy + size.y - 1) * half, (cx + cy) * quarter)
			if top_left.x + tile_size < 0 or top_left.y + half < 0 or top_left.x - 1 >= sw or top_left.y - 1 >= sh:
				continue
			for at in shape:
				var p := top_left + at
				if p.x >= 0 and p.y >= 0 and p.x < sw and p.y < sh and data[(p.y * sw + p.x) * 4 + 3] > 0:
					overhang.append(p)
	if overhang.is_empty():
		return
	var step_x := Vector2i(size.x * half, size.x * quarter)
	var step_y := Vector2i(-size.y * half, size.y * quarter)
	for i in range(-1, 2):
		for j in range(-1, 2):
			if i == 0 and j == 0:
				continue
			var offset := step_x * i + step_y * j
			var hits: Array[Vector2i] = []
			for q in overhang:
				var p := q + offset
				var cx := floori((2 * p.x + 4 * p.y + 3 - rows_tile) / float(twice))
				var cy := floori((4 * p.y - 2 * p.x + 1 + rows_tile) / float(twice))
				if cx >= 0 and cy >= 0 and cx < size.x and cy < size.y:
					hits.append(q)
			if hits.is_empty():
				continue
			var area := Rect2i(hits[0] + offset, Vector2i.ONE)
			for q in hits:
				area = area.expand(q + offset).expand(q + offset + Vector2i.ONE)
			var image := Image.create_empty(area.size.x, area.size.y, false, Image.FORMAT_RGBA8)
			for q in hits:
				var c := source.get_pixelv(q)
				# The same darkening as _build_outside_copies.
				image.set_pixelv(q + offset - area.position, Color8(roundi(c.r8 * OUTSIDE_FLOOR), roundi(c.g8 * OUTSIDE_FLOOR), roundi(c.b8 * OUTSIDE_FLOOR), c.a8))
			var piece := Sprite2D.new()
			piece.name = "OutsideFloor"
			piece.centered = false
			piece.texture = ImageTexture.create_from_image(image)
			piece.position = Vector2(area.position)
			piece.z_index = -5
			piece.set_meta(OUTSIDE, true)
			_add_room_node(piece)

## Rooms without plain floor cells keep the old outside floor: darker copies of the whole room in the eight rooms around.
func _build_outside_copies(source: Image, factor: float) -> void:
	# Darken on the CPU: the app stage rounds the same way, while a GPU modulate rounds differently.
	var dark := Image.create_empty(source.get_width(), source.get_height(), false, Image.FORMAT_RGBA8)
	var mapped: Dictionary[Color, Color] = {}
	for y in source.get_height():
		for x in source.get_width():
			var pixel := source.get_pixel(x, y)
			if pixel.a8 == 0:
				continue
			if not mapped.has(pixel):
				mapped[pixel] = Color8(roundi(pixel.r8 * factor), roundi(pixel.g8 * factor), roundi(pixel.b8 * factor), pixel.a8)
			dark.set_pixel(x, y, mapped[pixel])
	var texture := ImageTexture.create_from_image(dark)
	var step_x := Vector2(size.x * tile_size / 2.0, size.x * tile_size / 4.0)
	var step_y := Vector2(-size.y * tile_size / 2.0, size.y * tile_size / 4.0)
	for i in range(-1, 2):
		for j in range(-1, 2):
			if i == 0 and j == 0:
				continue
			var copy := Sprite2D.new()
			copy.name = "OutsideFloor"
			copy.centered = false
			copy.texture = texture
			copy.position = step_x * i + step_y * j
			# Under the room's back pictures (PICTURE_BACK_Z); nothing else is drawn between it and the ground.
			copy.z_index = -5
			# The camera keeps to the room; the outside floor only fills what it already shows.
			copy.set_meta(OUTSIDE, true)
			_add_room_node(copy)

## Forgets actors that were freed or left the room. The lambdas take untyped nodes: a freed one cannot be
## passed as Node2D.
func _drop_gone() -> void:
	_actors.assign(_actors.filter(func(node) -> bool: return is_instance_valid(node) and node.get_parent() == self))

## The height pieces that may draw inside a room rectangle: those of the cells whose ground diamond meets the rectangle
## stretched down by the highest top.
func _pieces_near(area: Rect2) -> Array:
	if _pieces_by_cell.is_empty():
		return []
	var reach := (HEIGHT_MAX_LEVEL + 1) * _height_step
	var grown := area.grow_side(SIDE_BOTTOM, reach)
	var low := Vector2(INF, INF)
	var high := -low
	for corner in [grown.position, Vector2(grown.end.x, grown.position.y), Vector2(grown.position.x, grown.end.y), grown.end]:
		var point := _cell_point(corner)
		low = low.min(point)
		high = high.max(point)
	var found := []
	for y in range(maxi(floori(low.y), 0), mini(floori(high.y), size.y - 1) + 1):
		for x in range(maxi(floori(low.x), 0), mini(floori(high.x), size.x - 1) + 1):
			found.append_array(_pieces_by_cell.get(Vector2i(x, y), []))
	return found

func ledges() -> Array[Rect2]:
	return _ledges.duplicate()

func ledge_at(at: Vector2) -> Rect2:
	for ledge in _ledges:
		if absf(ledge.position.y - at.y) <= 2 and at.x >= ledge.position.x and at.x <= ledge.end.x:
			return ledge
	return Rect2()

## One-way surfaces use the centre of the foot, including for enemies in flight.
func stand_top(at: Vector2, to_y: float) -> float:
	var top := INF
	for line in _stand_lines:
		if at.x >= line.position.x and at.x < line.end.x and at.y <= line.position.y and to_y >= line.position.y:
			top = minf(top, line.position.y)
	return top

func _add_stand_line(prop: Dictionary, thickness: int) -> void:
	var line: Array = prop.standLine
	var meta: Dictionary = _prop_metadata[prop.name] if _prop_metadata.has(prop.name) else _read(prop_file(prop.name))
	if not meta.has("anchor"):
		return
	var foot := _prop_foot(Vector2i(int(prop.x), int(prop.y)), _placed_footprint(prop, meta)) + _point(prop.get("offset", [0, 0]))
	var scale_by := Vector2(-1 if prop.get("facing") == "left" else 1, 1) * float(prop.get("scale", 1))
	var at := foot + (Vector2(line[0], line[2]) - _point(meta.anchor)) * scale_by
	var rect := Rect2(at, Vector2((line[1] - line[0]) * scale_by.x, thickness)).abs()
	var row := floori(at.y / tile_size)
	if row < 0 or row >= size.y:
		return
	# Keep adjoining cells together so enemies turn only at the ends.
	var stop := mini(size.x, ceili(rect.end.x / tile_size))
	var start := -1
	for x in range(maxi(0, floori(rect.position.x / tile_size)), stop + 1):
		var cell := Vector2i(x, row)
		if x < stop and not _prop_passages.has(cell) and pass_at(cell) != "block":
			if start < 0:
				start = x
			continue
		if start >= 0:
			var left := maxf(rect.position.x, start * tile_size)
			_stand_lines.append(Rect2(left, at.y, minf(rect.end.x, x * tile_size) - left, thickness))
			start = -1

func _build_ledges(platform_thickness: int) -> void:
	_stand_lines.clear()
	for prop: Dictionary in _map_data.get("props", []):
		if prop.has("standLine") and prop.get("pass") == "platform":
			_add_stand_line(prop, platform_thickness)
	_ledges.append_array(_stand_lines)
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

# The flat sides are baked into map-ground.png. Raised pieces and wall feet keep their own sort points.
func _read_floor(data: Dictionary) -> void:
	_floor_styles.clear()
	_hidden_floor.clear()
	var slab: Dictionary = data.ground.get("floor", {})
	_floor_thickness = int(slab.get("thickness", 0))
	if _floor_thickness <= 0 or _floor_thickness > 64:
		return
	var hidden := {}
	for terrain in data.terrains:
		if not terrain.get("draw", true):
			hidden[terrain.id] = true
	for y in size.y:
		for x in size.x:
			var id: String = data.terrain[y][x]
			if hidden.has(id):
				_hidden_floor[Vector2i(x, y)] = true
			if slab.styles.has(id):
				_floor_styles[Vector2i(x, y)] = slab.styles[id]

func _open_floor(cell: Vector2i) -> bool:
	return not Rect2i(Vector2i.ZERO, size).has_point(cell) or _hidden_floor.has(cell)

func _wall_foot(source: Dictionary, piece: int, cell: Vector2i) -> Texture2D:
	if not _floor_styles.has(cell):
		return null
	var left := _open_floor(cell + Vector2i.DOWN)
	var right := _open_floor(cell + Vector2i.RIGHT)
	if not left and not right:
		return null
	var key := Vector3i(piece, int(left), int(right))
	if source.feet.has(key):
		return source.feet[key]
	if not source.has("image"):
		var atlas: Image = source.texture.get_image()
		if atlas.is_compressed():
			atlas.decompress()
		atlas.convert(Image.FORMAT_RGBA8)
		source.image = atlas
	var h: int = source.region_height
	var region := Vector2i(tile_size, h)
	var image := Image.create_empty(tile_size, h + _floor_thickness, false, Image.FORMAT_RGBA8)
	image.blit_rect(source.image, Rect2i(source.pieces[piece] * region, region), Vector2i.ZERO)
	for x in tile_size:
		if not (left if x < tile_size / 2 else right):
			continue
		var end := ceili(h - absf(x + 0.5 - tile_size / 2.0) / 2.0 - 0.5) + _floor_thickness
		var y := h - 1
		while y >= 0 and image.get_pixel(x, y).a8 == 0:
			y -= 1
		if y < 0:
			continue
		var color := image.get_pixel(x, y)
		for row in range(y + 1, end):
			image.set_pixel(x, row, color)
	source.feet[key] = ImageTexture.create_from_image(image)
	return source.feet[key]

func _flat_wall_floor() -> Node2D:
	if _wall_floor == null:
		_wall_floor = Node2D.new()
		_wall_floor.name = "WallFloor"
		# Ground and its motion are at −3. Side rooms use −2 for props behind the actor.
		_wall_floor.z_index = -3 if view == "side" else -2
		_add_room_node(_wall_floor)
	return _wall_floor

func _flat_wall_atlas(layer: TileMapLayer, folder: String, meta: Dictionary, rows: int) -> Dictionary:
	var file: String = meta.get("file", "")
	var texture := _texture(folder.path_join(file)) if not file.is_empty() else null
	if texture == null or not meta.get("pieces") is Array:
		push_warning("Missing flat wall atlas: " + folder.path_join(file))
		return {}
	var atlas := TileSetAtlasSource.new()
	atlas.texture = texture
	atlas.texture_region_size = Vector2i(tile_size, tile_size)
	var pieces := {}
	for piece: Dictionary in meta.pieces:
		var column := int(piece.atlas[0])
		for row in rows:
			atlas.create_tile(Vector2i(column, row))
		pieces[int(piece.index)] = column
	return {"id": layer.tile_set.add_source(atlas), "pieces": pieces}

func _build_top_walls(data: Dictionary, layer: TileMapLayer) -> void:
	var sources := {}
	var box_sources := {}
	var box_layer: TileMapLayer
	for wall_set: Dictionary in data.get("wallSets", []):
		var folder := _asset_root.path_join(wall_set.name)
		var meta := _read(folder.path_join("wall.json"))
		if meta.get("view") == "top-down" and meta.get("tileSize") == tile_size and meta.get("version") == 3 and meta.get("shape") == "box":
			var variants: Variant = meta.get("variants")
			if not variants is Dictionary or variants.get("pick") != "cell-sum" or not _layer_int(variants.get("count"), 1, 4):
				push_warning("Incompatible box wall variants: " + wall_set.name)
				continue
			if box_layer == null:
				var floor := _flat_wall_floor()
				box_layer = _tile_layer("BoxWalls", floor)
			var count := int(variants.count)
			var box := _flat_wall_atlas(box_layer, folder, meta, count)
			if not box.is_empty():
				box["variants"] = count
				box_sources[wall_set.name] = box
			continue
		var front_height: Variant = meta.get("frontHeight", 1)
		if meta.get("version") != 2 or meta.has("shape") or meta.get("view") != "top-down" or meta.get("tileSize") != tile_size or not _layer_int(front_height, 1, 2):
			push_warning("Missing or incompatible top-down wall set: " + wall_set.name)
			continue
		var height := tile_size * int(front_height)
		var rise := height - tile_size
		var texture := _texture(folder.path_join(meta.file))
		if texture != null and rise % 2 != 0:
			# Keep the bottom edge fixed when the texture origin needs a half pixel.
			texture = _pad_wall_atlas(texture, height)
		if texture == null:
			push_warning("Missing top-down wall texture: " + wall_set.name)
			continue
		var atlas := TileSetAtlasSource.new()
		atlas.texture = texture
		atlas.texture_region_size = Vector2i(tile_size, height + rise % 2)
		var origin := Vector2i(0, ceili(rise / 2.0))
		var pieces := {}
		for piece: Dictionary in meta.pieces:
			var coord := Vector2i(_point(piece.atlas))
			if not atlas.has_tile(coord):
				atlas.create_tile(coord)
				atlas.get_tile_data(coord, 0).texture_origin = origin
			var alternative := 0
			if piece.get("flipX", false):
				alternative = TileSetAtlasSource.TRANSFORM_FLIP_H
			pieces[int(piece.index)] = Vector3i(coord.x, coord.y, alternative)
		sources[wall_set.name] = {"id": layer.tile_set.add_source(atlas), "pieces": pieces, "height": height,
			"texture": texture, "region_height": height + rise % 2, "origin": origin.y}
	var walls: Array = data.walls
	var pieces_grid: Array = data.get("wallPieces", [])
	for y in mini(walls.size(), pieces_grid.size()):
		for x in mini(walls[y].size(), pieces_grid[y].size()):
			var key: Variant = walls[y][x]
			var piece := int(pieces_grid[y][x])
			var cell := Vector2i(x, y)
			var box: Dictionary = box_sources.get(key, {})
			if not box.is_empty() and box.pieces.has(piece):
				box_layer.set_cell(cell, box.id, Vector2i(box.pieces[piece], (x + y) % int(box.variants)))
				continue
			var source: Dictionary = sources.get(key, {})
			if source.is_empty() or not source.pieces.has(piece):
				continue
			var tile: Vector3i = source.pieces[piece]
			layer.set_cell(cell, source.id, Vector2i(tile.x, tile.y), tile.z)
			if source.height > tile_size: # It hides what is behind it.
				var extent := Vector2(tile_size, source.region_height)
				_wall_pieces.append({"sort_y": cell_center(cell).y, "texture": source.texture, "flip": tile.z != 0,
					"rect": Rect2(cell_center(cell) - extent / 2.0 - Vector2(0, source.origin), extent),
					"region": Rect2(Vector2(tile.x, tile.y) * extent, extent)})
			_wall_top = minf(_wall_top, (y + 1) * tile_size - source.height)

func _quarter_box_atlas(folder: String, meta: Dictionary) -> Dictionary:
	var variants: Variant = meta.get("variants")
	if meta.get("tileSize") != tile_size or tile_size < 8 or tile_size > 64 or tile_size % 2 != 0:
		return {}
	if not variants is Dictionary or variants.get("pick") != "cell-sum" or not _layer_int(variants.get("count"), 1, 4):
		return {}
	var count := int(variants.count)
	var walls := _texture(folder.path_join("walls.png"))
	if walls == null or walls.get_size() != Vector2(12 * tile_size, 4 * tile_size * count):
		return {}
	return {"walls": walls, "count": count}

func _quarter_box_sprite(texture: Texture2D, cell: Vector2i, top_left: Vector2, region: Rect2, depth: int) -> Sprite2D:
	var sprite := Sprite2D.new()
	sprite.position = cell_center(cell)
	sprite.offset = top_left - sprite.position
	sprite.centered = false
	sprite.texture = texture
	sprite.region_enabled = true
	sprite.region_filter_clip_enabled = true
	sprite.region_rect = region
	sprite.z_index = depth
	_add_room_node(sprite)
	return sprite

func _place_quarter_box_wall(box: Dictionary, cell: Vector2i, piece: int, low: bool) -> void:
	if piece < 0 or piece >= 12:
		return
	var count: int = box.count
	var row := (cell.x + cell.y) % count + (count if low else 0)
	var extent := Vector2(tile_size, 2 * tile_size)
	var region := Rect2(Vector2(piece, row) * extent, extent)
	var top_left := _quarter_floor_at(cell) - Vector2(0, 1.5 * tile_size)
	var sprite := _quarter_box_sprite(box.walls, cell, top_left, region, 0)
	_wall_top = minf(_wall_top, top_left.y)
	_wall_pieces.append({"sort_y": sprite.position.y, "texture": box.walls, "rect": Rect2(top_left, extent),
		"region": region, "wall": sprite, "cell": cell})
	has_quarter_box_walls = true

func _build_walls(data: Dictionary) -> void:
	var walls: Array = data.get("walls", [])
	if walls.is_empty():
		return
	var layer := _tile_layer("Walls")
	layer.y_sort_enabled = true
	if view == "top-down":
		_build_top_walls(data, layer)
		return
	var sources := {}
	var boxes := {}
	for wall_set: Dictionary in data.get("wallSets", []):
		var folder := _asset_root.path_join(wall_set.name)
		var meta := _read(folder.path_join("wall.json"))
		if meta.get("version") == 3 and meta.get("view") == "quarter" and meta.get("shape") == "box":
			var box := _quarter_box_atlas(folder, meta)
			if box.is_empty():
				push_warning("Incompatible quarter box wall set: " + wall_set.name)
			else:
				boxes[wall_set.name] = box
			continue
		if meta.is_empty() or meta.get("tileWidth") != tile_size or meta.get("tileHeight") != tile_size / 2:
			push_warning("Missing or incompatible wall set: " + wall_set.name)
			continue
		for level in ["high", "low"]:
			var variant: Dictionary = meta.get(level, {})
			var texture := _texture(folder.path_join(variant.get("file", ""))) if variant.has("file") else null
			if texture == null:
				push_warning("Missing wall texture: %s %s" % [wall_set.name, level])
				continue
			var wall_height := int(variant.height)
			var height := wall_height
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
			sources[key] = {"id": layer.tile_set.add_source(atlas), "pieces": pieces, "height": wall_height, "texture": texture,
				"region_height": region_height, "origin": floori(height / 2.0), "feet": {}}
	var pieces_grid: Array = data.get("wallPieces", [])
	var low: bool = data.get("lowFrontWalls") == true
	for y in mini(walls.size(), pieces_grid.size()):
		for x in mini(walls[y].size(), pieces_grid[y].size()):
			var key: Variant = walls[y][x]
			var cell := Vector2i(x, y)
			var piece := int(pieces_grid[y][x])
			if boxes.has(key):
				_place_quarter_box_wall(boxes[key], cell, piece, low)
				continue
			if key == null or not sources.has(key):
				continue
			var source: Dictionary = sources[key]
			if source.pieces.has(piece):
				_wall_top = minf(_wall_top, cell_center(cell).y - tile_size / 4.0 - source.height)
				var atlas_cell: Vector2i = source.pieces[piece]
				var size := Vector2(tile_size, source.region_height)
				# The tile is centred on the cell centre and raised by its texture origin, as the TileMapLayer draws it.
				var top_left := cell_center(cell) - size / 2.0 - Vector2(0, source.origin)
				var foot := _wall_foot(source, piece, cell)
				if foot != null:
					var wall := Sprite2D.new()
					wall.position = cell_center(cell)
					wall.centered = false
					wall.offset = top_left - wall.position
					wall.texture = foot
					_add_room_node(wall)
					_wall_pieces.append({"sort_y": wall.position.y, "texture": foot, "rect": Rect2(top_left, foot.get_size()),
						"cell": cell, "wall": wall, "region": Rect2(Vector2.ZERO, foot.get_size())})
					continue
				layer.set_cell(cell, source.id, atlas_cell)
				_wall_pieces.append({"sort_y": cell_center(cell).y, "texture": source.texture, "rect": Rect2(top_left, size),
					"cell": cell, "layer": layer, "region": Rect2(Vector2(atlas_cell) * size, size)})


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
			_set_collision(layer, Vector2i(x, y))
	_build_height_edges()

## Cliffs and stair sides between two walkable cells block physics bodies too.
func _build_height_edges() -> void:
	var old := get_node_or_null("HeightEdges")
	if old != null:
		_room_nodes.erase(old)
		old.free()
	if _closed_edges.is_empty():
		return
	var body := StaticBody2D.new()
	body.name = "HeightEdges"
	body.collision_layer = 1 << (_collision_layer - 1)
	body.collision_mask = 0
	for edge in _closed_edges:
		var shape := SegmentShape2D.new()
		shape.a = edge[0]
		shape.b = edge[1]
		var collision := CollisionShape2D.new()
		collision.shape = shape
		body.add_child(collision)
	_add_room_node(body)

func _tile_layer(layer_name: String, parent: Node2D = null) -> TileMapLayer:
	var layer := TileMapLayer.new()
	layer.name = layer_name
	layer.tile_set = TileSet.new()
	layer.tile_set.tile_size = Vector2i(tile_size, tile_size)
	if view == "quarter":
		layer.tile_set.tile_size.y = tile_size / 2
		layer.tile_set.tile_shape = TileSet.TILE_SHAPE_ISOMETRIC
		layer.tile_set.tile_layout = TileSet.TILE_LAYOUT_DIAMOND_DOWN
	layer.position = cell_center(Vector2i.ZERO) - layer.map_to_local(Vector2i.ZERO)
	_add_room_node(layer, parent)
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

func _on_floor(foot: Vector2, prop: Dictionary) -> bool:
	if view != "side":
		return prop.get("offset", [0, 0])[1] >= 0
	var cell := cell_at(foot)
	return Rect2i(Vector2i.ZERO, size).has_point(cell) and fmod(foot.y, tile_size) == 0 and pass_at(cell) in ["block", "platform"]

# Only the lower half touches the ground. The painted edge can curve inside a solid cell.
func surface_shadow(foot: Vector2, radius: Vector2, smooth: Image = null) -> Texture2D:
	# The surface is on the prop, not painted into Ground. Clip to the segment instead.
	var surface := Rect2()
	for line in _stand_lines:
		if roundf(line.position.y) == foot.y and foot.x >= floorf(line.position.x) and foot.x <= ceilf(line.end.x):
			surface = line
			break
	if smooth != null and surface.has_area():
		var clipped: Image = smooth.duplicate()
		for x in clipped.get_width():
			var px := foot.x + x - floorf(clipped.get_width() / 2.0)
			if px < surface.position.x or px >= surface.end.x:
				clipped.fill_rect(Rect2i(x, 0, 1, clipped.get_height()), Color.TRANSPARENT)
		return ImageTexture.create_from_image(clipped)
	if _shadow_floor == null:
		_shadow_floor = $Ground.texture.get_image()
		if _shadow_floor.is_compressed():
			_shadow_floor.decompress()
	if smooth != null:
		return _clip_shadow(Vector2i(foot.round()) - Vector2i(smooth.get_width() / 2, 0), smooth)
	var rx := maxi(1, roundi(radius.x))
	var ry := maxi(1, roundi(radius.y))
	var mask := Image.create(2 * rx, ry, false, Image.FORMAT_RGBA8)
	for y in ry:
		var half := roundi(rx * sqrt(1.0 - pow((y + 0.5) / ry, 2.0)))
		for x in range(-half, half):
			var at := Vector2i(foot.round()) + Vector2i(x, y)
			if not Rect2i(Vector2i.ZERO, _shadow_floor.get_size()).has_point(at):
				continue
			if surface.has_area():
				if at.x >= surface.position.x and at.x < surface.end.x:
					mask.set_pixel(x + rx, y, Color(0, 0, 0, 0.4))
			elif pass_at(at / tile_size) in ["block", "platform"] and _shadow_floor.get_pixelv(at).a == 1:
				mask.set_pixel(x + rx, y, Color(0, 0, 0, 0.4))
	return ImageTexture.create_from_image(mask)

# Clip solid floor a cell at a time. Only inspect individual pixels along painted edges.
func _clip_shadow(origin: Vector2i, ellipse: Image) -> Texture2D:
	var rect := Rect2i(origin, ellipse.get_size())
	var bounds := Rect2i(Vector2i.ZERO, _shadow_floor.get_size())
	var mask: Image = ellipse.duplicate()
	for row in range(floori(float(origin.y) / tile_size), ceili(float(rect.end.y) / tile_size)):
		for col in range(floori(float(origin.x) / tile_size), ceili(float(rect.end.x) / tile_size)):
			var cell := Vector2i(col, row)
			var part := rect.intersection(Rect2i(cell * tile_size, Vector2i.ONE * tile_size))
			if not pass_at(cell) in ["block", "platform"] or not bounds.intersects(part):
				mask.fill_rect(Rect2i(part.position - origin, part.size), Color.TRANSPARENT)
				continue
			# detect_alpha() counts 254 as opaque. The editor clips everything below 255.
			var opaque := BitMap.new()
			opaque.create_from_image_alpha(_shadow_floor.get_region(part), 0.999)
			if opaque.get_true_bit_count() == part.get_area():
				continue
			for y in range(part.position.y, part.end.y):
				for x in range(part.position.x, part.end.x):
					if not bounds.has_point(Vector2i(x, y)) or _shadow_floor.get_pixel(x, y).a < 1.0:
						mask.set_pixel(x - origin.x, y - origin.y, Color.TRANSPARENT)
	return ImageTexture.create_from_image(mask)

func _put_foot_shadow(sprite: Sprite2D, shade: Sprite2D, pictures: Array[Texture2D], spot: Vector2) -> void:
	sprite.texture = pictures[0]
	shade.texture = pictures[1]
	if view != "side":
		return
	shade.scale = Vector2.ONE / sprite.scale
	shade.texture = surface_shadow(spot, shade.texture.get_size() * sprite.scale.y / 2)
	shade.centered = false
	shade.offset.x = -shade.texture.get_width() * 0.5

# One texture per prop kind in this room. The editor uses the same bottom quarter and integer rows.
func _foot_shadow(meta: Dictionary, sprite: Sprite2D) -> Array[Texture2D]:
	if meta.is_empty() or meta.has("exitFrame") or meta.get("shadow", false) or meta.get("bakedShadow", false) or meta.get("fly", false):
		return []
	var image := sprite.texture.get_image()
	if image.is_compressed():
		image.decompress()
	var body := image.get_used_rect()
	var footprint := _point(meta.get("footprint", [1, 1]))
	var flat := (footprint.x + footprint.y) * tile_size / 4.0 if view == "quarter" else tile_size / 2.0
	if view == "top-down" and body.size.y <= footprint.y * tile_size and body.size.x >= footprint.x * tile_size - 2:
		return []
	var gap := -sprite.offset.y - body.end.y
	if body.size.y <= maxf(flat, body.size.x / 2.0) or gap < 0 or gap > 2:
		return []
	var feet := ceili(body.size.y / 4.0)
	var bottom := body.end.y
	var width := image.get_region(Rect2i(0, bottom - feet, image.get_width(), feet)).get_used_rect().size.x
	var smooth: bool = meta.get("display") == "smooth"
	if not smooth:
		for x in range(body.position.x, body.end.x):
			var alpha := image.get_pixel(x, bottom - 1).a
			if alpha > 0 and alpha < 1:
				return []
	var rx := maxi(2, roundi(width * 0.6))
	var ry := maxi(1, roundi(rx * 0.25))
	var shade := Image.create(rx * 2, ry * 2, false, Image.FORMAT_RGBA8)
	for row in ry * 2:
		var half := roundi(rx * sqrt(1.0 - pow((row + 0.5) / ry - 1.0, 2.0)))
		shade.fill_rect(Rect2i(rx - half, row, half * 2, 1), Color(0, 0, 0, 0.4))
	# Mipmaps of adjacent atlas regions would bleed into one another.
	if smooth:
		shade.generate_mipmaps()
		return [sprite.texture, ImageTexture.create_from_image(shade)]
	# Keep the two sprites in one draw batch. Separate regions, no shadow in the prop pixels.
	image.convert(Image.FORMAT_RGBA8)
	var atlas := Image.create(maxi(image.get_width(), shade.get_width()), image.get_height() + shade.get_height(), false, Image.FORMAT_RGBA8)
	atlas.blit_rect(image, Rect2i(Vector2i.ZERO, image.get_size()), Vector2i.ZERO)
	atlas.blit_rect(shade, Rect2i(Vector2i.ZERO, shade.get_size()), Vector2i(0, image.get_height()))
	var texture := ImageTexture.create_from_image(atlas)
	var original := AtlasTexture.new()
	original.atlas = texture
	original.region = Rect2(Vector2.ZERO, image.get_size())
	var shadow := AtlasTexture.new()
	shadow.atlas = texture
	shadow.region = Rect2(Vector2(0, image.get_height()), shade.get_size())
	return [original, shadow]

func _prop_texture(path: String, smooth: bool) -> Texture2D:
	if not smooth:
		return _texture(path)
	if not _smooth_props.has(path):
		_smooth_props[path] = _display_texture(_texture(path), true)
	return _smooth_props[path]

func _set_prop(sprite: Sprite2D, asset: String, picture_offset := Vector2.ZERO) -> Dictionary:
	var old_raise := sprite.get_node_or_null("Raise")
	if old_raise != null:
		old_raise.free()
	sprite.self_modulate.a = 1.0
	sprite.texture = null
	sprite.centered = false
	sprite.offset = Vector2.ZERO
	if asset.is_empty():
		return {}
	var folder := _asset_root.path_join(asset)
	var meta := _read(folder.path_join("prop.json"))
	var smooth: bool = meta.get("display") == "smooth"
	sprite.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS if smooth else CanvasItem.TEXTURE_FILTER_PARENT_NODE
	sprite.texture = _prop_texture(folder.path_join(asset + ".png"), smooth)
	if sprite.texture == null or meta.is_empty():
		push_warning("Missing map prop: " + asset)
		return {}
	sprite.offset = picture_offset - _point(meta.get("anchor", [0, 0]))
	if meta.get("layers") == PROP_LAYER_API and not meta.has("exitFrame"):
		var raise := _prop_layers(sprite, folder, smooth)
		if raise != null:
			sprite.add_child(raise)
			sprite.self_modulate.a = 0.0
	return meta

func _prop_layers(sprite: Sprite2D, folder: String, smooth: bool) -> Node2D:
	var layers: Array[Dictionary]
	if smooth and _smooth_props.has(folder):
		layers = _smooth_props[folder]
	else:
		layers = _prop_layer_rows(folder, sprite.texture.get_size())
	if smooth:
		_smooth_props[folder] = layers
	if layers.is_empty():
		return null
	var raise := Node2D.new()
	raise.name = "Raise"
	var bounds := Rect2()
	for item in layers:
		var row: Dictionary = item.row
		var cell := Vector2(row.cellWidth, row.cellHeight)
		var position_in_prop := sprite.offset + Vector2(row.x, row.y)
		var rect := Rect2(position_in_prop, cell)
		bounds = rect if raise.get_child_count() == 0 else bounds.merge(rect)
		var layer := _prop_layer_sprite(row, item.sheet, cell, smooth)
		layer.position = position_in_prop
		if row.blend == "add":
			var material := CanvasItemMaterial.new()
			material.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
			material.light_mode = CanvasItemMaterial.LIGHT_MODE_UNSHADED
			layer.material = material
		raise.add_child(layer)
	raise.set_meta("layer_bounds", bounds)
	return raise

## A flowing prop's layers from back to front, each {"row", "sheet"}; empty when any of them cannot be used.
func _prop_layer_rows(folder: String, size: Vector2) -> Array[Dictionary]:
	var manifest := _read(folder.path_join("layers/layers.json"))
	var canvas: Variant = manifest.get("canvas")
	var rows: Variant = manifest.get("layers")
	if manifest.get("version") != PROP_LAYER_API or not canvas is Dictionary or canvas.get("width") != size.x or canvas.get("height") != size.y:
		return []
	if not rows is Array or rows.is_empty() or rows.size() > 12:
		return []
	var ordered := {}
	var sheets := {}
	var pattern := RegEx.create_from_string("^[a-z0-9-]{1,32}\\z")
	for row in rows:
		if not row is Dictionary or not row.get("id") is String or pattern.search(row.id) == null:
			return []
		var file: String = "layers/" + row.id + ".png"
		if row.get("file") != file or sheets.has(file):
			return []
		if not _layer_int(row.get("order"), 0, rows.size() - 1) or ordered.has(int(row.order)):
			return []
		if not _layer_int(row.get("frameCount"), 1, 64) or not _layer_int(row.get("columns"), 1, int(row.frameCount)):
			return []
		if not _layer_int(row.get("cellWidth"), 1, 1024) or not _layer_int(row.get("cellHeight"), 1, 1024):
			return []
		if not _layer_int(row.get("x"), -1024, 2048) or not _layer_int(row.get("y"), -1024, 2048):
			return []
		if row.get("blend") != "normal" and row.get("blend") != "add":
			return []
		var durations: Variant = row.get("durations")
		if not durations is Array or durations.size() != int(row.frameCount) or not durations.all(func(ms): return _layer_int(ms, 20, 60000)):
			return []
		var expected := Vector2(row.cellWidth * row.columns, row.cellHeight * ceilf(float(row.frameCount) / float(row.columns)))
		var sheet := _texture(folder.path_join(file))
		if sheet == null or sheet.get_size() != expected or expected.x > 1024 or expected.y > 1024:
			return []
		ordered[int(row.order)] = row
		sheets[file] = sheet
	var layers: Array[Dictionary] = []
	for order in rows.size():
		layers.append({"row": ordered[order], "sheet": sheets[ordered[order].file]})
	return layers

func _layer_int(value: Variant, low: int, high: int) -> bool:
	return (value is int or value is float) and value >= low and value <= high and value == floorf(float(value))

func _sprite_cut(sheet: Texture2D, region: Rect2, smooth: bool) -> Texture2D:
	if smooth:
		# Reading a sheet back is slow, and every copy of a prop shows the same cuts.
		if not _smooth_props.has(sheet):
			var image := sheet.get_image()
			if image.is_compressed():
				image.decompress()
			_smooth_props[sheet] = image
		var key := [sheet, region]
		if not _smooth_props.has(key):
			_smooth_props[key] = _display_texture(ImageTexture.create_from_image(_smooth_props[sheet].get_region(Rect2i(region))), true)
		return _smooth_props[key]
	var texture := AtlasTexture.new()
	texture.atlas = sheet
	texture.region = region
	texture.filter_clip = true
	return texture

func _prop_layer_sprite(row: Dictionary, sheet: Texture2D, cell: Vector2, smooth: bool) -> Node2D:
	if row.frameCount == 1:
		var still := Sprite2D.new()
		still.centered = false
		still.texture = _display_texture(sheet, smooth)
		return still
	var animated := AnimatedSprite2D.new()
	animated.centered = false
	var frames := SpriteFrames.new()
	frames.set_animation_speed(&"default", 1.0)
	var columns := int(row.columns)
	for frame in int(row.frameCount):
		var region := Rect2(Vector2(frame % columns, floori(float(frame) / columns)) * cell, cell)
		var texture := _sprite_cut(sheet, region, smooth)
		frames.add_frame(&"default", texture, float(row.durations[frame]) / 1000.0)
	animated.sprite_frames = frames
	animated.play()
	return animated

## Pictures right behind the ground and walls (layer back) or in front of everything in the room (layer front). They have no collision
## silhouette, and do not widen camera_bounds(). "lit": true takes the room's brightness and lamps, false neither; without it
## (an older room) only the brightness. "crop" uses a part of the file, "repeat": "x" carries it on sideways without end,
## and "prop" draws that prop's flowing layers in place of the file, which stays for when they cannot be read.
## A picture with wrong values is left out with a reason in problems; the room still opens.
func _build_pictures(folder: String, pictures: Variant) -> void:
	if not pictures is Array:
		problems.append("방 그림(pictures) 목록을 읽지 못해 그림을 넣지 않았습니다.")
		return
	var ids := {}
	var pattern := RegEx.create_from_string(PICTURE_ID)
	var usable: Array[Dictionary] = []
	for i in pictures.size():
		var entry: Variant = pictures[i]
		var problem := _picture_problem(entry, ids, pattern)
		if not problem.is_empty():
			problems.append("방 그림 %s를 넣지 않았습니다: %s" % [str(entry.get("id", "?")) if entry is Dictionary else "?", problem])
			continue
		ids[entry.id] = true
		usable.append({"entry": entry, "index": i})
	# Within a layer, order then list position decides which picture is in front: children draw in the order added.
	usable.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return a.entry.order < b.entry.order or (a.entry.order == b.entry.order and a.index < b.index))
	var layer := PictureLayer.new()
	layer.name = "Pictures"
	for item in usable:
		var entry: Dictionary = item.entry
		var display := _display_of(entry)
		var texture := _texture(folder.path_join(entry.file))
		if texture == null:
			problems.append("방 그림 %s의 파일(%s)을 읽지 못했습니다. Godot에서 프로젝트를 열어 가져오기를 마치세요." % [entry.id, entry.file])
			continue
		if texture.get_width() > PICTURE_EDGE or texture.get_height() > PICTURE_EDGE:
			problems.append("방 그림 %s가 %d×%dpx보다 큽니다." % [entry.id, PICTURE_EDGE, PICTURE_EDGE])
			continue
		if entry.has("crop"):
			var cut := Rect2i(entry.crop[0], entry.crop[1], entry.crop[2], entry.crop[3])
			if not Rect2i(Vector2i.ZERO, Vector2i(texture.get_size())).encloses(cut):
				problems.append("방 그림 %s의 잘라 쓸 자리가 그림 밖으로 나갑니다." % entry.id)
				continue
			texture = _cut_texture(texture, cut)
		var width := texture.get_width() if entry.has("repeat") else 0
		var flow := _picture_flow(entry.prop, display.smooth) if entry.has("prop") else null
		if flow != null and width > 0:
			width = flow.width
		var sprite: Node2D = flow if flow != null else _still_picture(_display_texture(texture, display.smooth), width > 0)
		# Horizontal repeats must not blend the last row into the top of a transparent layer.
		if width > 0 and display.smooth and entry.has("background") and sprite is Sprite2D:
			sprite.region_filter_clip_enabled = true
		sprite.name = entry.id
		sprite.scale = Vector2.ONE / display.resolution
		sprite.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS if display.smooth else CanvasItem.TEXTURE_FILTER_NEAREST
		var level := clampf(float(entry.get("brightness", 100)), 0.0, 100.0) / 100.0
		sprite.modulate = Color(level, level, level)
		var lit = entry.get("lit")
		if not (lit is bool and lit):
			sprite.light_mask = 0
		if lit is bool and not lit:
			var unlit := CanvasItemMaterial.new()
			unlit.light_mode = CanvasItemMaterial.LIGHT_MODE_UNSHADED
			sprite.material = unlit
		if flow != null:
			for part: FlowLayer in flow.get_children():
				part.light_mask = sprite.light_mask
				part.use_parent_material = part.material == null
		sprite.z_index = PICTURE_FRONT_Z if entry.layer == "front" else PICTURE_BACK_Z
		layer.add_picture(sprite, _point(entry.at), float(entry.get("parallax", 1.0)), display.smooth, width / display.resolution)
	if layer.get_child_count() == 0:
		layer.free()
		return
	_add_room_node(layer)
	layer.update_positions()

func _still_picture(texture: Texture2D, repeats: bool) -> Sprite2D:
	var sprite := Sprite2D.new()
	sprite.centered = false
	sprite.texture = texture
	if repeats:
		sprite.texture_repeat = CanvasItem.TEXTURE_REPEAT_ENABLED
		sprite.region_enabled = true
	return sprite

func _picture_flow(prop: String, smooth: bool) -> PictureFlow:
	var folder := _asset_root.path_join(prop)
	var base := _texture(folder.path_join(prop + ".png"))
	if base == null or _read(folder.path_join("prop.json")).get("layers") != PROP_LAYER_API:
		return null
	var layers := _prop_layer_rows(folder, base.get_size())
	if layers.is_empty():
		return null
	var flow := PictureFlow.new()
	flow.width = base.get_width()
	for item in layers:
		var row: Dictionary = item.row
		var part := FlowLayer.new()
		part.at = Vector2(row.x, row.y)
		part.step = flow.width
		var cell := Vector2i(row.cellWidth, row.cellHeight)
		var end := 0.0
		for frame in int(row.frameCount):
			var spot := Vector2i(frame % int(row.columns), frame / int(row.columns)) * cell
			part.frames.append(_display_texture(_cut_texture(item.sheet, Rect2i(spot, cell)), smooth))
			end += float(row.durations[frame])
			part.ends.append(end)
		if row.blend == "add":
			var material := CanvasItemMaterial.new()
			material.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
			material.light_mode = CanvasItemMaterial.LIGHT_MODE_UNSHADED
			part.material = material
		flow.spare = maxi(flow.spare, ceili(maxf(-row.x, row.x + row.cellWidth - flow.width) / flow.width))
		flow.add_child(part)
	return flow

func _cut_texture(texture: Texture2D, cut: Rect2i) -> Texture2D:
	var image := texture.get_image()
	if image.is_compressed():
		image.decompress()
	return ImageTexture.create_from_image(image.get_region(cut))

## Why a picture entry cannot be used, in Korean; "" when it can. Same rules as the app's readMapPictures.
func _picture_problem(entry: Variant, ids: Dictionary, pattern: RegEx) -> String:
	if not entry is Dictionary:
		return "항목이 사전이 아닙니다"
	var id = entry.get("id")
	if not id is String or pattern.search(id) == null:
		return "id가 소문자, 숫자, -로 된 이름이 아닙니다"
	if ids.has(id):
		return "같은 id가 이미 있습니다"
	if not entry.get("file") is String or entry.file != "pictures/%s.png" % id:
		return "file이 pictures/%s.png가 아닙니다" % id
	var at = entry.get("at")
	if not at is Array or at.size() != 2 or not at.all(func(n): return (n is int or n is float) and float(n) == floorf(float(n))):
		return "at이 정수 두 개가 아닙니다"
	if not entry.get("layer") is String or entry.layer not in ["back", "front"]:
		return "layer가 back이나 front가 아닙니다"
	var order = entry.get("order")
	if not (order is int or order is float) or float(order) != floorf(float(order)) or float(order) < 0.0 or float(order) > 3.0:
		return "order가 0–3 정수가 아닙니다"
	if entry.has("parallax"):
		var parallax = entry.parallax
		if not (parallax is int or parallax is float) or not is_finite(float(parallax)) or float(parallax) < 0.0 or float(parallax) > (PICTURE_FRONT_SPEED if entry.layer == "front" else 1.0):
			return "parallax가 뒤 그림은 0–1, 앞 그림은 0–2.5여야 합니다"
	if entry.has("repeat") and not (entry.repeat is String and entry.repeat == "x"):
		return "repeat가 x가 아닙니다"
	if entry.has("prop") and (not entry.prop is String or entry.prop.is_empty() or entry.prop.contains("/") or entry.has("crop")):
		return "prop이 소품 이름이 아니거나 crop과 함께 있습니다"
	if entry.has("crop"):
		var crop = entry.crop
		if not crop is Array or crop.size() != 4 or not crop.all(func(n): return _layer_int(n, 0, PICTURE_EDGE)) or crop[2] < 1 or crop[3] < 1:
			return "crop이 [x, y, 너비, 높이]가 아닙니다"
	if _display_of(entry).is_empty():
		return "display와 resolution이 맞지 않습니다(pixel은 1, smooth는 1–16)"
	return ""

## Same rule as baked_effects.gd display_of. Kept here because the room review scene copies map.gd alone.
static func _display_of(entry: Dictionary) -> Dictionary:
	var display = entry.get("display", "pixel")
	var resolution = entry.get("resolution", 1)
	# Comparing a number with a String stops the script, so the type comes first.
	if not display is String or not (resolution is int or resolution is float) or not is_finite(float(resolution)):
		return {}
	if display == "pixel":
		return {"smooth": false, "resolution": 1.0} if float(resolution) == 1.0 else {}
	if display == "smooth" and float(resolution) >= 1.0 and float(resolution) <= 16.0:
		return {"smooth": true, "resolution": float(resolution)}
	return {}

## Same as baked_effects.gd display_texture: smooth pictures shrink by averaging, which needs mipmaps.
static func _display_texture(texture: Texture2D, smooth: bool) -> Texture2D:
	if not smooth or texture == null:
		return texture
	var image := texture.get_image()
	if image == null or image.is_empty() or (image.is_compressed() and image.decompress() != OK):
		return texture
	if not image.has_mipmaps():
		image.generate_mipmaps()
	return ImageTexture.create_from_image(image)

func _add_room_node(node: Node2D, parent: Node2D = null) -> void:
	_room_nodes.append(node)
	(parent if parent != null else self).add_child(node, true)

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

## The first thing wrong with a version 3 map's height fields as [English, Korean], or [] (design.md 7-3; the same rules as
## map_height.py): each stair is one whole cell, at most once, at level 0–2, with a plain landing one level up on its
## upward side and one at its own level on the other side.
func _height_problem(data: Dictionary, dimensions: Vector2, width: int) -> Array:
	var rows = data.get("heights")
	# One level is at most one cell and at
	# least one px per tread (a lower ground tread sits at height 0 and its band -1 means every surface).
	var step = data.get("heightStep")
	if not (step is float or step is int) or float(step) != floorf(float(step)) or int(step) < HEIGHT_TREADS or int(step) > width:
		return ["heightStep is not a whole number of pixels from one per tread to the tile size", "한 단 높이(heightStep)가 계단 디딤 수(%d)px부터 칸 크기까지의 정수가 아닙니다" % HEIGHT_TREADS]
	if not rows is Array or rows.size() != int(dimensions.y):
		return ["heights does not have one row per cell row", "높이 줄 수가 방의 줄 수와 다릅니다"]
	for y in rows.size():
		var row = rows[y]
		if not row is String or row.length() != int(dimensions.x):
			return ["heights row %d is not %d cells long" % [y, int(dimensions.x)], "높이 %d번째 줄의 칸 수가 방과 다릅니다" % y]
		for x in row.length():
			if row.unicode_at(x) < 48 or row.unicode_at(x) > 48 + HEIGHT_MAX_LEVEL:
				return ["(%d, %d) is not a level 0–%d" % [x, y, HEIGHT_MAX_LEVEL], "(%d, %d)의 높이가 0–%d단이 아닙니다" % [x, y, HEIGHT_MAX_LEVEL]]
	var stairs = data.get("stairs", [])
	if not stairs is Array or not data.get("heightFaces") is String:
		return ["stairs or heightFaces is missing", "계단 목록이나 옆면 벽 세트(heightFaces)가 없습니다"]
	var level := func(cell: Vector2i) -> int: return rows[cell.y].unicode_at(cell.x) - 48
	var room := Rect2i(Vector2i.ZERO, Vector2i(dimensions))
	var cells: Dictionary[Vector2i, String] = {}
	for stair in stairs:
		var at = stair.get("cell") if stair is Dictionary else null
		if not at is Array or at.size() != 2 or not (at[0] is float or at[0] is int) or not (at[1] is float or at[1] is int):
			return ["a stair has no cell", "칸 좌표가 없는 계단이 있습니다"]
		var name := "(%s, %s)" % [str(at[0]).trim_suffix(".0"), str(at[1]).trim_suffix(".0")]
		if float(at[0]) != floorf(float(at[0])) or float(at[1]) != floorf(float(at[1])):
			return ["stair %s is not on a whole cell" % name, "계단 %s이 칸 하나에 맞지 않습니다" % name]
		var cell := Vector2i(int(at[0]), int(at[1]))
		if not room.has_point(cell) or not STAIR_UP.has(stair.get("up")) or cells.has(cell):
			return ["stair %s is outside the room, faces neither N nor W, or is listed twice" % name,
				"계단 %s이 방 밖이거나, 방향이 북·서가 아니거나, 두 번 적혀 있습니다" % name]
		cells[cell] = stair.up
	for cell in cells:
		var name := "(%d, %d)" % [cell.x, cell.y]
		var k: int = level.call(cell)
		var up: Vector2i = STAIR_UP[cells[cell]]
		var landing := func(at: Vector2i, want: int) -> bool: return room.has_point(at) and not cells.has(at) and level.call(at) == want
		if k >= HEIGHT_MAX_LEVEL or not landing.call(cell + up, k + 1) or not landing.call(cell - up, k):
			return ["stair %s needs a plain cell one level up on its upward side and one at its level behind it" % name,
				"계단 %s의 위쪽에는 한 단 높은 평지, 아래쪽에는 같은 높이의 평지 한 칸이 있어야 합니다" % name]
	return []

func _read_heights(data: Dictionary) -> void:
	_levels.clear()
	_stairs.clear()
	_closed_edges.clear()
	_closed_edge_cells.clear()
	_height_step = int(data.get("heightStep", 0))
	for row: String in data.get("heights", []):
		var levels := PackedByteArray()
		for x in row.length():
			levels.append(row.unicode_at(x) - 48)
		_levels.append(levels)
	for stair: Dictionary in data.get("stairs", []):
		_stairs[Vector2i(_point(stair.cell))] = stair.up
	if _levels.is_empty():
		return
	for y in size.y:
		for x in size.x:
			for side: Vector2i in [Vector2i(1, 0), Vector2i(0, 1)]:
				var a := Vector2i(x, y)
				var b := a + side
				if pass_at(a) == "walk" and pass_at(b) == "walk" and not _edge_open(a, b):
					# The shared edge runs between the corners of a at local (1, 0)–(1, 1) or (0, 1)–(1, 1).
					var start := Vector2(a) + (Vector2(1, 0) if side.x == 1 else Vector2(0, 1))
					_closed_edges.append(PackedVector2Array([_project(start), _project(Vector2(a) + Vector2.ONE)]))
					_closed_edge_cells.append([[a.x, a.y], [b.x, b.y]])

func _level(cell: Vector2i) -> int:
	if _levels.is_empty() or not Rect2i(Vector2i.ZERO, size).has_point(cell):
		return 0
	return _levels[cell.y][cell.x]

## Two neighbouring cells connect when both are walkable and their heights meet (design.md 7-5).
func _edge_open(a: Vector2i, b: Vector2i) -> bool:
	if pass_at(a) != "walk" or pass_at(b) != "walk":
		return false
	return _height_edge_open(a, b)

func _height_edge_open(a: Vector2i, b: Vector2i) -> bool:
	if _levels.is_empty():
		return true
	var a_stair := _stairs.has(a)
	var b_stair := _stairs.has(b)
	if not a_stair and not b_stair:
		return _level(a) == _level(b)
	if a_stair and b_stair:
		# A wide stair: the same direction and level side by side.
		var up: Vector2i = STAIR_UP[_stairs[a]]
		return _stairs[a] == _stairs[b] and _level(a) == _level(b) and (b - a) != up and (a - b) != up
	var stair := a if a_stair else b
	var other := b if a_stair else a
	var rise: Vector2i = STAIR_UP[_stairs[stair]]
	if other - stair == rise:
		return _level(other) == _level(stair) + 1
	if stair - other == rise:
		return _level(other) == _level(stair)
	return false

## A three-argument actor's picture gets two loader nodes between it and its parent: Lift stands at the sort point
## (ground y + height × HEIGHT_SORT_RATIO) and is sorted as one item, Raise draws the picture the full height up from
## the feet. The picture's own position and offset stay the game's, whatever it sets them to.
func _wrap(picture: Node2D) -> Dictionary:
	var parent := picture.get_parent()
	var index := picture.get_index()
	var lift := Node2D.new()
	lift.name = "WorkbenchLift"
	lift.set_meta(LIFT, true)
	var raise := Node2D.new()
	raise.name = "WorkbenchRaise"
	parent.remove_child(picture)
	parent.add_child(lift)
	parent.move_child(lift, index)
	lift.add_child(raise)
	raise.add_child(picture)
	return {"picture": picture, "lift": lift, "raise": raise}

## Puts the picture back in the lift's place and drops the two loader nodes.
func _unwrap(entry: Dictionary) -> void:
	var lift = entry.lift
	if not is_instance_valid(lift):
		return
	var parent: Node = lift.get_parent()
	var picture = entry.picture
	if is_instance_valid(picture) and is_instance_valid(entry.raise) and picture.get_parent() == entry.raise:
		entry.raise.remove_child(picture)
		if parent != null:
			parent.add_child(picture)
			parent.move_child(picture, lift.get_index())
	if parent != null:
		parent.remove_child(lift)
	lift.queue_free()

## A picture still inside a lift of an earlier add_actor (re-added before the deferred unwrap ran).
func _unwrap_stale(picture: Node2D) -> void:
	var raise := picture.get_parent()
	var lift := raise.get_parent() if raise != null else null
	if lift != null and lift.has_meta(LIFT):
		_unwrap({"picture": picture, "lift": lift, "raise": raise})

## Actors freed or no longer in this room lose their lift.
func _drop_unlifted() -> void:
	for actor in _lifted.keys():
		if is_instance_valid(actor) and actor.get_parent() == self and is_instance_valid(_lifted[actor].picture):
			continue
		_unwrap(_lifted[actor])
		_lifted.erase(actor)

## Moves a three-argument actor's lift to its sort position and its picture up to the floor under its root (design.md 7-7).
func _lift(actor: Node2D) -> void:
	if not _lifted.has(actor):
		return
	var entry: Dictionary = _lifted[actor]
	var lift = entry.lift
	if not is_instance_valid(lift) or not is_instance_valid(entry.raise) or lift.get_parent() == null:
		return
	var height := height_at(actor.position)
	var sort := _actor_sort(actor) - actor.position.y
	# Room pixels in the lift's parent; the root may be scaled or turned. Lift itself is not.
	var to_parent: Transform2D = global_transform.affine_inverse() * lift.get_parent().global_transform
	var to_local := to_parent.affine_inverse()
	lift.position = to_local.basis_xform(Vector2(0, sort))
	entry.raise.position = to_local.basis_xform(Vector2(0, -(height + sort)))

# Keep in sync with quarterDepth in room.ts. Each fixed object is sorted
# once, independently of who is walking past it or whether it blocks passage.
const DEPTH_GAP := 1.0 / 16.0
# Allow wide frames even when the actor has no picture attached yet.
const ACTOR_SPAN := 76.0
# Smaller gaps can compare equal in the canvas Y sort.
const FOOT_STEP := 1.0 / 128.0
# Vector2 rounds the projected X and Y separately, even on an exact diagonal.
const EDGE_TOLERANCE := 1.0 / 1024.0

class DepthBox:
	var rect: Rect2i
	var left: float
	var right: float
	var center: Vector2
	var slope: float
	var depth: float
	var height: float
	var source: Dictionary
	var incoming := 0
	var following := PackedInt32Array()

func _depth_box(source: Dictionary, cell: Vector2i, span: Vector2i, height: float) -> DepthBox:
	var box := DepthBox.new()
	box.source = source
	box.rect = Rect2i(cell, span)
	var last := cell_center(cell + span - Vector2i.ONE)
	box.center = (cell_center(cell) + last) / 2.0
	var half_width := (span.x + span.y) * tile_size / 4.0
	box.left = box.center.x - half_width
	box.right = box.center.x + half_width
	box.slope = (span.x - span.y) / (2.0 * (span.x + span.y))
	box.height = height
	box.depth = source.sort_y if source.has("cell") else source.spot.y + height * HEIGHT_SORT_RATIO
	if height > 0:
		# The top band of the foremost supporting tile goes below its occupant.
		box.depth = maxf(box.depth, last.y + (height - _height_step) * HEIGHT_SORT_RATIO + DEPTH_GAP)
	return box

func _order_depth(boxes: Array[DepthBox]) -> void:
	for piece in _wall_pieces:
		boxes.append(_depth_box(piece, piece.cell, Vector2i.ONE, 0))
	boxes.sort_custom(func(a: DepthBox, b: DepthBox): return a.left < b.left)
	# Opposite X/Y precedence means disjoint projected columns. Leave those
	# pairs to Y unless a chain of unambiguous edges forces a different order.
	for i in boxes.size():
		var a := boxes[i]
		for j in range(i + 1, boxes.size()):
			var b := boxes[j]
			if b.left > a.right:
				break
			if a.rect.end.x == b.rect.position.x and b.rect.end.y == a.rect.position.y:
				continue
			if a.rect.end.x <= b.rect.position.x or a.rect.end.y <= b.rect.position.y:
				a.following.append(j)
				b.incoming += 1
			elif b.rect.end.x <= a.rect.position.x or b.rect.end.y <= a.rect.position.y:
				b.following.append(i)
				a.incoming += 1
	var ready := boxes.filter(func(box: DepthBox): return box.incoming == 0)
	while not ready.is_empty():
		var box: DepthBox = ready.pop_back()
		for index in box.following:
			var next := boxes[index]
			next.depth = maxf(next.depth, box.depth + DEPTH_GAP)
			next.incoming -= 1
			if next.incoming == 0:
				ready.append(next)
	var reach := _height_step * HEIGHT_MAX_LEVEL * HEIGHT_SORT_RATIO
	for box in boxes:
		var source := box.source
		if box.incoming: # Unresolved cycle: keep the original Y.
			box.depth = source.sort_y if source.has("cell") else source.spot.y + box.height * HEIGHT_SORT_RATIO
		if not source.has("cell"):
			_place_at_depth(source, box.height, box.depth)
		elif box.depth != source.sort_y:
			# Only a displaced atlas tile needs its own sort origin.
			if not source.has("wall"):
				source.layer.erase_cell(source.cell)
				source.wall = _quarter_box_sprite(source.texture, source.cell, source.rect.position, source.region, 0)
			source.wall.offset.y += source.sort_y - box.depth
			source.wall.position.y = box.depth
			source.sort_y = box.depth
		# Bound any correction by the largest distance from a side tip to
		# its sort origin. More distant origins cannot constrain this foot.
		var tip := absf(box.slope) * (box.right - box.left) / 2.0
		reach = maxf(reach, absf(box.depth - box.center.y) + tip)
	# Pixel snapping can turn a 1/16 px depth gap into a tie. Order the sprites once, at load.
	# A tile still in its TileMapLayer has no individual child index.
	var fixed: Array = []
	for box in boxes:
		var node: Node2D = box.source.get("sprite", box.source.get("wall"))
		if node == null:
			continue
		# move_child only breaks ties between siblings. Keep the world transform.
		if node.get_parent() != self:
			node.reparent(self)
		fixed.append([box.depth, node.get_index(), node])
	var places := fixed.map(func(entry: Array): return entry[1])
	places.sort()
	fixed.sort_custom(func(a: Array, b: Array): return a[0] < b[0] or (a[0] == b[0] and a[1] < b[1]))
	for i in fixed.size():
		var child: Node = fixed[i][2]
		child.set_meta(FIXED, true)
		if child.get_index() != places[i]:
			move_child(child, places[i])
	# Actors that stayed from the room before.
	for child in get_children():
		if child in _actors:
			move_child(child, -1)
	for box in boxes:
		for row in range(floori((box.depth - reach - DEPTH_GAP) / tile_size), floori((box.depth + reach + DEPTH_GAP) / tile_size) + 1):
			for column in range(floori((box.left * 2 - ACTOR_SPAN) / tile_size), floori((box.right * 2 + ACTOR_SPAN) / tile_size) + 1):
				var key := Vector2i(column, row)
				if not _depth_grid.has(key):
					_depth_grid[key] = []
				_depth_grid[key].append(box)

class FootDepth:
	var x: float
	var own: float
	var depth: float
	var low: float
	var high: float

func _actor_sort(actor: Node2D) -> float:
	if _foot_depths.has(actor) and actor.z_index == 0:
		return _foot_depths[actor].depth
	var foot := actor.position
	var depth := foot.y + (height_at(foot) * HEIGHT_SORT_RATIO if _lifted.has(actor) else 0.0)
	if _depth_grid.is_empty() or actor.z_index != 0:
		return depth
	# Before the first process tick there are no neighbours to compare yet.
	var entry := FootDepth.new()
	_set_depth(entry, foot, depth)
	return entry.depth

# The segment between the side tips divides the front and rear edges.
func _set_depth(entry: FootDepth, foot: Vector2, depth: float) -> void:
	entry.x = foot.x
	entry.own = depth
	entry.low = -INF
	entry.high = INF
	var low := -INF
	var high := INF
	var key := Vector2i(floori(foot.x * 2 / tile_size), floori(foot.y / tile_size))
	for box: DepthBox in _depth_grid.get(key, []):
		var beyond := maxf(box.left - foot.x, foot.x - box.right)
		if beyond >= ACTOR_SPAN / 2.0 or foot == box.center:
			continue
		var column := clampf(foot.x, box.left, box.right)
		var line := box.center.y + (column - box.center.x) * box.slope
		if beyond > 0 and foot.y >= line - beyond / 2.0 - EDGE_TOLERANCE and foot.y < line + beyond / 2.0 - EDGE_TOLERANCE:
			continue
		if foot.y >= line:
			low = maxf(low, box.depth + DEPTH_GAP / 2)
		else:
			high = minf(high, box.depth - DEPTH_GAP / 2)
		# Only outer edges constrain how far neighbours can move each other.
		var dx := (foot.x - box.center.x) / 2.0
		var dy := foot.y - box.center.y
		if beyond < 0 and absf(dy + dx) < box.rect.size.x * tile_size / 4.0 and absf(dy - dx) < box.rect.size.y * tile_size / 4.0:
			continue
		if foot.y >= line:
			entry.low = maxf(entry.low, box.depth)
		else:
			entry.high = minf(entry.high, box.depth)
	# Preserve the order of two feet pressed against the same boundary.
	var bound := maxf(low, minf(high, depth))
	var delta := depth - bound
	entry.depth = bound + DEPTH_GAP / 2 * delta / (tile_size + absf(delta))

func _sort_people() -> void:
	var people: Array[FootDepth] = []
	for actor in _actors:
		if actor.z_index != 0:
			continue
		if not _foot_depths.has(actor):
			_foot_depths[actor] = FootDepth.new()
		var entry: FootDepth = _foot_depths[actor]
		var foot := actor.position
		_set_depth(entry, foot, foot.y + (height_at(foot) * HEIGHT_SORT_RATIO if _lifted.has(actor) else 0.0))
		people.append(entry)
	people.sort_custom(func(a: FootDepth, b: FootDepth): return a.own < b.own)
	# Move the nearer foot ahead. If blocked, try moving the other back.
	var reverse := false
	for i in range(1, people.size()):
		var a := people[i]
		for j in range(i - 1, -1, -1):
			var b := people[j]
			if a.depth >= b.depth + FOOT_STEP or a.own == b.own or absf(a.x - b.x) >= ACTOR_SPAN:
				continue
			if b.depth + FOOT_STEP < a.high:
				a.depth = b.depth + FOOT_STEP
			else:
				reverse = true
	if not reverse:
		return
	for i in range(people.size() - 2, -1, -1):
		var a := people[i]
		for j in range(i + 1, people.size()):
			var b := people[j]
			if a.depth <= b.depth - FOOT_STEP or a.own == b.own or absf(a.x - b.x) >= ACTOR_SPAN:
				continue
			if b.depth - FOOT_STEP > a.low:
				a.depth = b.depth - FOOT_STEP

# A root sprite has no separate picture to lift. Group its entire canvas
# branch at the sort Y and cancel that translation before drawing the actor.
# Its scene parent, foot, physics and all child transforms stay unchanged.
func _sort_canvas(actor: Node2D) -> void:
	var depth := _actor_sort(actor)
	if depth == actor.position.y:
		_release_canvas(actor)
		return
	if not _sort_items.has(actor):
		var pivot := RenderingServer.canvas_item_create()
		var undo := RenderingServer.canvas_item_create()
		RenderingServer.canvas_item_set_parent(pivot, get_canvas_item())
		RenderingServer.canvas_item_set_parent(undo, pivot)
		RenderingServer.canvas_item_set_parent(actor.get_canvas_item(), undo)
		_sort_items[actor] = [pivot, undo]
	var items: Array = _sort_items[actor]
	RenderingServer.canvas_item_set_draw_index(items[0], actor.get_index())
	RenderingServer.canvas_item_set_transform(items[0], Transform2D(0, Vector2(0, depth)))
	RenderingServer.canvas_item_set_transform(items[1], Transform2D(0, Vector2(0, -depth)))

func _release_canvas(actor: Node, leaving := false) -> void:
	if not _sort_items.has(actor):
		return
	if not leaving:
		RenderingServer.canvas_item_set_parent(actor.get_canvas_item(), get_canvas_item())
	var items: Array = _sort_items[actor]
	RenderingServer.free_rid(items[1])
	RenderingServer.free_rid(items[0])
	_sort_items.erase(actor)

# Move only the sort origin. Recompute from the original anchor to avoid drift.
func _place_at_depth(placed: Dictionary, height: float, depth: float) -> void:
	var sprite: Sprite2D = placed.sprite
	if height <= 0.0 and sprite.position.y == depth:
		return
	sprite.position.y = depth
	var shift: float = (height + depth - placed.spot.y) / sprite.scale.y
	sprite.offset.y = placed.offset.y - shift
	var raise := sprite.get_node_or_null("Raise") as Node2D
	if raise != null:
		raise.position.y = -shift
	var shadow := sprite.get_node_or_null("FootShadow") as Sprite2D
	if shadow != null:
		shadow.position.y = -shift

## Raised floors and stairs as one y-sorted piece per cell (design.md 7-4, 7-6).
func _game_palette() -> PackedColorArray:
	var settings := _read("res://.workbench/settings.json")
	var file = settings.get("palette")
	if not file is String or file.is_empty():
		file = "palettes/game.gpl"
	var path := ("res://" + str(file)).simplify_path()
	var colors := PackedColorArray()
	if not path.begins_with("res://") or ".." in path.trim_prefix("res://").split("/") or not FileAccess.file_exists(path):
		return colors
	var content := FileAccess.get_file_as_string(path)
	if path.get_extension().to_lower() != "gpl":
		var hex_color := RegEx.create_from_string("#[0-9a-fA-F]{6}\\b")
		for entry in hex_color.search_all(content):
			var color := Color.html(entry.get_string())
			if not colors.has(color):
				colors.append(color)
		return colors if colors.size() <= 64 else PackedColorArray()
	var gpl_row := RegEx.create_from_string("^\\s*([0-9]{1,3})\\s+([0-9]{1,3})\\s+([0-9]{1,3})(?:\\s|$)")
	for line in content.split("\n"):
		var entry := gpl_row.search(line)
		if entry == null or line.substr(entry.get_end()).strip_edges() == "transparent":
			continue
		var rgb := Vector3i(int(entry.get_string(1)), int(entry.get_string(2)), int(entry.get_string(3)))
		if rgb != rgb.clamp(Vector3i.ZERO, Vector3i(255, 255, 255)):
			continue
		var color := Color8(rgb.x, rgb.y, rgb.z)
		if not colors.has(color):
			colors.append(color)
	return colors if colors.size() <= 64 else PackedColorArray()

func _height_rims(data: Dictionary) -> Array[Color]:
	var pair = data.get("heightFaceColors")
	var hex_color := RegEx.create_from_string("^#[0-9a-fA-F]{6}$")
	if (pair is Array and pair.size() == 2 and pair[0] is String and pair[1] is String
			and hex_color.search(pair[0]) != null and hex_color.search(pair[1]) != null):
		return [Color.html(pair[1]), Color.html(pair[0])]
	var palette := PackedColorArray()
	var legacy = data.get("shadowPalette")
	if legacy is Array:
		for hex in legacy:
			if hex is String and hex_color.search(hex) != null:
				palette.append(Color.html(hex))
	if palette.is_empty():
		palette = _game_palette()
	if palette.is_empty():
		return [Color8(230, 230, 230), Color8(38, 38, 38)]
	var darkest := palette[0]
	var lightest := darkest
	var dark_luma := 2550001
	var light_luma := -1
	for color in palette:
		var luma := color.r8 * 2126 + color.g8 * 7152 + color.b8 * 722
		if luma < dark_luma:
			darkest = color
			dark_luma = luma
		if luma > light_luma:
			lightest = color
			light_luma = luma
	return [lightest, darkest]

# Match heightImage.shadeEdge. Never darken a shared pixel twice.
func _shade_pixel(base: Image, source: Image, x: int, y: int, d: int) -> void:
	if x < 0 or x >= base.get_width() or y < 0 or y >= base.get_height() or d >= 9:
		return
	var light := 500 - (9 - d) * (9 - d)
	var at := base.get_pixel(x, y)
	var original := source.get_pixel(x, y)
	base.set_pixel(x, y, Color8(mini(at.r8, (original.r8 * light + 250) / 500),
		mini(at.g8, (original.g8 * light + 250) / 500), mini(at.b8, (original.b8 * light + 250) / 500), at.a8))

func _shade_edge(base: Image, source: Image, a: Vector2, b: Vector2, direction: int, rise := 0) -> void:
	var left := maxi(0, ceili(minf(a.x, b.x) - 0.5))
	var right := mini(base.get_width(), ceili(maxf(a.x, b.x) - 0.5))
	for x in range(left, right):
		var edge := a.y + (x + 0.5 - a.x) * (b.y - a.y) / (b.x - a.x)
		var start := ceili(edge - 0.5) + (-1 if direction < 0 else 0)
		for d in 9:
			_shade_pixel(base, source, x, start + d * direction, d)
	if rise == 0:
		return
	var bottom := ceili(b.y - 0.5)
	for dx in 9:
		var x := right + dx if b.x > a.x else left - 1 - dx
		for dy in range(-rise - 8, 9):
			var gap := maxi(maxi(dy, -rise - dy), 0)
			_shade_pixel(base, source, x, bottom + dy, floori(sqrt(dx * dx + gap * gap)))

func _build_heights(data: Dictionary, ground: Sprite2D) -> void:
	_height_pieces.clear()
	_pieces_by_cell.clear()
	if _levels.is_empty():
		return
	var faces := _height_faces(str(data.get("heightFaces", "")))
	# One copy of the floor and of the side-face corner for every piece.
	var floor_image := ground.texture.get_image()
	if floor_image.is_compressed():
		floor_image.decompress()
	# A thin raised floor can leave a gap. Clear its former footprint after taking the sample.
	var cliff: Dictionary = data.ground.get("smoothCliff", {})
	var base: Image = floor_image.duplicate() if not _floor_styles.is_empty() or not cliff.is_empty() else null
	var corner: Image = null
	if not faces.is_empty():
		var atlas: Image = faces.texture.get_image()
		if atlas.is_compressed():
			atlas.decompress()
		corner = atlas.get_region(Rect2i(Vector2i(faces.origin), Vector2i(tile_size, tile_size / 2 + _height_step)))
		if faces.has("box"):
			corner.blit_rect(corner, Rect2i(1, 0, 1, tile_size), Vector2i.ZERO)
			corner.blit_rect(corner, Rect2i(tile_size - 2, 0, 1, tile_size), Vector2i(tile_size - 1, 0))
			# The bright left face includes the middle column. Start the right face one pixel later.
			var mid := tile_size / 2
			corner.blit_rect(corner, Rect2i(mid + 1, 0, 1, tile_size), Vector2i(mid, 0))
	var rims := _height_rims(data)
	for y in size.y:
		for x in size.x:
			var cell := Vector2i(x, y)
			var level := _level(cell)
			var stair: String = _stairs.get(cell, "")
			if level == 0 and stair.is_empty():
				continue
			if not _floor_styles.is_empty():
				var center := cell_center(cell)
				for py in range(floori(center.y - tile_size / 4.0), ceili(center.y + tile_size / 4.0)):
					for px in range(int(center.x) - tile_size / 2, int(center.x) + tile_size / 2):
						if cell_at(Vector2(px + 0.5, py + 0.5)) == cell:
							base.set_pixel(px, py, Color(0, 0, 0, 0))
			# One piece per step band, each sorted like a one-step block at that height (ground y + band × 0.5), so a tall
			# cliff's lower bands stay behind an actor standing right in front of it.
			var bands: Array[int] = []
			var probe := HeightPiece.new()
			probe.room = self
			probe.cell = cell
			probe.stair = stair
			for surface: Dictionary in probe._surfaces():
				if not bands.has(probe.band_of(surface)):
					bands.append(probe.band_of(surface))
				if cliff.is_empty():
					continue
				var p: Array = surface.points
				if surface.kind != "top":
					if surface.low == 0:
						_shade_edge(base, floor_image, p[2], p[3], 1, surface.rise)
					continue
				for edge: int in surface.rims:
					if edge in [0, 3]:
						_shade_edge(base, floor_image, p[edge], p[(edge + 1) % 4], -1)
			probe.free()
			bands.sort()
			var top := bands.back() as int
			for band in bands:
				var piece := HeightPiece.new()
				piece.name = "Height%d_%d" % [x, y] if band == top else "Height%d_%d_%d" % [x, y, band]
				piece.room = self
				piece.cell = cell
				piece.floor_image = floor_image
				piece.corner = corner
				piece.rims = rims
				piece.cliff = cliff
				piece.stair = stair
				piece.band = band
				piece.position = Vector2(0, cell_center(cell).y + band * HEIGHT_SORT_RATIO)
				_height_pieces.append(piece)
				if not _pieces_by_cell.has(cell):
					_pieces_by_cell[cell] = []
				_pieces_by_cell[cell].append(piece)
				_add_room_node(piece)
			var top_px := (level + (1 if not stair.is_empty() else 0)) * _height_step
			_wall_top = minf(_wall_top, cell_center(cell).y - tile_size / 4.0 - top_px)
	if base != null:
		ground.texture = ImageTexture.create_from_image(base)

## A box wall exposes both faces in the tall inner-top-left (8). Ordinary walls use low mask 65.
func _height_faces(wall_set: String) -> Dictionary:
	if wall_set.is_empty():
		return {}
	var folder := _asset_root.path_join(wall_set)
	var meta := _read(folder.path_join("wall.json"))
	if meta.get("version") == 3 and meta.get("view") == "quarter" and meta.get("shape") == "box" and _height_step * 2 == tile_size:
		var box := _quarter_box_atlas(folder, meta)
		if not box.is_empty():
			return {"texture": box.walls, "origin": Vector2i(8 * tile_size, tile_size / 4), "box": true}
	var low: Dictionary = meta.get("low", {})
	var texture := _texture(folder.path_join(low.get("file", ""))) if low.has("file") else null
	if texture == null or int(low.get("height", 0)) != _height_step:
		push_warning("Missing or incompatible height faces: %s (needs a low picture %dpx high)" % [wall_set, _height_step])
		problems.append("단과 계단의 옆면을 어두운 색으로 그립니다: 옆면 벽 세트 %s에 높이 %dpx인 낮은 조각이 없습니다" % [wall_set, _height_step])
		return {}
	var corner := Vector2i(-1, -1)
	for piece: Dictionary in meta.get("pieces", []):
		if int(piece.get("mask", -1)) == 65:
			corner = Vector2i(_point(piece.atlas))
	if corner.x < 0:
		push_warning("Height faces %s have no front corner piece (mask 65)" % wall_set)
		problems.append("단과 계단의 옆면을 어두운 색으로 그립니다: 옆면 벽 세트 %s에 앞 모서리 조각(이웃값 65)이 없습니다" % wall_set)
		return {}
	var size_px := Vector2(tile_size, tile_size / 2.0 + _height_step)
	return {"texture": texture, "origin": Vector2(corner) * size_px}

## Fractional cell coordinates of a room point (cell_at without the floor).
func _cell_point(at: Vector2) -> Vector2:
	var p := at / tile_size
	if view == "quarter":
		return Vector2(p.x + 2 * p.y - size.y / 2.0, 2 * p.y - p.x + size.y / 2.0)
	return p

## The room point of fractional cell coordinates at a height (design.md 7-4 project).
func _project(cell_point: Vector2, height := 0.0) -> Vector2:
	return Vector2((cell_point.x - cell_point.y + size.y) * tile_size / 2.0, (cell_point.x + cell_point.y) * tile_size / 4.0 - height)

func _valid_size(value: Variant) -> bool:
	if not value is Array or value.size() != 2:
		return false
	for edge: Variant in value:
		if not (edge is int or edge is float) or edge <= 0 or edge > 2147483647 or edge != floor(edge):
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
		var imported := load(path) as Texture2D
		# A picture the app wrote after Godot's last import has a .import file but no imported data yet: read the PNG.
		if imported != null:
			return imported
	if not FileAccess.file_exists(path):
		return null
	var image := Image.load_from_file(path)
	return ImageTexture.create_from_image(image) if not image.is_empty() else null


func _ground_motion(folder: String, data: Dictionary, ground: Texture2D) -> GroundMotion:
	var spec: Variant = data.ground.motion
	if not spec is Dictionary or spec.size() != 4 or not _layer_int(spec.get("version"), GROUND_MOTION_API, GROUND_MOTION_API) or spec.get("file") != "map-ground-motion.png":
		return null
	var ground_size := Vector2i(ground.get_size())
	var raw_size: Variant = data.ground.get("size")
	var raw_block: Variant = spec.get("block")
	var block := Vector2i(tile_size, tile_size >> 1 if view == "quarter" else tile_size)
	if not _valid_size(raw_size) or _point(raw_size) != Vector2(ground_size) or not _valid_size(raw_block) or _point(raw_block) != Vector2(block):
		return null
	if view == "quarter" and tile_size % 2 != 0:
		return null
	var groups: Variant = spec.get("groups")
	var tilesets: Variant = data.get("tilesets")
	if not groups is Array or groups.is_empty() or not tilesets is Array:
		return null
	var names := {}
	for link: Variant in tilesets:
		if link is Dictionary and link.get("name") is String:
			names[link.name] = true
	var sheet := _texture(folder.path_join(spec.file))
	if sheet == null:
		return null
	var sheet_size := Vector2i(sheet.get_size())
	var next_row := 0
	var max_cuts := 0
	var previous := ""
	var prepared: Array[Dictionary] = []
	for group: Variant in groups:
		if not group is Dictionary or group.size() != 4:
			return null
		var key: Variant = group.get("tileset")
		var durations: Variant = group.get("durations")
		var rows: Variant = group.get("rows")
		var places: Variant = group.get("places")
		if not key is String or not names.has(key) or (not prepared.is_empty() and key <= previous):
			return null
		if not durations is Array or durations.size() not in [4, 8, 16] or not rows is Array or rows.size() != 2 or not places is Array or places.is_empty():
			return null
		if not _layer_int(rows[0], next_row, next_row) or not _layer_int(rows[1], 1, floori(float(sheet_size.y) / block.y) - next_row):
			return null
		var ends := PackedInt32Array()
		var end := 0
		for duration: Variant in durations:
			if not _layer_int(duration, 20, 10000):
				return null
			end += int(duration)
			ends.append(end)
		var positions: Array[Vector3i] = []
		var last := -1
		for place: Variant in places:
			if not place is Array or place.size() != 3 or not _layer_int(place[0], 0, ground_size.x - 1) or not _layer_int(place[1], 0, ground_size.y - 1) or not _layer_int(place[2], 0, int(rows[1]) - 1):
				return null
			var x := int(place[0])
			var y := int(place[1])
			var order := y * ground_size.x + x
			if x % block.x != 0 or y % block.y != 0 or order <= last:
				return null
			positions.append(Vector3i(x, y, (next_row + int(place[2])) * block.y))
			last = order
		prepared.append({"ends": ends, "positions": positions, "cut": 0})
		next_row += int(rows[1])
		max_cuts = maxi(max_cuts, durations.size())
		previous = key
	if sheet_size != Vector2i(max_cuts * block.x, next_row * block.y):
		return null
	var node := GroundMotion.new()
	node.name = "GroundMotion"
	node.z_index = -3
	node.sheet = sheet
	node.block = Vector2(block)
	node.groups = prepared
	return node


class GroundMotion extends Node2D:
	var sheet: Texture2D
	var block: Vector2
	var groups: Array[Dictionary]
	var elapsed_ms := 0.0

	func _process(delta: float) -> void:
		elapsed_ms += delta * 1000.0
		var changed := false
		for group in groups:
			var ticks: PackedInt32Array = group.ends
			var t := fposmod(elapsed_ms, ticks[-1])
			var cut := 0
			while t >= ticks[cut]:
				cut += 1
			if group.cut != cut:
				group.cut = cut
				changed = true
		if changed:
			queue_redraw()

	func _draw() -> void:
		for group in groups:
			for at: Vector3i in group.positions:
				var dest := Rect2(Vector2(at.x, at.y), block)
				var source := Rect2(Vector2(group.cut * block.x, at.z), block)
				draw_texture_rect_region(sheet, dest, source)


## One raised cell or stair, drawn at its sort position. Its picture is made once on the CPU pixel by pixel exactly as
## map.py's height_images does (design.md 7-4).
## paint() is shared with the silhouette tint.
class HeightPiece extends Node2D:
	var room: Node2D
	var cell: Vector2i
	var floor_image: Image
	var corner: Image
	var rims: Array
	var cliff: Dictionary
	var stair := ""
	## The step band this piece draws: surfaces from `band` to `band` + step px above the ground (-1: all of them).
	var band := -1
	var _texture: Texture2D
	var _built := false
	var _origin := Vector2i.ZERO
	var _size := Vector2i.ZERO
	# Rise of each sampled floor pixel. Rims and vertical faces carry no ink.
	var _rise := PackedByteArray()
	var _floor_origin: Vector2i
	# At a shared edge both treads sample the same pixel (e.g. a 14px tile).
	var upper_tread: Dictionary[Vector2i, int] = {}

	func ink_rise(pixel: Vector2i) -> int:
		_ensure()
		var local := pixel - _floor_origin
		return _rise[local.y * room.tile_size + local.x]

	func _draw() -> void:
		paint(self, -position)

	func bounds() -> Rect2:
		_ensure()
		return Rect2(Vector2(_origin), Vector2(_size))

	func paint(canvas: CanvasItem, shift: Vector2) -> void:
		_ensure()
		if _texture != null:
			canvas.draw_texture(_texture, Vector2(_origin) + shift)

	func _p(u: float, v: float, h: float) -> Vector2:
		return room._project(Vector2(cell) + Vector2(u, v), h)

	## The tread tops of a stair, back (highest) first: [{height, points}] in room points (the shared fixture's treads).
	func tread_tops() -> Array:
		return _surfaces().filter(func(s: Dictionary) -> bool: return s.kind == "top").map(func(s: Dictionary) -> Dictionary:
			return {"height": s.height, "points": s.points.map(func(p: Vector2) -> Array: return [p.x, p.y])})

	## The step band a surface belongs to: a face by its bottom, a top by the band right under it.
	func band_of(surface: Dictionary) -> int:
		var step: int = room._height_step
		if surface.kind == "top":
			return (ceili(float(surface.height) / step) - 1) * step
		return maxi(0, floori(float(surface.low) / step)) * step

	func _bottom(delta: Vector2i, height: int) -> int:
		var other := cell + delta
		var low: int = room._level(other) * room._height_step
		if not room._floor_styles.has(cell):
			return low
		var bottom: int = height - room._floor_thickness
		if room._open_floor(other):
			return bottom
		var up: String = room._stairs.get(other, "")
		if (up == "N" and delta.y == 1) or (up == "W" and delta.x == 1):
			low += room._height_step
		return maxi(bottom, low)

	## map.py tile_surfaces for this cell, in drawing order.
	func _surfaces() -> Array:
		var step: int = room._height_step
		var level: int = room._level(cell)
		var surfaces := []
		var face := func(kind: String, u: float, v: float, start: float, end: float, low: int, high: int) -> void:
			var a := Vector2(start, v) if kind == "south" else Vector2(u, start)
			var b := Vector2(end, v) if kind == "south" else Vector2(u, end)
			var bottom := low
			while bottom < high:
				var top := mini((floori(float(bottom) / step) + 1) * step, high)
				surfaces.append({"kind": kind, "low": bottom, "rise": high, "span": Vector2(start, end), "start": _p(a.x, a.y, 0), "end": _p(b.x, b.y, 0),
					"points": [_p(a.x, a.y, top), _p(b.x, b.y, top), _p(b.x, b.y, bottom), _p(a.x, a.y, bottom)]})
				bottom = top
		var top_surface := func(u0: float, v0: float, u1: float, v1: float, height: int, edges: Array) -> void:
			surfaces.append({"kind": "top", "height": height, "rims": edges,
				"points": [_p(u0, v0, height), _p(u1, v0, height), _p(u1, v1, height), _p(u0, v1, height)]})
		if stair.is_empty():
			var height := level * step
			face.call("south", 0, 1, 0, 1, _bottom(Vector2i.DOWN, height), height)
			face.call("east", 1, 0, 0, 1, _bottom(Vector2i.RIGHT, height), height)
			var edges := []
			var directions := [Vector2i(0, -1), Vector2i(1, 0), Vector2i(0, 1), Vector2i(-1, 0)]
			for i in 4:
				var other: Vector2i = cell + directions[i]
				var up: String = room._stairs.get(other, "")
				var reaches: bool = (up == "N" and directions[i].y == 1) or (up == "W" and directions[i].x == 1)
				if room._level(other) * step + (step if reaches else 0) < height:
					edges.append(i)
			top_surface.call(0, 0, 1, 1, height, edges)
			return surfaces
		var north := stair == "N"
		var side := cell + (Vector2i(1, 0) if north else Vector2i(0, 1))
		var joined: bool = room._stairs.get(side, "") == stair and room._level(side) == level
		var count: int = room.HEIGHT_TREADS
		for i in range(count, 0, -1):
			var start := 1.0 - i / float(count)
			var end := 1.0 - (i - 1) / float(count)
			var high := level * step + floori(i * step / float(count) + 0.5)
			var low := level * step + floori((i - 1) * step / float(count) + 0.5)
			if not joined:
				face.call("east" if north else "south", 1, 1, start, end, room._level(side) * step, high)
			face.call("south" if north else "east", end, end, 0, 1, low, high)
			if north:
				top_surface.call(0, start, 1, end, high, [])
			else:
				top_surface.call(start, 0, end, 1, high, [])
		return surfaces

	## map.py inside_surface: the point is on the inner side of every edge (or on one).
	static func _inside(points: Array, at: Vector2) -> bool:
		var low := INF
		var high := -INF
		for i in points.size():
			var a: Vector2 = points[i]
			var b: Vector2 = points[(i + 1) % points.size()]
			var turn := (b.x - a.x) * (at.y - a.y) - (b.y - a.y) * (at.x - a.x)
			low = minf(low, turn)
			high = maxf(high, turn)
		return high <= 1e-9 or low >= -1e-9

	## Renders the piece once, as map.py height_images: tops sample the ground `height` px lower, edge lines over them,
	## faces cut from the low wall piece.
	func _ensure() -> void:
		if _built:
			return
		_built = true
		var surfaces := _surfaces()
		var all := []
		for surface in surfaces:
			if band < 0 or band_of(surface) == band:
				all.append_array(surface.points)
		if all.is_empty():
			return
		var box := Rect2(all[0], Vector2.ZERO)
		for point: Vector2 in all:
			box = box.expand(point)
		_origin = Vector2i(floori(box.position.x), floori(box.position.y))
		_size = Vector2i(ceili(box.end.x), ceili(box.end.y)) - _origin
		var image := Image.create_empty(maxi(_size.x, 1), maxi(_size.y, 1), false, Image.FORMAT_RGBA8)
		var t: int = room.tile_size
		var step: int = room._height_step
		var style: Dictionary = {} if not stair.is_empty() and room._hidden_floor.has(cell) else room._floor_styles.get(cell, cliff)
		for surface: Dictionary in surfaces:
			if band >= 0 and band_of(surface) != band:
				continue
			if surface.kind == "top" and _rise.is_empty():
				_floor_origin = Vector2i(_p(0, 1, 0).x, floori(_p(0, 0, 0).y))
				_rise.resize(t * (t / 2 + 1))
			var points: Array = surface.points
			var sb := Rect2(points[0], Vector2.ZERO)
			for point: Vector2 in points:
				sb = sb.expand(point)
			for y in range(floori(sb.position.y), ceili(sb.end.y)):
				for x in range(floori(sb.position.x), ceili(sb.end.x)):
					var at := Vector2(x + 0.5, y + 0.5)
					if not _inside(points, at):
						continue
					var out := Vector2i(x, y) - _origin
					var color: Color
					if surface.kind == "top":
						var sy: int = y + surface.height
						if x < 0 or sy < 0 or x >= floor_image.get_width() or sy >= floor_image.get_height():
							continue
						color = floor_image.get_pixel(x, sy)
						var rise: int = surface.height
						for edge: int in surface.rims:
							var a: Vector2 = points[edge]
							var b: Vector2 = points[(edge + 1) % 4]
							if absf((b.x - a.x) * (at.y - a.y) - (b.y - a.y) * (at.x - a.x)) > a.distance_to(b):
								continue
							if cliff.is_empty():
								color = rims[0] if edge in [1, 2] else rims[1]
							else:
								var top := floor_image.get_pixel(x, sy)
								color = Color8(roundi(top.r8 * 0.8) + 51, roundi(top.g8 * 0.8) + 51, roundi(top.b8 * 0.8) + 51, top.a8)
							rise = 0
						var index := (sy - _floor_origin.y) * t + x - _floor_origin.x
						if _rise[index] > 0:
							upper_tread[Vector2i(x, sy)] = _rise[index]
						_rise[index] = rise
					else:
						if not style.is_empty():
							var a: Vector2 = surface.start
							var b: Vector2 = surface.end
							var edge := ceili(a.y + (at.x - a.x) * (b.y - a.y) / (b.x - a.x) - 0.5) - 1
							color = floor_image.get_pixel(x, edge)
							if y + surface.rise - edge > style.drop:
								var tint := Color.html(style.color) if style.has("color") else color
								var light: int = style.left if surface.kind == "south" else style.right
								color = Color8((tint.r8 * light + 50) / 100, (tint.g8 * light + 50) / 100,
									(tint.b8 * light + 50) / 100, color.a8)
						elif corner == null:
							color = rims[1]
						else:
							var a: Vector2 = surface.start
							var b: Vector2 = surface.end
							var u := (at.x - a.x) / (b.x - a.x)
							var f: float = surface.span.x + u * (surface.span.y - surface.span.x)
							var sx := clampi(floori(f * t / 2.0 if surface.kind == "south" else t - f * t / 2.0), 0, t - 1)
							var sy := floori(t / 4.0 + f * t / 4.0 + at.y - (a.y + u * (b.y - a.y)) + step + surface.low)
							if sy < 0 or sy >= corner.get_height():
								continue
							color = corner.get_pixel(sx, sy)
					image.set_pixelv(out, color)
		_texture = ImageTexture.create_from_image(image)



## Redraws the wall pieces in front of one actor with the silhouette shader, which tints only the pixels over the actor.
## A box wall's tint draws with that wall at its exact position in the y-sort.
class GhostMask extends Node2D:
	var _pieces: Array[Dictionary] = []
	var _wall_tints: Array[Node2D] = []

	func set_active(active: bool) -> void:
		visible = active
		for tint in _wall_tints:
			if is_instance_valid(tint):
				tint.visible = active

	func set_pieces(pieces: Array[Dictionary]) -> void:
		if pieces == _pieces:
			return
		_pieces = pieces
		for child in get_children():
			child.hide()
			child.queue_free()
		for tint in _wall_tints:
			if is_instance_valid(tint):
				tint.hide()
				tint.queue_free()
		_wall_tints.clear()
		for piece in pieces:
			var tint := PieceTint.new()
			tint.piece = piece
			var wall: Sprite2D = piece.get("wall")
			if wall != null:
				tint.material = material
				tint.draw_origin = wall.position
				wall.add_child(tint)
				_wall_tints.append(tint)
				continue
			tint.use_parent_material = true
			# Legacy walls and height pieces keep their existing tint position.
			tint.position = Vector2(0, piece.sort_y + 0.01)
			tint.draw_origin = tint.position
			add_child(tint)


class PieceTint extends Node2D:
	var piece: Dictionary
	var draw_origin: Vector2

	func _draw() -> void:
		if piece.has("paint"):
			piece.paint.call(self, -draw_origin)
			return
		var extent: Vector2 = piece.rect.size * (Vector2(-1, 1) if piece.get("flip", false) else Vector2.ONE)
		draw_texture_rect_region(piece.texture, Rect2(piece.rect.position - draw_origin, extent), piece.region)


## Holds the room's pictures and moves them with the camera: top-left = at + (1 − parallax) × camera top-left, in room
## coordinates. Pixel pictures snap with round (halves away from zero), smooth ones do not. It runs after the
## usual nodes so a camera that moved this frame is already in place.
## The color behind everything a room draws, wide enough for any camera; the room's light reaches it.
class Backdrop extends Node2D:
	const REACH := 100000.0
	var color: Color

	func _draw() -> void:
		draw_rect(Rect2(-REACH, -REACH, 2.0 * REACH, 2.0 * REACH), color)

class PictureLayer extends Node2D:
	var _entries: Array[Dictionary] = []

	func _init() -> void:
		process_priority = 1000

	## `width`: how far apart the copies of a picture that repeats sideways stand, 0 for one copy.
	func add_picture(sprite: Node2D, at: Vector2, parallax: float, smooth: bool, width := 0.0) -> void:
		_entries.append({"sprite": sprite, "at": at, "parallax": parallax, "smooth": smooth, "width": width})
		add_child(sprite, true)

	func _process(_delta: float) -> void:
		update_positions()

	## The screen's top-left corner in the room's coordinates.
	func camera_top_left() -> Vector2:
		if not is_inside_tree():
			return Vector2.ZERO
		var corner := get_viewport().get_canvas_transform().affine_inverse() * Vector2.ZERO
		var room := get_parent() as Node2D
		return room.to_local(corner) if room != null else corner

	func update_positions() -> void:
		var camera := camera_top_left()
		var whole := camera.round()
		for entry in _entries:
			var view := camera if entry.smooth else whole
			var spot := picture_at(entry.at, entry.parallax, view, entry.smooth)
			if entry.width > 0.0:
				spot.x += _cover(entry.sprite, entry.width, view.x, spot.x)
			entry.sprite.position = spot

	## Enough copies to fill the screen from its left edge; answers how far the first one moves.
	func _cover(sprite: Node2D, width: float, left: float, x: float) -> float:
		var screen := get_viewport_rect().size.x / absf(get_viewport().get_canvas_transform().get_scale().x) if is_inside_tree() else width
		var copies := ceili(screen / width) + 1
		var first := floori((left - x) / width)
		if sprite is PictureFlow:
			first -= sprite.spare
			copies += 2 * sprite.spare
			for part: FlowLayer in sprite.get_children():
				part.show_copies(copies)
		else:
			sprite.region_rect = Rect2(Vector2.ZERO, sprite.texture.get_size() * Vector2(copies, 1))
		return first * width

	static func picture_at(at: Vector2, parallax: float, camera: Vector2, smooth: bool) -> Vector2:
		var spot := at + (1.0 - parallax) * camera
		return spot if smooth else spot.round()

## A room picture drawn from a flowing prop's layers: one child for each layer.
class PictureFlow extends Node2D:
	var width := 0
	## Copies more on each side, for layers that reach past the prop's own picture.
	var spare := 0

class FlowLayer extends Node2D:
	var frames: Array[Texture2D] = []
	var ends: Array[float] = []
	var at: Vector2
	var step := 0
	var _copies := 1
	var _time := 0.0
	var _frame := 0

	func show_copies(copies: int) -> void:
		if copies != _copies:
			_copies = copies
			queue_redraw()

	func _process(delta: float) -> void:
		if ends.size() == 1:
			return
		_time = fmod(_time + delta * 1000.0, ends[-1])
		var frame := 0
		while _time >= ends[frame]:
			frame += 1
		if frame != _frame:
			_frame = frame
			queue_redraw()

	func _draw() -> void:
		for copy in _copies:
			draw_texture(frames[_frame], at + Vector2(copy * step, 0))

class QuarterCamera extends Camera2D:
	var _player: Node2D
	var _bounds: Rect2

	func follow(player: Node2D, room_bounds: Rect2, magnification: int) -> void:
		_player = player
		_bounds = room_bounds
		zoom = Vector2.ONE * clampi(magnification, 1, 2)
		update_position()

	func _process(_delta: float) -> void:
		update_position()

	func update_position() -> void:
		if not is_inside_tree() or not is_instance_valid(_player):
			return
		var window := get_viewport_rect().size / zoom
		var max_origin := _bounds.end - window
		var origin := (_player.global_position - window / 2.0).round()
		# Center each axis where the viewport is larger than the room.
		origin.x = clampf(origin.x, _bounds.position.x, max_origin.x) if max_origin.x >= _bounds.position.x else _bounds.get_center().x - window.x / 2.0
		origin.y = clampf(origin.y, _bounds.position.y, max_origin.y) if max_origin.y >= _bounds.position.y else _bounds.get_center().y - window.y / 2.0
		global_position = origin + window / 2.0
		force_update_scroll()
