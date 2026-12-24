extends SceneTree
## Sounds on cuts, sounds of several files and room music in the game (tests/godot/motion-sounds.test.ts).

const SoundBox = preload("res://addons/workbench_play/sound_box.gd")
const Stride = preload("res://addons/workbench_play/stride.gd")
const Status = preload("res://addons/workbench_play/status.gd")
const MUSIC := &"workbench_room_music"

var failures: Array[String] = []
var heard := []
var frame := 0

func _initialize() -> void:
	_run.call_deferred()

func _check(ok: bool, name: String) -> void:
	if not ok:
		failures.append(name)

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _wait(frames: int, each := Callable()) -> void:
	for i in frames:
		if each.is_valid():
			each.call()
		await physics_frame
		await process_frame
		frame += 1

func _open(room: String) -> Node2D:
	change_scene_to_file("res://rooms/%s/room.tscn" % room)
	await _wait(8)
	var box := SoundBox.of(current_scene.get("player").get_viewport())
	if not box.played.is_connected(_hear):
		box.played.connect(_hear)
	heard.clear()
	return current_scene

func _hear(what: Dictionary) -> void:
	what = what.duplicate()
	what.frame = frame
	heard.append(what)

func _count(sound: String) -> int:
	return heard.filter(func(one: Dictionary) -> bool: return one.sound == sound).size()

func _cases() -> void:
	var cases: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	for one: Dictionary in cases.pick:
		_check(SoundBox.pick(int(one.count), int(one.last), one.random) == int(one.at), "파일 고르기: " + one.name)
	for one: Dictionary in cases.pitch:
		_check(is_equal_approx(SoundBox.pitch_of(one.percent, one.random), one.rate), "높낮이: " + one.name)
	for one: Dictionary in cases.entered:
		var from: Variant = null if one.from == null else int(one.from)
		var cuts := SoundBox.entered(int(one.count), from, int(one.to), int(one.first) if one.has("first") else null)
		_check(cuts == Array(one.cuts).map(func(cut: float) -> int: return int(cut)), "들어선 컷: %s %s" % [one.name, cuts])
	for one: Dictionary in cases.due:
		var clock := SoundBox.new_clock()
		for step: Dictionary in one.steps:
			if step.place != null:
				step.place = int(step.place)
			var due := SoundBox.due(clock, "뛰기", int(one.count), one.sounds, step, step.at).map(func(entry: Dictionary) -> String: return entry.sound)
			_check(due == step.heard, "나는 소리: %s %s %s" % [one.name, step.at, due])
	for one: Dictionary in cases.read:
		_check(SoundBox.sounds_of(one.entry, int(one.count)) == one.sounds, "읽기: " + one.name)
	_check(cases.pick.size() == 7 and cases.pitch.size() == 4 and cases.entered.size() == 10 and cases.due.size() == 7 and cases.read.size() == 5, "every case is read")

func _hero() -> void:
	var scene := await _open("side")
	var hero := scene.get("player") as Sprite2D
	var body = scene.get("side_body")
	for enemy: Dictionary in scene.get("fight").enemies:
		enemy.node.process_mode = Node.PROCESS_MODE_DISABLED
		enemy.stats.sight = 0.0
		enemy.node.position.x = 900
	heard.clear()
	# A run: once each time a foot comes down. The files take turns.
	hero.position.x = 60
	_key(KEY_RIGHT, true)
	await _wait(90)
	_key(KEY_RIGHT, false)
	var went := hero.position.x - 60.0
	_check(absi(_count("step") - (floori(went / 45.0) + 1)) <= 1, "a run of %.0f px: %d steps" % [went, _count("step")])
	var files := heard.map(func(one: Dictionary) -> int: return one.file)
	_check(range(1, files.size()).all(func(at: int) -> bool: return files[at] != files[at - 1]), "the same file twice: %s" % [files])
	_check(heard.all(func(one: Dictionary) -> bool: return one.pitch >= 0.92 and one.pitch <= 1.08 and not one.enemy), "pitch and side: %s" % [heard])
	await _wait(10)
	# Cuts that a fast body goes past are heard, one at a time.
	heard.clear()
	body.speed = 1500.0
	hero.position.x = 60
	_key(KEY_RIGHT, true)
	await _wait(14)
	_key(KEY_RIGHT, false)
	_check(_count("step") >= 2, "fast: %s" % [heard])
	body.speed = 160.0
	await _wait(15)
	# Short taps: one each. The tap is long enough to move.
	hero.position.x = 60
	await _wait(20)
	heard.clear()
	for tap in 6:
		_key(KEY_RIGHT, true)
		await _wait(3)
		_key(KEY_RIGHT, false)
		await _wait(9)
	_check(_count("step") == 6, "six taps: %s" % [heard.map(func(one: Dictionary) -> int: return one.frame)])
	# At a wall nothing more is heard.
	hero.position.x = 20
	_key(KEY_LEFT, true)
	await _wait(30)
	heard.clear()
	await _wait(120)
	_check(heard.is_empty(), "at a wall: %s" % [heard])
	_key(KEY_LEFT, false)
	await _wait(10)
	# Backwards: cuts 6, 5, 4 ... are entered, so 4 comes first.
	body.player_input = false
	hero.position.x = 400
	heard.clear()
	await _wait(60, func() -> void:
		body.held_facing = 1
		body.step(1.0 / 60.0, -1, false))
	_check(_count("step") >= 2 and _count("step") <= 5, "backwards: %d" % _count("step"))
	body.held_facing = 0
	body.player_input = true
	await _wait(10)
	# In the air nothing is heard of the run; the jump has its own, before it leaves the floor and as it lands.
	hero.position = Vector2(200, 128)
	await _wait(10)
	heard.clear()
	_key(KEY_SPACE, true)
	await _wait(4)
	_key(KEY_SPACE, false)
	await _wait(80)
	_check(heard.map(func(one: Dictionary) -> String: return one.sound) == ["jump", "land"], "a jump: %s" % [heard])
	# Slowed the cuts are slower, and frozen there is none.
	heard.clear()
	hero.position.x = 100
	var status := {"kind": "ice", "ms": 100000, "damagePerSecond": 0, "move": "slow", "cover": 0,
		"layers": {"ground": {"on": false, "strength": 0}, "body": {"on": false}, "attach": {"on": false, "strength": 0}, "scatter": {"on": false, "strength": 0}}}
	Status.put(scene.get("fight").player.status, status, scene.get("fight").player.status.clock)
	_key(KEY_RIGHT, true)
	await _wait(90)
	_check(_count("step") >= 1 and _count("step") <= 4, "slowed: %d" % _count("step"))
	_key(KEY_RIGHT, false)
	scene.get("fight").player.status.erase("status")
	await _wait(10)
	# A blow in the middle of a run: the step under it is not made up for.
	hero.position.x = 100
	heard.clear()
	_key(KEY_RIGHT, true)
	await _wait(20)
	scene.get("character_motion").report_state("hit")
	heard.clear()
	var held := frame
	await _wait(60)
	_key(KEY_RIGHT, false)
	var early := heard.filter(func(one: Dictionary) -> bool: return one.sound == "step" and one.frame - held < 11)
	_check(early.is_empty() and _count("step") >= 1, "after a blow: %s" % [heard])
	await _wait(10)

func _enemies() -> void:
	var scene := await _open("side")
	var fight = scene.get("fight")
	var hero := scene.get("player") as Sprite2D
	hero.position.x = 60
	_check(fight.enemies.size() == 3, "three enemies")
	for at in fight.enemies.size():
		var enemy: Dictionary = fight.enemies[at]
		enemy.stats.sight = 0.0
		enemy.node.position.x = 200 + at * 60
		enemy.home = enemy.node.position
	heard.clear()
	await _wait(300)
	var frames := heard.filter(func(one: Dictionary) -> bool: return one.enemy).map(func(one: Dictionary) -> int: return one.frame)
	_check(frames.size() >= 4, "enemies walk: %d" % frames.size())
	_check(range(1, frames.size()).all(func(at: int) -> bool: return frames[at] - frames[at - 1] >= 6), "enemies in turn: %s" % [frames])
	for enemy: Dictionary in fight.enemies:
		enemy.node.position.x += 900
		enemy.home = enemy.node.position
	await _wait(2)
	heard.clear()
	await _wait(200)
	_check(heard.is_empty(), "enemies off the screen: %s" % [heard])

func _above() -> void:
	var scene := await _open("top")
	var hero := scene.get("player") as Sprite2D
	for enemy: Dictionary in scene.get("fight").enemies:
		enemy.stats.sight = 0.0
		enemy.node.process_mode = Node.PROCESS_MODE_DISABLED
	heard.clear()
	hero.position = Vector2(200, 250)
	_key(KEY_UP, true)
	await _wait(60)
	_key(KEY_UP, false)
	var mine := heard.filter(func(one: Dictionary) -> bool: return not one.enemy)
	_check(mine.size() >= 3, "up has the sounds of the walk: %s" % [heard])
	await _wait(10)
	# A walk that goes by time is silent once it gets nowhere.
	scene = await _open("plain")
	hero = scene.get("player")
	hero.position = Vector2(200, 150)
	_key(KEY_RIGHT, true)
	await _wait(60)
	_check(_count("step") >= 2, "by time: %s" % [heard])
	hero.position.x = 460
	await _wait(60)
	heard.clear()
	await _wait(60)
	_check(heard.all(func(one: Dictionary) -> bool: return one.enemy), "by time at a wall: %s" % [heard])
	_key(KEY_RIGHT, false)
	await _wait(5)

func _music() -> Node:
	return root.get_meta(MUSIC) if root.has_meta(MUSIC) else null

func _rooms() -> void:
	_check(_music() == null, "rooms without music leave the game as it is")
	await _open("side_song")
	var box := _music()
	var first: AudioStreamPlayer = box.player
	_check(first.playing and first.stream.loop_mode == AudioStreamWAV.LOOP_FORWARD and is_equal_approx(first.volume_linear, 0.4), "music starts at its volume")
	_check(first.stream.format == AudioStreamWAV.FORMAT_QOA and first.stream.loop_end == 22049, "loops up to the last sample there is: %d" % first.stream.loop_end)
	_check(load("res://assets/sounds/song/source.wav").loop_mode == AudioStreamWAV.LOOP_DISABLED, "the file itself stays as it was")
	await _open("top_song")
	await _wait(40)
	_check(box.player == first and first.playing and is_equal_approx(first.volume_linear, 0.8), "the same music goes on, at the next room's volume")
	paused = true
	await _wait(5)
	_check(first.playing and first.can_process(), "goes on while the game is paused")
	paused = false
	await _open("side_other")
	var second: AudioStreamPlayer = box.player
	_check(second != first and second.playing and is_instance_valid(first), "another music starts while the first fades")
	var levels := []
	for i in 40:
		if is_instance_valid(first):
			levels.append(first.volume_linear)
		await _wait(1)
	_check(levels.size() > 10 and levels.size() < 32 and levels == _falling(levels), "fades in half a second: %s" % [levels])
	await _open("side")
	await _wait(40)
	_check(box.player == null and box.id == "" and box.get_child_count() == 0, "a room without music is silent")
	await _open("side_song")
	_check(box.player != null, "music comes back")
	change_scene_to_file("res://title.tscn")
	await _wait(90)
	_check(box.player == null and box.get_child_count() == 0, "a screen that is no room does not keep it")

func _falling(levels: Array) -> Array:
	var sorted := levels.duplicate()
	sorted.sort()
	sorted.reverse()
	return sorted

func _run() -> void:
	root.size = Vector2i(640, 360)
	_cases()
	await _hero()
	await _enemies()
	await _above()
	await _rooms()
	for failure in failures:
		print("FAILED " + failure)
	if failures.is_empty():
		print("MOTION_SOUNDS_OK")
	quit()
