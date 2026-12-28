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
var _last_foot := Vector2.INF

func setup(room: Node2D, picture: Sprite2D, clip := false) -> void:
	_clip = clip and room.view == "side"
	name = "Shadow"
	show_behind_parent = true
	_room = room
	radius = foot_radius(picture)
	picture.add_child(self)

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
		_surface = _room.surface_shadow(global_position, radius * global_scale.abs())
		queue_redraw()

func _floor_under(feet: Vector2) -> float:
	var tile: float = _room.tile_size
	for row in range(maxi(0, ceili(feet.y / tile - 0.0001)), _room.size.y):
		if _room.pass_at(Vector2i(floori(feet.x / tile), row)) in ["block", "platform"]:
			return row * tile
	return INF

## Whole rows of pixels, as the pictures are.
func _draw() -> void:
	if _clip:
		if _surface != null:
			draw_set_transform(Vector2.ZERO, 0, Vector2.ONE / global_scale)
			draw_texture(_surface, Vector2(-_surface.get_width() * 0.5, 0))
		return
	for row in int(radius.y) * 2:
		var half := roundf(radius.x * sqrt(1.0 - pow((row + 0.5) / radius.y - 1.0, 2.0)))
		draw_rect(Rect2(-half, row - radius.y, half * 2.0, 1.0), COLOR)
