extends Node
## Talking to a character of the room (map.json actors[].talk). ↑ or Z beside the character opens the box, the same
## keys go on, and the last line closes it. The game stands still meanwhile: the hero, enemies, shots and swings.
## The box goes over the health and other lines, on the side of the screen with more room above or below the hero and speaker.

## Nobody is left to talk to, so the keys line stops offering it.
signal hint_changed

const Assets = preload("assets.gd")
const CharacterShadow = preload("character_shadow.gd")
const PixelScreen = preload("pixel_screen.gd")
const UiLook = preload("ui_look.gd")

const PORTRAIT_API := 1
const BUBBLE_API := 1
const AFTER_API := 1
const BODY_API := 1
const IDLE_API := 1
const PAPER := Color("#fff3d9")
const BORDER := Color("#251d33")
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
var _speaker_rect: Rect2
## The same without the empty rows of its picture, and as narrow as its body allows around the same middle, for the bubble.
var _speaker_body: Rect2
var _standing_body: Rect2
var _hero := {}
var _speaker := {}
var _travel: Node
var _after := {}
var _poses: Array[Pose] = []
var _posed_at := 0 # The frame the poses began in.
var _speakers: Array[Dictionary] = []
var _faces := {}
var _smooth_faces := {}
var _portrait_cuts: Array[Texture2D] = []
var _smooth_face: Sprite2D
var _portraits := {}
var _actor := {}
var _left := true
var _large := false
var _texture: Texture2D
var _expression := ""
var _row := 0
var _bubble := false
var _below := false
var _side := 0
var _tail := Rect2()
var _frame := 0
var _hold := 0
var _elapsed := 0.0
var _durations := []
var _talk: Dictionary = {}
var _index := 0
var _was_down := false
var _closing := false
var _layer: CanvasLayer
var _box: Control
var _label: Label
var _area := Rect2()
var _units := 1.0

# An independent picture clock. Never tick the player's movement, attacks or sounds during a pause.
class Pose extends "character_motion.gd":
	const PROPERTIES := ["texture", "hframes", "vframes", "frame", "region_enabled", "region_rect", "offset", "flip_h"]
	const MARKS := [&"workbench_original", &"workbench_motion", &"workbench_cut", &"workbench_lift"]
	var saved := {}
	var repeat_idle := true

	func begin(person: Dictionary, other: Sprite2D, action: String, view: String, phase := 0.0) -> bool:
		var sprite: Sprite2D = person.sprite
		setup(sprite, person.file.get_base_dir().path_join("asset.json"), {"side": view == "side", "roomFeet": person.room_feet})
		var way := other.global_position - sprite.global_position if other != null else Vector2.ZERO
		# Keep both faces visible for nearly level conversations, as in talkDirection.
		if view == "quarter" and absf(way.y) <= absf(way.x) * 0.25:
			way.y = absf(way.x) * 0.5
		var sheet := _pick(action, way)
		if sheet.is_empty():
			return false
		_anchor = person.anchor
		_anchor_width = person.width
		for key in PROPERTIES:
			saved[key] = sprite.get(key)
		for key in MARKS:
			if sprite.has_meta(key):
				saved[key] = sprite.get_meta(key)
		_select(sheet, true)
		_ms = phase * sheet.total
		_timed_frame(false)
		_carry()
		return true

	# What it holds (held.gd) and its shadow stand still with the game, so they follow the pose from here.
	func _carry() -> void:
		carry(_sprite)

	static func carry(sprite: Sprite2D) -> void:
		for held: Variant in sprite.get_meta(&"workbench_held", []):
			if is_instance_valid(held):
				held._process(0.0)
		var shadow := sprite.get_node_or_null("Shadow") as CharacterShadow
		if shadow != null and shadow.is_processing():
			shadow.match_pose()

	# Only idles join the tree. The dialogue poses advance separately while it is paused.
	func _process(delta: float) -> void:
		_ms += delta * 1000.0
		_timed_frame(repeat_idle)

	# Measure the entire action once, including jumps, so the tail stays clear and still.
	func painted_top(fallback: float) -> float:
		var size := Vector2i(_sheet.size)
		var top := size.y
		for cut: Texture2D in _sheet.cuts:
			var rect := cut.get_image().get_used_rect()
			if rect.has_area():
				top = mini(top, rect.position.y)
		if _sheet.cuts.is_empty():
			var image: Image = _sheet.texture.get_image()
			if image.is_compressed():
				image.decompress()
			for row in _sheet.rows:
				var count := mini(_sheet.columns, _sheet.count - row * _sheet.columns)
				if count <= 0:
					break
				var strip := image if _sheet.rows == 1 and count == _sheet.columns else image.get_region(Rect2i(0, row * size.y, count * size.x, size.y))
				var rect := strip.get_used_rect()
				if rect.has_area():
					top = mini(top, rect.position.y)
		if top == size.y:
			return fallback
		return _sprite.to_global(_sprite.get_rect().position + Vector2(0, top)).y

	func advance(delta: float) -> void:
		if _ms >= _sheet.total:
			return
		_ms += delta * 1000.0
		_timed_frame(false)
		_carry()

	func restore() -> void:
		if not is_instance_valid(_sprite):
			return
		for key in PROPERTIES:
			_sprite.set(key, saved[key])
		for key in MARKS:
			if saved.has(key):
				_sprite.set_meta(key, saved[key])
			else:
				_sprite.remove_meta(key)
		_carry()

## picture and top: the hero's Sprite2D and how far above its feet the painted body starts.
func setup(host: Node2D, placed: Array, assets: Dictionary, picture: Sprite2D, top: float, memory := {}, travel: Node = null) -> void:
	_host = host
	_picture = picture
	_hero_top = top
	_travel = travel
	for actor: Dictionary in placed:
		var action: String = actor.mark.get("idleMotion", "")
		if actor.sprite != picture and action.is_empty() and not actor.mark.get("talk") is Dictionary:
			continue
		var body: Dictionary = assets.get(actor.mark.get("asset", ""), {})
		var person := {"sprite": actor.sprite, "file": body.get("file", ""), "width": body.get("size", [0])[0],
			"anchor": actor.get("anchor", Vector2.ZERO), "room_feet": actor.get("room_feet", false)}
		if actor.sprite == picture:
			_hero = person
			person.asset = actor.mark.asset
			person.state = memory.get_or_add("heroes", {}).get_or_add(person.asset, {})
			if travel != null and not person.state.is_empty():
				travel.change_travel(person.state)
			continue
		var state: Dictionary = memory.get_or_add("speakers", {}).get_or_add(actor.get("id", str(actor.sprite.get_instance_id())), {})
		person.state = state
		var resumed: bool = state.has("idle") and _idle(person, state.idle)
		if resumed and not person.idle.repeat_idle: # It was done once already, before the hero left.
			person.idle._process(person.idle._sheet.total / 1000.0)
		if not resumed and not action.is_empty():
			_idle(person, action, int(actor.mark.get("idleOrder", 0)))
		if picture == null or not actor.mark.get("talk") is Dictionary:
			continue
		var talk: Dictionary = actor.mark.talk
		person.talk = talk
		if state.get("done", false) and talk.get("again") is String and talk.again == "off":
			continue
		_speakers.append(person)
		var asset: Dictionary = assets.get(talk.get("face", ""), {})
		if asset.is_empty() or _faces.has(talk.face) or _portraits.has(talk.face):
			continue
		var path: String = asset.file.get_base_dir().path_join("asset.json")
		if FileAccess.file_exists(path):
			asset = asset.duplicate()
			asset.display = Assets.read(path).get("display")
		if asset.has("portrait"):
			_portraits[talk.face] = asset
			continue
		var smooth: bool = asset.get("display") == "smooth"
		var face := _face(asset.file, asset.size, smooth)
		if face == null:
			continue
		if smooth:
			_smooth_faces[talk.face] = true
		_faces[talk.face] = face
	if travel != null and not _hero.is_empty():
		travel.warm(_later_motions())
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
	# A separate sampler keeps the dialogue frame and lettering pixel sharp.
	_smooth_face = Sprite2D.new()
	_smooth_face.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	_smooth_face.centered = false
	_smooth_face.region_enabled = true
	_smooth_face.region_filter_clip_enabled = true
	_box.add_child(_smooth_face)

## What the hero stands and walks in from here on, or can after a line of this room.
func _later_motions() -> Array:
	var names: Array = _hero.state.values()
	for speaker in _speakers:
		for row: Dictionary in speaker.talk.get("lineMotions", []):
			var change: Dictionary = row.get("after", {}).get("hero", {})
			if change.get("asset") == _hero.asset:
				names.append_array([change.get("idle", ""), change.get("move", "")])
	return names.filter(func(name: String) -> bool: return name != "")

func _idle(person: Dictionary, action: String, placed_order := -1) -> bool:
	var idle := Pose.new()
	# Placed idles always loop at their golden-angle offset. A new idle follows the action's own clock.
	var phase := fmod(maxi(0, placed_order) * 0.38196601125, 1.0)
	# Keep the reach of the standing sprite even when its idle picture is wider.
	var rest: Rect2 = person.sprite.get_rect()
	if not idle.begin(person, null, action, _host.room.view, phase):
		idle.free()
		return false
	idle.repeat_idle = placed_order >= 0 or bool(idle._sheet.loop)
	if person.has("idle"):
		person.idle.free()
	person.get_or_add("rest", rest)
	person.idle = idle
	idle.process_mode = Node.PROCESS_MODE_PAUSABLE
	person.sprite.add_child(idle)
	return true

func _exit_tree() -> void:
	_restore_bodies()
	if not _talk.is_empty():
		get_tree().paused = false

## The head and shoulders: a square from the top of the painted picture.
static func _face(file: String, size: Array, smooth: bool) -> Texture2D:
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
	var cut := image.get_region(Rect2i(left, body.position.y, side, side))
	if smooth:
		cut.generate_mipmaps()
	return ImageTexture.create_from_image(cut)

# Both, because either can be the first to see a press.
func _physics_process(_delta: float) -> void:
	_read_keys()

func _process(delta: float) -> void:
	_read_keys()
	if _talk.is_empty() or _closing:
		return
	if _screen() != _area:
		_lay_out()
	# Reading big pictures can take longer than a cut. That time is in the next frame's delta, so the poses go on after it.
	if Engine.get_process_frames() > _posed_at + 1:
		for pose in _poses:
			pose.advance(delta)
	if _frame >= _hold:
		return
	_elapsed += delta * 1000.0
	while _frame < _hold and _elapsed >= _durations[_frame]:
		_elapsed -= _durations[_frame]
		_frame += 1
		_box.queue_redraw()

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
		if _bubble:
			_lay_out()
		else:
			_box.queue_redraw()
	else:
		_advance_line()

func _advance_line() -> void:
	_restore_bodies()
	if _after.has("hero") and _travel != null and _after.hero.asset == _hero.asset:
		_travel.change_travel(_after.hero, _hero.state)
		if is_instance_valid(_picture):
			Pose.carry(_picture)
	if _after.has("speakerIdle") and is_instance_valid(_speaker.sprite) and _idle(_speaker, _after.speakerIdle):
		_speaker.state.idle = _after.speakerIdle
		_standing_body = _body(_speaker.sprite)
		_speaker_rect = _rect(_speaker.sprite)
	if _index + 1 < _talk.lines.size():
		_index += 1
		_show_line()
	else:
		if _talk.has("again"):
			_speaker.state.done = true
			_speaker.state.bubble = _bubble
			if _talk.again is String and _talk.again == "off":
				_speakers.erase(_speaker)
				if _speakers.is_empty():
					hint = ""
					hint_changed.emit()
		line = ""
		_closing = true
		_layer.hide()
		_update_health()
		_show_hints(true)

func _start() -> void:
	if get_tree().paused or not is_instance_valid(_picture) or (_host.life != null and (_host.life.down or _host.life.get("sinking") == true)):
		return
	var reach := float(_host.room.tile_size) / 2.0
	var hero := _rect(_picture)
	var near := _speakers.filter(func(speaker: Dictionary) -> bool:
		if not is_instance_valid(speaker.sprite):
			return false
		var body: Rect2 = speaker.sprite.get_global_transform() * speaker.rest if speaker.has("rest") else _rect(speaker.sprite)
		return hero.intersects(body.grow_individual(reach, 0.0 if _host.room.view == "side" else reach, reach, 0.0 if _host.room.view == "side" else reach)))
	if near.is_empty():
		return
	near.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return a.sprite.global_position.distance_squared_to(_picture.global_position) < b.sprite.global_position.distance_squared_to(_picture.global_position))
	_speaker = near[0]
	_talk = _speaker.talk
	if _speaker.state.get("done", false) and _talk.get("again") is Dictionary:
		var reply: String = _talk.again.line
		_talk = _talk.duplicate()
		_talk.lines = [reply]
		_talk.lineMotions = [{"line": reply, "motion": null, "bubble": _speaker.state.get("bubble", false)}]
	_speaker_rect = _rect(near[0].sprite)
	_standing_body = _body(near[0].sprite)
	_index = 0
	_texture = null
	_portrait_cuts.clear()
	_actor = _portraits.get(_talk.get("face", ""), {})
	_frame = 0
	_hold = 0
	_row = 0
	if not _actor.is_empty():
		var middle := _picture.global_position.lerp(near[0].sprite.global_position, 0.5)
		var view := _picture.get_viewport()
		_left = (view.get_canvas_transform() * middle).x >= view.get_visible_rect().get_center().x
	get_tree().paused = true
	_layer.show()
	_show_hints(false)
	_show_line()

## Keep the space of the hints so the HUD does not move during a talk.
func _show_hints(seen: bool) -> void:
	for label: Label in [_host.info_label, _host.exit_label, _host.get("_guide")]:
		if label != null:
			label.self_modulate.a = 1.0 if seen else 0.0

static func _rect(sprite: Sprite2D) -> Rect2:
	return sprite.get_global_transform() * sprite.get_rect()

static func _body(sprite: Sprite2D) -> Rect2:
	var rect := sprite.get_rect()
	var painted := CharacterShadow.image_of(sprite).get_used_rect()
	if painted.has_area():
		var middle := rect.size.x / 2.0
		var half := maxf(middle - painted.position.x, painted.end.x - middle)
		rect = Rect2(rect.position.x + middle - half, rect.position.y + painted.position.y, half * 2.0, painted.size.y)
	return sprite.get_global_transform() * rect

func _play_body(person: Dictionary, other: Sprite2D, action: String) -> void:
	if action.is_empty() or person.is_empty() or person.file.is_empty():
		return
	var pose := Pose.new()
	if pose.begin(person, other, action, _host.room.view):
		_poses.append(pose)
		if _bubble and person.sprite == _speaker.sprite:
			# Sparks painted far over the head must not carry the bubble away: at most its own height higher.
			var top := maxf(pose.painted_top(_standing_body.position.y), _standing_body.position.y - _standing_body.size.y)
			_speaker_body.position.y = top
			_speaker_body.size.y = _standing_body.end.y - top
	else:
		pose.free()

func _restore_bodies() -> void:
	for pose in _poses:
		pose.restore()
		pose.free()
	_poses.clear()

func _show_line() -> void:
	_after = {}
	_posed_at = Engine.get_process_frames()
	_speaker_body = _standing_body
	line = _talk.lines[_index]
	_label.lines_skipped = 0
	_label.text = line
	_bubble = false
	# Match the next unused sentence, just as talkRows does after edits in older versions.
	var rows: Array = _talk.get("lineMotions", [])
	var name_on_line := ""
	for i in range(_row, rows.size()):
		if rows[i].line == line:
			_row = i + 1
			_after = rows[i].get("after", {})
			_bubble = rows[i].get("bubble", false)
			if is_instance_valid(_speaker.sprite): # It can leave the room while it talks.
				_play_body(_hero, _speaker.sprite, rows[i].get("heroMotion", ""))
				_play_body(_speaker, _picture, rows[i].get("speakerMotion", ""))
			if not _actor.is_empty() and rows[i].motion != null and _actor.motions.has(rows[i].motion):
				name_on_line = rows[i].motion
			break
	if not _actor.is_empty() and not _bubble:
		_set_expression(name_on_line)
	_lay_out()

func _set_expression(name_on_line: String) -> void:
	if _index > 0 and name_on_line == _expression and _texture != null:
		return
	_expression = name_on_line
	var motion: Dictionary = _actor.motions.get(_expression, {})
	_texture = _portrait_texture(motion.get("file", _actor.file))
	if _texture == null and not motion.is_empty():
		motion = {}
		_texture = _portrait_texture(_actor.file)
	_durations = motion.get("durations", [100])
	_portrait_cuts.clear()
	if _texture != null and _actor.get("display") == "smooth":
		_portrait_cuts = Assets.smooth_frames(_texture.get_image(), Vector2i(_actor.size[0], _actor.size[1]), _durations.size())
		if not _portrait_cuts.is_empty():
			_texture = _portrait_cuts[0]
	_hold = int(motion.get("hold", _durations.size() - 1))
	_frame = 0 if _index == 0 else mini(1, _hold)
	_elapsed = 0.0

func _portrait_texture(file: String) -> Texture2D:
	if ResourceLoader.exists(file, "Texture2D"):
		return load(file) as Texture2D
	if not FileAccess.file_exists(file):
		return null
	var image := Image.load_from_file(file)
	return null if image == null or image.is_empty() else ImageTexture.create_from_image(image)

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
	_units = screen.ui_units() if screen != null else float(PixelScreen.hud_units(get_viewport()))
	var seen := _picture.get_viewport().get_canvas_transform()
	var speaker := seen * _speaker_rect
	var feet := maxf((seen * _picture.global_position).y, speaker.end.y)
	var top := minf((seen * (_picture.global_position + Vector2(0, _hero_top))).y, speaker.position.y)
	if screen != null:
		feet = _area.position.y + feet * screen.units()
		top = _area.position.y + top * screen.units()
	var above := top - _area.position.y
	var below := _area.end.y - feet
	var margin := MARGIN * _units
	var padding := _padding()
	var side := _face_side()
	var fixed_height := 0.0
	if _texture != null:
		var size := _area.size / _units
		var face: Array = _actor.portrait.face
		_large = _talk.get("portrait", "large" if size.x >= 480 and size.y >= 270 else "box") == "large"
		padding = PADDING * _units
		side = 0.0 if _large else face[2] * _units
		fixed_height = (52.0 if _large else maxf(52.0, face[3] + 2.0 * PADDING)) * _units
	var width := minf(_area.size.x - margin * 2.0, MAX_WIDTH * _units)
	var font_size := roundi(FONT_SIZE * _units)
	if UiLook.font != null:
		font_size = roundi(UiLook.px("talk") * _units)
		_label.add_theme_font_override("font", UiLook.font)
	_label.add_theme_font_size_override("font_size", font_size)
	_label.add_theme_constant_override("line_spacing", roundi(LINE_GAP * _units))
	var row := _label.get_theme_font("font").get_height(font_size) + LINE_GAP * _units
	_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER if _bubble else HORIZONTAL_ALIGNMENT_LEFT
	_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER if _bubble else VERTICAL_ALIGNMENT_TOP
	_label.add_theme_color_override("font_color", _bubble_ink() if _bubble else _ink())
	if _bubble:
		speaker = seen * _speaker_body
		if screen != null:
			speaker = Rect2(_area.position + speaker.position * screen.units(), speaker.size * screen.units())
		_lay_out_bubble(speaker, row, font_size)
		_update_health()
		return
	var left := padding + (side + padding if side > 0.0 else 0.0)
	_label.position = Vector2(left, padding)
	_label.lines_skipped = 0
	var available := fixed_height if fixed_height > 0.0 else maxf(above, below) - margin * 2.0
	_label.max_lines_visible = clampi(floori((available - padding * 2.0) / row), 1, MAX_LINES)
	_label.size = Vector2(width - left - padding * 2.0, 0)
	if UiLook.font != null:
		_label.text = UiLook.wrapped(line, font_size, _label.size.x)
	var rows := clampi(_label.get_line_count(), 1, _label.max_lines_visible)
	_label.size.y = rows * row
	_box.size = Vector2(width, fixed_height if fixed_height > 0.0 else maxf(rows * row, side) + padding * 2.0)
	if UiLook.has("talk"):
		_box.size = (_box.size / _units).ceil() * _units
	_box.position = Vector2(_area.position.x + (_area.size.x - width) / 2.0,
		_area.position.y + margin if above > below and (_texture == null or not _large) else _area.end.y - margin - _box.size.y).round()
	_update_health()
	_box.queue_redraw()

# Dialogue is in window pixels. The HUD lives inside the game viewport.
func _update_health() -> void:
	var hud = _host.get("screen_hud")
	if hud == null or not hud.layout.has("hideHealthInTalk"):
		return
	if _closing or _bubble or not get_tree().paused:
		hud.set_talk_box(Rect2())
		return
	var screen: PixelScreen = _host.pixel_screen
	var zoom := screen.units() if screen != null else 1.0
	hud.set_talk_box(Rect2((_box.position - _area.position) / zoom, _box.size / zoom))

func _portrait_position() -> Vector2:
	if not _large:
		return Vector2.ONE * PADDING
	var origin := (_box.position - _area.position) / _units
	var face: Array = _actor.portrait.face
	var top := minf(origin.y - face[1] - face[3], maxf(0.0, origin.y - _actor.portrait.bottom - 1))
	return Vector2(0.0 if _left else _area.size.x / _units - _actor.size[0], top) - origin

func _draw_portrait() -> void:
	var face: Array = _actor.portrait.face
	var source := Rect2(0, 0, _actor.size[0], _actor.size[1]) if _large else Rect2(face[0], face[1], face[2], face[3])
	if _portrait_cuts.is_empty():
		source.position.x += _frame * _actor.size[0]
	var pos := _portrait_position()
	var flip: bool = _actor.portrait.facing == ("left" if not _large or _left else "right")
	var screen := Rect2((_area.position - _box.position) / _units, _area.size / _units)
	var visible := Rect2(pos, source.size).intersection(screen)
	if not visible.has_area():
		return
	var offset := visible.position - pos
	if flip:
		offset.x = source.size.x - visible.size.x - offset.x
	source = Rect2(source.position + offset, visible.size)
	pos = visible.position
	if not _portrait_cuts.is_empty():
		_show_face(_portrait_cuts[_frame], source, pos * _units, _units, flip, _large)
		return
	if flip:
		pos.x += source.size.x
	_box.draw_set_transform(pos * _units, 0, Vector2(-1 if flip else 1, 1) * _units)
	_box.draw_texture_rect_region(_texture, Rect2(Vector2.ZERO, source.size), source)
	_box.draw_set_transform(Vector2.ZERO)

func _bubble_ink() -> Color:
	return UiLook.ink("bubble") if UiLook.has("bubble") else UiLook.DARK_INK

func _lay_out_bubble(speaker: Rect2, row: float, font_size: int) -> void:
	var margin := 4.0 * _units
	var width := minf(_area.size.x - 2.0 * margin, 184.0 * _units)
	var edge := UiLook.edge("bubble") if UiLook.has("bubble") else 0.0
	var padding := maxf(PADDING, edge + 3.0) * _units
	# Reserve the arrow's width on both sides, so the words stay centred.
	var sides := 2.0 * (padding + 8.0 * _units)
	var tail := UiLook.has("bubble")
	_tail.size = (UiLook.picture_size("bubble") if tail else Vector2(18, 12)) * _units
	var overlap := UiLook.tail_overlap(_units) if tail else 4.0 * _units
	var gap := _tail.size.y - overlap + 3.0 * _units
	var above := speaker.position.y - _area.position.y - margin - gap
	var under := _area.end.y - speaker.end.y - margin - gap
	var space := maxf(above, under)
	var one := ceilf((row + padding * 2.0) / _units) * _units
	var two := ceilf((row * 2.0 + padding * 2.0) / _units) * _units
	_label.max_lines_visible = 2 if space >= two else 1
	var west := speaker.position.x - _area.position.x
	var east := _area.end.x - speaker.end.x
	var across := maxf(west, east) - margin - gap
	_side = 0
	if space < one and across >= maxf(64.0 * _units, sides + font_size):
		_side = 1 if east >= west else -1
		width = minf(width, floorf(across / _units) * _units)
	_label.size = Vector2(width - sides, 0)
	if UiLook.font != null:
		_label.text = UiLook.wrapped(line, font_size, _label.size.x)
	# A larger window can leave fewer lines than were already read.
	_label.lines_skipped = mini(_label.lines_skipped, maxi(0, _label.get_line_count() - 1))
	# Keep the wrap width fixed. Only the paper shrinks to the lines on this page.
	var longest := 0.0
	var spans := {}
	for i in _label.text.length():
		var at := _label.get_character_bounds(i) # Empty on the other pages.
		if at.has_area() and _label.text[i] != " ":
			var span: Vector2 = spans.get(at.position.y, Vector2(at.position.x, at.end.x))
			span = Vector2(minf(span.x, at.position.x), maxf(span.y, at.end.x))
			spans[at.position.y] = span
			longest = maxf(longest, span.y - span.x)
	width = minf(width, maxf(64.0 * _units, ceilf(longest / _units) * _units + sides))
	_label.position = Vector2((width - _label.size.x) / 2.0, padding)
	_label.size.y = clampi(_label.get_line_count(), 1, _label.max_lines_visible) * row
	_box.size = Vector2(width, ceilf((_label.size.y + padding * 2.0) / _units) * _units)
	_below = _side == 0 and above < _box.size.y and under > above
	var pos := speaker.get_center() - _box.size / 2.0
	if _side != 0:
		pos.x += _side * (speaker.size.x / 2.0 + gap + width / 2.0)
	else:
		pos.y = speaker.end.y + gap if _below else speaker.position.y - gap - _box.size.y
	_box.position = pos.clamp(_area.position + Vector2.ONE * margin, _area.end - _box.size - Vector2.ONE * margin).round()
	var inset := maxf(4.0, edge) * _units
	var target := speaker.get_center() - _box.position
	var paper := _box.size
	if _side != 0:
		target.x = target.y if _side > 0 else _box.size.y - target.y
		paper = Vector2(_box.size.y, width)
	_tail.position = Vector2(clampf(roundf(target.x - _tail.size.x / 2.0), inset, paper.x - inset - _tail.size.x), paper.y - overlap)
	_box.queue_redraw()

func _draw_bubble() -> void:
	var body := Rect2(Vector2.ZERO, _box.size)
	if _side != 0:
		body.size = Vector2(_box.size.y, _box.size.x)
		var origin := Vector2(_box.size.x, 0) if _side > 0 else Vector2(0, _box.size.y)
		_box.draw_set_transform(origin, _side * PI / 2.0)
	elif _below:
		_box.draw_set_transform(Vector2(0, _box.size.y), 0, Vector2(1, -1))
	if UiLook.has("bubble"):
		UiLook.draw_box(_box, "bubble", body, _units)
		UiLook.draw_picture(_box, "bubble", _tail)
	else:
		for i in [0, 2]:
			var rect := body.grow(-i * _units)
			var color := BORDER if i == 0 else PAPER
			var radius := (6 - int(i)) * _units
			_box.draw_rect(rect.grow_individual(-radius, 0, -radius, 0), color)
			_box.draw_rect(rect.grow_individual(0, -radius, 0, -radius), color)
			for dx: float in [radius, rect.size.x - radius]:
				for dy: float in [radius, rect.size.y - radius]:
					_box.draw_circle(rect.position + Vector2(dx, dy), radius, color)
		var at := _tail.position
		_box.draw_colored_polygon([at + Vector2(-2, 3) * _units, at + Vector2(9, 12) * _units, at + Vector2(20, 3) * _units], BORDER)
		_box.draw_colored_polygon([at + Vector2(0, 2) * _units, at + Vector2(9, 9) * _units, at + Vector2(18, 2) * _units], PAPER)
	if _below or _side != 0:
		_box.draw_set_transform(Vector2.ZERO)
	if _index + 1 < _talk.lines.size() or _label.lines_skipped + _label.max_lines_visible < _label.get_line_count():
		var tip := _box.size - Vector2(_label.position.y + 2.0 * _units, _label.position.y)
		_box.draw_colored_polygon([tip + Vector2(-3, -4) * _units, tip + Vector2(3, -4) * _units, tip], _bubble_ink())

func _show_face(texture: Texture2D, source: Rect2, pos: Vector2, units: float, flip: bool, behind: bool) -> void:
	_smooth_face.texture = texture
	_smooth_face.region_rect = source
	_smooth_face.position = pos
	_smooth_face.scale = Vector2.ONE * units
	_smooth_face.flip_h = flip
	_smooth_face.show_behind_parent = behind
	_smooth_face.show()

func _draw_box() -> void:
	_smooth_face.hide()
	if _bubble:
		_draw_bubble()
		return
	if _texture != null and _large:
		_draw_portrait()
	var whole := Rect2(Vector2.ZERO, _box.size)
	if UiLook.has("talk"):
		UiLook.draw_box(_box, "talk", whole, _units)
	else:
		_box.draw_rect(whole, Color("#e8d9b5"))
		_box.draw_rect(whole.grow(-_units), Color("#14171e"))
	var padding := _padding()
	var side := _face_side()
	if _texture != null and not _large:
		_draw_portrait()
	elif side > 0.0 and _smooth_faces.has(_talk.face):
		var face: Texture2D = _faces[_talk.face]
		_show_face(face, Rect2(Vector2.ZERO, face.get_size()), Vector2(padding, padding), side / face.get_width(), false, false)
	elif side > 0.0:
		_box.draw_texture_rect(_faces[_talk.face], Rect2(padding, padding, side, side), false)
	var corner := _box.size - Vector2(padding, padding)
	_box.draw_colored_polygon([corner + Vector2(-6, -4) * _units, corner + Vector2(0, -4) * _units, corner + Vector2(-3, 0) * _units], _ink() if UiLook.has("talk") else Color("#e8d9b5"))
