extends RefCounted

## A value file as the game plays with it: as it is on disk, or as an open game last read it (live_game.gd).
static func text(path: String) -> String:
	return Engine.get_meta(&"workbench_live").text(path) if Engine.has_meta(&"workbench_live") else FileAccess.get_file_as_string(path)

static func read(path: String) -> Dictionary:
	var value = JSON.parse_string(text(path))
	return value if value is Dictionary else {}

## Isolate cuts before mipmapping. Filtering across a sheet would mix adjacent poses.
static func smooth_frames(image: Image, size: Vector2i, count: int) -> Array[Texture2D]:
	var frames: Array[Texture2D] = []
	if image == null or image.is_empty() or size.x <= 0 or size.y <= 0:
		return frames
	if image.is_compressed() and image.decompress() != OK:
		return frames
	var columns := floori(float(image.get_width()) / size.x)
	if columns * floori(float(image.get_height()) / size.y) < count:
		return frames
	for i in count:
		var at := Vector2i(i % columns, floori(float(i) / columns)) * size
		var cut := image.get_region(Rect2i(at, size))
		cut.generate_mipmaps()
		frames.append(ImageTexture.create_from_image(cut))
	return frames

static var _shared := {} # Path, cut size and count, to weak references: the cuts live as long as somebody shows them.

## The cuts of a sheet on disk, the same ones for everybody who shows them, as load() does for a whole sheet.
static func smooth_sheet(path: String, size: Vector2i, count: int) -> Array[Texture2D]:
	var key := [path, size, count]
	var frames: Array[Texture2D] = []
	frames.assign(_shared.get(key, []).map(func(kept: WeakRef) -> Texture2D: return kept.get_ref()))
	if not frames.is_empty() and not frames.has(null):
		return frames
	var image: Image
	if ResourceLoader.exists(path, "Texture2D"):
		image = (load(path) as Texture2D).get_image()
	elif FileAccess.file_exists(path):
		image = Image.load_from_file(path)
	if image == null or size.x <= 0 or size.y <= 0 or image.get_width() % size.x != 0 or image.get_height() % size.y != 0:
		return []
	frames = smooth_frames(image, size, count)
	_shared[key] = frames.map(func(frame: Texture2D) -> WeakRef: return weakref(frame))
	return frames

## 대응표(res://workbench-skills.json)에서 skill.json 경로를 읽습니다. 없거나 틀리면 "".
static func skill_path(name: String) -> String:
	if RegEx.create_from_string("^[a-z][a-z0-9_]{0,47}$").search(name) == null: return ""
	if not FileAccess.file_exists("res://workbench-skills.json"): return ""
	var json := JSON.new()
	if json.parse(text("res://workbench-skills.json")) != OK: return ""
	var table: Variant = json.data
	if not table is Dictionary: return ""
	var version: Variant = table.get("version")
	if not (version is int or version is float) or version != 1: return ""
	var skills: Variant = table.get("skills")
	if not skills is Dictionary: return ""
	var entry: Variant = skills.get(name)
	if not entry is Dictionary: return ""
	var skill: Variant = entry.get("skill")
	if not skill is String or RegEx.create_from_string("^[a-z][a-z0-9-]{0,47}$").search(skill) == null: return ""
	var path := "res://assets/skills/%s/skill.json" % skill
	var stored_path: Variant = entry.get("path")
	return path if stored_path is String and stored_path == path and FileAccess.file_exists(path) else ""

static func projectile_effect(path: String, skill: Variant) -> String:
	if not skill is String or RegEx.create_from_string("^[a-z][a-z0-9-]{0,47}$").search(skill) == null: return ""
	if path.trim_prefix("res://") != "assets/skills/%s/skill.json" % skill: return ""
	var table_path := "res://workbench-skills.json"
	if not FileAccess.file_exists(table_path): return ""
	var table := read(table_path)
	var version: Variant = table.get("version")
	if not (version is int or version is float) or version != 1: return ""
	var effects: Variant = table.get("projectileEffects")
	if not effects is Dictionary: return ""
	var effect: Variant = effects.get(skill)
	return effect if effect is String and RegEx.create_from_string("^[a-z][a-z0-9-]{0,47}$").search(effect) != null else ""

static func motion(asset: Dictionary, name: String, fps: float) -> Dictionary:
	var motions: Variant = asset.get("motions")
	if not motions is Dictionary:
		return {}
	var direct := _motion_timing(motions.get(name), fps)
	if not direct.is_empty():
		direct.name = name
		return direct
	for key: String in motions:
		var entry: Variant = motions[key]
		if entry is Dictionary and entry.get("of") == name and entry.get("dir") in ["e", "s", "w", "n", "se", "sw", "nw", "ne"]:
			var variant := _motion_timing(entry, fps)
			if not variant.is_empty():
				variant.name = key
				return variant
	return {}

static func _motion_timing(entry: Variant, fps: float) -> Dictionary:
	if not entry is Dictionary or not entry.get("durations", []) is Array:
		return {}
	var declared: Variant = entry.get("frameCount")
	var frames := int(declared) if (declared is int or declared is float) and declared > 0 and declared == floor(declared) else 0
	var times: Array = entry.get("durations", []).duplicate()
	if times.is_empty() and frames > 0:
		times.resize(frames)
		times.fill(roundi(1000.0 / fps))
	if times.is_empty() or times.any(func(ms): return not (ms is float or ms is int) or ms <= 0):
		return {}
	var result := {"durations": times}
	for key in ["loop", "hurtboxes", "frameWidth", "frameHeight", "frameCount", "partRig", "directionGroundY"]:
		if entry.has(key): result[key] = entry[key]
	return result

## A sound's files and how far each play may be higher or lower, in percent; {} without its first file.
static func sound(id: String) -> Dictionary:
	if id.is_empty() or id.contains("/") or id.contains("\\") or id in [".", ".."]: return {}
	var base := "res://assets/sounds".path_join(id)
	var entry := read(base.path_join("sound.json"))
	var more: Variant = entry.get("more")
	var files: Array[AudioStream] = []
	for file: Variant in [entry.get("file")] + (more if more is Array else []):
		if file is String and not file.is_empty() and file.get_file() == file and ResourceLoader.exists(base.path_join(file)):
			files.append(load(base.path_join(file)) as AudioStream)
		elif files.is_empty(): return {}
	var pitch: Variant = entry.get("pitch")
	return {"files": files, "pitch": clampf(pitch, 0.0, 20.0) if pitch is int or pitch is float else 0.0}
