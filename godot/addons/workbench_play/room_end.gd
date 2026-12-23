extends Node
## The end of the game (W183): a door (map.json exits[].end) or one placed enemy (actors[].end) calls win(). The screen
## goes dark with one large line and 「처음부터 다시」, and the game stands still. The line is workbench-screen.json end.text.
## A game with its own end screen listens to ended, hides `screen` and calls start_over(). Its nodes need
## PROCESS_MODE_ALWAYS, as the tree is paused.

const PixelScreen = preload("pixel_screen.gd")
const DEFAULT_TEXT := "끝까지 왔습니다"
const AGAIN := "처음부터 다시"
const DARK_SECONDS := 0.6
const DARK := 0.82
const FONT_SIZE := 24
const AGAIN_SIZE := 12
const OUTLINE := 4 # As screen_hud.gd _text.
const MARGIN := 8.0

## Sent once, when the end screen comes up.
signal ended

## True from the moment the game is won: nothing hurts the hero and no door leads out any more.
var won := false
## True while the end screen is up.
var shown := false
var text := DEFAULT_TEXT
var screen := CanvasLayer.new()

var _host: Node2D
var _canvas := Control.new()
var _wait := 0.0
var _age := 0.0
var _was_down := true # A key held since the fight does not count.
var _chosen := false
var _button := Rect2()

func setup(host: Node2D, layout: Dictionary) -> void:
	_host = host
	text = layout.get("end", {}).get("text", DEFAULT_TEXT)
	process_mode = Node.PROCESS_MODE_ALWAYS
	screen.layer = 101 # Over room_talk.gd.
	screen.hide()
	add_child(screen)
	_canvas.set_anchors_preset(Control.PRESET_FULL_RECT)
	_canvas.draw.connect(_draw_end)
	screen.add_child(_canvas)

## The game is won; the screen comes up after `seconds`. Not once the hero fell, unless both fell in the same step.
func win(seconds := 0.0) -> void:
	if won or (_host.life.down and _host.life.fell_step != Engine.get_physics_frames()):
		return
	won = true
	_wait = seconds
	if _host.life.down:
		_host.info_label.text = _host.controls # Nothing starts by itself now.

func start_over() -> void:
	get_tree().paused = false
	_host.life.start_over()

func _exit_tree() -> void:
	if shown:
		get_tree().paused = false

func _process(delta: float) -> void:
	if not won:
		return
	if not shown:
		if get_tree().paused:
			return
		_wait -= delta
		if _wait <= 0.0:
			shown = true
			get_tree().paused = true
			screen.show()
			ended.emit()
		return
	if not screen.visible:
		return
	_age += delta
	_canvas.queue_redraw()
	var down := Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT) and _button.has_point(_canvas.get_local_mouse_position())
	for key: Key in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE, KEY_Z]:
		down = down or Input.is_physical_key_pressed(key)
	if _chosen:
		if not down: # Once let go, or the key would also swing or jump in the first room.
			set_process(false)
			start_over()
		return
	_chosen = down and not _was_down and _age >= DARK_SECONDS
	_was_down = down

func _draw_end() -> void:
	var pixel: PixelScreen = _host.pixel_screen
	var area := Rect2(pixel.text.position, pixel.text.size) if pixel != null else _canvas.get_viewport_rect()
	var units := pixel.units() if pixel != null else float(PixelScreen.hud_units(get_viewport()))
	var seen := clampf(_age / DARK_SECONDS, 0.0, 1.0)
	_canvas.draw_rect(_canvas.get_viewport_rect(), Color(0, 0, 0, DARK * seen))
	var font := ThemeDB.fallback_font
	var size := FONT_SIZE * units
	var width := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, roundi(size)).x
	size *= minf(1.0, (area.size.x - 2.0 * MARGIN * units) / width) # One line, however long.
	_line(text, area.get_center() - Vector2(0, 8.0 * units), floori(size), units, seen)
	_button = _line(AGAIN, area.get_center() + Vector2(0, 32.0 * units), roundi(AGAIN_SIZE * units), units, seen)
	var tip := Vector2(_button.position.x - 6.0 * units, _button.get_center().y)
	_canvas.draw_colored_polygon([tip, tip + Vector2(-5, -4) * units, tip + Vector2(-5, 4) * units], Color(1, 1, 1, seen))
	_button = _button.grow(8.0 * units)

## Centred on `at`, which is its baseline. Returns the box around the words.
func _line(words: String, at: Vector2, font_size: int, units: float, seen: float) -> Rect2:
	var font := ThemeDB.fallback_font
	var width := font.get_string_size(words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x
	var from := (at - Vector2(width / 2.0, 0)).round()
	_canvas.draw_string_outline(font, from, words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size, roundi(OUTLINE * units), Color(0, 0, 0, seen * 0.85))
	_canvas.draw_string(font, from, words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size, Color(1, 1, 1, seen))
	return Rect2(from - Vector2(0, font_size * 0.8), Vector2(width, font_size))
