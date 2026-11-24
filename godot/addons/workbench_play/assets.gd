extends RefCounted

static func read(path: String) -> Dictionary:
	var value = JSON.parse_string(FileAccess.get_file_as_string(path))
	return value if value is Dictionary else {}

static func motion(asset: Dictionary, name: String, fps: float) -> Dictionary:
	var entry: Dictionary = asset.get("motions", {}).get(name, {})
	var frames := int(entry.get("frameCount", 0))
	var times: Array = entry.get("durations", []).duplicate()
	if times.is_empty() and frames > 0:
		times.resize(frames)
		times.fill(roundi(1000.0 / fps))
	if times.is_empty() or times.any(func(ms): return not (ms is float or ms is int) or ms <= 0):
		return {}
	var result := {"durations": times}
	for key in ["loop", "hurtboxes"]:
		if entry.has(key): result[key] = entry[key]
	return result

static func sound(id: String) -> AudioStream:
	if id.is_empty() or id.contains("/") or id.contains("\\") or id in [".", ".."]: return null
	var base := "res://assets/sounds".path_join(id)
	var file: String = read(base.path_join("sound.json")).get("file", "")
	if file.is_empty() or file.get_file() != file or not ResourceLoader.exists(base.path_join(file)): return null
	return load(base.path_join(file)) as AudioStream
