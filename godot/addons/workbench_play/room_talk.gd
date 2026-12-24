extends Node
## Talking to a character of the room (map.json actors[].talk). ↑ or Z beside the character opens the box, the same
## keys go on, and the last line closes it. The game stands still meanwhile: the hero, enemies, shots and swings.
## The box goes over the health and other lines, on the side of the screen with more room above or below the hero.

const CharacterShadow = preload("character_shadow.gd")
const PixelScreen = preload("pixel_screen.gd")
const UiLook = preload("ui_look.gd")

const FONT_SIZE := 12
const LINE_GAP := 4.0
const PADDING := 8.0
const MARGIN := 6.0
const MAX_WIDTH := 440.0
const MAX_LINES := 4
const FACE_SIZE := 56 # The longest side of the portrait; a small picture is enlarged by a whole number up to this.

## The keys line's part for this.
var hint := ""
## The words on show; empty when nobody talks.
var line := ""

var _host: Node2D
var _picture: Sprite2D
var _hero_top := 0.0
var _speakers: Array[Dictionary] = []
var _faces := {}
var _talk: Dictionary = {}
var _index := 0
var _was_down := false
var _closing := false
var _layer: CanvasLayer
var _box: Control
var _label: Label
var _area := Rect2()
var _units := 1.0

## picture and top: the hero's Sprite2D and how far above its feet the painted body starts.
func setup(host: Node2D, placed: Array, assets: Dictionary, picture: Sprite2D, top: float) -> void:
	_host = host
	_picture = picture
	_hero_top = top
	for actor: Dictionary in placed:
		if not actor.mark.get("talk") is Dictionary:
			continue
		var talk: Dictionary = actor.mark.talk
		_speakers.append({"sprite": actor.sprite, "talk": talk})
		if talk.has("face") and assets.has(talk.face) and not _faces.has(talk.face):
			var face := _face(assets[talk.face].file, assets[talk.face].size)
			if face != null:
				_faces[talk.face] = face
	if _speakers.is_empty():
		set_process(false)
		set_physics_process(false)
		return
	hint = "인물 앞에서 ↑ 또는 Z"
	# First of all, so the press that starts a talk does not also swing, open a door or a chest.
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = -1000
	process_physics_priority = -1000
	_layer = CanvasLayer.new()
	_box = Control.new()
	_label = Label.new()
	_layer.layer = 100
	_layer.hide()
	add_child(_layer)
	_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_box.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_box.draw.connect(_draw_box)
	_layer.add_child(_box)
	_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_label.add_theme_color_override("font_color", _ink())
	_box.add_child(_label)

func _exit_tree() -> void:
	if not _talk.is_empty():
		get_tree().paused = false

## The head and shoulders: a square from the top of the painted picture.
static func _face(file: String, size: Array) -> Texture2D:
	var source: Image
	if ResourceLoader.exists(file, "Texture2D"):
		source = (load(file) as Texture2D).get_image()
	else:
		source = Image.load_from_file(file)
	if source == null or source.is_empty():
		return null
	if source.is_compressed():
		source.decompress()
	var image := source.get_region(Rect2i(0, 0, size[0], size[1]))
	var body := image.get_used_rect()
	if not body.has_area():
		return null
	var head := image.get_region(Rect2i(body.position, Vector2i(body.size.x, ceili(body.size.y / 4.0)))).get_used_rect()
	var side := mini(mini(body.size.x, body.size.y), FACE_SIZE)
	var left := clampi(body.position.x + head.get_center().x - side / 2, body.position.x, body.end.x - side)
	return ImageTexture.create_from_image(image.get_region(Rect2i(left, body.position.y, side, side)))

# Both, because either can be the first to see a press.
func _physics_process(_delta: float) -> void:
	_read_keys()

func _process(_delta: float) -> void:
	_read_keys()
	if not _talk.is_empty() and not _closing and _screen() != _area:
		_lay_out()

func _read_keys() -> void:
	var down := Input.is_physical_key_pressed(KEY_UP) or Input.is_physical_key_pressed(KEY_Z)
	var pressed := down and not _was_down
	_was_down = down
	if _closing:
		# The key that closed the box does nothing else, so the game goes on once it is let go.
		if not down:
			_closing = false
			_talk = {}
			get_tree().paused = false
		return
	if not pressed:
		return
	if _talk.is_empty():
		# ↑ over a weapon on the floor is for that (room_objects.gd); Z always talks.
		if Input.is_physical_key_pressed(KEY_Z) or not _host.objects.takes_up():
			_start()
	elif _label.lines_skipped + _label.max_lines_visible < _label.get_line_count():
		_label.lines_skipped += _label.max_lines_visible
	elif _index + 1 < _talk.lines.size():
		_index += 1
		_show_line()
	else:
		line = ""
		_closing = true
		_layer.hide()
		_show_hints(true)

func _start() -> void:
	if get_tree().paused or not is_instance_valid(_picture) or (_host.life != null and _host.life.down):
		return
	var reach := float(_host.room.tile_size) / 2.0
	var hero := _rect(_picture)
	var near := _speakers.filter(func(speaker: Dictionary) -> bool:
		return hero.intersects(_rect(speaker.sprite).grow_individual(reach, 0.0 if _host.room.view == "side" else reach, reach, 0.0 if _host.room.view == "side" else reach)))
	if near.is_empty():
		return
	near.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return a.sprite.global_position.distance_squared_to(_picture.global_position) < b.sprite.global_position.distance_squared_to(_picture.global_position))
	_talk = near[0].talk
	_index = 0
	get_tree().paused = true
	_layer.show()
	_show_hints(false)
	_show_line()

## In a pixel font the lines at the top left are long enough to reach under the box and look cut off there. They keep their room.
func _show_hints(seen: bool) -> void:
	if UiLook.font == null:
		return
	for label: Label in [_host.info_label, _host.exit_label]:
		if label != null:
			label.self_modulate.a = 1.0 if seen else 0.0

static func _rect(sprite: Sprite2D) -> Rect2:
	return sprite.get_global_transform() * sprite.get_rect()

func _show_line() -> void:
	line = _talk.lines[_index]
	_label.text = line
	_lay_out()

func _screen() -> Rect2:
	var screen: PixelScreen = _host.pixel_screen
	return Rect2(screen.text.position, screen.text.size) if screen != null else get_viewport().get_visible_rect()

func _face_side() -> float:
	var face: Texture2D = _faces.get(_talk.get("face", ""))
	return 0.0 if face == null else float(face.get_width() * maxi(1, FACE_SIZE / face.get_width())) * _units

## Clear of the drawn edge of the box.
func _padding() -> float:
	return (maxf(PADDING, UiLook.edge("talk") + 3.0) if UiLook.has("talk") else PADDING) * _units

func _ink() -> Color:
	return UiLook.ink("talk") if UiLook.has("talk") else Color("#f4ead6")

func _lay_out() -> void:
	_area = _screen()
	var screen: PixelScreen = _host.pixel_screen
	_units = screen.units() if screen != null else float(PixelScreen.hud_units(get_viewport()))
	var seen := _picture.get_viewport().get_canvas_transform()
	var feet := (seen * _picture.global_position).y
	var top := (seen * (_picture.global_position + Vector2(0, _hero_top))).y
	if screen != null:
		feet = _area.position.y + feet * _units
		top = _area.position.y + top * _units
	var above := top - _area.position.y
	var below := _area.end.y - feet
	var margin := MARGIN * _units
	var padding := _padding()
	var side := _face_side()
	var width := minf(_area.size.x - margin * 2.0, MAX_WIDTH * _units)
	var font_size := roundi(FONT_SIZE * _units)
	if UiLook.font != null:
		font_size = roundi(UiLook.px("talk") * _units)
		_label.add_theme_font_override("font", UiLook.font)
	_label.add_theme_font_size_override("font_size", font_size)
	_label.add_theme_constant_override("line_spacing", roundi(LINE_GAP * _units))
	var row := _label.get_theme_font("font").get_height(font_size) + LINE_GAP * _units
	var left := padding + (side + padding if side > 0.0 else 0.0)
	_label.position = Vector2(left, padding)
	_label.lines_skipped = 0
	_label.max_lines_visible = clampi(floori((maxf(above, below) - margin * 2.0 - padding * 2.0) / row), 1, MAX_LINES)
	_label.size = Vector2(width - left - padding * 2.0, 0)
	if UiLook.font != null:
		_label.text = UiLook.wrapped(line, font_size, _label.size.x)
	var rows := clampi(_label.get_line_count(), 1, _label.max_lines_visible)
	_label.size.y = rows * row
	_box.size = Vector2(width, maxf(rows * row, side) + padding * 2.0)
	if UiLook.has("talk"):
		_box.size = (_box.size / _units).ceil() * _units
	_box.position = Vector2(_area.position.x + (_area.size.x - width) / 2.0,
		_area.position.y + margin if above > below else _area.end.y - margin - _box.size.y).round()
	_box.queue_redraw()

func _draw_box() -> void:
	var whole := Rect2(Vector2.ZERO, _box.size)
	if UiLook.has("talk"):
		UiLook.draw_box(_box, "talk", whole, _units)
	else:
		_box.draw_rect(whole, Color("#e8d9b5"))
		_box.draw_rect(whole.grow(-_units), Color("#14171e"))
	var padding := _padding()
	var side := _face_side()
	if side > 0.0:
		_box.draw_texture_rect(_faces[_talk.face], Rect2(padding, padding, side, side), false)
	var corner := _box.size - Vector2(padding, padding)
	_box.draw_colored_polygon([corner + Vector2(-6, -4) * _units, corner + Vector2(0, -4) * _units, corner + Vector2(-3, 0) * _units], _ink() if UiLook.has("talk") else Color("#e8d9b5"))
