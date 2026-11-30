extends Node2D
## Coordinates are local to the ground image. Actor origins are their feet.

const ASSETS := "res://assets/characters/"
const PASS_VALUES := {46: "walk", 35: "block", 61: "platform"}

# Kept in sync with app/src/shared/maker/shadowRules.json by the shadow rule test.
const SHADOW_STRENGTH := 96
const SHADOW_WIDTH_RATIO := 0.75
const SHADOW_HEIGHT_RATIO := 0.5
const SHADOW_LUMA := Vector3i(2126, 7152, 722)
const SHADOW_FOOTPRINT := &"workbench_shadow_footprint"
# Kept in sync with app/src/shared/maker/roomLightRules.json by the room light rule test.
const OUTSIDE_FLOOR := 0.42
# The app refuses to put a dimmed or lit room into a game whose map.gd is older (roomLight.ts ROOM_LIGHT_API).
const LIGHT_API := 1
const LIGHT_ENERGY := 1.1
const LIGHT_FLATTEN := 0.6
# Raised floors and stairs (map version 3, design.md 7). Kept in sync with app/src/shared/maker/heightRules.json.
const HEIGHT_API := 1
const HEIGHT_MAX_LEVEL := 3
const HEIGHT_STEP_RATIO := 0.5
const HEIGHT_TREADS := 4
const HEIGHT_SORT_RATIO := 0.5
const STAIR_UP := {"N": Vector2i(0, -1), "W": Vector2i(-1, 0)}
## Where a raised prop or actor stands on the ground; its node sits lower, at its sort position.
const GROUND_FOOT := &"workbench_ground_foot"
const OUTSIDE := &"workbench_outside_floor"
const ACTOR := &"workbench_actor"
## Set this meta to false on an actor to keep its hidden parts hidden.
const SILHOUETTE := &"workbench_silhouette"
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
var _pass: Array = []
var _spawns: Array = []
var _exits: Dictionary = {}
var _ledges: Array[Rect2] = []
var _asset_root := ASSETS
var _room_nodes: Array[Node2D] = []
var _shadow_layer: ShadowLayer
var _shadow_ground: Texture2D
var _shadow_stamps: Dictionary[Vector2i, Array] = {}
var _wall_top := 0.0
var _silhouettes := false
var _silhouette_shader: Shader
var _ghosts: Dictionary[Node2D, GhostMask] = {}
var _wall_pieces: Array[Dictionary] = []
var _brightness := 1.0
var _outside_below := 0.0
var _lights: Array[PointLight2D] = []
var _levels: Array[PackedByteArray] = []
var _stairs: Dictionary[Vector2i, String] = {}
var _height_step := 0
var _closed_edges: Array[PackedVector2Array] = []
var _closed_edge_cells: Array = []
var _height_pieces: Array[HeightPiece] = []
var _lifted: Dictionary[Node2D, Dictionary] = {}

func open(directory: String, options: Dictionary = {}) -> bool:
	var folder := directory.path_join("map.json").get_base_dir()
	var data := _read(folder.path_join("map.json"))
	var dimensions := _point(data.get("size", [0, 0]))
	var width := int(data.get("tileSize", 0))
	var projection: String = data.get("view", "")
	var version := int(data.get("version", 0))
	if dimensions.x <= 0 or dimensions.y <= 0 or width <= 0 or projection not in ["quarter", "side", "top-down"] or version not in [1, 2, 3]:
		push_error("Invalid map: " + folder)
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
			return false
	if version == 3 and (projection != "quarter" or not _valid_heights(data, dimensions, width)):
		push_error("Invalid heights or stairs: " + folder)
		return false
	for node in _room_nodes:
		remove_child(node)
		node.queue_free()
	_room_nodes.clear()
	_shadow_layer = null
	_shadow_ground = null
	_wall_top = 0.0
	_shadow_stamps.clear()
	_lights.clear()
	_wall_pieces.clear()
	_lifted.clear()
	_brightness = 1.0
	_outside_below = 0.0
	_exits.clear()
	_ledges.clear()
	size = dimensions
	tile_size = width
	view = projection
	_silhouettes = view == "quarter" and bool(options.get("silhouettes", true))
	_reset_ghosts()
	_asset_root = options.get("asset_root", ASSETS)
	_pass = rows if version >= 2 else []
	_spawns = data.get("actors", []).duplicate() if version >= 2 else []
	_read_heights(data if version == 3 else {})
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
	if view == "quarter" and options.get("outside_floor", true):
		_build_outside_floor(ground)
	if view == "quarter":
		_build_shadows(ground, data, options)
		_build_walls(data)
		_build_heights(data, ground)
		_build_brightness(data)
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
		_raise(sprite, _level(Vector2i(int(prop.x), int(prop.y))) * _height_step)
		sprite.z_index = (1 if prop.get("front", false) else -2) if view == "side" else 0
		if view == "quarter" and sprite.texture != null:
			sprite.set_meta(SHADOW_FOOTPRINT, Vector2i(footprint))
			_add_light(sprite, meta.get("light"))
		sprite.set_meta("map_order", int(prop.order))
		_add_room_node(sprite)
	for exit: Dictionary in data.get("exits", []):
		var sprite := Sprite2D.new()
		sprite.name = exit.id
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
## crosses must be open, and a crossing exactly through a cell corner needs both L-shaped routes open.
func can_move(from: Vector2, to: Vector2) -> bool:
	var a := _cell_point(from)
	var b := _cell_point(to)
	var cell := Vector2i(a.floor())
	if pass_at(cell) != "walk" or pass_at(Vector2i(b.floor())) != "walk":
		return false
	var crossings: Array[Vector3] = []
	for axis in 2:
		var start := a[axis]
		var end := b[axis]
		if is_equal_approx(start, end):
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
			if not (_edge_open(cell, cell + dx) and _edge_open(cell + dx, corner) and _edge_open(cell, cell + dy) and _edge_open(cell + dy, corner)):
				return false
			cell = corner
			i += 2
			continue
		var next := cell + (Vector2i(int(here.z), 0) if int(here.y) == 0 else Vector2i(0, int(here.z)))
		if not _edge_open(cell, next):
			return false
		cell = next
		i += 1
	return true

## The closed edges as cell pairs [[x, y], [x', y']], in row order (the shared fixture's form).
func closed_edge_cells() -> Array:
	return _closed_edge_cells.duplicate(true)

## Segments (room points) of the closed edges between two walkable cells: cliffs and stair sides.
func closed_edges() -> Array[PackedVector2Array]:
	return _closed_edges.duplicate()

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
	var meta := _set_prop(entry.sprite, frame)
	# A light-giving door frame shines while it is the frame on show.
	if entry.has("light"):
		_lights.erase(entry.light)
		_room_nodes.erase(entry.light)
		entry.light.queue_free()
		entry.erase("light")
	if view == "quarter":
		var light := _add_light(entry.sprite, meta.get("light"))
		if light != null:
			entry.light = light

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

## add_actor(actor) and add_actor(actor, order) keep the node where the game puts it. In a room with heights, pass the
## picture too: add_actor(root, order, picture). root stays on the ground point the game moves; the loader moves only the
## picture (a Sprite2D or AnimatedSprite2D under root) to the sort position and draws it at the floor's height (design.md 7-7).
func add_actor(actor: Node2D, order: int = -1, picture: Node2D = null) -> void:
	actor.set_meta(SHADOW_FOOTPRINT, Vector2i.ONE)
	actor.set_meta(ACTOR, true)
	if picture != null and (picture is Sprite2D or picture is AnimatedSprite2D) and actor.is_ancestor_of(picture):
		actor.y_sort_enabled = true
		_lifted[actor] = {"picture": picture, "position": picture.position, "offset": picture.get("offset")}
	add_child(actor)
	_add_ghost(actor)
	_lift(actor)
	if order < 0:
		return
	actor.set_meta("map_order", order)
	for sibling in get_children():
		if int(sibling.get_meta("map_order", -1)) > order:
			move_child(actor, sibling.get_index())
			return

func _process(_delta: float) -> void:
	for actor in _lifted.keys():
		if is_instance_valid(actor) and actor.get_parent() == self:
			_lift(actor)
		else:
			_lifted.erase(actor)
	if not _levels.is_empty():
		for child in get_children():
			if child.has_meta(ACTOR) and not _lifted.has(child) and not child.has_meta(&"workbench_warned") and height_at(child.position) > 0.0:
				child.set_meta(&"workbench_warned", true)
				push_warning("%s stands on a raised floor but was added without its picture; use add_actor(root, order, picture) to draw it at that height." % child.name)
	for actor in _ghosts.keys():
		if is_instance_valid(actor) and actor.get_parent() == self:
			_sync_ghost(actor, _ghosts[actor])
			continue
		_ghosts[actor].queue_free()
		_ghosts.erase(actor)

func _reset_ghosts() -> void:
	for ghost in _ghosts.values():
		ghost.queue_free()
	_ghosts.clear()
	for child in get_children():
		if child.has_meta(ACTOR):
			_add_ghost(child)

## Every actor gets a mask now; a picture attached to it later is picked up on the next frame.
func _add_ghost(actor: Node2D) -> void:
	if not _silhouettes:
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
	# wall still covers it (W6-B light review 2, P2-1).
	mask.y_sort_enabled = true
	mask.material = material
	add_child(mask, true)
	_ghosts[actor] = mask
	_sync_ghost(actor, mask)

func _ghost_source(actor: Node2D) -> Node2D:
	if actor is Sprite2D or actor is AnimatedSprite2D:
		return actor
	# owned = false: games often attach the picture in code, without an owner.
	for child in actor.find_children("*", "Node2D", true, false):
		if child is Sprite2D or child is AnimatedSprite2D:
			return child
	return null

func _sync_ghost(actor: Node2D, mask: GhostMask) -> void:
	var source := _ghost_source(actor)
	mask.visible = source != null and source.is_visible_in_tree() and actor.get_meta(SILHOUETTE, true)
	if not mask.visible:
		return
	var texture: Texture2D
	var region := Rect2()
	if source is Sprite2D:
		var sprite := source as Sprite2D
		texture = sprite.texture
		if texture == null:
			mask.visible = false
			return
		region = sprite.region_rect if sprite.region_enabled else Rect2(Vector2.ZERO, texture.get_size())
		var cell := region.size / Vector2(sprite.hframes, sprite.vframes)
		region = Rect2(region.position + Vector2(sprite.frame % sprite.hframes, sprite.frame / sprite.hframes) * cell, cell)
	else:
		var animated := source as AnimatedSprite2D
		texture = animated.sprite_frames.get_frame_texture(animated.animation, animated.frame) if animated.sprite_frames else null
		if texture == null:
			mask.visible = false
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
	for piece in _wall_pieces:
		if piece.sort_y > _actor_sort(actor) and piece.rect.intersects(bounds):
			front.append(piece)
	for piece in _height_pieces:
		if piece.position.y > _actor_sort(actor) and piece.bounds().intersects(bounds):
			front.append({"sort_y": piece.position.y, "paint": piece.paint})
	mask.visible = not front.is_empty()
	mask.set_pieces(front)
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

## A light prop (prop.json "light": color, radius, at in the prop picture) shines from that point in a flat ellipse.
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
	point.position = sprite.position + (sprite.offset + _point(light.at)) * sprite.scale
	# The radius is the room's, not the picture's: a prop placed larger lights the same area.
	point.scale = Vector2(1, LIGHT_FLATTEN)
	_lights.append(point)
	_add_room_node(point)
	return point

func camera_bounds(ground_size: Vector2) -> Rect2:
	var top := _wall_top
	for node in _room_nodes:
		var sprite := node as Sprite2D
		if sprite != null and sprite.texture != null and not sprite.has_meta(OUTSIDE):
			top = minf(top, (sprite.transform * sprite.get_rect()).position.y)
	# Leave one pixel above artwork at the upper clamp.
	if top < 0.0:
		top -= 1.0
	# With the outside floor the camera may show a little of it below the front low wall (design.md 3-3).
	return Rect2(global_position + Vector2(0, top), ground_size - Vector2(0, top) + Vector2(0, _outside_below))

## The floor continues, darker, in the eight rooms around this one, so front low walls stand on ground instead of a drop.
func _build_outside_floor(ground: Texture2D) -> void:
	var source := ground.get_image()
	if source == null or source.is_empty() or (source.is_compressed() and source.decompress() != OK):
		return
	source.convert(Image.FORMAT_RGBA8)
	# Darken on the CPU: the app stage rounds the same way, while a GPU modulate rounds differently.
	var dark := Image.create_empty(source.get_width(), source.get_height(), false, Image.FORMAT_RGBA8)
	var mapped: Dictionary[Color, Color] = {}
	for y in source.get_height():
		for x in source.get_width():
			var pixel := source.get_pixel(x, y)
			if pixel.a8 == 0:
				continue
			if not mapped.has(pixel):
				mapped[pixel] = Color8(roundi(pixel.r8 * OUTSIDE_FLOOR), roundi(pixel.g8 * OUTSIDE_FLOOR), roundi(pixel.b8 * OUTSIDE_FLOOR), pixel.a8)
			dark.set_pixel(x, y, mapped[pixel])
	var texture := ImageTexture.create_from_image(dark)
	_outside_below = tile_size * 0.75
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
			copy.z_index = -4
			# The camera keeps to the room; the outside floor only fills what it already shows.
			copy.set_meta(OUTSIDE, true)
			_add_room_node(copy)

func _build_shadows(ground: Texture2D, data: Dictionary, options: Dictionary) -> void:
	if not options.get("shadows", true):
		return
	var colors := PackedColorArray()
	if options.has("shadow_palette"):
		colors = options.shadow_palette
	elif data.get("shadowPalette") is Array:
		for hex in data.shadowPalette:
			if hex is String and hex.length() == 7 and hex.begins_with("#") and Color.html_is_valid(hex):
				colors.append(Color.html(hex))
	else:
		colors = _game_palette()
	if colors.is_empty():
		if not options.has("shadow_palette") and not data.has("shadowPalette"):
			push_warning("No shadow palette in this quarter-view map: " + str(ground.resource_path))
		return
	var source := ground.get_image()
	if source == null or source.is_empty() or (source.is_compressed() and source.decompress() != OK):
		return
	var levels: Array[int] = []
	var darkest := Vector3i.ZERO
	var lowest := 2147483647
	var rgb_colors: Array[Vector3i] = []
	for color in colors:
		var rgb := Vector3i(color.r8, color.g8, color.b8)
		var light := _shadow_light(rgb)
		rgb_colors.append(rgb)
		levels.append(light)
		if light < lowest:
			lowest = light
			darkest = rgb
	var mapped: Dictionary[Vector3i, Color] = {}
	var shaded := Image.create_empty(source.get_width(), source.get_height(), false, Image.FORMAT_RGBA8)
	for y in source.get_height():
		for x in source.get_width():
			var pixel := source.get_pixel(x, y)
			if pixel.a8 != 255:
				continue
			var rgb := Vector3i(pixel.r8, pixel.g8, pixel.b8)
			if not mapped.has(rgb):
				mapped[rgb] = _shadow_color(rgb, darkest, rgb_colors, levels)
			shaded.set_pixel(x, y, mapped[rgb])
	_shadow_ground = ImageTexture.create_from_image(shaded)
	_shadow_layer = ShadowLayer.new()
	_shadow_layer.name = "Shadows"
	_shadow_layer.z_index = -2
	_shadow_layer.draw.connect(_draw_shadows)
	_add_room_node(_shadow_layer)

func _shadow_light(rgb: Vector3i) -> int:
	return rgb.x * SHADOW_LUMA.x + rgb.y * SHADOW_LUMA.y + rgb.z * SHADOW_LUMA.z

func _shadow_color(rgb: Vector3i, darkest: Vector3i, colors: Array[Vector3i], levels: Array[int]) -> Color:
	var light := _shadow_light(rgb)
	var aim := rgb * (255 - SHADOW_STRENGTH) + darkest * SHADOW_STRENGTH
	var best := Color.TRANSPARENT
	var nearest := 9223372036854775807
	for i in colors.size():
		if levels[i] >= light:
			continue
		var delta := colors[i] * 255 - aim
		var distance := delta.x * delta.x + delta.y * delta.y + delta.z * delta.z
		if distance >= nearest:
			continue
		nearest = distance
		best = Color8(colors[i].x, colors[i].y, colors[i].z)
	return best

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
			colors.append(Color.html(entry.get_string()))
		return colors
	var gpl_row := RegEx.create_from_string("^\\s*([0-9]{1,3})\\s+([0-9]{1,3})\\s+([0-9]{1,3})(?:\\s|$)")
	for line in content.split("\n"):
		var entry := gpl_row.search(line)
		if entry == null or line.substr(entry.get_end()).strip_edges() == "transparent":
			continue
		var rgb := Vector3i(int(entry.get_string(1)), int(entry.get_string(2)), int(entry.get_string(3)))
		if rgb != rgb.clamp(Vector3i.ZERO, Vector3i(255, 255, 255)):
			continue
		colors.append(Color8(rgb.x, rgb.y, rgb.z))
	return colors

func _draw_shadows() -> void:
	var bounds := Rect2i(Vector2i.ZERO, _shadow_ground.get_size())
	for child in get_children():
		if not child.has_meta(SHADOW_FOOTPRINT) or not child.is_visible_in_tree():
			continue
		var footprint: Vector2i = child.get_meta(SHADOW_FOOTPRINT)
		if not _shadow_stamps.has(footprint):
			_shadow_stamps[footprint] = _make_shadow(footprint)
		var ground: Vector2 = child.get_meta(GROUND_FOOT, child.position)
		# Things standing on a raised floor get their shadow from that floor's piece.
		if height_at(ground) > 0.0:
			continue
		var foot := Vector2i((ground + Vector2(0.5, 0.5)).floor())
		for run: Rect2i in _shadow_stamps[footprint]:
			var rect := Rect2(Rect2i(run.position + foot, run.size).intersection(bounds))
			if rect.has_area():
				_shadow_layer.draw_texture_rect_region(_shadow_ground, rect, rect)

func _make_shadow(footprint: Vector2i) -> Array[Rect2i]:
	var span := (footprint.x + footprint.y) * tile_size / 2.0
	var width := maxi(1, roundi(span * SHADOW_WIDTH_RATIO))
	var height := maxi(1, roundi(span / 2.0 * SHADOW_HEIGHT_RATIO))
	var radius_squared := width * height * width * height
	var runs: Array[Rect2i] = []
	for y in height:
		var dy := (2 * y + 1 - height) * width
		for x in (width + 1) / 2:
			var dx := (2 * x + 1 - width) * height
			if dx * dx + dy * dy <= radius_squared:
				# The ellipse is symmetric, so one texture region covers this row.
				runs.append(Rect2i(x - width / 2, y - height / 2, width - 2 * x, 1))
				break
	return runs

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
				"region_height": region_height, "origin": floori(height / 2.0)}
	var pieces_grid: Array = data.get("wallPieces", [])
	for y in walls.size():
		for x in walls[y].size():
			var key = walls[y][x]
			if key == null or not sources.has(key):
				continue
			var source: Dictionary = sources[key]
			var piece := int(pieces_grid[y][x])
			if source.pieces.has(piece):
				var cell := Vector2i(x, y)
				layer.set_cell(cell, source.id, source.pieces[piece])
				_wall_top = minf(_wall_top, cell_center(cell).y - tile_size / 4.0 - source.height)
				var atlas_cell: Vector2i = source.pieces[piece]
				var size := Vector2(tile_size, source.region_height)
				# The tile is centred on the cell centre and raised by its texture origin, as the TileMapLayer draws it.
				var top_left := cell_center(cell) - size / 2.0 - Vector2(0, source.origin)
				_wall_pieces.append({"sort_y": cell_center(cell).y, "texture": source.texture, "rect": Rect2(top_left, size),
					"region": Rect2(Vector2(atlas_cell) * size, size)})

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
	if _closed_edges.is_empty():
		return
	# Cliffs and stair sides between two walkable cells block physics bodies too.
	var body := StaticBody2D.new()
	body.name = "HeightEdges"
	body.collision_layer = 1 << (layer_number - 1)
	body.collision_mask = 0
	for edge in _closed_edges:
		var shape := SegmentShape2D.new()
		shape.a = edge[0]
		shape.b = edge[1]
		var collision := CollisionShape2D.new()
		collision.shape = shape
		body.add_child(collision)
	_add_room_node(body)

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

func _valid_heights(data: Dictionary, dimensions: Vector2, width: int) -> bool:
	var rows = data.get("heights")
	if int(data.get("heightStep", 0)) != int(width * HEIGHT_STEP_RATIO) or not rows is Array or rows.size() != int(dimensions.y):
		return false
	for row in rows:
		if not row is String or row.length() != int(dimensions.x):
			return false
		for x in row.length():
			if row.unicode_at(x) < 48 or row.unicode_at(x) > 48 + HEIGHT_MAX_LEVEL:
				return false
	var stairs = data.get("stairs", [])
	if not stairs is Array or not data.get("heightFaces") is String:
		return false
	for stair in stairs:
		if not stair is Dictionary or not stair.get("cell") is Array or stair.cell.size() != 2 or not STAIR_UP.has(stair.get("up")):
			return false
		if not Rect2i(Vector2i.ZERO, Vector2i(dimensions)).has_point(Vector2i(_point(stair.cell))):
			return false
	return true

func _read_heights(data: Dictionary) -> void:
	_levels.clear()
	_stairs.clear()
	_closed_edges.clear()
	_closed_edge_cells.clear()
	_height_step = int(tile_size * HEIGHT_STEP_RATIO)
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

## Moves a three-argument actor's picture to its sort position and up to the floor under its root (design.md 7-7).
func _lift(actor: Node2D) -> void:
	if not _lifted.has(actor):
		return
	var entry: Dictionary = _lifted[actor]
	var picture: Node2D = entry.picture
	if not is_instance_valid(picture):
		_lifted.erase(actor)
		return
	var height := height_at(actor.position)
	var sort := height * HEIGHT_SORT_RATIO
	picture.position = entry.position + Vector2(0, sort)
	picture.set("offset", entry.offset - Vector2(0, (height + sort) / picture.scale.y))

## The y the room sorts an actor by: its ground y, plus half the floor height for a lifted actor.
func _actor_sort(actor: Node2D) -> float:
	return actor.position.y + (height_at(actor.position) * HEIGHT_SORT_RATIO if _lifted.has(actor) else 0.0)

## A prop on a raised floor: its node moves to the sort position (ground y + height × HEIGHT_SORT_RATIO) and its
## picture is drawn the full height above the ground foot (design.md 7-6).
func _raise(sprite: Sprite2D, height: float) -> void:
	if height <= 0.0:
		return
	var sort := height * HEIGHT_SORT_RATIO
	sprite.set_meta(GROUND_FOOT, sprite.position)
	sprite.position.y += sort
	sprite.offset.y -= (height + sort) / sprite.scale.y

## Raised floors and stairs as one y-sorted piece per cell (design.md 7-4, 7-6).
func _build_heights(data: Dictionary, ground: Texture2D) -> void:
	_height_pieces.clear()
	if _levels.is_empty():
		return
	var faces := _height_faces(str(data.get("heightFaces", "")))
	var colors := PackedColorArray()
	for hex in data.get("shadowPalette", []):
		if hex is String and Color.html_is_valid(hex):
			colors.append(Color.html(hex))
	if colors.is_empty():
		colors = _game_palette()
	var rims := [Color8(0xe0, 0xb2, 0x7a), Color8(0x3b, 0x2a, 0x1e)]
	if not colors.is_empty():
		var by_light := Array(colors)
		by_light.sort_custom(func(a: Color, b: Color) -> bool: return a.get_luminance() > b.get_luminance())
		rims = [by_light[0], by_light[-1]]
	for y in size.y:
		for x in size.x:
			var cell := Vector2i(x, y)
			var level := _level(cell)
			var stair: String = _stairs.get(cell, "")
			if level == 0 and stair.is_empty():
				continue
			var piece := HeightPiece.new()
			piece.name = "Height%d_%d" % [x, y]
			piece.room = self
			piece.cell = cell
			piece.ground = ground
			piece.faces = faces
			piece.rims = rims
			piece.stair = stair
			var placed := (level - (0 if not stair.is_empty() else 1)) * _height_step
			piece.position = Vector2(0, cell_center(cell).y + placed * HEIGHT_SORT_RATIO)
			_height_pieces.append(piece)
			_add_room_node(piece)
			var top := (level + (1 if not stair.is_empty() else 0)) * _height_step
			_wall_top = minf(_wall_top, cell_center(cell).y - tile_size / 4.0 - top)

## The low wall piece used for raised-floor and stair sides: the front corner of heightFaces' low picture.
func _height_faces(wall_set: String) -> Dictionary:
	var meta := _read(_asset_root.path_join(wall_set).path_join("wall.json"))
	var low: Dictionary = meta.get("low", {})
	var texture := _texture(_asset_root.path_join(wall_set).path_join(low.get("file", ""))) if low.has("file") else null
	if texture == null or int(low.get("height", 0)) != _height_step:
		push_warning("Missing or incompatible height faces: " + wall_set)
		return {}
	var corner := Vector2i.ZERO
	for piece: Dictionary in meta.get("pieces", []):
		if int(piece.get("index", -1)) == int(meta.get("fallback", 3)):
			corner = Vector2i(_point(piece.atlas))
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


## One raised cell or stair, drawn at its sort position. paint() is shared with the silhouette tint.
class HeightPiece extends Node2D:
	var room: Node2D
	var cell: Vector2i
	var ground: Texture2D
	var faces: Dictionary
	var rims: Array
	var stair := ""

	func _process(_delta: float) -> void:
		queue_redraw()

	func _draw() -> void:
		paint(self, -position)
		_shadows()

	func bounds() -> Rect2:
		var top: float = (room._level(cell) + (1 if not stair.is_empty() else 0)) * room._height_step
		var left := _p(0, 1, 0)
		var right := _p(1, 0, 0)
		return Rect2(Vector2(left.x, _p(0, 0, top).y), Vector2(right.x - left.x, _p(1, 1, 0).y - _p(0, 0, top).y))

	func _p(u: float, v: float, h: float) -> Vector2:
		return room._project(Vector2(cell) + Vector2(u, v), h)

	## The tread tops of a stair, back (highest) first: [{height, points}] in room points (the shared fixture's treads).
	func tread_tops() -> Array:
		var tops := []
		var step: int = room._height_step
		var treads: int = room.HEIGHT_TREADS
		var bottom: int = room._level(cell) * step
		for i in range(treads, 0, -1):
			var high := bottom + floori(i * step / float(treads) + 0.5)
			var near := 1.0 - (i - 1) / float(treads)
			var far := 1.0 - i / float(treads)
			var corners := [Vector2(0, far), Vector2(1, far), Vector2(1, near), Vector2(0, near)] if stair == "N" else [Vector2(far, 0), Vector2(near, 0), Vector2(near, 1), Vector2(far, 1)]
			tops.append({"height": high, "points": corners.map(func(c: Vector2) -> Array: var p := _p(c.x, c.y, high); return [p.x, p.y])})
		return tops

	func paint(canvas: CanvasItem, shift: Vector2) -> void:
		var step: int = room._height_step
		var level: int = room._level(cell)
		if stair.is_empty():
			var top := level * step
			_face(canvas, shift, "S", Vector2(0, 1), Vector2(1, 1), _neighbour(Vector2i(0, 1)), top)
			_face(canvas, shift, "E", Vector2(1, 1), Vector2(1, 0), _neighbour(Vector2i(1, 0)), top)
			_floor(canvas, shift, [Vector2(0, 0), Vector2(1, 0), Vector2(1, 1), Vector2(0, 1)], top)
			for edge in [[Vector2i(0, 1), Vector2(0, 1), Vector2(1, 1), 0], [Vector2i(1, 0), Vector2(1, 1), Vector2(1, 0), 0],
					[Vector2i(-1, 0), Vector2(0, 1), Vector2(0, 0), 1], [Vector2i(0, -1), Vector2(0, 0), Vector2(1, 0), 1]]:
				if room._level(cell + edge[0]) < level:
					canvas.draw_line(_p(edge[1].x, edge[1].y, top) + shift, _p(edge[2].x, edge[2].y, top) + shift, rims[edge[3]])
			return
		var treads: int = room.HEIGHT_TREADS
		var bottom := level * step
		var east := _neighbour(Vector2i(1, 0)) if stair == "N" else _neighbour(Vector2i(0, 1))
		for i in range(treads, 0, -1):
			var low := bottom + floori((i - 1) * step / float(treads) + 0.5)
			var high := bottom + floori(i * step / float(treads) + 0.5)
			var near := 1.0 - (i - 1) / float(treads)
			var far := 1.0 - i / float(treads)
			if stair == "N":
				_floor(canvas, shift, [Vector2(0, far), Vector2(1, far), Vector2(1, near), Vector2(0, near)], high)
				_face(canvas, shift, "S", Vector2(0, near), Vector2(1, near), low, high)
				_face(canvas, shift, "E", Vector2(1, near), Vector2(1, far), east, high)
			else:
				_floor(canvas, shift, [Vector2(far, 0), Vector2(near, 0), Vector2(near, 1), Vector2(far, 1)], high)
				_face(canvas, shift, "E", Vector2(near, 1), Vector2(near, 0), low, high)
				_face(canvas, shift, "S", Vector2(far, 1), Vector2(near, 1), east, high)

	## The height (px) of the neighbour at the shared edge; a stair counts its top where it meets this cell.
	func _neighbour(offset: Vector2i) -> float:
		var other := cell + offset
		var level: int = room._level(other)
		var up: String = room._stairs.get(other, "")
		if not up.is_empty() and other + room.STAIR_UP[up] == cell:
			level += 1
		return level * room._height_step

	func _floor(canvas: CanvasItem, shift: Vector2, corners: Array, height: float) -> void:
		var points := PackedVector2Array()
		var uvs := PackedVector2Array()
		for corner: Vector2 in corners:
			var flat := _p(corner.x, corner.y, 0)
			points.append(_p(corner.x, corner.y, height) + shift)
			uvs.append(flat / ground.get_size())
		canvas.draw_polygon(points, PackedColorArray([Color.WHITE]), uvs, ground)

	## One side face from edge point a to b (cell-local) between heights lo and hi, cut from the low wall piece step by step.
	func _face(canvas: CanvasItem, shift: Vector2, side: String, a: Vector2, b: Vector2, lo: float, hi: float) -> void:
		if faces.is_empty() or hi <= lo:
			return
		var tile: float = room.tile_size
		var step: float = room._height_step
		var texture: Texture2D = faces.texture
		# The piece's top edge for this side: left face runs (0, t/4) → (t/2, t/2), right face (t/2, t/2) → (t, t/4).
		var t0 := Vector2(0, tile / 4) if side == "S" else Vector2(tile / 2, tile / 2)
		var t1 := Vector2(tile / 2, tile / 2) if side == "S" else Vector2(tile, tile / 4)
		var f0 := a.x if side == "S" else 1.0 - a.y
		var f1 := b.x if side == "S" else 1.0 - b.y
		var e0: Vector2 = faces.origin + t0.lerp(t1, f0)
		var e1: Vector2 = faces.origin + t0.lerp(t1, f1)
		var bottom := lo
		while bottom < hi:
			var top := minf(bottom + step, hi)
			var cut := step - (top - bottom)
			var points := PackedVector2Array([_p(a.x, a.y, top) + shift, _p(b.x, b.y, top) + shift, _p(b.x, b.y, bottom) + shift, _p(a.x, a.y, bottom) + shift])
			var uvs := PackedVector2Array([(e0 + Vector2(0, cut)) / texture.get_size(), (e1 + Vector2(0, cut)) / texture.get_size(),
				(e1 + Vector2(0, step)) / texture.get_size(), (e0 + Vector2(0, step)) / texture.get_size()])
			canvas.draw_polygon(points, PackedColorArray([Color.WHITE]), uvs, texture)
			bottom = top

	## Shadows of things standing on this piece: the palette-shaded floor under the shadow, lifted to this surface.
	func _shadows() -> void:
		var shaded: Texture2D = room._shadow_ground
		if shaded == null:
			return
		var center: Vector2 = room.cell_center(cell)
		var half_w: float = room.tile_size / 2.0
		var half_h: float = room.tile_size / 4.0
		for child in room.get_children():
			if not child.has_meta(SHADOW_FOOTPRINT) or not child.is_visible_in_tree():
				continue
			var foot: Vector2 = child.get_meta(GROUND_FOOT, child.position)
			var height: float = room.height_at(foot)
			if height <= 0.0:
				continue
			var footprint: Vector2i = child.get_meta(SHADOW_FOOTPRINT)
			if not room._shadow_stamps.has(footprint):
				room._shadow_stamps[footprint] = room._make_shadow(footprint)
			var at := Vector2i((foot + Vector2(0.5, 0.5)).floor())
			for run: Rect2i in room._shadow_stamps[footprint]:
				var y := at.y + run.position.y
				var reach := half_w * (1.0 - absf(y + 0.5 - center.y) / half_h)
				if reach <= 0.0:
					continue
				var x0 := maxf(at.x + run.position.x, ceilf(center.x - reach))
				var x1 := minf(at.x + run.position.x + run.size.x, floorf(center.x + reach))
				if x1 <= x0:
					continue
				var lift: float = room.height_at(Vector2((x0 + x1) / 2.0, y + 0.5)) if not stair.is_empty() else height
				var source := Rect2(x0, y, x1 - x0, 1)
				draw_texture_rect_region(shaded, Rect2(source.position - Vector2(0, lift) - position, source.size), source)


## Redraws the wall pieces in front of one actor with the silhouette shader, which tints only the pixels over the actor.
## One child per piece, placed just after that piece in the room's y-sort.
class GhostMask extends Node2D:
	var _pieces: Array[Dictionary] = []

	func set_pieces(pieces: Array[Dictionary]) -> void:
		if pieces == _pieces:
			return
		_pieces = pieces
		for child in get_children():
			child.queue_free()
		for piece in pieces:
			var tint := PieceTint.new()
			tint.use_parent_material = true
			tint.piece = piece
			# A hair below the wall piece's sort point: after the piece, before anything standing further forward.
			tint.position = Vector2(0, piece.sort_y + 0.01)
			add_child(tint)


class PieceTint extends Node2D:
	var piece: Dictionary

	func _draw() -> void:
		if piece.has("paint"):
			piece.paint.call(self, -position)
			return
		draw_texture_rect_region(piece.texture, Rect2(piece.rect.position - position, piece.rect.size), piece.region)


class ShadowLayer extends Node2D:
	func _process(_delta: float) -> void:
		queue_redraw()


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
