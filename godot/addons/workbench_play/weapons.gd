extends Node
## The weapon in the hero's hand and its ammunition (W168). res://workbench-weapons.json says which skill each weapon
## puts on Z and how many shots it holds; the app writes it with src/shared/weapons.ts, whose reading this file repeats.
## What the hero holds now belongs to the run (room_links.gd run.weapon) and never goes back to the settings.

const Assets = preload("assets.gd")
const CharacterSettings = preload("character_settings.gd")
const FILE := "res://workbench-weapons.json"
const RELOAD_MS := 1000
const SHORT_SECONDS := 0.4

## Another weapon is in the hand.
signal changed

## {item: {skill, magazine?, reserve?, reloadMs}} for every weapon of the game.
var all := {}
## The run's record: {item, loaded?, reserve?, reloading?}. item is "" for an empty hand; without reserve it never ends.
var held := {"item": ""}
## The skills the hero can use, by id (side_fight.gd). A weapon without one is only a picture and counts no shots.
var skills := {}
## s that the count still shows red after Z was pressed with nothing left.
var short_left := 0.0
var _folder := ""
var _reload_left := 0.0
var _r_was_down := true

static func read_file() -> Dictionary:
	return parse(Assets.read(FILE)) if FileAccess.file_exists(FILE) else {}

static func parse(raw: Variant) -> Dictionary:
	var result := {}
	if not raw is Dictionary or not _whole(raw.get("version"), 1, 1) or not raw.get("weapons") is Dictionary:
		return result
	for item: String in raw.weapons:
		var one: Variant = raw.weapons[item]
		if not one is Dictionary or not CharacterSettings._skill_id(one.get("skill")):
			continue
		var weapon := {"skill": one.skill}
		if _whole(one.get("magazine"), 1, 99):
			weapon.magazine = int(one.magazine)
			if _whole(one.get("reserve"), 0, 999):
				weapon.reserve = int(one.reserve)
			var time: Variant = one.get("reloadMs")
			weapon.reloadMs = int(time) if _whole(time, 100, 10000) and int(time) % 100 == 0 else RELOAD_MS
		result[item] = weapon
	return result

static func _whole(value: Variant, low: int, high: int) -> bool:
	return (value is int or value is float) and value == floor(value) and value >= low and value <= high

## record: the run's, kept and changed here. folder: where the game's items are registered.
func setup(record: Dictionary, folder: String) -> void:
	all = read_file()
	held = record
	_folder = folder
	if not held.item.is_empty() and not FileAccess.file_exists(item_path()):
		held.item = ""
	_fill()

func item_path(item: String = held.item) -> String:
	return "" if item.is_empty() else _folder.path_join(item).path_join("item.json")

## Whether picking up this item puts it in the hand.
func is_weapon(item: String) -> bool:
	return all.has(item) and FileAccess.file_exists(item_path(item))

func current() -> Dictionary:
	return all.get(held.item, {})

func counts_shots() -> bool:
	return current().has("magazine") and skills.has(current().skill)

func reloading() -> bool:
	return _reload_left > 0.0

## 0 when a reload has just begun, 1 when it is done.
func reload_part() -> float:
	return 1.0 - _reload_left / current().reloadMs

func can_fire() -> bool:
	return not counts_shots() or (held.loaded > 0 and not reloading())

func fired() -> void:
	if counts_shots():
		held.loaded -= 1

## Z was pressed and nothing went out.
func refused() -> void:
	if held.loaded == 0 and held.get("reserve") == 0:
		short_left = SHORT_SECONDS

## Puts a weapon in the hand, with the shots left in it if it was put down before. Returns what was in the hand.
func hold(item: String, shots := {}) -> Dictionary:
	var before := held.duplicate()
	before.erase("reloading")
	held.clear()
	held.item = item
	for key: String in ["loaded", "reserve"]:
		if shots.has(key):
			held[key] = shots[key]
	_reload_left = 0.0
	_fill()
	changed.emit()
	return before

## Another of the weapon in the hand: its shots go to the reserve, or fill the magazine when the reserve never ends.
## false when it had nothing to give; it then stays where it is.
func add(shots := {}) -> bool:
	var one := current()
	if not one.has("magazine"):
		return false
	if held.has("reserve"):
		var more := int(shots.get("loaded", one.magazine)) + int(shots.get("reserve", one.reserve))
		held.reserve += more
		return more > 0
	if held.loaded == one.magazine:
		return false
	held.loaded = one.magazine
	held.erase("reloading")
	_reload_left = 0.0
	return true

func _fill() -> void:
	var one := current()
	if not one.has("magazine"):
		return
	if not held.has("loaded"):
		held.loaded = one.magazine
	if one.has("reserve") and not held.has("reserve"):
		held.reserve = one.reserve

func _physics_process(delta: float) -> void:
	short_left = maxf(0.0, short_left - delta)
	var r_down := Input.is_physical_key_pressed(KEY_R)
	var asked := r_down and not _r_was_down
	_r_was_down = r_down
	if not counts_shots():
		return
	if reloading():
		_reload_left -= delta * 1000.0
		if not reloading():
			var room: int = current().magazine - held.loaded
			var taken := mini(room, held.get("reserve", room))
			held.loaded += taken
			if held.has("reserve"):
				held.reserve -= taken
			held.erase("reloading")
		return
	# A reload the hero walked out of the last room with starts over.
	if held.get("reserve") != 0 and (held.loaded == 0 or held.has("reloading") or (asked and held.loaded < current().magazine)):
		held.reloading = true
		_reload_left = current().reloadMs
