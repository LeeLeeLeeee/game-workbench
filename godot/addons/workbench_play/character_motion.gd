extends Node
## Picture-only connection to the game's movement, attack, hit and defeat events.

const Assets = preload("assets.gd")
const Directions = preload("directions.gd")
const Status = preload("status.gd")
const Stride = preload("stride.gd")
const SoundBox = preload("sound_box.gd")
const SETTINGS := "res://workbench-character-motions.json"
# Generated from app/src/shared/characterMotionDefaults.json by npm run addon-versions.
const DEFAULT_NAMES := {"move":"걷기","attack":"쏘기","hit":"맞음","defeat":"쓰러짐"}
## The names aixel gives these motions. Looked for after the default name, not after one the person chose.
const AIXEL_NAMES := {"hit": "맞기", "defeat": "쓰러지기"}
## In a side view, looked for before 「뛰기」 in the air and for one play on touching the ground.
const JUMP_NAME := "점프"
const LAND_NAME := "착지"
## In a side view, looked for before 「뛰기」 while falling without having jumped (off a ledge).
const FALL_NAME := "떨어지기"
const PRIORITY := {"attack": 1, "hit": 2, "defeat": 3}

var motion := ""
var facing := Vector2.ZERO
## The status on this character (status.gd): it stops or slows its motions.
var status := {}

var _sprite: Sprite2D
var _asset: Dictionary
var _folder: String
var _names: Dictionary
## This character's own motion for a state (character_settings.gd), looked for before every other name.
var _chosen: Dictionary
var _base: Dictionary
var _base_name: String
var _idle_name: String
var _anchor: Vector2
var _anchor_width: float # The canvas _anchor is on; wider motions grow on both sides of it.
var _side: bool
var _walks: bool
var _room_feet: bool
var _sheets: Dictionary = {}
var _choices: Dictionary = {}
var _travel := "idle"
var _event := ""
var _attack_sheet: Dictionary = {}
var _attack_frame := 0
var _legacy_fall := false
var _sheet: Dictionary = {}
var _ms := 0.0
var _stride := Stride.new()
var _way_on_show := "" # The walking sheet and the side it faces: another one starts from its first cut.
var _fall_speed := 0.0
var _leap := 0.0
var _enemy := false
var _has_sounds := false
var _sound_clock := SoundBox.new_clock()
var _sound_ms := 0.0
var _shows := 0 # How many times a motion that goes by time began.
var _leaps := 0

## The sprite shows its base picture when bound. Its offset places the feet at its origin.
func setup(sprite: Sprite2D, asset_path: String, options := {}) -> void:
	_names = DEFAULT_NAMES.duplicate()
	_chosen = options.get("motions", {})
	_sheets.clear()
	_choices.clear()
	_travel = "idle"
	_event = ""
	_attack_sheet = {}
	_attack_frame = 0
	_way_on_show = ""
	_leap = 0.0
	_select({}, true)
	_sprite = sprite
	_asset = _read(asset_path)
	_folder = asset_path.get_base_dir()
	var available := Directions.available_motions(_asset.get("motions"), _folder)
	_idle_name = Directions.idle_name(available)
	_side = options.get("side", false)
	_walks = options.get("walks", false)
	_room_feet = options.get("roomFeet", false)
	_legacy_fall = options.get("legacyFall", false)
	_enemy = options.get("enemy", false)
	_sound_clock = SoundBox.new_clock()
	var motions: Variant = _asset.get("motions")
	_has_sounds = motions is Dictionary and motions.values().any(func(entry: Variant) -> bool: return entry is Dictionary and entry.has("sounds"))
	_base_name = options.get("baseMotion", "기준그림")
	_base = {"texture": sprite.get_meta(&"workbench_original", sprite.texture), "region": sprite.region_enabled, "rect": sprite.region_rect, "flip": sprite.flip_h,
		"hframes": sprite.hframes, "vframes": sprite.vframes, "frame": sprite.frame}
	var rect := sprite.get_rect()
	_anchor = -rect.position
	if sprite.flip_h:
		_anchor.x = rect.size.x - _anchor.x
	_anchor_width = rect.size.x
	if not _room_feet and _idle_name != "":
		var base: Variant = _asset.motions.get("기준그림")
		var idle_width := _positive_int(available[_idle_name].get("frameWidth"))
		if idle_width > 0:
			_anchor.x = Directions.widened_x(_anchor.x, _anchor_width, idle_width)
			_anchor_width = idle_width
		_anchor = Directions.picture_anchor(available[_idle_name], base if base is Dictionary else {}, _anchor)
	facing = (Vector2.LEFT if sprite.flip_h else Vector2.RIGHT) if _side else Vector2.ZERO
	var settings := _read(SETTINGS)
	var names: Variant = settings.get("names")
	if settings.get("version") == 1 and names is Dictionary:
		for key: String in DEFAULT_NAMES:
			var name: Variant = names.get(key)
			if name is String:
				var trimmed: String = name.strip_edges()
				if _valid_name(trimmed):
					_names[key] = trimmed

## Change only this player's travelling pictures, never the shared character settings.
func change_travel(actions: Dictionary, remember := {}) -> void:
	var chosen := _chosen.duplicate()
	for state: String in ["idle", "move"]:
		if actions.has(state) and not _read_sheet(actions[state]).is_empty():
			chosen[state] = actions[state]
			remember[state] = actions[state]
	if chosen == _chosen:
		return
	_chosen = chosen
	if _event.is_empty() and _travel in ["idle", "move"]:
		_show_travel(0.0)

## Whether the character has a picture of its own for moving, being hit or falling, or any motion a person chose for it.
func has_reactions() -> bool:
	return (["move", "hit", "defeat"] + _chosen.keys()).any(func(state: String) -> bool:
		return not _first(_names_for(state), Vector2.ZERO).is_empty())

## The motions to look for in this state, first to last.
func _names_for(state: String) -> Array:
	var names := [_chosen.get(state, "")]
	var usual: bool = _names.get(state) == DEFAULT_NAMES.get(state)
	match state:
		"idle":
			names.append(_idle_name)
		"jump", "fall":
			if _side:
				names.append(JUMP_NAME if state == "jump" else FALL_NAME)
				if state == "fall": # A jump that tells its cuts in the air can also fall from its highest one.
					names.append_array([_chosen.get("jump", ""), JUMP_NAME].filter(func(name: String) -> bool:
						return name != "" and not _pick(name, facing).get("grounded", []).is_empty()))
				names.append("뛰기")
			names.append_array([_chosen.get("move", ""), _names.move])
		"land":
			names.append(LAND_NAME)
		"move":
			names.append(_names.move)
			if _side and usual:
				names.insert(2 if _walks else 1, "뛰기")
		_:
			names.append(_names[state])
			if state == "defeat" and _legacy_fall and usual:
				names.append_array(["die", "death"])
			if AIXEL_NAMES.has(state) and usual:
				names.append(AIXEL_NAMES[state])
	return names

func _first(names: Array, way: Vector2, idle := false) -> Dictionary:
	for name: String in names:
		var sheet := _pick(name, way, idle) if name != "" else {}
		if not sheet.is_empty():
			return sheet
	return {}

## Cutting a big smooth sheet can take longer than a frame, so it is done while the room opens, for every way it can look.
func warm(skills: Array) -> void:
	if _asset.get("display") != "smooth":
		return
	for way: Vector2 in [Vector2.LEFT, Vector2.RIGHT] if _side else [Vector2.LEFT, Vector2.RIGHT, Vector2.UP, Vector2.DOWN,
			Vector2(-1, -1), Vector2(1, -1), Vector2(-1, 1), Vector2(1, 1)]:
		for state in ["idle", "move", "jump", "fall", "land", "hit", "defeat"]:
			_first(_names_for(state), way, state == "idle")
		for skill: String in skills:
			_pick(skill, way)

## Whether the cuts of its walk go by how far it walks.
func strides() -> bool:
	return is_instance_valid(_sprite) and not _first(_names_for("move"), facing).get("strides", []).is_empty()

## Its own steps since the last report, in px of the room: forward is more than 0. A push or a blow is not a step.
## Report the state first: a new walk starts from its first cut.
func walked(distance: float) -> void:
	if is_instance_valid(_sprite):
		_stride.walk(distance / absf(_sprite.global_scale.x))

## In the air: its speed downwards, and the speed a jump leaves the floor with.
func in_air(fall_speed: float, leap: float) -> void:
	if fall_speed < 0.0 and _fall_speed >= 0.0:
		_leaps += 1
	_fall_speed = fall_speed
	_leap = leap

## It jumps now, maybe in the very step it landed, with no step on the floor between: the jump's picture starts over.
func leaps() -> void:
	if _event.is_empty():
		_ms = 0.0
		_shows += 1

## How long the hit or defeat picture on show takes, in seconds.
func event_seconds() -> float:
	return _sheet.get("total", 0.0) / 1000.0

## Report idle/move/jump/fall each update and attack/hit/defeat once per event. A skill can also supply its own frame.
## Returns whether the requested event has a picture, so the caller can keep its existing visual fallback.
func report_state(state: String, way := Vector2.ZERO, skill := "", frame := -1) -> bool:
	if not is_instance_valid(_sprite):
		return false
	if Status.stops(status) and state not in ["attack", "defeat"]:
		return state != "hit" # It keeps the cut it is in.
	if state in ["idle", "move", "jump", "fall"]:
		var airborne := state in ["jump", "fall"]
		var lands := _side and _travel in ["jump", "fall"] and not airborne
		var flown := _first(_names_for(_travel), facing) if lands else {}
		var before := _travel
		_travel = state
		if _event == "land" and (airborne or state == "move" and _sheet.has("last_cut")):
			_event = ""
		if way != Vector2.ZERO and way != facing:
			facing = way
			if _side and not _attack_sheet.is_empty():
				_attack_sheet = _pick(_attack_sheet.name, facing)
			if _side and _event in ["attack", "hit", "land"]:
				_sheet = _last_cut(_pick(_sheet.name, facing)) if _sheet.has("last_cut") else _pick(_sheet.name, facing)
				_place(_sheet.size, _sheet.flip, _sheet.ground)
		if state != before and not (airborne and before != "idle"): # In the air it keeps the cut it left the floor with.
			_stride.restart()
		if state == "move":
			var walk := _first(_names_for("move"), facing)
			var shown := "%s:%s" % [walk.get("name"), walk.get("flip")]
			if shown != _way_on_show:
				_stride.restart()
			_way_on_show = shown
		if lands and _event.is_empty():
			var landing := _first(_names_for("land"), facing)
			# The jump's own last cut only for one that stands: under a runner it would slide.
			if landing.is_empty() and state == "idle" and flown.get("grounded", []).slice(-1) == [true]:
				landing = _last_cut(_pick(flown.name, facing))
			if not landing.is_empty():
				_event = "land"
				_select(landing, true)
				_show_frame(landing.get("last_cut", 0))
		return true
	if not PRIORITY.has(state) or _event == "defeat":
		return false
	var direction := facing if way == Vector2.ZERO else way
	if state == "attack" and frame >= 0:
		var attack := _pick(skill, direction)
		if not attack.is_empty():
			_attack_sheet = attack
			_attack_frame = frame
			if _event != "hit":
				_show_attack()
			return true
		if frame > 0:
			return _event == "attack"
	if PRIORITY.get(_event, 0) > PRIORITY[state]:
		return false
	var sheet := _first(_names_for(state), direction)
	if sheet.is_empty() and state != "defeat":
		return false
	if state != "hit":
		_attack_sheet = {}
	_event = state
	if sheet.is_empty():
		_sheet = {}
		return false
	_select(sheet, true)
	_show_frame(0)
	return true

## The skill's existing clock owns the end of an attack with explicit frames.
func finish_attack() -> void:
	if _attack_sheet.is_empty():
		return
	_attack_sheet = {}
	if _event == "attack":
		_event = ""
		_show_travel(0.0)

func _show_attack() -> void:
	_event = "attack"
	_select(_attack_sheet, true)
	_show_frame(_attack_frame, true)

## Weapon cues use the skill's picture even if a hit is currently drawn over it.
func attack_pose(skill: String, way: Vector2) -> Dictionary:
	if not is_instance_valid(_sprite):
		return {}
	var sheet := _pick(skill, facing if way == Vector2.ZERO else way)
	if sheet.is_empty():
		return {}
	var size: Vector2 = sheet.size
	return {"rect": Rect2(_picture_origin(size, sheet.flip, sheet.ground), size),
		"frames": sheet.count, "flip": sheet.flip, "entry": _asset.motions[sheet.name]}

func _process(delta: float) -> void:
	_sound_ms += delta * 1000.0
	if not is_instance_valid(_sprite) or Status.stops(status):
		return
	_animate(delta)
	if _has_sounds:
		_play_cuts()

func _animate(delta: float) -> void:
	_stride.wait(delta)
	delta *= Status.rate(status)
	if _event.is_empty():
		_show_travel(delta * 1000.0)
		return
	if _sheet.is_empty():
		return
	if _event == "attack" and not _attack_sheet.is_empty():
		return
	_ms += delta * 1000.0
	if _event != "defeat" and _ms >= _sheet.total:
		_event = ""
		if _attack_sheet.is_empty():
			_show_travel(0.0)
		else:
			_show_attack()
		return
	_timed_frame(false)

## The sounds of the cuts entered since the last update. Of an enemy only while its picture is on the screen.
func _play_cuts() -> void:
	var step := _cut_step()
	if _stride.px != 0.0:
		step.walk = "walk:%d" % _stride.rounds
	for entry: Dictionary in SoundBox.due(_sound_clock, _sheet.get("name", ""), _sheet.get("count", 1), _sheet.get("sounds", []), step, _sound_ms):
		if not _enemy or _on_screen():
			SoundBox.of(_sprite.get_viewport()).play_cut(entry, _sprite.global_position, _enemy)

func _on_screen() -> bool:
	return _sprite.is_visible_in_tree() \
		and (_sprite.get_global_transform_with_canvas() * _sprite.get_rect()).intersects(_sprite.get_viewport_rect())

## Where the motion on show is, as sound_box.gd counts. A skill that sets the frames has sounds of its own.
func _cut_step() -> Dictionary:
	if _sheet.is_empty() or _event == "attack" and not _attack_sheet.is_empty():
		return {"round": null, "place": null}
	var shown: int = _sprite.get_meta(&"workbench_cut", 0)
	if _sheet.has("last_cut"):
		return {"round": "last:%d" % _shows, "place": shown, "first": shown}
	var by_time := {"round": "time:%d" % _shows, "place": shown}
	if not _event.is_empty():
		return by_time
	var airborne := _travel in ["jump", "fall"]
	# Without a picture of its own for the air it runs there, on no floor.
	by_time.quiet = _travel == "move" and _stride.stuck() \
		or airborne and _sheet.name in ["뛰기", _first(_names_for("move"), facing).get("name")]
	if _travel != "idle" and not _sheet.strides.is_empty() and not (_travel == "move" and _stride.stuck()):
		return {"round": "walk:%d" % _stride.rounds, "place": Stride.walk_place(_sheet.strides, _stride.px) if _stride.px != 0.0 else null}
	if airborne and _leap > 0.0 and not _sheet.grounded.is_empty():
		# A jump also has the cuts before it leaves the floor; a fall begins with the cut it shows.
		return {"round": "air:%d:%d" % [_shows, _leaps], "place": shown, "first": null if shown == _sheet.grounded.find(false) else shown}
	if bool(_sheet.loop) and _sheet.count > 1:
		by_time.place += floori(_ms / _sheet.total) * _sheet.count
	return by_time

## This sheet as one cut, its last, held for its own time.
static func _last_cut(sheet: Dictionary) -> Dictionary:
	var held := sheet.duplicate()
	held.last_cut = sheet.count - 1
	held.total = float(sheet.durations.back())
	return held

func _show_travel(ms: float) -> void:
	var stands := _travel == "idle" or _travel == "move" and _stride.stuck() and strides()
	var sheet := _first(_names_for("idle" if stands else _travel), facing, stands)
	if sheet.is_empty():
		sheet = _pick(_base_name, facing) if not _side and facing != Vector2.ZERO else {}
		_select(sheet)
		if sheet.is_empty():
			_show_base(_base.flip if facing == Vector2.ZERO else facing.x < 0)
		elif sheet.name == _base_name:
			_show_base(sheet.flip, sheet.ground)
		else:
			_show_frame(0)
		return
	_select(sheet)
	if not stands and not _sheet.strides.is_empty():
		_show_frame(Stride.walk_cut(_sheet.strides, _stride.px))
		return
	if _travel in ["jump", "fall"] and _leap > 0.0 and not _sheet.grounded.is_empty():
		_show_frame(Stride.air_cut(_sheet.grounded, _fall_speed, _leap))
		return
	_ms += ms
	_timed_frame(bool(_sheet.loop))

func _pick(name: String, way: Vector2, idle := false) -> Dictionary:
	# Two headings in the same sector can still have different fallback flips.
	var sector := "" if _side else Directions.sector(_asset, way)
	var left: bool = _base.flip if way == Vector2.ZERO else way.x < 0
	var key := "%s:%d:%d:%s" % [sector, int(left), int(idle), name]
	if not _choices.has(key):
		_choices[key] = _resolve(name, way, left, idle)
	return _choices[key]

func _resolve(name: String, way: Vector2, left: bool, idle: bool) -> Dictionary:
	var motions: Variant = _asset.get("motions")
	if not motions is Dictionary:
		return {}
	# Side-view art uses horizontal mirroring even when a character has a top/quarter direction set.
	var choice := Directions.choice(motions, name, left) if _side else Directions.pick(
		_asset, name, way, idle, func(candidate: String) -> bool: return not _read_sheet(candidate).is_empty())
	var sheet := _read_sheet(choice.motion)
	if sheet.is_empty():
		for variant: String in motions:
			var entry: Variant = motions[variant]
			if not entry is Dictionary or entry.get("of") != name or not entry.get("dir") in Directions.TOP_DOWN + Directions.QUARTER:
				continue
			sheet = _read_sheet(variant)
			if not sheet.is_empty():
				choice = Directions.choice(motions, variant, left)
				break
	if sheet.is_empty():
		return {}
	var result := sheet.duplicate()
	result.flip = left if way == Vector2.ZERO else choice.flip
	result.ground = choice.get("groundY")
	return result

func _read_sheet(name: String) -> Dictionary:
	if _sheets.has(name):
		return _sheets[name]
	var sheet := _load_sheet(name)
	_sheets[name] = sheet
	return sheet

func _load_sheet(name: String) -> Dictionary:
	if not _valid_name(name):
		return {}
	var entry: Variant = _asset.motions.get(name)
	if not entry is Dictionary:
		return {}
	var width := _positive_int(entry.get("frameWidth"))
	var height := _positive_int(entry.get("frameHeight"))
	var count := _positive_int(entry.get("frameCount"))
	if width == 0 or height == 0 or count == 0:
		return {}
	var path := _folder.path_join(name + ".png")
	var cuts: Array[Texture2D] = []
	if _asset.get("display") == "smooth":
		cuts = Assets.smooth_sheet(path, Vector2i(width, height), count)
	var texture: Texture2D
	if not cuts.is_empty():
		texture = null
	elif ResourceLoader.exists(path, "Texture2D"):
		texture = load(path) as Texture2D
	elif FileAccess.file_exists(path):
		var image := Image.load_from_file(path)
		if not image.is_empty():
			texture = ImageTexture.create_from_image(image)
	if cuts.is_empty() and (texture == null or texture.get_width() % width != 0 or texture.get_height() % height != 0):
		return {}
	var columns := count if texture == null else int(texture.get_width() / float(width))
	var rows := 1 if texture == null else int(texture.get_height() / float(height))
	if count > columns * rows:
		return {}
	var durations: Variant = entry.get("durations", [])
	if not durations is Array or (not durations.is_empty() and durations.size() != count):
		return {}
	if durations.is_empty():
		durations = []
		durations.resize(count)
		durations.fill(100)
	var total := 0.0
	for duration: Variant in durations:
		if not (duration is int or duration is float) or duration <= 0:
			return {}
		total += float(duration)
	var lifts: Variant = entry.get("lifts", [])
	if not lifts is Array or lifts.size() != count or not lifts.all(func(n: Variant) -> bool:
		return (n is float or n is int) and n >= 0 and n <= 1):
		lifts = []
	return {"name": name, "texture": texture, "cuts": cuts, "size": Vector2(width, height), "count": count,
		"columns": columns, "rows": rows, "durations": durations, "total": total, "loop": entry.get("loop", true),
		"strides": Stride.strides_of(entry, count), "grounded": Stride.grounded_of(entry, count),
		"lifts": lifts, "sounds": _sounds_of(entry, count)}

## A direction without sounds of its own has those of its motion, when they have as many cuts.
func _sounds_of(entry: Dictionary, count: int) -> Array:
	var own := SoundBox.sounds_of(entry, count)
	var base: Variant = _asset.motions.get(entry.get("of"))
	if not own.is_empty() or not base is Dictionary or _positive_int(base.get("frameCount")) != count:
		return own
	return SoundBox.sounds_of(base, count)

func _select(sheet: Dictionary, restart := false) -> void:
	if restart or _sheet.get("name") != sheet.get("name"):
		_ms = 0.0
		_shows += 1
	_sheet = sheet
	motion = sheet.get("name", "")

func _timed_frame(loop: bool) -> void:
	if _sheet.has("last_cut"):
		_show_frame(_sheet.last_cut)
		return
	var time := fmod(_ms, _sheet.total) if loop else _ms
	var frame := 0
	for duration: Variant in _sheet.durations:
		time -= float(duration)
		if time < 0.0 or frame == _sheet.count - 1:
			break
		frame += 1
	_show_frame(frame)

func _show_frame(frame: int, driven := false) -> void:
	var sprite := _sprite
	var size: Vector2 = _sheet.size
	var flip: bool = _sheet.flip
	var cut := clampi(frame, 0, _sheet.count - 1)
	sprite.remove_meta(&"workbench_original")
	var isolated: bool = not _sheet.cuts.is_empty()
	sprite.texture = _sheet.cuts[cut] if isolated else _sheet.texture
	if driven and not isolated:
		sprite.region_enabled = false
		sprite.hframes = _sheet.columns
		sprite.vframes = _sheet.rows
		sprite.frame = cut
	else:
		sprite.hframes = 1
		sprite.vframes = 1
		sprite.region_enabled = true
		var cell := 0 if isolated else cut
		var row := floori(cell / float(_sheet.columns))
		sprite.region_rect = Rect2(Vector2(cell % _sheet.columns, row) * size, size)
	sprite.set_meta(&"workbench_motion", _sheet.name)
	sprite.set_meta(&"workbench_cut", cut)
	sprite.set_meta(&"workbench_lift", 0.0 if _sheet.lifts.is_empty() else float(_sheet.lifts[cut]))
	_place(size, flip, _sheet.ground)

func _show_base(flip: bool, ground: Variant = null) -> void:
	var sprite := _sprite
	sprite.remove_meta(&"workbench_original")
	sprite.texture = _base.texture
	sprite.hframes = _base.hframes
	sprite.vframes = _base.vframes
	sprite.frame = _base.frame
	sprite.region_enabled = _base.region
	sprite.region_rect = _base.rect
	sprite.set_meta(&"workbench_motion", _base_name)
	sprite.set_meta(&"workbench_cut", _base.frame)
	sprite.remove_meta(&"workbench_lift")
	_place(sprite.get_rect().size, flip, ground)

func _place(size: Vector2, flip: bool, ground: Variant) -> void:
	_sprite.flip_h = flip
	_sprite.offset = _picture_origin(size, flip, ground)
	if _sprite.centered:
		_sprite.offset += size / 2.0

func _picture_origin(size: Vector2, flip: bool, ground: Variant) -> Vector2:
	var anchor := Vector2(Directions.widened_x(_anchor.x, _anchor_width, size.x), _anchor.y)
	if ground != null and not _room_feet:
		anchor.y = float(ground)
	return Vector2(anchor.x - size.x if flip else -anchor.x, -anchor.y)

static func _valid_name(name: String) -> bool:
	return not name.is_empty() and name not in [".", ".."] and not name.contains("/") and not name.contains("\\")

static func _positive_int(value: Variant) -> int:
	return int(value) if (value is int or value is float) and value >= 1 and value <= 65536 and value == floor(value) else 0

static func _read(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {}
	var json := JSON.new()
	return json.data if json.parse(Assets.text(path)) == OK and json.data is Dictionary else {}
