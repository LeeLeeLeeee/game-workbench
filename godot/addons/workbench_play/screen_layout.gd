extends RefCounted

const START_API := 1
const PAUSE_API := 1
const TALK_HEALTH_API := 1
const HIDDEN_COUNTERS_API := 1
const SMOOTH_UI_API := 1
const UI_EXTRAS_API := 1
const UI_FIT_API := 1
const FILE := "res://workbench-screen.json"
const SAFE := 9007199254740991
const END_LENGTH := 40 # As MAX_END_TEXT in gameScreen.ts.
## Which part of a UI set goes where, and the kinds of text a pixel font can enlarge. As screenUi.ts.
const SLOTS := {"health": ["bar"], "boss": ["bar"], "minimap": ["window", "dialog"], "talk": ["dialog", "window"], "end": ["window", "dialog"], "again": ["button"], "pointer": ["pointer"], "bubble": ["bubble"], "heart": ["heart"], "enemy": ["bar"]}
const TEXT_ROLES := ["text", "damage", "talk", "end"]
const FONT_TIMES := 4

static func read() -> Dictionary:
	if not FileAccess.file_exists(FILE):
		return {}
	var layout := parse(JSON.parse_string(FileAccess.get_file_as_string(FILE)))
	for key: String in layout.get("hidden", {}):
		layout.erase(key)
	return layout

static func parse(raw: Variant) -> Dictionary:
	if not raw is Dictionary or not _whole(raw.get("version"), 1) or raw.version != 1:
		return {}
	for key: String in raw:
		if key == "version" or (key in ["damageNumbers", "pause", "hideHealthInTalk"] and is_same(raw[key], true)):
			continue
		var piece: Variant = raw[key]
		if key == "ui" or key == "font":
			if not (_ui(piece) if key == "ui" else _font(piece)):
				return {}
			continue
		if key == "hidden":
			if not piece is Dictionary or piece.is_empty():
				return {}
			for name: String in piece:
				if name not in ["health", "ammo", "boss", "collection"] or not is_same(piece[name], true):
					return {}
			continue
		if key == "start":
			if not piece is Dictionary or not _line(piece.get("title")) or piece.title.length() > 20:
				return {}
			for field: String in piece:
				match field:
					"title": continue
					"background", "logo":
						if not _image(piece[field]):
							return {}
					"play":
						if not _line(piece.play) or piece.play.length() > 16:
							return {}
					"disabled":
						if not is_same(piece.disabled, true):
							return {}
					_: return {}
			continue
		if key == "end":
			if not piece is Dictionary or piece.size() != 1 or not _line(piece.get("text")):
				return {}
			continue
		if not piece is Dictionary or not _anchor(piece.get("at")):
			return {}
		var fields := ["at"]
		match key:
			"boss", "minimap":
				if not _whole(piece.get("width"), 1):
					return {}
				fields.append("width")
				if key == "boss":
					if piece.has("height") and not _whole(piece.height, 1):
						return {}
					fields.append("height")
			"health", "coin", "key", "ammo":
				if piece.has("image") and not _image(piece.image):
					return {}
				fields.append("image")
				if key == "health":
					if piece.get("style") not in ["bar", "hearts", "number"] or (piece.has("width") and not _whole(piece.width, 1)) \
							or (piece.has("height") and not _whole(piece.height, 1)):
						return {}
					fields.append_array(["style", "width", "height"])
			_:
				return {}
		for field: String in piece:
			if field not in fields:
				return {}
	return raw

static func _ui(value: Variant) -> bool:
	return value is Dictionary and not value.is_empty() and value.keys().all(func(slot: String) -> bool:
		var use: Variant = value[slot]
		return SLOTS.has(slot) and use is Dictionary and use.size() == 2 and _name(use.get("set")) and use.get("part") in SLOTS[slot])

static func _font(value: Variant) -> bool:
	if not value is Dictionary or not _name(value.get("id")) or value.size() != (2 if value.has("sizes") else 1):
		return false
	var sizes: Variant = value.get("sizes", {"text": 1})
	return sizes is Dictionary and not sizes.is_empty() and sizes.keys().all(func(role: String) -> bool:
		return role in TEXT_ROLES and _whole(sizes[role], 1) and sizes[role] <= FONT_TIMES)

## A folder of assets/ui or assets/fonts.
static func _name(value: Variant) -> bool:
	return value is String and RegEx.create_from_string("^[a-z0-9][a-z0-9-]{0,63}$").search(value) != null

static func _whole(value: Variant, low: int) -> bool:
	return (value is float or value is int) and value == floor(value) and value >= low and value <= SAFE

static func _line(value: Variant) -> bool:
	return value is String and not value.strip_edges().is_empty() and value.length() <= END_LENGTH and not value.contains("\n") and not value.contains("\r")

static func _anchor(value: Variant) -> bool:
	if not value is Dictionary or value.size() != 2:
		return false
	for axis: Array in [["left", "center", "right"], ["top", "bottom"]]:
		var present := axis.filter(func(key: String) -> bool: return value.has(key))
		if present.size() != 1 or not _whole(value[present[0]], -SAFE if present[0] == "center" else 0):
			return false
	return true

static func _image(value: Variant) -> bool:
	if not value is String or not value.to_lower().ends_with(".png") or RegEx.create_from_string("[\\\\:\\x00-\\x1f]").search(value) != null:
		return false
	for part: String in value.split("/"):
		if part in ["", ".", ".."]:
			return false
	return true

static func place(anchor: Dictionary, screen: Vector2, size: Vector2) -> Vector2:
	var free := (screen - size).max(Vector2.ZERO)
	var x := 0.0
	if anchor.has("center"):
		x = free.x / 2.0 + float(anchor.center)
	else:
		x = float(anchor.get("left", free.x - float(anchor.get("right", 0))))
	var y := float(anchor.get("top", free.y - float(anchor.get("bottom", 0))))
	return Vector2(x, y).clamp(Vector2.ZERO, free).round()

## The usual place, then the nearest free row below it.
static func info_top(line: Rect2, bottom: float, pieces: Array[Rect2]) -> float:
	var rows: Array[float] = [line.position.y]
	for piece in pieces:
		rows.append(maxf(line.position.y + 4.0, piece.end.y + 2.0))
	rows.sort()
	for y in rows:
		if y < line.position.y or y + line.size.y > bottom:
			continue
		var at := Rect2(Vector2(line.position.x, y), line.size)
		if not pieces.any(func(piece: Rect2) -> bool: return at.intersects(piece.grow(2.0))):
			return y
	return line.position.y
