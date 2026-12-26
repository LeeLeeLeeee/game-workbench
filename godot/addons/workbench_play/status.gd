extends RefCounted
## How a status a skill puts on a body runs, a millisecond at a time. The app's statusRules.ts has the same numbers
## and order. A body is one Dictionary, shared by everything that can hit it: `status` is the one on it, `clock` its time in
## ms, and `stopLimit` is there for a boss and the hero only.

const Art = preload("status_art.gd")
const FILE := "res://workbench-statuses.json"
## A boss and the hero stand still this long at a time, and then only slow down for as long as the rest.
const STOP_MS := 2000
const REST_MS := 4000
const SLOW := 40 # How fast a slowed body walks and moves, in %.
const END_MS := 800 # The pieces fly apart after the end.

static var _told := {}

static func new_body(limited := false) -> Dictionary:
	return {"clock": 0, "stopLimit": {"until": 0, "restUntil": 0}} if limited else {"clock": 0}

## A skill's own status, or the one of the game its ID names; {} without a usable one.
static func of_skill(combat: Dictionary) -> Dictionary:
	var status: Variant = combat.get("status")
	if status == null:
		return {}
	if status is String:
		# assets.gd does not come along everywhere this file does.
		var words: String = "" if not FileAccess.file_exists(FILE) else Engine.get_meta(&"workbench_live").text(FILE) if Engine.has_meta(&"workbench_live") else FileAccess.get_file_as_string(FILE)
		var file: Variant = JSON.parse_string(words) if not words.is_empty() else null
		var all: Variant = file.get("statuses") if file is Dictionary and file.get("version") == 1 else null
		if all is Dictionary and _usable(all.get(status)):
			return all[status]
	elif _usable(status):
		return status
	if not _told.has(str(status)):
		_told[str(status)] = true
		push_warning("상태를 읽을 수 없어 걸지 않습니다: " + (status if status is String else str(status.get("kind") if status is Dictionary else status)))
	return {}

static func _usable(status: Variant) -> bool:
	if not status is Dictionary or not status.get("kind") in Art.RAMPS or not status.get("move") in ["stop", "slow", "keep"]:
		return false
	if not ["ms", "damagePerSecond", "cover"].all(func(key: String) -> bool: return status.get(key) is float or status.get(key) is int):
		return false
	if status.has("effect"):
		var effect: Variant = status.effect
		if not effect is Dictionary or not effect.get("id") is String or not effect.get("colour") is String \
			or not effect.colour.is_valid_html_color() or not effect.get("at") in ["middle", "feet"]:
			return false
	var layers: Variant = status.get("layers")
	return layers is Dictionary and ["ground", "body", "attach", "scatter"].all(func(name: String) -> bool:
		return layers.get(name) is Dictionary and layers[name].get("on") is bool \
			and (name == "body" or layers[name].get("strength") is float or layers[name].get("strength") is int))

## The status that is on, {} when there is none or it is over.
static func current(body: Dictionary) -> Dictionary:
	var status: Dictionary = body.get("status", {})
	return {} if status.has("endedAt") else status

static func stops(body: Dictionary) -> bool:
	return current(body).get("move") == "stop"

## How fast the body goes now: 0 stopped, 1 as usual.
static func rate(body: Dictionary) -> float:
	match current(body).get("move"):
		"stop": return 0.0
		"slow": return SLOW / 100.0
	return 1.0

static func _limited(body: Dictionary, move: String, time: int) -> String:
	if not body.has("stopLimit") or move != "stop":
		return move
	var limit: Dictionary = body.stopLimit
	if time < limit.restUntil and time >= limit.until:
		return "slow"
	if time >= limit.until:
		limit.until = time + STOP_MS
		limit.restUntil = limit.until + REST_MS
	return "stop"

## A stop that ended before its limit starts the rest from now.
static func _freed(body: Dictionary, time: int) -> void:
	if body.has("stopLimit") and time < body.stopLimit.until:
		body.stopLimit.until = time
		body.stopLimit.restUntil = time + REST_MS

static func put(body: Dictionary, look: Dictionary, time: int) -> void:
	var old := current(body)
	if old.get("move") == "stop" and look.move != "stop":
		_freed(body, time)
	var same: bool = not old.is_empty() and old.look.kind == look.kind and old.look.get("effect", {}).get("id") == look.get("effect", {}).get("id")
	body.status = {"look": look, "at": old.at if same else time, "until": time + int(look.ms),
		"since": old.since if old else time, "move": _limited(body, look.move, time)}

static func end(body: Dictionary, time: int) -> void:
	var status := current(body)
	if status.is_empty():
		return
	if status.move == "stop":
		_freed(body, time)
	status.endedAt = time

## One millisecond. Returns the damage of a full second and whether the status ends now; the caller takes the damage first.
static func step(body: Dictionary, time: int) -> Dictionary:
	var status: Dictionary = body.get("status", {})
	if status.has("endedAt") and time >= status.endedAt + END_MS:
		body.erase("status")
	if status.is_empty() or status.has("endedAt") or time > status.until:
		return {"damage": 0, "ends": false}
	var on: int = time - status.since
	if status.move == "stop" and body.has("stopLimit") and time >= body.stopLimit.until:
		status.move = "slow"
	return {"damage": int(status.look.damagePerSecond) if on > 0 and on % 1000 == 0 else 0, "ends": time == status.until}

## Whether a clock of this body goes on in this millisecond. Each clock keeps what a slowed one has saved up in `keeper`.
static func paced(body: Dictionary, keeper: Dictionary) -> bool:
	var status := current(body)
	if status.is_empty():
		keeper.erase("pace")
		return true
	if status.move != "slow":
		return status.move == "keep"
	keeper.pace = keeper.get("pace", 0) + SLOW
	if keeper.pace < 100:
		return false
	keeper.pace -= 100
	return true
