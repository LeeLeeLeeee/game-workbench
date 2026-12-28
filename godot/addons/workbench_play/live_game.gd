extends CanvasLayer
## 「이 방 처음부터」 in a game the app keeps open (W203): the game reads the skills' and characters' values again and
## opens the room as it was when the hero came in. Only a game started with ARG has one, so an exported game and one
## started from Godot's editor play as if this file did not exist.
## It stands in the window, over every room, and every reader of these values asks it (assets.gd text), so between two
## presses the whole game, doors included, plays with what was read at the last one. FILE tells the app what that is; its
## shape is app/src/shared/liveGame.ts.

const PlayerLife = preload("player_life.gd")
const RoomLinks = preload("room_links.gd")
const PixelScreen = preload("pixel_screen.gd")
const ScreenLayout = preload("screen_layout.gd")
const SideFight = preload("side_fight.gd")
const SoundBox = preload("sound_box.gd")
const META := &"workbench_live"
const ARG := "--workbench-live"
const FILE := "res://.workbench/live.json"
const SKILLS := "res://assets/skills"
const SETTINGS := {"res://workbench-skills.json": "스킬 이름 값을", "res://workbench-characters.json": "캐릭터 설정 값을",
	"res://workbench-weapons.json": "무기 설정 값을", "res://workbench-statuses.json": "상태 값을"}
const KINDS := {"skill.json": "스킬 값을", "asset.json": "캐릭터 값을", "item.json": "아이템 값을"}
const KEY := KEY_F5
const NOTICE_SECONDS := 2.6

var _host: Node2D
## What the hero brought into this room; a room changes it from then on.
var _entered := {}
## path -> {text, data, sha256} in use, and path -> why of those that could not be read.
var _used := {}
var _failed := {}
var _reopen := {}
var _read_at := ""
var _failed_at := ""
var _dirty := true
var _button := Button.new()
var _notice := Label.new()
var _notice_left := 0.0
var _letters := 0

## Called first by every room, before it reads anything.
static func enter(host: Node2D) -> void:
	if not Engine.has_meta(META):
		if ARG not in OS.get_cmdline_user_args() or not OS.has_feature("editor"):
			return
		var made := new()
		made.name = "WorkbenchLiveGame"
		Engine.set_meta(META, made)
		host.get_tree().root.add_child.call_deferred(made) # The window is still adding the room.
	Engine.get_meta(META).open(host)

func _init() -> void:
	layer = 110 # Over room_end.gd and the notice of screen_feel.gd.
	process_mode = Node.PROCESS_MODE_ALWAYS
	var found := _read_all(_start_paths())
	_used = found.read
	_read_at = _now()
	_fail(found.failed)

func _exit_tree() -> void:
	Engine.remove_meta(META)

func _ready() -> void:
	_button.text = "이 방 처음부터" + ("  F5" if _has_key() else "")
	_button.focus_mode = Control.FOCUS_NONE # Or Space would press it.
	_button.pressed.connect(again)
	for state: Array in [["normal", 0.7], ["hover", 0.85], ["pressed", 1.0]]:
		_button.add_theme_stylebox_override(state[0], _box(Color(0, 0, 0, state[1])))
	add_child(_button)
	_notice.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_notice.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	add_child(_notice)
	if _notice.text.is_empty():
		_notice.hide()

func open(host: Node2D) -> void:
	_host = host
	var arrival: Dictionary = host.get_tree().get_meta(RoomLinks.ARRIVAL, {})
	_entered = arrival.duplicate(true) if arrival.get("path") == host.scene_file_path else {}

## The content of a file in use. A value file the game needs for the first time is read now.
func text(path: String) -> String:
	if not KINDS.has(path.get_file()) and not SETTINGS.has(path):
		return FileAccess.get_file_as_string(path)
	if not _used.has(path) and not _failed.has(path) and FileAccess.file_exists(path):
		var found := _read(path)
		if found.has("why"):
			_fail(_failed.merged({path: found.why}))
		else:
			_used[path] = found
		_dirty = true
	return _used[path].text if _used.has(path) else "" # As a broken file reads.

func again() -> void:
	if not is_instance_valid(_host) or not _host.is_inside_tree() or _host.scene_file_path.is_empty():
		return
	var paths := {}
	for path: String in _start_paths() + _used.keys() + _failed.keys():
		paths[path] = true
	var found := _read_all(paths.keys())
	_dirty = true
	if not found.failed.is_empty():
		_fail(found.failed)
		# The fight add-on of an older game reads the files itself and would find the broken ones: go on in this room.
		if ResourceLoader.exists(SideFight.PLAY) and not load(SideFight.PLAY).get_script_constant_map().has("LIVE_API"):
			return
	else:
		_keep_old_pictures(found.read)
		_say(_news(found.read), false)
		_used = found.read
		_failed = {}
		_read_at = _now()
	get_tree().paused = false
	var viewport := _host.get_viewport()
	if viewport.has_meta(SoundBox.META):
		SoundBox.of(viewport).silence()
	PlayerLife.swap.call_deferred(_host, load(_host.scene_file_path), _entered.duplicate(true))

## Whether the button is at this place of the window (screen_menu.gd).
func covers(at: Vector2) -> bool:
	return _button.get_global_rect().has_point(at)

func _input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo and KEY in [event.keycode, event.physical_keycode] and _has_key():
		get_viewport().set_input_as_handled()
		again()

func _process(delta: float) -> void:
	if _dirty:
		_dirty = false
		_write()
	if _notice_left > 0.0:
		_notice_left -= delta
		if _notice_left <= 0.0:
			_notice.hide()
	_place()

## A game that has something of its own on F5 keeps it. Godot's own ui_filedialog_refresh is not one.
static func _has_key() -> bool:
	return not InputMap.get_actions().any(func(action: StringName) -> bool:
		return not action.begins_with("ui_") and InputMap.action_get_events(action).any(func(event: InputEvent) -> bool:
			return event is InputEventKey and KEY in [event.keycode, event.physical_keycode]))

## What the game has from the start; asset.json and item.json join as rooms need them.
static func _start_paths() -> Array:
	var skills := Array(DirAccess.get_directories_at(SKILLS)) if DirAccess.dir_exists_absolute(SKILLS) else []
	return SETTINGS.keys() + skills.map(func(folder: String) -> String: return SKILLS.path_join(folder).path_join("skill.json"))

static func _read_all(paths: Array) -> Dictionary:
	var result := {"read": {}, "failed": {}}
	for path: String in paths:
		if not FileAccess.file_exists(path):
			continue
		var found := _read(path)
		if found.has("why"):
			result.failed[path] = found.why
		else:
			result.read[path] = found
	return result

static func _read(path: String) -> Dictionary:
	var bytes := FileAccess.get_file_as_bytes(path)
	var words := bytes.get_string_from_utf8()
	if words.strip_edges().is_empty():
		return {"why": "파일이 비어 있습니다."}
	var json := JSON.new()
	if json.parse(words) != OK:
		var line := json.get_error_line()
		return {"why": "파일이 중간에서 끊겼습니다." if line >= words.strip_edges().count("\n") else "%d번째 줄이 잘못됐습니다." % (line + 1)}
	if not json.data is Dictionary:
		return {"why": "파일 내용이 값이 아닙니다."}
	var hashing := HashingContext.new()
	hashing.start(HashingContext.HASH_SHA256)
	hashing.update(bytes)
	return {"text": words, "data": json.data, "sha256": hashing.finish().hex_encode()}

## Godot keeps a picture it loaded, so an asset.json that cuts its pictures another way waits until the game is opened again.
func _keep_old_pictures(read: Dictionary) -> void:
	_reopen = {}
	for path: String in read:
		if path.get_file() == "asset.json" and _used.has(path) and not _same_cuts(_used[path].data, read[path].data):
			read[path] = _used[path]
			_reopen[path] = true

static func _same_cuts(old: Dictionary, new: Dictionary) -> bool:
	var before: Variant = old.get("motions")
	var after: Variant = new.get("motions")
	if not before is Dictionary or not after is Dictionary:
		return true
	return before.keys().all(func(name: String) -> bool:
		var one: Variant = before[name]
		var other: Variant = after.get(name)
		return not one is Dictionary or not other is Dictionary \
			or ["frameWidth", "frameHeight", "frameCount"].all(func(key: String) -> bool: return one.get(key) == other.get(key)))

func _news(read: Dictionary) -> String:
	if not _reopen.is_empty():
		return "값을 새로 읽었습니다. %s의 그림이 바뀌었습니다. 게임을 다시 켜면 보입니다." % _name(_reopen.keys()[0])
	var changed := read.keys().filter(func(path: String) -> bool:
		return path.get_file() == "skill.json" and _used.has(path) and _used[path].data.get("damage") != read[path].data.get("damage"))
	return "값을 새로 읽었습니다." + (" %s 피해 %d" % [_name(changed[0]), int(read[changed[0]].data.get("damage", 0))] if changed.size() == 1 else "")

func _fail(failed: Dictionary) -> void:
	_failed = failed
	if failed.is_empty():
		return
	_failed_at = _now()
	var path: String = failed.keys()[0]
	var words := "%s 읽지 못했습니다. %s" % [SETTINGS[path] if SETTINGS.has(path) else "%s %s" % [_name(path), KINDS[path.get_file()]], failed[path]]
	if failed.size() > 1:
		words += " 이런 파일이 %d개 더 있습니다." % (failed.size() - 1)
	if _used.has(path):
		words += " 앞의 값%s으로 계속합니다." % ("(피해 %d)" % int(_used[path].data.damage) if _used[path].data.get("damage") is float else "")
	_say(words, true)

func _name(path: String) -> String:
	var data: Dictionary = _used[path].data if _used.has(path) else {}
	var named: Variant = data.get("name") if path.get_file() == "skill.json" else data.get("displayName")
	return "「%s」" % (named if named is String and not named.is_empty() else path.get_base_dir().get_file())

func _write() -> void:
	var files := {}
	for path: String in _used:
		files[path.trim_prefix("res://")] = {"sha256": _used[path].sha256} if path.get_file() == "asset.json" \
			else {"sha256": _used[path].sha256, "data": _used[path].data}
	var failed: Variant = null
	if not _failed.is_empty():
		failed = {"at": _failed_at, "files": _failed.keys().map(func(path: String) -> Dictionary:
			return {"path": path.trim_prefix("res://"), "why": _failed[path]})}
	var path := ProjectSettings.globalize_path(FILE)
	var unfinished := "%s.%d.tmp" % [path, OS.get_process_id()]
	DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	var file := FileAccess.open(unfinished, FileAccess.WRITE)
	if file == null:
		push_warning("켜 둔 게임이 쓰는 값을 앱에 알리지 못했습니다: " + path)
		return
	file.store_string(JSON.stringify({"version": 1, "pid": OS.get_process_id(), "at": _read_at, "files": files,
		"reopen": _reopen.keys().map(func(one: String) -> String: return one.trim_prefix("res://")), "failed": failed}, "  "))
	file.close()
	DirAccess.rename_absolute(unfinished, path)

static func _now() -> String:
	return Time.get_datetime_string_from_system(true) + "Z"

func _say(words: String, bad: bool) -> void:
	_notice.text = words
	var box := _box(Color(0, 0, 0, 0.85))
	box.border_width_left = 4
	box.border_color = Color("#ff5a4d") if bad else Color("#5fd48a")
	_notice.add_theme_stylebox_override("normal", box)
	_letters = 0 # The new box has no margins yet.
	_notice.show()
	_notice_left = 0.0 if bad else NOTICE_SECONDS # What went wrong stays until the next press.

static func _box(color: Color) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = color
	box.set_corner_radius_all(4)
	return box

## The button stands in the top right corner, below what the game shows there.
func _place() -> void:
	var area := get_window().get_visible_rect().size
	var letters := maxi(12, roundi(7.0 * minf(area.x / PixelScreen.BASE.x, area.y / PixelScreen.BASE.y)))
	for control: Control in [_button, _notice] if letters != _letters else []:
		control.add_theme_font_size_override("font_size", letters)
		for state: String in ["normal", "hover", "pressed"]:
			var box := control.get_theme_stylebox(state) as StyleBoxFlat
			if box != null:
				box.content_margin_left = letters * 0.7
				box.content_margin_right = letters * 0.7
				box.content_margin_top = letters * 0.35
				box.content_margin_bottom = letters * 0.35
	_letters = letters
	_button.size = _button.get_combined_minimum_size()
	var at := Rect2(Vector2(area.x - letters - _button.size.x, letters), _button.size)
	var pieces := _pieces()
	for i in pieces.size():
		pieces[i] = pieces[i].grow_side(SIDE_BOTTOM, ceilf(letters * 0.5))
	_button.position = Vector2(at.position.x, ScreenLayout.info_top(at, area.y, pieces))
	_notice.position = Vector2(letters, _button.position.y + _button.size.y + letters * 0.5)
	_notice.size = Vector2(area.x - 2.0 * letters, 0)

## Hearts and other placed pieces of the game's screen, in window pixels.
func _pieces() -> Array[Rect2]:
	var pieces: Array[Rect2] = []
	if not is_instance_valid(_host) or not _host.is_inside_tree():
		return pieces
	var pixel: PixelScreen = _host.pixel_screen
	var from := pixel.text.position if pixel != null else Vector2.ZERO
	var times := pixel.units() if pixel != null else 1.0
	if is_instance_valid(_host.life) and _host.life._hearts.visible:
		pieces.append(Rect2(from + _host.life._hearts.position * times, _host.life._hearts.size * times))
	if is_instance_valid(_host.screen_hud):
		var hud := pixel.ui_units() if pixel != null else float(PixelScreen.hud_units(_host.get_viewport()))
		for box: Rect2 in _host.screen_hud.placed_boxes():
			pieces.append(Rect2(from + box.position * hud, box.size * hud))
	return pieces
