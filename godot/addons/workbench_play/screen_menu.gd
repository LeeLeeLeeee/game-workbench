extends CanvasLayer
## The room owns this menu. As in room_end.gd, let the deciding key go before gameplay sees input again.

const PixelScreen = preload("pixel_screen.gd")
const UiLook = preload("ui_look.gd")
const ScreenFeel = preload("screen_feel.gd")
const LiveGame = preload("live_game.gd")
signal started

const PlayerLife = preload("player_life.gd")
const SoundBox = preload("sound_box.gd")
const OPENED := &"workbench_start_opened"
const RETURNING := &"workbench_start_returning" # The room it goes back to.
const PAUSE := ["계속하기", "이 방 다시", "설정", "시작 화면으로"]
const SETTINGS := ["소리 크기", "화면 흔들림과\n번쩍임 줄이기", "돌아가기"]
const ENGINE_ESCAPE := ["ui_cancel", "ui_close_dialog", "ui_text_clear_carets_and_selection"]
const DECIDE := [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE, KEY_Z]

var _host: Node2D
var _canvas := Control.new()
var _settings := false
var _selected := 0
var _pressed := -1
var _key := KEY_NONE
var _dragging := false
## Keys pressed since the menu opened. The game goes on once they are let go, or they would also jump, talk or open a door.
var _held := {}
var _closing := false
var _restarts := false
var _buttons: Array[Rect2] = []
var _scale := 1.0
var _panel := Rect2()
var _area := Rect2()
var _title := Rect2()
var _volume := 10
var _feel: Script = ScreenFeel

var _pause := false
var _start: Dictionary
var _starting := false
var _returning := false
var _background: Texture2D
var _logo: Texture2D
var _play := ""

## The app previews individual rooms with --workbench-live. Doors and retries also skip the title.
static func opens_start(host: Node, layout: Dictionary) -> bool:
	var tree := host.get_tree()
	var returning: bool = tree.has_meta(RETURNING) and tree.get_meta(RETURNING) == host.scene_file_path
	if tree.has_meta(RETURNING):
		tree.remove_meta(RETURNING)
	if not layout.has("start") or layout.start.has("disabled"):
		return false
	if returning:
		return true
	if tree.current_scene != host or tree.has_meta(OPENED):
		return false
	tree.set_meta(OPENED, true)
	var args := OS.get_cmdline_user_args()
	var main := str(ProjectSettings.get_setting("application/run/main_scene", ""))
	if main.begins_with("uid://"):
		main = ResourceUID.get_id_path(ResourceUID.text_to_id(main))
	return "--workbench-start" in args or ("--workbench-live" not in args and main != "" and main == host.scene_file_path)

func setup(host: Node2D, layout: Dictionary, starting: bool) -> void:
	name = "ScreenMenu"
	_host = host
	layer = 103
	process_mode = Node.PROCESS_MODE_ALWAYS
	hide()
	_canvas.set_anchors_preset(Control.PRESET_FULL_RECT)
	_canvas.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_canvas.draw.connect(_draw_menu)
	add_child(_canvas)
	get_viewport().size_changed.connect(_layout)
	get_window().focus_exited.connect(_lose_focus)
	# Published rooms load skills from the play add-on, which has its own copy of screen_feel.gd.
	var play := "res://addons/workbench_play/screen_feel.gd"
	if ResourceLoader.exists(play):
		_feel = load(play)
	var file := ConfigFile.new()
	if file.load(ScreenFeel.LESS_FILE) == OK:
		var saved: Variant = file.get_value("audio", "volume", 100)
		if saved is int:
			_volume = clampi(roundi(saved / 10.0), 0, 10)
	_apply_volume()
	_pause = layout.has("pause") and host.life != null
	_start = layout.get("start", {})
	if _start.has("disabled"):
		_start = {}
	if not starting:
		return
	_starting = true
	_background = _picture("background")
	_logo = _picture("logo")
	_play = _wrap(_start.get("play", "시작"), 8)
	get_tree().paused = true
	show()
	_page(false, 0)

func _picture(field: String) -> Texture2D:
	if not _start.has(field):
		return null
	var path := "res://" + str(_start[field])
	return PlayerLife._texture(path) if ResourceLoader.exists(path) or FileAccess.file_exists(path) else null

## The game's Master fader, mute and other effects are left alone. Rooms can run from different copies of this script
## (roomRuntime.ts), so the effect is found on the bus and not kept here.
const GAIN := &"workbench_volume"

func _apply_volume() -> void:
	var gain: AudioEffectAmplify
	for i in AudioServer.get_bus_effect_count(0):
		var effect := AudioServer.get_bus_effect(0, i)
		if effect.has_meta(GAIN):
			gain = effect
	if gain == null:
		if _volume == 10:
			return
		gain = AudioEffectAmplify.new()
		gain.set_meta(GAIN, true)
		AudioServer.add_bus_effect(0, gain)
	gain.volume_db = linear_to_db(_volume / 10.0) # -INF at 0: silent.

func _change(step: int) -> void:
	var next := clampi(step, 0, 10)
	if next == _volume:
		return
	_volume = next
	_apply_volume()
	var file := ConfigFile.new()
	file.load(ScreenFeel.LESS_FILE)
	file.set_value("audio", "volume", _volume * 10)
	if file.save(ScreenFeel.LESS_FILE) != OK:
		push_warning("소리 크기를 저장하지 못했습니다.")
	_canvas.queue_redraw()

func _unhandled_input(event: InputEvent) -> void:
	if not _pause or visible or not event is InputEventKey or not event.pressed or event.echo or KEY_ESCAPE not in [event.keycode, event.physical_keycode]:
		return
	if get_tree().paused or _host.life.down or _host.ending.won or _host.ending.showing:
		return
	for action in InputMap.get_actions():
		if event.is_action(action) and String(action).get_slice(".", 0) not in ENGINE_ESCAPE:
			return
	get_viewport().set_input_as_handled()
	get_tree().paused = true
	_held.clear()
	show()
	_page(false, 0)

func _page(settings: bool, index: int) -> void:
	_settings = settings
	_selected = index
	_release()
	_layout()

## Another window has the keyboard: no key is let go here any more.
func _lose_focus() -> void:
	_release()
	_held.clear()
	_go_on()

func _release() -> void:
	_pressed = -1
	_key = KEY_NONE
	_dragging = false
	_canvas.queue_redraw()

func _close(restarts := false) -> void:
	hide()
	_closing = true
	_restarts = restarts
	_go_on()

func _go_on() -> void:
	if not _closing or not _held.is_empty():
		return
	_closing = false
	if _host.ending == null or (not _host.ending.won and not _host.ending.showing):
		get_tree().paused = false
	if _starting:
		_starting = false
		_background = null
		_logo = null
		started.emit()
	elif _returning:
		var first: String = _host.links.run_start()
		get_tree().set_meta(RETURNING, _host.scene_file_path if first.is_empty() else first)
		var viewport := _host.get_viewport()
		if viewport.has_meta(SoundBox.META): # Or what is still heard goes on once the game starts again.
			SoundBox.of(viewport).silence()
		_host.life.start_over()
	elif _restarts:
		_host.life.restart()

func _exit_tree() -> void:
	if visible or _closing:
		_starting = false
		_returning = false
		_held.clear()
		_close()

func _choose(index: int) -> void:
	if _settings:
		if index == 1:
			_feel.set_less(not _feel.less)
		elif index == 2:
			_page(false, 1 if _starting else 2)
		return
	if _starting:
		match index:
			0: _close()
			1: _page(true, 0)
			2: get_tree().quit()
		return
	if index == 2:
		_page(true, 0)
		return
	_returning = index == 3
	_close(index == 1)

func _input(event: InputEvent) -> void:
	if event is InputEventKey:
		var pressed: Key = event.physical_keycode if event.physical_keycode else event.keycode
		if not event.pressed:
			_held.erase(pressed)
			_go_on()
		elif visible and not event.echo and pressed not in [KEY_ESCAPE, KEY_LEFT, KEY_RIGHT, KEY_DOWN]:
			_held[pressed] = true
	if not visible:
		return
	if event is InputEventKey:
		var key: Key = event.keycode if event.keycode else event.physical_keycode
		if key == ScreenFeel.LESS_KEY and _settings:
			_canvas.queue_redraw.call_deferred()
		if key not in DECIDE and key not in [KEY_UP, KEY_DOWN, KEY_LEFT, KEY_RIGHT, KEY_ESCAPE]:
			return
		get_viewport().set_input_as_handled()
		if not event.pressed:
			if key == _key:
				_release()
				_choose(_selected)
		elif _pressed < 0:
			if key == KEY_ESCAPE and not event.echo:
				if _settings:
					_page(false, 1 if _starting else 2)
				elif not _starting:
					_close()
			elif key == KEY_UP or key == KEY_DOWN:
				_selected = posmod(_selected + (1 if key == KEY_DOWN else -1), _buttons.size())
			elif _settings and _selected == 0 and key in [KEY_LEFT, KEY_RIGHT]:
				_change(_volume + (1 if key == KEY_RIGHT else -1))
			elif key in DECIDE and not event.echo:
				_pressed = _selected
				_key = key
	elif event is InputEventMouse:
		# 「이 방 처음부터」 stands over this menu.
		if _pressed < 0 and _live_button_at(event.position):
			return
		get_viewport().set_input_as_handled()
		_mouse(event)
	_canvas.queue_redraw()

static func _live_button_at(at: Vector2) -> bool:
	var live: Node = Engine.get_meta(LiveGame.META) if Engine.has_meta(LiveGame.META) else null
	return live != null and live.has_method("covers") and live.covers(at) # An older room may have made it.

func _mouse(event: InputEventMouse) -> void:
	if _key != KEY_NONE:
		return
	var hit := _buttons.find_custom(func(rect: Rect2) -> bool: return rect.has_point(event.position))
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if not event.pressed:
			var clicked := _pressed
			_release()
			if clicked >= 0 and clicked == hit:
				_choose(hit)
			return
		_pressed = hit
		if _settings and hit == 0:
			_selected = 0
			var bar := _bar()
			if event.position.y < bar.position.y - 4 * _scale:
				return
			_dragging = event.position.x >= bar.position.x and event.position.x <= bar.end.x
			if not _dragging:
				_change(_volume + (-1 if event.position.x < bar.position.x else 1))
	if _dragging:
		var bar := _bar()
		_change(roundi(10.0 * (event.position.x - bar.position.x) / bar.size.x))
	elif hit >= 0:
		_selected = hit

func _layout() -> void:
	if not visible:
		return
	var pixel: PixelScreen = _host.pixel_screen
	var area := Rect2(pixel.text.position, pixel.text.size) if pixel != null else _canvas.get_viewport_rect()
	_area = area
	_scale = maxi(1, floori(minf(area.size.x / 480.0, area.size.y / 270.0)))
	var heights := [28, 28, 28]
	var offset := Vector2(-80, -51)
	var width := 160
	var gap := 6
	if _settings:
		heights = [54, 46, 28]
		offset = Vector2(-96, -68)
		width = 192
	elif _starting:
		var long := _play.contains("\n")
		heights[0] = 44 if long else 28
		gap = 7 if long else 10
		offset = Vector2(clampf(area.size.x / _scale / 2 - 132, 0, 98) - 72, -41 if long else -38)
		width = 144
	elif not _start.is_empty():
		heights.append(28)
		offset.y -= 17
	var start := (area.get_center() + offset * _scale).floor()
	_buttons.clear()
	for height: int in heights:
		_buttons.append(Rect2(start, Vector2(width, height) * _scale))
		start.y += (height + gap) * _scale
	if _starting:
		# The title stands over the buttons, and closer to them on a small screen.
		var top := (_buttons[0].position.y - area.position.y) / _scale
		var middle := maxf(top - (46 if _play.contains("\n") else 49), floorf(top / 2))
		var size := Vector2(minf(264, area.size.x / _scale), minf(68, 2 * minf(middle, top - middle))) * _scale
		_title = Rect2(Vector2(_buttons[0].get_center().x, area.position.y + middle * _scale) - size / 2, size)
	# On a small screen the edges give way, so the words stay on it.
	_panel = _buttons[0].merge(_buttons.back()).grow_individual(31 * _scale, 43 * _scale, 31 * _scale, 42 * _scale).intersection(area)
	_canvas.queue_redraw()

func _bar() -> Rect2:
	return Rect2(_buttons[0].position + Vector2(21, 30) * _scale, Vector2(150, 10) * _scale)

func _label(center: Vector2, words: String, ink: Color, title := false, edge := false) -> void:
	var font := UiLook.font as Font if UiLook.font != null else ThemeDB.fallback_font
	var size := roundi(14 * _scale)
	if UiLook.font != null:
		size = UiLook.px_within("text", "가", 1.0, 16) * int(_scale)
	var lines := UiLook.shown(words).split("\n")
	if title:
		var longest := 1.0
		for line: String in lines:
			longest = maxf(longest, font.get_string_size(line, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x)
		size *= maxi(1, floori(_scale * minf(_title.size.x / _scale / longest, minf(30.0 if lines.size() > 1 else 48.0, (_title.size.y / _scale + 4) / lines.size() - 4) / size)))
	var step := size + 4 * _scale if title else 18 * _scale
	center.y -= (lines.size() - 1) * step / 2
	for line: String in lines:
		var width := font.get_string_size(line, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x
		var baseline := (font.get_ascent(size) - font.get_descent(size)) / 2
		var at := center + Vector2(-width / 2, baseline)
		if title or edge:
			for delta in UiLook.AROUND:
				_canvas.draw_string(font, at.round() + delta * _scale, line, HORIZONTAL_ALIGNMENT_LEFT, -1, size, Color("#160f27"))
		if title:
			_canvas.draw_string(font, at.round() + Vector2(0, 2 * _scale), line, HORIZONTAL_ALIGNMENT_LEFT, -1, size, Color("#ae563e"))
		_canvas.draw_string(font, at.round(), line, HORIZONTAL_ALIGNMENT_LEFT, -1, size, ink)
		center.y += step

func _box(slot: String, rect: Rect2, state := "normal") -> Color:
	if UiLook.has(slot):
		UiLook.draw_box(_canvas, slot, rect, _scale, state)
		return UiLook.ink(slot, state)
	var on := state != "normal"
	var bg := Color("#2c2438") if slot == "end" else Color("#374572")
	if on:
		bg = Color("#ff954f") if state == "pressed" else Color("#ffcb61")
	_canvas.draw_rect(rect, Color("#1a1423"))
	_canvas.draw_rect(rect.grow(-_scale), Color("#b89a83") if slot == "end" else bg.lightened(0.4))
	_canvas.draw_rect(rect.grow(-2 * _scale), bg)
	return UiLook.DARK_INK if on else UiLook.LIGHT_INK

func _pointer(rect: Rect2, ink: Color) -> void:
	var tip := Vector2(rect.position.x - 6 * _scale, rect.get_center().y)
	var look: Script = UiLook
	if UiLook.has("pointer"):
		var picture: Texture2D = look.picture("pointer")
		if picture != null:
			var size := picture.get_size() * _scale
			_canvas.draw_texture_rect(picture, Rect2((tip - Vector2(size.x, size.y / 2)).floor(), size), false)
			return
	for j in 7:
		_canvas.draw_rect(Rect2(tip - Vector2(j, j) * _scale, Vector2(1, 2 * j + 1) * _scale), ink)

## Keep words together when both halves still fit.
static func _wrap(text: String, limit: int) -> String:
	if text.length() <= limit:
		return text
	var cut := ceili(text.length() / 2.0)
	var best := limit + 1
	for i in range(1, text.length()):
		if text[i] == " " and i <= limit and text.length() - i - 1 <= limit and absi(2 * i + 1 - text.length()) < best:
			cut = i
			best = absi(2 * i + 1 - text.length())
	return text.left(cut).strip_edges() + "\n" + text.substr(cut).strip_edges()

func _fit(texture: Texture2D, area: Rect2) -> void:
	var ratio := area.size / texture.get_size()
	var size := (texture.get_size() * minf(ratio.x, ratio.y)).round()
	_canvas.draw_texture_rect(texture, Rect2((area.get_center() - size / 2).floor(), size), false)

func _fill(texture: Texture2D, area: Rect2) -> void:
	var ratio := area.size / texture.get_size()
	var part := area.size / maxf(ratio.x, ratio.y)
	_canvas.draw_texture_rect_region(texture, area, Rect2((texture.get_size() - part) / 2, part), Color(0.45, 0.45, 0.45))

func _draw_start() -> void:
	if _logo != null:
		_fit(_logo, _title)
	else:
		_label(_title.get_center(), _wrap(_start.title, 11), Color("#fff1b3"), true)
	var bottom := _buttons.back().end.y as float
	var below := (_area.end.y - bottom) / _scale
	if below >= 16:
		_label(Vector2(_title.get_center().x, bottom + minf(20 if _play.contains("\n") else 27, below / 2) * _scale), "↑↓ 고르기 · Enter 결정", UiLook.LIGHT_INK, false, true)

func _draw_panel() -> Color:
	var panel := _panel
	var above := _buttons[0].position.y - panel.position.y
	var below: float = panel.end.y - _buttons.back().end.y
	var ink := _box("end", panel)
	var cx := panel.get_center().x
	var cy := panel.position.y + above * 24 / 43
	var accent := Color("#ffe19d") if ink == UiLook.LIGHT_INK else ink
	var titled := above >= 16 * _scale
	if titled:
		_label(Vector2(cx, cy), "설정" if _settings else "일시정지", accent)
	for side: int in [-1, 1] if titled else []:
		var x := cx + side * (31 if _settings else 46) * _scale
		_canvas.draw_rect(Rect2(x - 2 * _scale, cy, 5 * _scale, _scale), accent)
		_canvas.draw_rect(Rect2(x, cy - 2 * _scale, _scale, 5 * _scale), accent)
		var edge := cx + side * (panel.size.x / 2 - 18 * _scale)
		var from: float = x + side * 7 * _scale
		_canvas.draw_rect(Rect2(minf(from, edge), cy, absf(edge - from), _scale), Color(ink, 0.4))
	if below >= 16 * _scale:
		_label(Vector2(cx, panel.end.y - below * 22 / 42), "←→ 조절 · Esc 뒤로" if _settings else "↑↓ 고르기 · Enter 결정", ink)
	return ink

func _draw_menu() -> void:
	var view := _canvas.get_viewport_rect()
	if _background != null:
		_canvas.draw_rect(view, Color("#13112b"))
		# As large as the room and the words. The same picture, larger and darker, fills what is left of both.
		_fill(_background, view)
		_fill(_background, _area)
		_fit(_background, _area)
	if _background == null or _settings:
		_canvas.draw_rect(view, Color(0.02, 0.03, 0.11, 0.64))
	var ink := UiLook.LIGHT_INK
	var labels := SETTINGS if _settings else PAUSE
	if _starting and not _settings:
		_draw_start()
		labels = [_play, "설정", "끝내기"]
	else:
		ink = _draw_panel()
	for i in _buttons.size():
		var rect := _buttons[i]
		var center := rect.get_center()
		var chosen := _selected == i
		var state := ("pressed" if _pressed == i else "hover") if chosen else "normal"
		var color := _box("again", rect, state)
		if chosen:
			_pointer(rect, ink)
		if _settings and i == 0:
			_label(center + Vector2(-44, -12) * _scale, SETTINGS[0], color)
			_label(center + Vector2(61, -12) * _scale, "%d%%" % (_volume * 10), color)
			var bar := _bar()
			for j in 10:
				var step := Rect2(bar.position + Vector2(15 * j, 0) * _scale, Vector2(13, 10) * _scale)
				if j < _volume:
					_canvas.draw_rect(step, color)
				else:
					_canvas.draw_rect(step.grow(-_scale / 2), color, false, _scale)
			for side: int in [-1, 1]:
				for j in 5:
					var tip := center + Vector2((86 - j) * side, 8 - j) * _scale
					_canvas.draw_rect(Rect2(tip, Vector2(1, 2 * j + 1) * _scale), color)
		elif _settings and i == 1:
			_label(center - Vector2(28, 0) * _scale, SETTINGS[1], color)
			_canvas.draw_rect(Rect2(center + Vector2(36, -14) * _scale, Vector2(1, 28) * _scale), Color(color, 0.45))
			_label(center + Vector2(61, 0) * _scale, "켬" if _feel.less else "끔", color)
		else:
			_label(center, labels[i], color)
