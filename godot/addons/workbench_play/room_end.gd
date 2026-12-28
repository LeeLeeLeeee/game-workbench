extends Node
## The end of the game: a door (map.json exits[].end) or one placed enemy (actors[].end) calls win(), or the hero reaches
## the room's goal with enough items if it asks for any. During arrival the room stands still until the picture,
## effect and sound finish. A linked door then takes the hero to the next room. Otherwise the screen
## goes dark with one large line and 「처음부터 다시」, and the game stands still. The line is workbench-screen.json end.text.
## A game with its own end screen listens to ended, hides `screen` and calls start_over(). Its nodes need
## PROCESS_MODE_ALWAYS, as the tree is paused.

const PixelScreen = preload("pixel_screen.gd")
const UiLook = preload("ui_look.gd")
const RoomEffects = preload("room_effects.gd")
const SoundBox = preload("sound_box.gd")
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
## {item, count, area: cells [x, y, width, height], prop: its order, sound, collectedSound (room_objects.gd)}, the last
## three optional; empty without a goal.
var goal := {}
## True while the goal's prop moves or its sound is heard.
var showing := false
## What of the goal's prop and sound cannot be played, in Korean.
var problems: Array[String] = []

var _host: Node2D
var _canvas := Control.new()
var _wait := 0.0
var _age := 0.0
var _was_down := true # A key held since the fight does not count.
var _chosen := false
var _button := Rect2()
var _goal_name := ""
var _goal_short := false # The hero is there without enough.
var _motion: Node
var _sound: AudioStreamPlayer
var _effect: Tween
var _continue: Callable

func setup(host: Node2D, layout: Dictionary, has_task := false) -> void:
	_host = host
	text = layout.get("end", {}).get("text", "목표를 이뤘습니다" if has_task else DEFAULT_TEXT)
	process_mode = Node.PROCESS_MODE_ALWAYS
	screen.layer = 101 # Over room_talk.gd.
	screen.hide()
	add_child(screen)
	_canvas.set_anchors_preset(Control.PRESET_FULL_RECT)
	_canvas.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_canvas.draw.connect(_draw_end)
	screen.add_child(_canvas)

## After room_objects.gd placed the room's items.
func set_goal(value: Variant) -> void:
	if not value is Dictionary or not value.has_all(["item", "count", "area"]):
		return
	goal = value
	if goal.item != null:
		var file := str(_host.objects.registered_item(goal.item).get("file", ""))
		var registered: Variant = _host.room._read(file.get_base_dir().path_join("asset.json")).get("displayName")
		_goal_name = registered if registered is String and not registered.strip_edges().is_empty() else "모을 것"
	_prepare(goal)

func _prepare(spec: Dictionary) -> void:
	if spec.has("prop") and not spec.has("state"):
		_motion = _host.objects.prop_animation(int(spec.prop))
		if _motion == null:
			problems.append("성공 연출의 소품 동작을 읽지 못해 빼고 진행합니다")
	if spec.has("sound"):
		var heard: Dictionary = SoundBox.of(_host.get_viewport()).next(str(spec.sound))
		if heard.is_empty() or heard.stream == null:
			problems.append("성공 연출의 소리를 읽지 못해 빼고 진행합니다")
		else:
			_sound = AudioStreamPlayer.new()
			_sound.stream = once(heard.stream)
			_sound.pitch_scale = heard.pitch
			add_child(_sound)
	for problem in problems:
		push_warning(problem)

## A copy that stops at its end: a file imported to repeat would never finish.
static func once(stream: AudioStream) -> AudioStream:
	var copy: AudioStream = stream.duplicate()
	if copy is AudioStreamWAV:
		copy.loop_mode = AudioStreamWAV.LOOP_DISABLED
	elif "loop" in copy:
		copy.set("loop", false)
	return copy

## The goal's lines under the info lines (room_objects.gd).
func goal_lines(show_count := true) -> Array[String]:
	if goal.item == null: return []
	var have := mini(_host.links.item_count(goal.item), int(goal.count))
	var lines: Array[String] = []
	if show_count:
		lines.append("%s %d/%d" % [_goal_name, have, int(goal.count)])
	if _goal_short:
		lines.append("%s %d개가 더 필요합니다" % [_goal_name, int(goal.count) - have])
	return lines

func _physics_process(_delta: float) -> void:
	if goal.is_empty() or won or get_tree().paused or _host.life.down or _host.life.get("sinking") == true or not is_instance_valid(_host.player):
		return
	# The room editor finds the hero's cell the same way: on a floor seen from the side it is the open cell above.
	var feet: Vector2 = _host.player.position - Vector2(0, 0.5 if _host.room.view == "side" else 0.0)
	var cell: Vector2i = _host.room.cell_at(feet)
	var inside := Rect2i(int(goal.area[0]), int(goal.area[1]), int(goal.area[2]), int(goal.area[3])).has_point(cell)
	var enough: bool = goal.item == null or _host.links.item_count(goal.item) >= int(goal.count)
	if _goal_short != (inside and not enough):
		_goal_short = not _goal_short
		_host.objects._show()
	if not inside or not enough:
		return
	# Wait for landing above a floor or shelf. A goal in open air can still be reached by jumping.
	if _host.side_body != null and not _host.side_body.on_floor and _host.room.pass_at(cell + Vector2i.DOWN) in ["block", "platform"]:
		return
	var center := Vector2i(int(goal.area[0]) + floori(float(goal.area[2]) / 2), int(goal.area[1]) + floori(float(goal.area[3]) / 2))
	_arrive(goal, center)

## Called only for a usable exit, after its destination has been checked.
func leave(exit: Dictionary, follow := Callable()) -> void:
	if won or showing or _host.life.down: return
	if _motion != null:
		_motion.free()
		_motion = null
	if _sound != null:
		_sound.queue_free()
		_sound = null
	_prepare(exit.arrival)
	_continue = follow
	_arrive(exit.arrival, Vector2i(exit.cell[0], exit.cell[1]))

## A tween's callback can land one frame after the lid closes, even with the same duration.
func _hide_at_cut(hero: Node2D, ms: int) -> bool:
	if _motion == null:
		return false
	var end := 0
	for index in _motion.durations.size():
		end += int(_motion.durations[index])
		if end != ms:
			continue
		_motion.cut_ended.connect(func(cut: int) -> void:
			if cut == index:
				hero.hide())
		return true
	return false

func _arrive(spec: Dictionary, cell: Vector2i) -> void:
	won = not _continue.is_valid()
	showing = true
	get_tree().paused = true
	_host.life._show_picture(true) # Not in the middle of a blink.
	var room: Node2D = _host.room
	var spot: Vector2 = room.cell_center(cell)
	spot.y -= room.height_at(spot)
	var at := room.to_global(spot)
	var prop: Sprite2D = _host.objects._prop(int(spec.get("prop", -1)))
	if prop != null:
		if spec.has("state"):
			room.show_prop_state(int(str(prop.name).trim_prefix("Prop")), spec.state)
			_wait = 0.45
		at = prop.to_global(prop.get_rect().get_center())
	if spec.get("hide", false):
		var hero: Node2D = _host.player
		var ms := int(spec.get("hideMs", 250))
		var seconds := ms / 1000.0
		var enter := create_tween().set_parallel()
		enter.tween_property(hero, "global_position", at, seconds)
		enter.tween_property(hero, "scale", Vector2(0.01, 0.01), seconds)
		if not _hide_at_cut(hero, ms):
			enter.chain().tween_callback(hero.hide)
		_wait = seconds + 0.2
	if won and spec.has("showMs"):
		var duration := float(spec.showMs) / 1000.0
		_wait = maxf(_wait, duration)
		if _host.footpath != null:
			_host.footpath.shine(duration)
	if spec.has("effect"):
		_effect = RoomEffects.once(room, spec.effect, at)
		if _effect != null:
			_effect.set_pause_mode(Tween.TWEEN_PAUSE_PROCESS)
	if _motion != null:
		_motion.process_mode = Node.PROCESS_MODE_ALWAYS
		_motion.sprite.texture = _motion.cuts[0]
		_motion.sprite.add_child(_motion)
	if _sound != null:
		_host.objects.hush()
		_sound.play()

## Whether the goal was just reached and has a sound of its own.
func is_heard() -> bool:
	return showing and _sound != null

func _still_showing() -> bool:
	return _wait > 0.0 or (_effect != null and _effect.is_running()) or (_motion != null and _motion.is_processing()) or (_sound != null and _sound.playing)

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
	if shown or showing:
		get_tree().paused = false

func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE and is_instance_valid(_motion) and _motion.get_parent() == null:
		_motion.free() # The goal was not reached.

func _process(delta: float) -> void:
	if showing:
		_wait -= delta
		if _still_showing(): return
		showing = false
		if _continue.is_valid():
			get_tree().paused = false
			_continue.call()
			return
	elif not won or (not shown and get_tree().paused):
		return
	if not shown:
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
	var panel := UiLook.has("end")
	var padding := (UiLook.edge("end") + 10.0) * units if panel else 0.0
	var room := area.size.x - 2.0 * (MARGIN * units + padding) # One line, however long.
	var font := _font()
	var size: int
	if UiLook.font != null:
		size = UiLook.px_within("end", text, units, room)
	else:
		var usual := FONT_SIZE * units
		size = floori(usual * minf(1.0, room / font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, roundi(usual)).x))
	var again := roundi((UiLook.px("text") if UiLook.font != null else AGAIN_SIZE) * units)
	var title_at := area.get_center() - Vector2(0, 8.0 * units)
	var again_at := area.get_center() + Vector2(0, 32.0 * units)
	var button := _again_box(again_at, again, units) if UiLook.has("again") else Rect2()
	if panel:
		var bottom := maxf(again_at.y + font.get_descent(again), button.end.y)
		var width := maxf(_width(text, size), maxf(_width(AGAIN, again), button.size.x)) + 2.0 * padding
		var top := title_at.y - font.get_ascent(size) - padding
		UiLook.draw_box(_canvas, "end", _on_dots(Rect2(area.get_center().x - width / 2.0, top, width, bottom + padding - top), area, units), units, "normal", seen)
	_line(text, title_at, size, units, seen, Color.WHITE if not panel else UiLook.ink("end"), not panel)
	if UiLook.has("again"):
		_button = _on_dots(button, area, units)
		var held := _was_down and _age >= DARK_SECONDS
		var state := "pressed" if held else "hover" if _button.has_point(_canvas.get_local_mouse_position()) else "normal"
		UiLook.draw_box(_canvas, "again", _button, units, state, seen)
		_line(AGAIN, again_at, again, units, seen, UiLook.ink("again", state), false)
		return
	_button = _line(AGAIN, again_at, again, units, seen, Color.WHITE if not panel else UiLook.ink("end"), not panel)
	var tip := Vector2(_button.position.x - 6.0 * units, _button.get_center().y)
	_canvas.draw_colored_polygon([tip, tip + Vector2(-5, -4) * units, tip + Vector2(-5, 4) * units], Color(Color.WHITE if not panel else UiLook.ink("end"), seen))
	_button = _button.grow(8.0 * units)

func _font() -> Font:
	return UiLook.font if UiLook.font != null else ThemeDB.fallback_font

func _width(words: String, font_size: int) -> float:
	return _font().get_string_size(UiLook.shown(words), HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x

## The drawn button around its words, whose baseline is centred on `at`.
func _again_box(at: Vector2, font_size: int, units: float) -> Rect2:
	var edge := UiLook.edge("again") * units
	var words := Vector2(_width(AGAIN, font_size), _font().get_ascent(font_size) + _font().get_descent(font_size))
	return Rect2(at - Vector2(words.x / 2.0, _font().get_ascent(font_size)), words).grow_individual(edge + 6.0 * units, edge, edge + 6.0 * units, edge)

## Whole dots of the game, counted from its corner.
static func _on_dots(box: Rect2, area: Rect2, units: float) -> Rect2:
	return Rect2(area.position + ((box.position - area.position) / units).floor() * units, (box.size / units).ceil() * units)

## Centred on `at`, which is its baseline. Returns the box around the words.
func _line(words: String, at: Vector2, font_size: int, units: float, seen: float, color := Color.WHITE, outline := true) -> Rect2:
	var width := _width(words, font_size)
	var from := (at - Vector2(width / 2.0, 0)).round()
	var shade := Color(color, seen)
	if UiLook.font != null:
		UiLook.words(_canvas, from, words, font_size, shade, units if outline else 0.0)
	else:
		if outline:
			_canvas.draw_string_outline(_font(), from, words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size, roundi(OUTLINE * units), Color(0, 0, 0, seen * 0.85))
		_canvas.draw_string(_font(), from, words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size, shade)
	return Rect2(from - Vector2(0, font_size * 0.8), Vector2(width, font_size))
