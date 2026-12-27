extends RefCounted

# Generated from app/src/shared/motionNames.json by npm run addon-versions.
const IDLE_NAMES := ["idle","대기","서 있기","서있기","stand"]
const IDLE_COMPOSE := {"대":"대","기":"기","서":"서","있":"있","있":"있"}
const TOP_DOWN := ["e", "s", "w", "n"]
const MIRROR := {"e": "w", "w": "e", "se": "sw", "sw": "se", "ne": "nw", "nw": "ne"}
const QUARTER := ["se", "sw", "nw", "ne"]

static var _warned_missing: Dictionary = {}


static func available_motions(motions: Variant, folder: String) -> Dictionary:
	var result := {}
	if not motions is Dictionary:
		return result
	for name: String in motions:
		if not motions[name] is Dictionary or name in ["", ".", ".."] or name.contains("/") or name.contains("\\"):
			continue
		var path := folder.path_join(name + ".png")
		if FileAccess.file_exists(path) or ResourceLoader.exists(path, "Texture2D"):
			result[name] = motions[name]
	return result


static func _is_idle(name: String) -> bool:
	var normalized := name.strip_edges().to_lower()
	for parts: String in IDLE_COMPOSE:
		normalized = normalized.replace(parts, IDLE_COMPOSE[parts])
	return normalized in IDLE_NAMES


static func idle_name(motions: Variant) -> String:
	if not motions is Dictionary:
		return ""
	for name: String in motions:
		if _is_idle(name):
			return name
	for name: String in motions:
		var entry: Variant = motions[name]
		if entry is Dictionary and _is_idle(str(entry.get("of", ""))):
			return name
	return ""


static func choice(motions: Variant, motion: String, flip: bool) -> Dictionary:
	var result := {"motion": motion, "flip": flip}
	var entry: Variant = motions.get(motion) if motions is Dictionary else null
	if not entry is Dictionary:
		return result
	var y: Variant = ground_y(entry)
	if y != null:
		result["groundY"] = y
	return result


static func ground_y(entry: Dictionary) -> Variant:
	var rig: Variant = entry.get("partRig")
	var rig_y: Variant = rig.get("groundY") if rig is Dictionary else null
	if rig_y is int or (rig_y is float and is_finite(rig_y) and rig_y == floor(rig_y)):
		return int(rig_y)
	var y: Variant = entry.get("directionGroundY")
	var height: Variant = entry.get("frameHeight")
	if (y is int or y is float) and (height is int or height is float) and y == floor(y) and y >= 0 and y < height:
		return int(y)
	return null


static func registered_anchor(entry: Dictionary) -> Variant:
	var anchor: Variant = entry.get("anchor")
	var x: Variant
	var y: Variant
	if anchor is Array and anchor.size() == 2:
		x = anchor[0]
		y = anchor[1]
	elif anchor is Dictionary:
		x = anchor.get("x")
		y = anchor.get("y")
	if (x is int or x is float) and (y is int or y is float) and is_finite(x) and is_finite(y) and x == floor(x) and y == floor(y):
		return Vector2(x, y)
	return null


## aixel widens a motion's canvas by the same columns on both sides, so an x on the base canvas moves by half of what the
## width grew. Rounded down, like the middle of a picture with an odd width.
static func widened_x(x: float, base_width: float, width: float) -> float:
	return x + floorf((width - base_width) / 2.0)


## The feet on `entry`'s own canvas. `saved` is already on it; the base picture's anchor moves with a wider canvas.
static func picture_anchor(entry: Dictionary, base: Dictionary, saved: Vector2) -> Vector2:
	var anchor: Variant = registered_anchor(entry)
	if anchor == null:
		anchor = registered_anchor(base)
		var width: Variant = entry.get("frameWidth")
		var base_width: Variant = base.get("frameWidth")
		if anchor != null and (width is int or width is float) and (base_width is int or base_width is float):
			anchor.x = widened_x(anchor.x, base_width, width)
	var point: Vector2 = saved if anchor == null else anchor
	var ground: Variant = ground_y(entry)
	if ground == null:
		ground = ground_y(base)
	if ground != null:
		point.y = float(ground)
	return point


static func sector(asset: Dictionary, facing: Vector2) -> String:
	var directions: Variant = asset.get("directions")
	if not directions is Dictionary or facing == Vector2.ZERO:
		return ""
	var camera: Variant = directions.get("set")
	if camera != "top-down" and camera != "quarter":
		return ""
	var quarter: bool = camera == "quarter"
	var order := QUARTER if quarter else TOP_DOWN
	var offset := PI / 4.0 if quarter else 0.0
	return order[posmod(roundi((facing.angle() - offset) / (PI / 2.0)), 4)]


static func pick(asset: Dictionary, motion: String, facing: Vector2, idle := false, usable := Callable()) -> Dictionary:
	var motions: Variant = asset.get("motions")
	var fallback := choice(motions, motion, facing.x < 0)
	var direction := sector(asset, facing)
	if direction.is_empty():
		return fallback
	var directions: Dictionary = asset.directions
	# A drawn basis does not imply that this motion has both sides.
	var sources := [direction]
	if MIRROR.has(direction):
		sources.append(MIRROR[direction])
	var mirrors: Variant = directions.get("flip")
	var source: Variant = mirrors.get(direction) if mirrors is Dictionary else null
	if source is String and not sources.has(source):
		sources.append(source)
	# A mirrored idle motion comes before a still picture: the still has no hand for a held item.
	for still: bool in ([false, true] if idle else [false]):
		for from: String in sources:
			var found := _direction_choice(motions, motion, from, directions.get("base"), from != direction, still, usable)
			if not found.is_empty():
				return found
	var warning_key := "%s:%s:%s" % [asset.hash(), motion, direction]
	if not _warned_missing.has(warning_key):
		_warned_missing[warning_key] = true
		push_warning("방향 동작이 없습니다: %s (%s)" % [motion, direction])
	return fallback


static func _direction_choice(motions: Variant, motion: String, direction: String, base: Variant, flip: bool, still: bool, usable: Callable) -> Dictionary:
	if still:
		var basis := "기준그림-" + direction
		if motions is Dictionary and motions.has(basis) and (not usable.is_valid() or usable.call(basis)):
			return choice(motions, basis, flip)
		return {}
	if direction == base and (not usable.is_valid() or usable.call(motion)):
		return choice(motions, motion, flip)
	if not motions is Dictionary:
		return {}
	for name: String in motions:
		var entry: Variant = motions[name]
		if entry is Dictionary and entry.get("of") == motion and entry.get("dir") == direction:
			if not usable.is_valid() or usable.call(name):
				return choice(motions, name, flip)
	return {}
