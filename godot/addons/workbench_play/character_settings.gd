extends RefCounted
## What a person set for each character of the game, from res://workbench-characters.json. The app writes it with
## src/shared/characterSettings.ts, whose reading and numbers this file repeats (tests/godot/character-settings.test.ts).
## Every value is optional: a missing or wrong one plays as before.

const Assets = preload("assets.gd")
const FILE := "res://workbench-characters.json"
const STATES := ["idle", "move", "jump", "land", "hit", "defeat"]
const KEYS := {"Q": KEY_Q, "W": KEY_W, "E": KEY_E, "A": KEY_A, "S": KEY_S, "D": KEY_D, "Shift": KEY_SHIFT, "Z": KEY_Z, "X": KEY_X, "C": KEY_C,
	"MouseLeft": MOUSE_BUTTON_LEFT, "MouseRight": MOUSE_BUTTON_RIGHT}
const KEY_NAMES := {"MouseLeft": "마우스 왼쪽", "MouseRight": "마우스 오른쪽"}
const MAX_ATTACKS := 8
const MAX_PHASES := 2
const MAX_DROPS := 8
const MAX_PARTS := 4
const MAX_PART_AT := 2000
const MIN_TRAIL := 3
const MAX_TRAIL := 15
const MAX_TRAIL_BOX := 512
const MAX_STRIDE := 256
## What a jump's values may be (src/shared/jump.ts JUMP_LIMITS): lowest, highest and step.
const JUMP := {"cells": [0.5, 10, 0.25], "riseMs": [100, 1000, 10], "lateMs": [10, 300, 10], "earlyMs": [10, 300, 10], "lowCells": [0.5, 10, 0.25]}

# The numbers used when nothing is set. Speeds are px/s, sights cells of the room.
const HP := {"player": 5, "enemy": 3, "boss": 10}
const PLAYER_SPEED := 80.0
const CHASE_SPEED := 40.0
const PATROL_SPEED := 24.0
const SIGHT := 5.0
const THROWN_SIGHT := 12.0

static func key_down(key: String) -> bool:
	return Input.is_mouse_button_pressed(KEYS[key]) if key.begins_with("Mouse") else Input.is_physical_key_pressed(KEYS[key])

static func read_settings() -> Dictionary:
	if not FileAccess.file_exists(FILE):
		return {}
	var json := JSON.new()
	if json.parse(Assets.text(FILE)) != OK:
		return {}
	var raw: Variant = json.data
	if not raw is Dictionary or not _whole(raw.get("version"), 1, 1) or not raw.get("characters") is Dictionary:
		return {}
	return raw

## Every character in the file, by its registered name; {} without a file or when the file cannot be read.
static func read_file(raw: Dictionary = read_settings()) -> Dictionary:
	var result := {}
	for name: String in raw.get("characters", {}):
		result[name] = read(raw.characters[name])
	return result

static func read(raw: Variant) -> Dictionary:
	var result := fighter_values(raw)
	if not raw is Dictionary:
		return result
	var path := _footpath(raw.get("footpath"))
	if not path.is_empty():
		result.footpath = path
	var motions: Variant = _names(raw.get("motions"), STATES, _motion_name)
	if motions != null:
		result.motions = motions
	var keys: Variant = _names(raw.get("keys"), KEYS.keys(), _skill_id)
	if keys != null:
		result.keys = keys
	if _skill_id(raw.get("auto")):
		result.auto = raw.auto
	if _motion_name(raw.get("weapon")):
		result.weapon = raw.weapon
	var drops: Variant = _drops(raw.get("drops"))
	if drops != null:
		result.drops = drops
	var attacks: Variant = _attacks(raw.get("attacks"))
	if attacks != null:
		result.attacks = attacks
	var phases: Variant = _phases(raw.get("phases"))
	if phases != null:
		result.phases = phases
	var parts: Variant = _parts(raw.get("parts"))
	if parts != null:
		result.parts = parts
	var jump := _jump(raw.get("jump"))
	if not jump.is_empty():
		result.jump = jump
	if _skill_id(raw.get("landEffect")):
		result.landEffect = raw.landEffect
	var near: Variant = raw.get("nearMiss")
	if near is Dictionary and near.get("enabled") is bool and typeof(near.get("cells")) in [TYPE_FLOAT, TYPE_INT] \
			and near.cells >= 0.01 and near.cells <= 2 and (not near.has("sound") or _skill_id(near.sound)) \
			and (not near.has("effect") or _skill_id(near.effect)):
		result.nearMiss = {"enabled": near.enabled, "cells": near.cells}
		for key: String in ["effect", "sound"]:
			if near.has(key): result.nearMiss[key] = near[key]
	var trail := _trail(raw.get("trail"))
	if not trail.is_empty():
		result.trail = trail
	for key: String in ["shadow", "fly", "touch", "earlyAttack"]:
		if raw.get(key) is bool and raw[key]:
			result[key] = true
	return result

## hp, speed and sight of a character, or of one placed enemy (map.json actors[].override).
static func fighter_values(raw: Variant) -> Dictionary:
	var result := {}
	if not raw is Dictionary:
		return result
	if _whole(raw.get("hp"), 1, 9999):
		result.hp = int(raw.hp)
	if _whole(raw.get("speed"), 1, 600):
		result.speed = int(raw.speed)
	if _half_cells(raw.get("sight")):
		result.sight = float(raw.sight)
	return result

## What a placed character plays with: the room's own value, then the character's, then the numbers above.
static func stats(tag: String, character: Dictionary, override: Dictionary = {}) -> Dictionary:
	var own := {} if tag == "player" else override
	var speed: Variant = own.get("speed", character.get("speed"))
	var sight: Variant = own.get("sight", character.get("sight"))
	if sight == null and character.has("attacks"):
		sight = SIGHT
		for list: Array in [character.attacks] + character.get("phases", []).map(func(phase: Dictionary) -> Array: return phase.attacks):
			for attack: Dictionary in list:
				sight = maxf(sight, attack.to)
	return {"hp": int(own.get("hp", character.get("hp", HP[tag]))),
		"speed": float(speed) if speed != null else PLAYER_SPEED if tag == "player" else CHASE_SPEED,
		"patrol": float(speed) * 0.6 if speed != null else PATROL_SPEED, # 24 and 40 have this ratio.
		"sight": float(sight) if sight != null else SIGHT, "thrown_sight": float(sight) if sight != null else THROWN_SIGHT}

## The attacks at this much health left; null when none are set, so the fight picks as before.
static func attacks_at(character: Dictionary, hp: int, max_hp: int) -> Variant:
	var result: Variant = character.get("attacks")
	for phase: Dictionary in character.get("phases", []):
		if hp <= phase_hp(max_hp, phase.belowPercent):
			result = phase.attacks
	return result

static func phase_hp(max_hp: int, below_percent: int) -> int:
	return maxi(1, floori((max_hp * below_percent + 50) / 100.0))

## The attack to use at this distance in cells; {} when the hero is too far for any.
static func attack_at(attacks: Array, distance: float) -> Dictionary:
	for attack: Dictionary in attacks:
		if distance <= attack.to:
			return attack
	return {}

static func _names(raw: Variant, keys: Array, valid: Callable) -> Variant:
	if not raw is Dictionary:
		return null
	var result := {}
	for key: String in keys:
		if valid.call(raw.get(key)):
			result[key] = raw[key]
	return result

## null when anything in the list is wrong, as the app leaves the whole list out then.
static func _attacks(raw: Variant) -> Variant:
	if not raw is Array or raw.size() > MAX_ATTACKS:
		return null
	var result: Array = []
	var previous := 0.0
	for item: Variant in raw:
		if not item is Dictionary or not _skill_id(item.get("skill")) or not _half_cells(item.get("to")) or item.to <= previous:
			return null
		previous = item.to
		result.append({"skill": item.skill, "to": float(item.to)})
	return result

## What it may leave when it falls, each by its own chance in percent.
static func _drops(raw: Variant) -> Variant:
	if not raw is Array or raw.is_empty() or raw.size() > MAX_DROPS:
		return null
	var result: Array = []
	for item: Variant in raw:
		if not item is Dictionary or not _motion_name(item.get("item")) or not _whole(item.get("chance", 100), 1, 100):
			return null
		var drop := {"item": item.item}
		if item.has("chance"):
			drop.chance = int(item.chance)
		result.append(drop)
	return result

static func _phases(raw: Variant) -> Variant:
	if not raw is Array or raw.size() > MAX_PHASES:
		return null
	var result: Array = []
	var previous := 100
	for item: Variant in raw:
		if not item is Dictionary or not _whole(item.get("belowPercent"), 1, 99) or item.belowPercent >= previous:
			return null
		var attacks: Variant = _attacks(item.get("attacks"))
		if attacks == null:
			return null
		previous = int(item.belowPercent)
		result.append({"belowPercent": previous, "attacks": attacks})
	return result

## The hands on a boss's body. at: from the body's feet to the hand's, in px of the body's picture.
static func _parts(raw: Variant) -> Variant:
	if not raw is Array or raw.is_empty() or raw.size() > MAX_PARTS:
		return null
	var result: Array = []
	for item: Variant in raw:
		if not item is Dictionary or not _motion_name(item.get("character")) or not item.get("at") is Array or item.at.size() != 2 \
				or not item.at.all(func(value: Variant) -> bool: return _whole(value, -MAX_PART_AT, MAX_PART_AT)) or item.get("facing", "left") is not String \
				or item.get("facing", "left") != "left":
			return null
		var part := {"character": item.character, "at": [int(item.at[0]), int(item.at[1])]}
		if item.has("facing"):
			part.facing = "left"
		result.append(part)
	return result

static func _path_style(value: Variant) -> Dictionary:
	if not value is Dictionary or not value.get("enabled") is bool or not _whole(value.get("width"), 1, 12):
		return {}
	var color: Variant = value.get("color")
	if not color is String or color.length() != 7 or not color.begins_with("#") or not Color.html_is_valid(color):
		return {}
	return {"enabled": value.enabled, "width": int(value.width), "color": color}

static func _footpath(value: Variant) -> Dictionary:
	var path := _path_style(value)
	if path.is_empty():
		return {}
	if value.has("stitch"):
		path.stitch = _path_style(value.stitch)
		if path.stitch.is_empty():
			return {}
	for key: String in ["effect", "blockSound", "rewindSound"]:
		if not value.has(key):
			continue
		if not _skill_id(value[key]):
			return {}
		path[key] = value[key]
	for key in ["short", "blocks", "knots"]:
		if not value.get(key, false) is bool:
			return {}
		if value.has(key):
			path[key] = value[key]
	return {} if path.get("short", false) and path.get("blocks", false) else path

## Whether it goes as a snake (snake_trail.gd) or on legs (walk_trail.gd), how many body pieces the snake has, how long a
## step of the legs is, and where the head or the body can be hit: left, top, right and bottom from its middle, in px of
## its picture. {} when anything in it is wrong.
static func _trail(raw: Variant) -> Dictionary:
	if not raw is Dictionary or not raw.get("enabled") is bool:
		return {}
	var result := {"enabled": raw.enabled}
	if raw.has("count"):
		if not _whole(raw.count, MIN_TRAIL, MAX_TRAIL):
			return {}
		result.count = int(raw.count)
	if raw.has("stride"):
		if not _whole(raw.stride, 1, MAX_STRIDE):
			return {}
		result.stride = int(raw.stride)
	for key in ["box", "walkBox"]:
		if not raw.has(key):
			continue
		var box: Variant = raw[key]
		if not box is Array or box.size() != 4 or not box.all(func(value: Variant) -> bool: return _whole(value, -MAX_TRAIL_BOX, MAX_TRAIL_BOX)) \
				or box[0] >= box[2] or box[1] >= box[3]:
			return {}
		result[key] = box.map(func(value: Variant) -> int: return int(value))
	return result

static func _jump(raw: Variant) -> Dictionary:
	var result := {}
	if not raw is Dictionary:
		return result
	for key: String in JUMP:
		var value: Variant = raw.get(key)
		var limit: Array = JUMP[key]
		if (value is int or value is float) and value >= limit[0] and value <= limit[1] and value / limit[2] == floor(value / limit[2]):
			result[key] = float(value)
	return result

static func _whole(value: Variant, low: int, high: int) -> bool:
	return (value is int or value is float) and value == floor(value) and value >= low and value <= high

static func _half_cells(value: Variant) -> bool:
	return (value is int or value is float) and value * 2 == floor(value * 2) and value >= 0.5 and value <= 99

static func pickup_effects(raw: Dictionary) -> Dictionary:
	var effects: Variant = raw.get("pickupEffects")
	if not effects is Dictionary:
		return {}
	var result := {}
	for key in effects:
		if effects[key] == null or _skill_id(effects[key]):
			result[key] = effects[key]
	return result

static func _skill_id(value: Variant) -> bool:
	return value is String and RegEx.create_from_string("^[a-z][a-z0-9-]{0,47}\\z").search(value) != null

static func _motion_name(value: Variant) -> bool:
	return value is String and value != "" and value == value.strip_edges() and value not in [".", ".."] \
		and RegEx.create_from_string("[\\\\/:\\x00-\\x1f]").search(value) == null
