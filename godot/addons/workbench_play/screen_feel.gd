extends CanvasLayer
## Shakes the screen and makes it and the fighters flash, as each skill's skill.json says. There is one of these for each
## viewport (of), and every workbench_play.gd there tells it what it hit (take). When and how much is the app's
## src/shared/screenFeel.ts, number for number (tests/godot/screen-feel.test.ts).
## The world under this layer moves by whole game px and its edge is mirrored, so nothing empty shows at a room's end.
## The camera stays, so aiming does too, and so does the HUD, which is on the layers above.

const ScreenLayout = preload("screen_layout.gd")
const UiLook = preload("ui_look.gd")
const META := &"workbench_screen_feel"
const FLASH_GAP_MS := 334 # No more than three flashes a second (WCAG 2.3.1), counted from the last one shown.
const SCREEN_FLASH_MS := 90.0
const KEEP_MS := 2000 # The longest piece.
## 「화면 흔들림과 번쩍임 줄이기」: no shake, no screen flash, and bodies flash half as strongly. The player's own choice.
const LESS_FILE := "user://workbench_play.cfg"
const LESS_KEY := KEY_F2
const LESS_FLASH := 0.5
const NOTICE_SECONDS := 2.0

const MOVED := "shader_type canvas_item;
uniform sampler2D screen : hint_screen_texture, repeat_disable, filter_nearest;
uniform vec2 by;
uniform float white;
void fragment() {
	vec2 at = abs(SCREEN_UV - by);
	at = 1.0 - abs(1.0 - at);
	COLOR = vec4(mix(textureLod(screen, at, 0.0).rgb, vec3(1.0), white), 1.0);
}
"
const TINTED := "shader_type canvas_item;
uniform vec4 tint;
void fragment() {
	COLOR = vec4(tint.rgb, COLOR.a * tint.a);
}
"

static var less := _read_less()
static var _tinted: Shader

var _clock := 0.0
## One for each skill that hit something lately: {play, shift, entries}. An entry is {event, sprite, flash, white}.
var _plays: Array[Dictionary] = []
var _last := {} # When each body, and the screen (""), last began to flash, on _clock.
var _lit: Array[Sprite2D] = []
var _trembling: Array[Node2D] = []
var _screen := ColorRect.new()
var _notice: Label
var _notice_left := 0.0
var _was_down := true # A key held since before does not count.

static func of(viewport: Viewport) -> CanvasLayer:
	var known: Variant = viewport.get_meta(META) if viewport.has_meta(META) else null
	if is_instance_valid(known):
		return known
	var feel := new()
	viewport.set_meta(META, feel)
	viewport.add_child.call_deferred(feel) # The viewport may still be setting up its children.
	return feel

func _init() -> void:
	name = "WorkbenchScreenFeel"
	layer = 0 # Over the world, under a HUD on the usual layer 1.
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = 2000 # After everything chose its picture.
	process_physics_priority = -1000 # The clock goes first.
	_screen.set_anchors_preset(Control.PRESET_FULL_RECT)
	_screen.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_screen.hide()
	var shader := Shader.new()
	shader.code = MOVED
	_screen.material = ShaderMaterial.new()
	_screen.material.shader = shader
	add_child(_screen)

func _physics_process(delta: float) -> void:
	_clock += delta * 1000.0

## What a skill did since the last call: {event, sprite}, the sprite being the body a flash is for, or null.
func take(play: Node2D, news: Array[Dictionary]) -> void:
	var own: Variant = null
	for one in _plays:
		if is_same(one.play, play):
			own = one
	if own == null:
		own = {"play": play, "shift": INF, "entries": []}
		_plays.append(own)
	# A skill's own clock stands while the game is paused, and flashes are counted in real time.
	var shift: float = _clock - play.state.time
	if absf(shift - own.shift) > 2.0:
		own.shift = roundf(shift)
	for entry in news:
		var at: float = entry.event.time + own.shift
		entry.flash = is_flash(entry.event, play.skill.staging, play.combat) and is_instance_valid(entry.sprite) and _opens(entry.sprite.get_instance_id(), at)
		entry.white = float(play.skill.staging.get("screenFlash", 0)) > 0.0 and touches(entry.event) and _opens("", at)
	own.entries = own.entries.filter(func(entry: Dictionary) -> bool: return play.state.time - entry.event.time < KEEP_MS) + news

func _opens(body: Variant, at: float) -> bool:
	var last: float = _last.get(body, -INF)
	if at != last and at - last < FLASH_GAP_MS:
		return false
	_last[body] = at
	return true

# From here to white_at the app's screenFeel.ts. `id`: whom the skill hit, null for the attacker.

static func touches(event: Dictionary) -> bool:
	return event.kind in ["hit", "block"]

static func is_flash(event: Dictionary, staging: Dictionary, combat: Dictionary) -> bool:
	if event.kind == "feedback":
		return event.feedback.kind == "flash" and event.feedback.ms > 0
	return staging.get("flash", 0) > 0 and combat.get("flashStrength", 0) > 0 and touches(event) and not event.get("replaces", []).has("flash")

static func _round(value: float) -> int:
	return floori(value + 0.5)

## {by: whole px, size: how far it can go now}
static func shake_at(entries: Array, time: int, staging: Dictionary) -> Dictionary:
	var at := -1
	var amount: float = staging.get("shake", 0)
	var duration: float = staging.get("shakeMs", 0)
	var touched := false
	for i in range(entries.size() - 1, -1, -1):
		var event: Dictionary = entries[i].event
		if event.kind == "feedback":
			if event.feedback.kind == "shake" and time < event.time + event.feedback.ms:
				at = event.time
				amount = event.feedback.amount
				duration = event.feedback.ms
				break
		elif touches(event) and not touched:
			touched = true
			if not event.get("replaces", []).has("shake"):
				at = event.time
	var age := time - at
	if at < 0 or age >= duration:
		return {"by": Vector2i.ZERO, "size": 0.0}
	var decay := amount * (1.0 - age / duration)
	return {"by": Vector2i(_round(sin(age * 0.43) * decay), _round(cos(age * 0.31) * decay / 2.0)), "size": decay}

## The colour over a body, its alpha how strong.
static func flash_at(entries: Array, time: int, id: Variant, staging: Dictionary, combat: Dictionary) -> Color:
	for i in range(entries.size() - 1, -1, -1):
		var event: Dictionary = entries[i].event
		if event.kind == "feedback" and entries[i].flash and _is_on(event, id) and time < event.time + event.feedback.ms:
			return Color(event.feedback.color)
	for i in range(entries.size() - 1, -1, -1):
		var event: Dictionary = entries[i].event
		if id == null or not touches(event) or event.targetId != id:
			continue
		if entries[i].flash:
			return Color(Color(combat.flashColor), combat.flashStrength / 100.0) if time < event.time + staging.flash else Color.TRANSPARENT
		if event.get("replaces", []).has("flash"):
			return Color.TRANSPARENT
	return Color.TRANSPARENT

static func _is_on(event: Dictionary, id: Variant) -> bool:
	return event.feedback.kind == "flash" and (id == null if event.feedback.target == "attacker" else id != null and event.targetId == id)

static func white_at(entries: Array, time: int, staging: Dictionary) -> float:
	for i in range(entries.size() - 1, -1, -1):
		if entries[i].white:
			var age: int = time - entries[i].event.time
			return staging.screenFlash / 100.0 * (1.0 - age / SCREEN_FLASH_MS) if age < SCREEN_FLASH_MS else 0.0
	return 0.0

# Only the drawing moves. Positions, hurt boxes and the weapon anchor stay where they were.
func _restore_pictures() -> void:
	for sprite in _trembling:
		if is_instance_valid(sprite):
			RenderingServer.canvas_item_set_transform(sprite.get_canvas_item(), sprite.transform)
	_trembling.clear()

func _exit_tree() -> void:
	_restore_pictures()

func _process(delta: float) -> void:
	_restore_pictures()
	_read_key(delta)
	for picture in _lit:
		if is_instance_valid(picture):
			picture.hide()
	_lit.clear()
	_screen.hide()
	# A skill that is gone, or stopped because the hero fell, would hold the screen aside for good.
	_plays = _plays.filter(func(one: Dictionary) -> bool: return is_instance_valid(one.play) and one.play.is_physics_processing())
	if _plays.is_empty() or get_tree().paused:
		return
	var shake := {"by": Vector2i.ZERO, "size": 0.0}
	var white := 0.0
	var tints := {}
	for one in _plays:
		var play: Node2D = one.play
		var time: int = play.state.time
		var staging: Dictionary = play.skill.staging
		var own := shake_at(one.entries, time, staging)
		if own.size > shake.size: # Of several skills the strongest.
			shake = own
		white = maxf(white, white_at(one.entries, time, staging))
		for entry: Dictionary in one.entries:
			if not less and entry.has("tremor") and time < entry.until and is_instance_valid(entry.tremor):
				var sprite: Node2D = entry.tremor
				var dx: int = play.combat.tremor * (1 if (time - entry.event.time) % 40 < 20 else -1)
				var local := sprite.to_local(sprite.global_position + Vector2(dx, 0))
				RenderingServer.canvas_item_set_transform(sprite.get_canvas_item(), sprite.transform.translated_local(local))
				_trembling.append(sprite)
				var shadow := sprite.get_node_or_null("Shadow") as Node2D
				if shadow:
					RenderingServer.canvas_item_set_transform(shadow.get_canvas_item(), shadow.transform.translated(-local))
					_trembling.append(shadow)
			if not entry.flash or not is_instance_valid(entry.sprite):
				continue
			var on_attacker: bool = entry.event.kind == "feedback" and entry.event.feedback.target == "attacker"
			var tint := flash_at(one.entries, time, null if on_attacker else entry.event.targetId, staging, play.combat)
			if tint.a > tints.get(entry.sprite, Color.TRANSPARENT).a:
				tints[entry.sprite] = tint
	for sprite: Node2D in tints:
		_tint(sprite, Color(tints[sprite], tints[sprite].a * (LESS_FLASH if less else 1.0)))
	if less or (shake.by == Vector2i.ZERO and white <= 0.0):
		return
	var viewport := get_viewport()
	var px := viewport.get_canvas_transform().get_scale() / viewport.get_visible_rect().size # One px of the game.
	_screen.material.set_shader_parameter("by", Vector2(shake.by) * px)
	_screen.material.set_shader_parameter("white", white)
	_screen.show()

## Paints the colour over the character's picture and the weapon in its hand, in their own shape.
func _tint(sprite: Node2D, tint: Color) -> void:
	var pictures: Array = sprite.get_meta(&"workbench_parts", [sprite]).duplicate() # A snake is drawn in parts.
	for child in sprite.get_children():
		if child is Sprite2D and child.visible and child.name != &"WorkbenchFlash":
			pictures.append(child)
	for picture: Node2D in pictures:
		var over: Sprite2D = picture.get_node_or_null(^"WorkbenchFlash")
		if over == null:
			if _tinted == null:
				_tinted = Shader.new()
				_tinted.code = TINTED
			over = Sprite2D.new()
			over.name = "WorkbenchFlash"
			over.material = ShaderMaterial.new()
			over.material.shader = _tinted
			picture.add_child(over)
			picture.move_child(over, 0) # Under what else is drawn on the body.
		copy_picture(picture, over)
		over.self_modulate = picture.self_modulate
		over.material.set_shader_parameter("tint", tint)
		over.show()
		_lit.append(over)

## Makes `to` show the cut `from` (a Sprite2D or an AnimatedSprite2D) shows now.
static func copy_picture(from: Node2D, to: Sprite2D) -> void:
	if from is Sprite2D:
		for key in ["texture", "hframes", "vframes", "frame", "region_enabled", "region_rect"]: to.set(key, from.get(key))
	else:
		to.texture = from.sprite_frames.get_frame_texture(from.animation, from.frame)
	for key in ["centered", "offset", "flip_h", "flip_v", "texture_filter"]: to.set(key, from.get(key))

static func _read_less() -> bool:
	var file := ConfigFile.new()
	return FileAccess.file_exists(LESS_FILE) and file.load(LESS_FILE) == OK and is_same(file.get_value("screen", "less_motion", false), true)

## For a game with its own settings screen, too.
static func set_less(on: bool) -> void:
	less = on
	var file := ConfigFile.new()
	if FileAccess.file_exists(LESS_FILE):
		file.load(LESS_FILE)
	file.set_value("screen", "less_motion", on)
	if file.save(LESS_FILE) != OK:
		push_warning("「화면 흔들림과 번쩍임 줄이기」를 저장하지 못했습니다: " + LESS_FILE)

## A game that has something of its own on F2 keeps it.
static func has_key() -> bool:
	for action in InputMap.get_actions():
		for event in InputMap.action_get_events(action):
			if event is InputEventKey and LESS_KEY in [event.keycode, event.physical_keycode]:
				return false
	return true

func _read_key(delta: float) -> void:
	var down := Input.is_physical_key_pressed(LESS_KEY)
	if down and not _was_down and has_key():
		set_less(not less)
		_say("화면 흔들림과 번쩍임 줄이기: %s" % ("켬" if less else "끔"))
	_was_down = down
	if _notice_left > 0.0:
		_notice_left -= delta
		if _notice_left <= 0.0:
			_notice.hide()

## On the window, not in the pixels of the game.
func _say(words: String) -> void:
	if _notice == null:
		var over := CanvasLayer.new()
		over.layer = 102 # Over room_end.gd.
		add_child(over)
		if get_viewport() != get_window():
			over.custom_viewport = get_window()
		UiLook.setup(ScreenLayout.read()) # A room reads its own copy of these scripts.
		_notice = Label.new()
		_notice.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_notice.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		_notice.add_theme_color_override("font_outline_color", Color("#14171e"))
		over.add_child(_notice)
	var area := get_window().get_visible_rect().size
	var units := maxi(1, floori(minf(area.x / 480.0, area.y / 270.0)))
	_notice.add_theme_font_size_override("font_size", 11 * units)
	_notice.add_theme_constant_override("outline_size", 4 * units)
	UiLook.style(_notice, "text", units)
	_notice.text = UiLook.shown(words)
	_notice.position = Vector2(0, roundf(area.y * 0.2))
	_notice.size = Vector2(area.x, 0)
	_notice.show()
	_notice_left = NOTICE_SECONDS
