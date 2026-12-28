extends Node2D
## The shadow a person turned on for a character (character_settings.gd shadow): a flat ellipse behind its picture, as
## wide as the lowest quarter of the painted body asks for. In a side room it stays on the floor below one in the air.

const COLOR := Color(0, 0, 0, 0.4)
const WIDTH := 0.6 # Half the shadow's width for each painted pixel of the feet's.
const FLAT := 0.28

var radius := Vector2(4, 2)
var _room: Node2D
var _clip := false
var _surface: Texture2D
var _smooth: Image
var _last_foot := Vector2.INF

func setup(room: Node2D, picture: Sprite2D, clip := false, smooth := false) -> void:
	_clip = clip and room.view == "side"
	name = "Shadow"
	show_behind_parent = true
	_room = room
	radius = foot_radius(picture)
	picture.add_child(self)
	if smooth:
		_smooth = _ellipse(Vector2i((radius * picture.scale.abs()).round()).maxi(1), _clip)
		if not _clip:
			_surface = ImageTexture.create_from_image(_smooth)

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
	var body := image.get_used_rect()
	var feet := ceili(body.size.y / 4.0)
	var width := image.get_region(Rect2i(0, body.end.y - feet, image.get_width(), feet)).get_used_rect().size.x
	var half := maxf(4.0, roundf(width * WIDTH))
	return Vector2(half, maxf(2.0, roundf(half * FLAT)))

## The cut a character's picture shows.
static func image_of(picture: Sprite2D) -> Image:
	var image := picture.texture.get_image()
	if image.is_compressed():
		image.decompress()
	return image.get_region(Rect2i(picture.region_rect))

func _process(_delta: float) -> void:
	if _room.view != "side":
		global_rotation = 0.0 # It lies on the floor, also under a hand that turns (side_fight.gd).
		return
	var feet: Vector2 = get_parent().global_position
	var floor_y := _floor_under(feet)
	visible = floor_y != INF
	if not visible:
		return
	var foot := Vector2(feet.x, floor_y)
	if not _clip:
		global_position = foot
		return
	var moved := _last_foot != foot.round()
	_last_foot = foot.round()
	global_position = foot.round()
	if moved or _surface == null:
		_surface = _room.surface_shadow(global_position, radius * global_scale.abs(), _smooth)
		queue_redraw()

func _floor_under(feet: Vector2) -> float:
	var tile: float = _room.tile_size
	for row in range(maxi(0, ceili(feet.y / tile - 0.0001)), _room.size.y):
		if _room.pass_at(Vector2i(floori(feet.x / tile), row)) in ["block", "platform"]:
			return row * tile
	return INF

func _draw() -> void:
	if _clip or _smooth != null:
		if _surface != null:
			draw_set_transform(Vector2.ZERO, 0, Vector2.ONE / global_scale)
			draw_texture(_surface, Vector2(-_surface.get_width() * 0.5, 0 if _clip else -_surface.get_height() * 0.5))
		return
	for row in int(radius.y) * 2:
		var half := roundf(radius.x * sqrt(1.0 - pow((row + 0.5) / radius.y - 1.0, 2.0)))
		draw_rect(Rect2(-half, row - radius.y, half * 2.0, 1.0), COLOR)
