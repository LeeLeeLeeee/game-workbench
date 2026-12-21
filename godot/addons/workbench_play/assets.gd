extends RefCounted

static func read(path: String) -> Dictionary:
	var value = JSON.parse_string(FileAccess.get_file_as_string(path))
	return value if value is Dictionary else {}

## 대응표(res://workbench-skills.json)에서 skill.json 경로를 읽습니다. 없거나 틀리면 "".
static func skill_path(name: String) -> String:
	if RegEx.create_from_string("^[a-z][a-z0-9_]{0,47}$").search(name) == null: return ""
	var file := FileAccess.open("res://workbench-skills.json", FileAccess.READ)
	if file == null: return ""
	var json := JSON.new()
	if json.parse(file.get_as_text()) != OK: return ""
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

static func sound(id: String) -> AudioStream:
	if id.is_empty() or id.contains("/") or id.contains("\\") or id in [".", ".."]: return null
	var base := "res://assets/sounds".path_join(id)
	var file: String = read(base.path_join("sound.json")).get("file", "")
	if file.is_empty() or file.get_file() != file or not ResourceLoader.exists(base.path_join(file)): return null
	return load(base.path_join(file)) as AudioStream
