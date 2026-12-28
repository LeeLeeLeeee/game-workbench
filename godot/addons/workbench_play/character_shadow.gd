extends Node2D
## Measure the shadow once on the standing pose. In a side room it stays on the floor during jumps.

const COLOR := Color(0, 0, 0, 0.4)
const WIDTH := 0.6 # Half the shadow's width for each painted pixel of the feet's.
const FLAT := 0.28

var radius := Vector2(4, 2)
var collision_radius: Vector2
var _room: Node2D
var _clip := false
var _surface: Texture2D
var _smooth: Image
var _last_foot := Vector2.INF
var _flat_scale := Vector2.ZERO
var _body_height := 0.0
var _factor := 1.0
var _shapes: Dictionary
var _motions: Dictionary
var _from: Rect2
var _to: Rect2
var _turn := 0.0
const TURN_SECONDS := 0.1

func setup(room: Node2D, picture: Sprite2D, clip := false, smooth := false, lift := false, flat := false) -> void:
	_clip = clip and room.view == "side"
	name = "Shadow"
	show_behind_parent = true
	_room = room
	var image := image_of(picture)
	var body := image.get_used_rect()
	if lift:
		_body_height = maxf(1.0, body.size.y * absf(picture.scale.y))
		process_priority = 1 # Read the same cut character_motion just displayed.
	collision_radius = _lower_quarter(image, body)
	radius = collision_radius
	if smooth:
		var anchor := Vector2i(-picture.offset)
		if picture.flip_h:
			anchor.x = image.get_width() - anchor.x
		radius = _smooth_radius(image, body, anchor, collision_radius)
		if flat and room.view == "top-down":
			_flat_scale = picture.scale.abs()
			radius = _flat_radius(radius)
	picture.add_child(self)
	if smooth:
		_smooth = _ellipse(Vector2i((radius * picture.scale.abs()).round()).maxi(1), _clip)
		if not _clip:
			_surface = ImageTexture.create_from_image(_smooth)

# Limit each endpoint in game pixels before blending. A turn or hop scales both axes together.
func _flat_radius(r: Vector2) -> Vector2:
	var pixels := (r * _flat_scale).round().maxf(1.0)
	pixels.y = minf(pixels.y, maxf(1.0, floorf(pixels.x * 0.4)))
	return pixels / _flat_scale

# Same four horizontal slices per pixel as roomFootShadow.ts. Keep the mask while walking.
static func _ellipse(r: Vector2i, lower_only: bool) -> Image:
	var center := 0 if lower_only else r.y
	var image := Image.create(2 * r.x, center + r.y, false, Image.FORMAT_RGBA8)
	for y in r.y:
		var spans: Array[float] = []
		for offset: float in [0.125, 0.375, 0.625, 0.875]:
			spans.append(r.x * sqrt(1.0 - pow((y + offset) / r.y, 2.0)))
		for x in ceili(spans[0]):
			var fill := 0.0
			for half in spans:
				fill += clampf(half - x, 0.0, 1.0)
			var color := Color8(0, 0, 0, roundi(102 * fill / 4))
			image.set_pixel(r.x + x, center + y, color)
			image.set_pixel(r.x - 1 - x, center + y, color)
			if not lower_only:
				image.set_pixel(r.x + x, center - 1 - y, color)
				image.set_pixel(r.x - 1 - x, center - 1 - y, color)
	return image

static func foot_radius(picture: Sprite2D) -> Vector2:
	var image := image_of(picture)
	return _lower_quarter(image, image.get_used_rect())

static func _lower_quarter(image: Image, body: Rect2i) -> Vector2:
	var feet := ceili(body.size.y / 4.0)
	var width := image.get_region(Rect2i(0, body.end.y - feet, image.get_width(), feet)).get_used_rect().size.x
	var half := maxf(4.0, roundf(width * WIDTH))
	return Vector2(half, maxf(2.0, roundf(half * FLAT)))

# As in roomFootShadow.ts, stop at the first gap beyond each foot to leave out hanging props.
static func _edge(image: Image, top: int, end: int, start: int, step: int) -> int:
	var last := -1
	var x := start
	while x >= 0 and x < image.get_width():
		var y := top
		while y < end and image.get_pixel(x, y).a8 < 64:
			y += 1
		if y == end and last != -1:
			break
		if y < end:
			last = x
		x += step
	return last

static func _smooth_radius(image: Image, body: Rect2i, anchor: Vector2i, fallback: Vector2) -> Vector2:
	var depth := maxi(0, body.end.y - anchor.y)
	var band := ceili(body.size.y / 20.0)
	if anchor.y - body.end.y > band or depth > body.size.y / 4.0:
		return fallback
	var top := maxi(body.position.y, body.end.y - depth - band)
	var left := _edge(image, top, body.end.y, anchor.x - 1, -1)
	var right := _edge(image, top, body.end.y, anchor.x, 1)
	if left < 0 or right < 0 or right - left + 1 >= body.size.x:
		return fallback
	var half := maxf(4.0, roundf((right - left + 1) * WIDTH * 1.2))
	return Vector2(half, maxf(maxf(2.0, roundf(half * FLAT)), roundf(depth * 1.4)))

## The cut a character's picture shows.
static func image_of(picture: Sprite2D) -> Image:
	var image := picture.texture.get_image()
	if image.is_compressed():
		image.decompress()
	return image.get_region(Rect2i(picture.region_rect))

# One footprint per standing direction. Never resize the collision body when turning.
func set_footprints(shapes: Dictionary, motions: Dictionary) -> void:
	_shapes = shapes
	_motions = motions
	_face(TURN_SECONDS)

func _face(delta: float) -> void:
	var picture := get_parent() as Sprite2D
	var motion: Dictionary = _motions.get(picture.get_meta(&"workbench_motion", ""), {})
	var shape: Dictionary = _shapes.get(motion.get("dir", ""), _shapes.base)
	var target := Rect2(-shape.x if picture.flip_h else shape.x, shape.y, shape.rx, shape.ry)
	if _flat_scale != Vector2.ZERO:
		target.size = _flat_radius(target.size)
	if _to != target:
		_from = Rect2(position, radius)
		_to = target
		_turn = 0.0
	if _turn >= TURN_SECONDS:
		return
	_turn += delta
	var weight := smoothstep(0.0, TURN_SECONDS, _turn)
	position = _from.position.lerp(_to.position, weight)
	radius = _from.size.lerp(_to.size, weight)
	queue_redraw()

## A talk changes the picture while the game, and so this, stands still.
func match_pose() -> void:
	if _body_height > 0.0:
		_process(TURN_SECONDS)

# Both sources are in body heights. Half a body above the floor reaches the limit.
func _lift(gap: float) -> void:
	var cut: float = get_parent().get_meta(&"workbench_lift", 0.0)
	var amount := clampf(2.0 * (cut + gap / _body_height), 0.0, 1.0)
	var factor := 1.0 - amount * 0.4
	if _factor == factor:
		return
	_factor = factor
	self_modulate.a = 1.0 - amount * 0.5
	_last_foot = Vector2.INF
	queue_redraw()

func _process(delta: float) -> void:
	if _room.view != "side":
		if not _shapes.is_empty():
			_face(delta)
		if _body_height > 0.0:
			_lift(0.0)
		global_rotation = 0.0 # It lies on the floor, also under a hand that turns (side_fight.gd).
		return
	var feet: Vector2 = get_parent().global_position
	var floor_y := _floor_under(feet)
	visible = floor_y != INF
	if not visible:
		return
	if _body_height > 0.0:
		_lift(maxf(0.0, floor_y - feet.y))
	var foot := Vector2(feet.x, floor_y)
	if not _clip:
		global_position = foot
		return
	var moved := _last_foot != foot.round()
	_last_foot = foot.round()
	global_position = foot.round()
	if moved or _surface == null:
		# Shrink before clipping so the mask still matches the platform edge.
		var r := radius * global_scale.abs()
		var mask := _smooth
		if _factor < 1.0:
			r = (r.round() * _factor).ceil().maxf(1.0)
			if mask != null:
				mask = _ellipse(Vector2i(r), true)
		_surface = _room.surface_shadow(global_position, r, mask)
		queue_redraw()

func _floor_under(feet: Vector2) -> float:
	var tile: float = _room.tile_size
	var line: float = _room.stand_top(feet, INF)
	for row in range(maxi(0, ceili(feet.y / tile - 0.0001)), _room.size.y):
		if _room.pass_at(Vector2i(floori(feet.x / tile), row)) in ["block", "platform"]:
			return minf(line, row * tile)
	return line

func _draw() -> void:
	if _clip or _smooth != null:
		if _surface != null:
			var size := Vector2.ONE / global_scale if _shapes.is_empty() else 2.0 * radius / _surface.get_size()
			draw_set_transform(Vector2.ZERO, 0, size * (1.0 if _clip else _factor))
			draw_texture(_surface, Vector2(-_surface.get_width() * 0.5, 0 if _clip else -_surface.get_height() * 0.5))
		return
	if _factor < 1.0:
		draw_set_transform(Vector2.ZERO, 0, Vector2.ONE * _factor)
	for row in int(radius.y) * 2:
		var half := roundf(radius.x * sqrt(1.0 - pow((row + 0.5) / radius.y - 1.0, 2.0)))
		draw_rect(Rect2(-half, row - radius.y, half * 2.0, 1.0), COLOR)
