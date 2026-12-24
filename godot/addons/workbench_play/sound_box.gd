extends Node
## Sounds on the cuts of a motion (asset.json `motions.<name>.sounds`), and which file of a sound is heard. There is one of
## these for each viewport (of), so a skill and every body there take turns with the same files.
## The statics are app/src/shared/motionSounds.ts and sounds.ts: tests of both read app/tests/fixtures/sound-cases.json.

const Assets = preload("assets.gd")
const META := &"workbench_sound_box"
## One cut of one body is not heard again sooner than this.
const CUT_GAP_MS := 100.0
## Of all enemies together one cut is heard in this time: several at once would be louder than a speaker can play.
const ENEMY_GAP_MS := 100.0

## Each cut's sound as it starts: {sound, file, pitch, volume, enemy}.
signal played(what: Dictionary)

## Gives numbers of 0 up to 1. Tests put their own here.
var random: Callable = randf
var _sounds := {}
var _last := {} # The file each sound was heard from last.
var _clock := 0.0
var _enemy_at := -INF

static func of(viewport: Viewport) -> Node:
	var known: Variant = viewport.get_meta(META) if viewport.has_meta(META) else null
	if is_instance_valid(known):
		return known
	var box := new()
	box.name = "WorkbenchSoundBox"
	viewport.set_meta(META, box)
	viewport.add_child.call_deferred(box) # The viewport may still be setting up its children.
	return box

func _process(delta: float) -> void:
	_clock += delta * 1000.0

## The next file of this sound and how fast to play it: {stream, file, pitch}, or {} when it cannot be read.
func next(id: String) -> Dictionary:
	if not _sounds.has(id):
		_sounds[id] = Assets.sound(id)
	var sound: Dictionary = _sounds[id]
	if sound.is_empty():
		return {}
	var file := 0
	if sound.files.size() > 1:
		file = pick(sound.files.size(), _last.get(id, -1), random.call())
		_last[id] = file
	return {"stream": sound.files[file], "file": file, "pitch": pitch_of(sound.pitch, random.call()) if sound.pitch > 0.0 else 1.0}

## A cut's sound, from where the body stands.
func play_cut(entry: Dictionary, at: Vector2, enemy: bool) -> void:
	if enemy and _clock - _enemy_at < ENEMY_GAP_MS:
		return
	var heard := next(entry.sound)
	if heard.is_empty():
		return
	if enemy:
		_enemy_at = _clock
	if not is_inside_tree():
		await tree_entered
	var player := AudioStreamPlayer2D.new()
	add_child(player)
	player.global_position = at
	player.stream = heard.stream
	player.pitch_scale = heard.pitch
	player.volume_db = linear_to_db(entry.volume / 100.0)
	player.finished.connect(player.queue_free)
	player.play()
	played.emit({"sound": entry.sound, "file": heard.file, "pitch": heard.pitch, "volume": entry.volume, "enemy": enemy})

## Cuts off what is still heard.
func silence() -> void:
	for player in get_children():
		player.queue_free()

## Any file but the one heard last (-1 for none).
static func pick(count: int, last: int, number: float) -> int:
	if count < 2:
		return 0
	if last < 0 or last >= count:
		return mini(floori(number * count), count - 1)
	var at := mini(floori(number * (count - 1)), count - 2)
	return at + 1 if at >= last else at

static func pitch_of(percent: float, number: float) -> float:
	return 1.0 + (number * 2.0 - 1.0) * percent / 100.0

## The usable sounds of a motion.
static func sounds_of(entry: Dictionary, count: int) -> Array:
	var sounds: Variant = entry.get("sounds")
	if not sounds is Array:
		return []
	var ids := RegEx.create_from_string("^[a-z][a-z0-9-]{0,47}$")
	return sounds.filter(func(one: Variant) -> bool:
		return one is Dictionary and _whole(one.get("cut"), count - 1) and _whole(one.get("volume"), 100) \
			and one.get("sound") is String and ids.search(one.sound) != null)

static func _whole(value: Variant, most: int) -> bool:
	return (value is int or value is float) and value >= 0 and value <= most and value == floor(value)

## The cuts entered on the way from one place to another, in order; at most one time through. A place is how many cuts went
## by since the motion began, less than 0 when walked backwards. from null: it begins, at `first` if that is given.
static func entered(count: int, from: Variant, to: int, first: Variant = null) -> Array:
	var start: int = from if from != null else first - 1 if first != null else 0 if to < 0 else -1
	var way := signi(to - start)
	var cuts := []
	for back in range(mini(count, absi(to - start)) - 1, -1, -1):
		cuts.append(posmod(to - way * back, count))
	return cuts

static func new_clock() -> Dictionary:
	return {"round": null, "place": null, "walk": null, "heard": {}}

## The sounds of the cuts entered since the last call. step: {round: another value when the motion began again,
## place: null when it has not, first, quiet: the cuts go by unheard, walk: the round of a walk that goes on, also under the
## picture of a blow or a skill; back on show it does not begin again}. now: ms on a clock that goes on.
static func due(clock: Dictionary, motion: String, count: int, sounds: Array, step: Dictionary, now: float) -> Array:
	var from: Variant = clock.place if clock.round == step.round else step.place if step.round != null and step.round == clock.walk else null
	clock.walk = step.get("walk")
	clock.round = step.round
	clock.place = step.place
	if step.place == null or step.get("quiet", false) or step.place == from:
		return []
	var found := []
	for cut: int in entered(count, from, step.place, step.get("first")):
		var here := sounds.filter(func(one: Dictionary) -> bool: return int(one.cut) == cut)
		var key := "%s:%d" % [motion, cut]
		if here.is_empty() or now - clock.heard.get(key, -INF) < CUT_GAP_MS:
			continue
		clock.heard[key] = now
		for one: Dictionary in here:
			if not found.any(func(other: Dictionary) -> bool: return other.sound == one.sound):
				found.append(one)
	return found
