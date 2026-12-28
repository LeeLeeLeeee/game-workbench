extends Node
## The hero's health in 「해 보기」, for every view: hearts in the screen's top right corner, a short time without
## damage after each hit, and at 0 the hero falls and the room starts again from where the hero came in. The health left
## goes through doors with the hero (room_links.gd).
## room_preview.gd makes one when the room has a hero and calls setup(). A fight calls hit(damage) once per hit it lands
## on the hero (side_fight.gd passes the hit's damage, hpBefore − hpAfter from combat.gd) and can listen to fell.

const Assets = preload("assets.gd")
const RoomLinks = preload("room_links.gd")
const PixelScreen = preload("pixel_screen.gd")
const UiLook = preload("ui_look.gd")
const CharacterSettings = preload("character_settings.gd")

## The numbers in one place; the usual health is in character_settings.gd.
const SAFE_SECONDS := 1.0 # No damage this long after a hit, so one swing does not take several hearts.
const BLINK_SECONDS := 0.08
const RESTART_SECONDS := 2.5 # After falling, the room starts again by itself this long after (R does it at once).
const FALL_MOTIONS := ["쓰러짐", "die", "death", "쓰러지기"]
const FELL_TEXT := "쓰러졌습니다 · R 키를 누르거나 잠시 기다리면 %s에서 다시 시작합니다"

## Sent once when hp reaches 0.
signal fell

var hp: int = CharacterSettings.HP.player
var max_hp: int = CharacterSettings.HP.player
## True from the fall until the room starts again.
var down := false
var sinking: bool:
	get: return _sink != null
## Only after the splash. Hearts are taken on returning to the starting spot.
var fatal_sink := false
var _sink: Tween
var _restore: Callable
## The physics step the hero fell in.
var fell_step := -1
var reaction_picture := false

var _host: Node2D
var _picture: Sprite2D
var _state_motion: Node
var _arrival: Dictionary = {}
var _safe_left := 0.0
var _blink := 0.0
var _down_left := 0.0
var _fall: Dictionary = {}
var _fall_ms := 0.0
var _hearts: Control
var _restarting := false

## host: room_preview.gd. hud: the CanvasLayer for the hearts. picture: the hero's Sprite2D (blinks, plays 「쓰러짐」).
## asset_file: a picture next to the hero's asset.json, for 「쓰러짐」.
func setup(host: Node2D, hud: CanvasLayer, picture: Sprite2D, asset_file := "", state_motion: Node = null) -> void:
	_host = host
	_picture = picture
	_state_motion = state_motion
	# Called before room_links.gd uses up the arrival: keep it, so starting again enters by the same exit.
	var arrival: Dictionary = host.get_tree().get_meta(RoomLinks.ARRIVAL, {})
	if arrival.get("path") == host.scene_file_path:
		_arrival = arrival.duplicate()
		_arrival.erase(RoomLinks.KEY_RUN)
		# A new run with full health; with a campfire rest_arrival replaces this. Only where the game began stays known.
		_arrival[RoomLinks.RUN] = {"hasRest": false, "start": arrival.get(RoomLinks.RUN, {}).get("start", "")}
		hp = clampi(int(arrival.get(RoomLinks.RUN, {}).get("hp", max_hp)), 1, max_hp)
	if _state_motion == null:
		_fall = _fall_motion(asset_file)
	_hearts = Hearts.new()
	_hearts.life = self
	_hearts.pixel_screen = host.get("pixel_screen") != null
	hud.add_child(_hearts)

func show_hearts_outside(box: Rect2) -> void:
	_hearts.visible = not box.intersects(_hearts.get_rect())

func hide_default_hearts() -> void:
	_hearts.hide()

## One hit on the hero. Returns false (and nothing changes) while the hero is down or still safe from the last hit.
func hit(damage: int) -> bool:
	if damage <= 0 or not open():
		return false
	_lose(damage)
	if _host.has_method("_stop_slide"):
		_host._stop_slide()
	if hp > 0:
		_safe_left = SAFE_SECONDS
		reaction_picture = _state_motion != null and _state_motion.report_state("hit")
		if reaction_picture:
			_show_picture(true)
		return true
	_fall_down()
	return true

func _lose(damage: int) -> void:
	var taken := mini(hp, damage)
	hp -= taken
	_hearts.queue_redraw()
	if is_instance_valid(_picture) and "screen_hud" in _host and _host.screen_hud != null:
		var head := _picture.get_rect().get_center()
		head.y = _picture.get_rect().position.y
		_host.screen_hud.damaged(_picture.to_global(head), taken, true)

## Whether a hit now would hurt the hero.
func open() -> bool:
	return not down and not sinking and _safe_left <= 0.0 and not _won()

## What a status takes each second: also while the hero is safe from hits, and without making it safe.
func drain(damage: int) -> void:
	if down or sinking or damage <= 0 or _won():
		return
	_lose(damage)
	if hp <= 0:
		_fall_down()

# Keep the room clock running. A time limit can interrupt the return via _fall_down.
func sink(direction: Vector2) -> void:
	var hero: Node2D = _host.player
	var material := _picture.material
	var shadow := _picture.get_node_or_null("Shadow")
	var scale_before := hero.scale
	var alpha := hero.modulate.a
	_safe_left = 0.0
	reaction_picture = false
	_show_picture(true)
	if _host.side_body != null:
		_host.side_body.player_input = false
	_restore = func() -> void:
		_sink = null
		fatal_sink = false
		hero.scale = scale_before
		hero.modulate.a = alpha
		_picture.material = material
		_picture.remove_meta(&"sinking")
		if shadow != null:
			shadow.set_process(true)
			shadow.show()
		if _host.side_body != null:
			_host.side_body.player_input = true
	_sink = create_tween()
	_host.fight.sink_hero(_picture, _sink, direction)
	_sink.tween_callback(_resurface)

func hit_water() -> void:
	fatal_sink = hp <= int(_host.room.hazard.get("hero", 0))

func _resurface() -> void:
	_restore.call()
	var start: Vector2 = _host.side_body.start if _host.side_body != null else _host.walk_start
	_host.player.position = _host.room.safe_spot(start, _host.room.spot("player"))
	drain(int(_host.room.hazard.get("hero", 0)))
	if not down:
		_safe_left = SAFE_SECONDS
		_blink = 0.0

func time_up() -> void:
	_fall_down()
	_host.info_label.text = "시간이 끝났습니다 · R 키를 누르거나 잠시 기다리면 방 처음에서 다시 시작합니다"

func _fall_down() -> void:
	if sinking:
		_sink.kill()
		_restore.call()
	down = true
	fell_step = Engine.get_physics_frames()
	_down_left = RESTART_SECONDS
	_show_picture(true)
	var body: Variant = _host.get("side_body")
	if body is Object and is_instance_valid(body):
		body.set("player_input", false)
		body.set("animate", false)
	reaction_picture = _state_motion != null and _state_motion.report_state("defeat")
	if not _fall.is_empty():
		# A swing may have left its sheet on the picture (side_fight.gd uses hframes); the feet are in the same place on both.
		_picture.offset.x -= (_fall.size.x - _picture.get_rect().size.x) / 2.0
		_picture.hframes = 1
		_picture.vframes = 1
		_picture.frame = 0
		_picture.texture = _fall.texture
		_picture.region_enabled = true
		_fall_ms = 0.0
		_show_fall_frame()
	elif not reaction_picture and _picture != null:
		_picture.self_modulate = Color(1, 1, 1, 0.45)
	var info: Variant = _host.get("info_label")
	if info is Label:
		var links: RoomLinks = _host.get("links")
		info.text = FELL_TEXT % ("방 처음" if links == null or not links.has_rest() or links.task_active() else "모닥불" if links.rest_passed() else "처음 자리")
	fell.emit()

## The game was won in the step the hero fell: room_end.gd goes on from here.
func _won() -> bool:
	var ending: Variant = _host.get("ending")
	return ending is Object and is_instance_valid(ending) and ending.won

func _process(delta: float) -> void:
	if down:
		if not _fall.is_empty():
			_fall_ms += delta * 1000.0
			_show_fall_frame()
		if _won():
			return
		_down_left -= delta
		if _down_left <= 0.0 or Input.is_physical_key_pressed(KEY_R):
			restart()
		return
	if _safe_left > 0.0:
		_safe_left -= delta
		if not reaction_picture:
			_blink += delta
			_show_picture(_safe_left <= 0.0 or int(_blink / BLINK_SECONDS) % 2 == 0)

func _show_picture(shown: bool) -> void:
	if _picture != null:
		_picture.self_modulate.a = 1.0 if shown else 0.3

## Starts the room again as when the hero first came in: a fresh copy of the room scene replaces this one, so enemies,
## pickups, switches and doors are back as they were; the kept arrival puts the hero at the same exit. In a game with a
## campfire the hero goes back to the last one instead (room_links.gd rest_arrival).
func restart() -> void:
	if _restarting:
		return
	var links: RoomLinks = _host.get("links")
	var rest := links.rest_arrival(_arrival) if links != null else {}
	if not rest.is_empty():
		_arrival = rest
	_open(rest.get("path", _host.scene_file_path))

## The whole game from its beginning (room_end.gd): the scene this run began in, as if it was just opened.
func start_over() -> void:
	var links: RoomLinks = _host.get("links")
	var start := links.run_start() if links != null else ""
	_arrival = {}
	_open(start if not start.is_empty() else _host.scene_file_path)

func _open(path: String) -> void:
	if path.is_empty() or not ResourceLoader.exists(path, "PackedScene"):
		push_warning("Cannot start the room again: no scene file")
		return
	_restarting = true
	swap.call_deferred(_host, load(path) as PackedScene, _arrival)

## Puts a new copy of a room in the place of this one.
static func swap(host: Node2D, packed: PackedScene, arrival: Dictionary) -> void:
	if not is_instance_valid(host) or not host.is_inside_tree():
		return # Another room took its place in the same frame.
	var tree := host.get_tree()
	var parent := host.get_parent()
	var index := host.get_index()
	var current := tree.current_scene == host
	if not arrival.is_empty():
		tree.set_meta(RoomLinks.ARRIVAL, arrival)
	var fresh := packed.instantiate()
	parent.remove_child(host)
	host.queue_free()
	parent.add_child(fresh)
	parent.move_child(fresh, index)
	if current:
		tree.current_scene = fresh

## 「쓰러짐」 from asset.json when its frames are the size of the picture on show, or grew by the same columns on both sides
## of it (an even number wider); empty otherwise.
func _fall_motion(asset_file: String) -> Dictionary:
	if _picture == null or not _picture.region_enabled or asset_file.is_empty():
		return {}
	var folder := asset_file.get_base_dir()
	var path := folder.path_join("asset.json")
	if not FileAccess.file_exists(path):
		return {}
	var asset: Variant = JSON.parse_string(Assets.text(path))
	if not asset is Dictionary or not asset.get("motions") is Dictionary:
		return {}
	var size := _picture.region_rect.size
	for name: String in FALL_MOTIONS:
		var entry: Variant = asset.motions.get(name)
		if not entry is Dictionary:
			continue
		var cut := Vector2(entry.get("frameWidth", 0), entry.get("frameHeight", 0))
		if cut.x <= 0 or cut.y != size.y or fmod(cut.x - size.x, 2.0) != 0.0:
			continue
		var durations: Variant = entry.get("durations")
		if not durations is Array or durations.is_empty() \
				or durations.any(func(ms: Variant) -> bool: return not (ms is int or ms is float) or ms <= 0):
			continue
		var texture := _texture(folder.path_join(name + ".png"))
		if texture != null:
			return {"texture": texture, "durations": durations, "size": cut}
	return {}

## Plays once and keeps the last frame.
func _show_fall_frame() -> void:
	var time := _fall_ms
	var frame := 0
	for duration: Variant in _fall.durations:
		time -= float(duration)
		if time < 0.0:
			break
		frame = mini(frame + 1, _fall.durations.size() - 1)
	_picture.region_rect = Rect2(Vector2(frame * _fall.size.x, 0), _fall.size)

static func _texture(path: String) -> Texture2D:
	if ResourceLoader.exists(path, "Texture2D"):
		return load(path) as Texture2D
	var image := Image.load_from_file(path)
	return null if image.is_empty() else ImageTexture.create_from_image(image)

## Small hearts in the top right corner: full ones for health left, dark outlines for health lost. As large as the
## game's screen asks for (pixel_screen.gd), the same full or empty, so nothing on screen moves when one empties.
class Hearts extends Control:
	const SIZE := 14.0
	const GAP := 4.0
	const MARGIN := 8.0
	const MOST := 12 # More health than this shows one heart and the number.
	const TEXT := 11
	var life
	var pixel_screen := false # It enlarges the hearts with the room.
	var _units := 1

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		get_viewport().size_changed.connect(_place)
		_place()

	func _place() -> void:
		_units = PixelScreen.world_ui_units(get_viewport().get_visible_rect().size.y) if pixel_screen else PixelScreen.hud_units(get_viewport())
		var width: float = _count() * (SIZE + GAP) - GAP
		if life.max_hp > MOST:
			width += GAP + (ThemeDB.fallback_font.get_string_size(_number(life.max_hp), HORIZONTAL_ALIGNMENT_LEFT, -1, TEXT).x if UiLook.font == null
				else UiLook.width(_number(life.max_hp), UiLook.px("text")))
		size = Vector2(width, SIZE) * _units
		position = Vector2(get_viewport().get_visible_rect().size.x - (MARGIN + width) * _units, MARGIN * _units)
		queue_redraw()

	func _count() -> int:
		return life.max_hp if life.max_hp <= MOST else 1

	func _number(hp: int) -> String:
		return "%d/%d" % [hp, life.max_hp]

	func _draw() -> void:
		if life.max_hp > MOST:
			var at := Vector2(SIZE + GAP, SIZE - 3.0) * _units
			if UiLook.font != null:
				UiLook.words(self, at, _number(life.hp), UiLook.px("text") * _units, Color.WHITE, _units)
			else:
				draw_string_outline(ThemeDB.fallback_font, at, _number(life.hp), HORIZONTAL_ALIGNMENT_LEFT, -1, TEXT * _units, 2 * _units, Color(0, 0, 0, 0.8))
				draw_string(ThemeDB.fallback_font, at, _number(life.hp), HORIZONTAL_ALIGNMENT_LEFT, -1, TEXT * _units)
		for i in _count():
			var pos := Vector2(i * (SIZE + GAP), 0) * _units
			if UiLook.has("heart"):
				UiLook.draw_picture(self, "heart", Rect2(pos, Vector2.ONE * SIZE * _units), i < life.hp)
				continue
			var shape := _heart(pos, SIZE * _units)
			# Full: red. Lost: dark with the same light edge, so both read on dark and light rooms.
			draw_colored_polygon(shape, Color("e8506a") if i < life.hp else Color(0, 0, 0, 0.5))
			shape.append(shape[0])
			draw_polyline(shape, Color(1, 1, 1, 0.85), _units)

	static func _heart(at: Vector2, side := SIZE) -> PackedVector2Array:
		var u := side / 9.0
		var points := [Vector2(0, 2), Vector2(2, 0), Vector2(3.5, 0), Vector2(4.5, 1.2), Vector2(5.5, 0), Vector2(7, 0),
			Vector2(9, 2), Vector2(9, 4), Vector2(4.5, 9), Vector2(0, 4)]
		var result := PackedVector2Array()
		for point: Vector2 in points:
			result.append(at + point * u)
		return result
