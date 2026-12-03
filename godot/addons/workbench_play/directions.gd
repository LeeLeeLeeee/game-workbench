extends RefCounted

const TOP_DOWN := ["e", "s", "w", "n"]
const QUARTER := ["se", "sw", "nw", "ne"]

static var _warned_missing: Dictionary = {}


static func pick(asset: Dictionary, motion: String, facing: Vector2) -> Dictionary:
	var fallback := {"motion": motion, "flip": facing.x < 0}
	var directions: Variant = asset.get("directions")
	if not directions is Dictionary or facing == Vector2.ZERO:
		return fallback
	var camera: Variant = directions.get("set")
	if camera != "top-down" and camera != "quarter":
		return fallback
	var quarter: bool = camera == "quarter"
	var order := QUARTER if quarter else TOP_DOWN
	var offset := PI / 4.0 if quarter else 0.0
	var direction: String = order[posmod(roundi((facing.angle() - offset) / (PI / 2.0)), 4)]
	var mirrors: Variant = directions.get("flip")
	var source: Variant = mirrors.get(direction, direction) if mirrors is Dictionary else direction
	var flip: bool = source != direction
	if source == directions.get("base"):
		return {"motion": motion, "flip": flip}
	var motions: Variant = asset.get("motions")
	if motions is Dictionary:
		for name in motions:
			var entry: Variant = motions[name]
			if entry is Dictionary and entry.get("of") == motion and entry.get("dir") == source:
				return {"motion": name, "flip": flip}
	var warning_key := "%s:%s:%s" % [asset.hash(), motion, direction]
	if not _warned_missing.has(warning_key):
		_warned_missing[warning_key] = true
		push_warning("방향 동작이 없습니다: %s (%s)" % [motion, direction])
	return fallback
