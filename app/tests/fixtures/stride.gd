extends SceneTree
## W201: cuts by distance and by jumping speed (tests/godot/stride.test.ts).

const Stride = preload("res://addons/workbench_play/stride.gd")
const Status = preload("res://addons/workbench_play/status.gd")
const STRIDES := {"뛰기": [14, 13, 8, 14, 13, 8], "걷기": [14, 13, 8, 14, 13, 8], "위걷기": [10, 10, 10, 10, 10, 10], "아래걷기": [8, 8, 8, 8, 8, 8]}
const LIMIT := 2.01 # px of the picture a planted foot may slide where the cut changes

var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		failures.append(name)

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _step() -> void:
	await physics_frame
	await process_frame

func _open(room: String) -> Node2D:
	var scene := load("res://rooms/%s/room.tscn" % room).instantiate() as Node2D
	root.add_child(scene)
	for i in 4:
		await _step()
	return scene

func _shown(sprite: Sprite2D) -> Array:
	return [str(sprite.get_meta(&"workbench_motion", "")), int(sprite.get_meta(&"workbench_cut", 0)), sprite.flip_h]

## What the picture showed on each frame, and where the body was. `each` runs before every frame.
func _watch(sprite: Sprite2D, body: Node2D, frames: int, each := Callable()) -> Array:
	var seen := []
	for i in frames:
		if each.is_valid():
			each.call()
		await _step()
		seen.append({"shown": _shown(sprite), "at": body.position})
	return seen

## How far the planted foot slid at each change from one cut to the next, in px of the picture. A cut that is walked
## through takes as far as it says; one that is left the way it was entered (a step back) takes nothing.
func _slides(seen: Array, scale: float) -> Array:
	var slides := []
	var went := 0.0
	var entered := 0 # 1 forwards, -1 backwards, 0 unknown: the first cut may have begun before.
	for at in range(1, seen.size()):
		var last: Dictionary = seen[at - 1]
		var one: Dictionary = seen[at]
		var step: Vector2 = (one.at - last.at) / scale
		went += -step.length() if step.x * (-1.0 if one.shown[2] else 1.0) < 0.0 else step.length()
		if one.shown == last.shown:
			continue
		var strides: Array = STRIDES.get(one.shown[0], [])
		var left := 0
		if one.shown[0] == last.shown[0] and one.shown[2] == last.shown[2] and not strides.is_empty():
			left = {1: 1, strides.size() - 1: -1}.get(posmod(one.shown[1] - last.shown[1], strides.size()), 0)
		if left != 0 and entered != 0:
			slides.append(went - (left * strides[last.shown[1]] if left == entered else 0))
		entered = left if left != 0 or one.shown[1] != 0 else 1
		went = 0.0
	return slides

func _still(slides: Array, name: String, least: int, limit := LIMIT) -> void:
	_check(slides.size() >= least, "%s: only %d cuts changed" % [name, slides.size()])
	_check(slides.all(func(px: float) -> bool: return absf(px) <= limit), "%s: the foot slides %s" % [name, slides])

func _cuts(seen: Array) -> Array:
	var cuts := []
	for one: Dictionary in seen:
		var now := "%s %d" % [one.shown[0], one.shown[1]]
		if cuts.is_empty() or cuts.back() != now:
			cuts.append(now)
	return cuts

func _frames_of(seen: Array, shown: String) -> int:
	return seen.filter(func(one: Dictionary) -> bool: return "%s %d" % [one.shown[0], one.shown[1]] == shown).size()

func _slow(body: Dictionary) -> void:
	Status.put(body, {"kind": "ice", "ms": 100000, "damagePerSecond": 0, "move": "slow", "cover": 0,
		"layers": {"ground": {"on": false, "strength": 0}, "body": {"on": false}, "attach": {"on": false, "strength": 0}, "scatter": {"on": false, "strength": 0}}}, body.clock)

func _cases() -> void:
	var cases: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	for one: Dictionary in cases.walk:
		_check(Stride.walk_cut(one.strides, one.px) == int(one.cut), "거리로 고르기: " + one.name)
	for one: Dictionary in cases.air:
		_check(Stride.air_cut(one.grounded, one.vy, one.leap) == int(one.cut), "속도로 고르기: " + one.name)
	for one: Dictionary in cases.read:
		_check(Stride.strides_of(one.entry, int(one.count)) == one.strides and Stride.grounded_of(one.entry, int(one.count)) == one.grounded, "읽기: " + one.name)
	_check(cases.walk.size() == 14 and cases.air.size() == 11 and cases.read.size() == 10, "every case is read")

func _side(scale: int) -> void:
	var scene := await _open("side_hero_%d" % scale)
	var body = scene.get("side_body")
	var hero := scene.get("player") as Sprite2D
	var fight = scene.get("fight")
	var name := "side x%d " % scale
	for enemy: Dictionary in fight.enemies:
		enemy.node.position.x = 560 # Out of the way.
		enemy.home = enemy.node.position
	# Starts, runs, stops.
	_key(KEY_RIGHT, true)
	var seen := await _watch(hero, hero, 4)
	_check(body.velocity.x < 160.0 and body.velocity.x > 60.0, name + "takes a moment to reach its speed: %s" % body.velocity.x)
	_check(_shown(hero) == ["뛰기", 0, false], name + "starts from its first cut")
	seen += await _watch(hero, hero, 80)
	_check(body.velocity.x == 160.0, name + "reaches its speed")
	_still(_slides(seen, scale), name + "runs", 8 if scale == 1 else 4)
	_key(KEY_RIGHT, false)
	var from := hero.position.x
	seen = await _watch(hero, hero, 10)
	_check(hero.position.x - from > 2.0 and hero.position.x - from < 8.0, name + "slides to a stop: %s" % (hero.position.x - from))
	_check(_shown(hero)[0] == "대기" and _cuts(seen).size() <= 3, name + "stands at once: %s" % [_cuts(seen)])
	# Turns: from the first cut, and stops before it goes back.
	_key(KEY_LEFT, true)
	await _watch(hero, hero, 20)
	_key(KEY_LEFT, false)
	_key(KEY_RIGHT, true)
	from = hero.position.x
	seen = (await _watch(hero, hero, 4)).slice(1) # A key is read on the frame after.
	_check(seen.all(func(one: Dictionary) -> bool: return one.shown == ["뛰기", 0, false]), name + "turns on its first cut: %s" % [_cuts(seen)])
	_check(hero.position.x < from, name + "stops before it turns")
	_key(KEY_RIGHT, false)
	await _watch(hero, hero, 10)
	# Slowed: the same foot, and cuts as much slower as the body.
	hero.position.x = 100
	_slow(fight.player.status)
	_key(KEY_LEFT, false)
	_key(KEY_RIGHT, true)
	seen = await _watch(hero, hero, 90)
	_check(is_equal_approx(body.velocity.x, 64.0), name + "is slowed: %s" % body.velocity.x)
	_still(_slides(seen, scale), name + "runs slowed", 5 if scale == 1 else 2)
	_key(KEY_RIGHT, false)
	fight.player.status.erase("status")
	await _watch(hero, hero, 10)
	# Pushed: while it stands it keeps standing, while it runs the push is not a step.
	hero.position.x = 200
	seen = await _watch(hero, hero, 20, func() -> void: hero.position.x -= 3.0)
	_check(seen.all(func(one: Dictionary) -> bool: return one.shown[0] == "대기"), name + "is pushed standing: %s" % [_cuts(seen)])
	hero.position.x = 100
	_key(KEY_RIGHT, true)
	await _watch(hero, hero, 12)
	var before: float = scene.get("character_motion")._stride.px
	from = hero.position.x
	await _watch(hero, hero, 10, func() -> void: hero.position.x -= 2.0)
	var own: float = hero.position.x - from + 20.0
	_check(absf((scene.get("character_motion")._stride.px - before) * scale - own) < 0.01, name + "does not count a push")
	# A wall: the cut stops, and after 0.1 s it stands.
	hero.position.x = 600
	seen = await _watch(hero, hero, 60)
	_check(_shown(hero)[0] == "대기" and absf(hero.position.x - 620.0) < 1.0, name + "stands at a wall: %s %s" % [_shown(hero), hero.position.x])
	var last_run := seen.rfind_custom(func(one: Dictionary) -> bool: return one.shown[0] == "뛰기")
	var stopped := seen.find_custom(func(one: Dictionary) -> bool: return one.at.x == hero.position.x)
	_check(last_run - stopped >= 4 and last_run - stopped <= 8, name + "waits a moment at the wall: %d" % (last_run - stopped))
	seen = await _watch(hero, hero, 30)
	_check(seen.all(func(one: Dictionary) -> bool: return one.shown[0] == "대기"), name + "does not blink at the wall")
	hero.position.x = 200
	seen = await _watch(hero, hero, 1)
	_check(_shown(hero) == ["뛰기", 0, false], name + "goes on from the first cut: %s" % [_shown(hero)])
	_key(KEY_RIGHT, false)
	await _watch(hero, hero, 10)
	# Backwards, as while it shoots at the mouse behind it.
	body.player_input = false
	hero.position.x = 400
	seen = await _watch(hero, hero, 60, func() -> void:
		body.held_facing = 1
		body.step(1.0 / 60.0, -1, false))
	var back := _cuts(seen).filter(func(cut: String) -> bool: return cut.begins_with("뛰기"))
	_check(back.slice(0, 4) == ["뛰기 5", "뛰기 4", "뛰기 3", "뛰기 2"] and hero.position.x < 300, name + "walks backwards: %s" % [back])
	# This sheet's 13 px cuts at 160 px/s: a cut can only change on a frame, and one frame goes 2.7 px.
	_still(_slides(seen, scale), name + "walks backwards", 6 if scale == 1 else 3, 2.7)
	body.held_facing = 0
	body.player_input = true
	await _watch(hero, hero, 10)
	await _jumps(scene, name)
	scene.free()

func _jumps(scene: Node2D, name: String) -> void:
	var hero := scene.get("player") as Sprite2D
	var body = scene.get("side_body")
	hero.position = Vector2(200, 128)
	await _watch(hero, hero, 10)
	_key(KEY_SPACE, true)
	var seen := await _watch(hero, hero, 65)
	_key(KEY_SPACE, false)
	var cuts := _cuts(seen)
	_check(cuts.slice(cuts.find("점프 1")).slice(0, 5) == ["점프 1", "점프 2", "점프 3", "점프 4", "대기 0"], name + "jumps standing: %s" % [cuts])
	for cut in [1, 2, 3]:
		_check(absi(_frames_of(seen, "점프 %d" % cut) - 16) <= 2, name + "air cut %d: %d" % [cut, _frames_of(seen, "점프 %d" % cut)])
	_check(absi(_frames_of(seen, "점프 4") - 8) <= 1, name + "lands for the cut's own time: %d" % _frames_of(seen, "점프 4"))
	_key(KEY_RIGHT, true)
	await _watch(hero, hero, 12)
	_key(KEY_SPACE, true)
	seen = await _watch(hero, hero, 60)
	_key(KEY_SPACE, false)
	cuts = _cuts(seen)
	_check(not cuts.has("점프 4") and cuts[cuts.find("점프 3") + 1] == "뛰기 0", name + "lands running: %s" % [cuts])
	_key(KEY_RIGHT, false)
	await _watch(hero, hero, 10)
	# Off a ledge: from the highest cut on. The ledge is cells 0 to 4 of row 4.
	hero.position = Vector2(60, 64)
	await _watch(hero, hero, 10)
	_check(body.on_floor and hero.position.y == 64.0, name + "stands on the ledge")
	_key(KEY_RIGHT, true)
	seen = await _watch(hero, hero, 40)
	_key(KEY_RIGHT, false)
	cuts = _cuts(seen).filter(func(cut: String) -> bool: return cut.begins_with("점프"))
	_check(cuts == ["점프 2", "점프 3"], name + "falls off a ledge: %s" % [cuts])
	await _watch(hero, hero, 10)

## Without a jump of its own the run's cut waits in the air, and the run starts over on the floor.
func _runner() -> void:
	var scene := await _open("side_runner_1")
	var hero := scene.get("player") as Sprite2D
	_key(KEY_RIGHT, true)
	await _watch(hero, hero, 20)
	_key(KEY_SPACE, true)
	var seen := await _watch(hero, hero, 40)
	_key(KEY_SPACE, false)
	_check(_cuts(seen).size() <= 2, "runner keeps its cut in the air: %s" % [_cuts(seen)])
	await _watch(hero, hero, 5)
	seen = await _watch(hero, hero, 10)
	_check(seen.any(func(one: Dictionary) -> bool: return one.shown[1] == 0), "runner lands on the first cut: %s" % [_cuts(seen)])
	_key(KEY_RIGHT, false)
	scene.free()

## side_body.gd alone, without character_motion.gd, follows the same rule.
func _alone() -> void:
	var scene := await _open("side_hero_1")
	var hero := scene.get("player") as Sprite2D
	var body = scene.get("side_body")
	scene.get("character_motion").process_mode = Node.PROCESS_MODE_DISABLED
	body.state_motion = null
	hero.region_enabled = true
	hero.texture = load("res://assets/characters/hero/기준그림.png") if ResourceLoader.exists("res://assets/characters/hero/기준그림.png") else ImageTexture.create_from_image(Image.load_from_file("res://assets/characters/hero/기준그림.png"))
	hero.region_rect = Rect2(0, 0, 16, 16)
	hero.hframes = 1
	hero.vframes = 1
	body._picture = hero
	body._rest_region = hero.region_rect
	body._rest_texture = hero.texture
	body._read_motions("res://assets/characters/hero")
	hero.position.x = 100
	await _watch(hero, hero, 10)
	_key(KEY_RIGHT, true)
	var seen := []
	for i in 60:
		await _step()
		seen.append({"shown": [body.motion, int(hero.region_rect.position.x / 16.0), hero.flip_h], "at": hero.position})
	_check(seen[1].shown == ["뛰기", 0, false], "alone starts from its first cut: %s" % [seen[1].shown])
	_still(_slides(seen, 1.0), "alone runs", 6)
	hero.position.x = 610
	await _watch(hero, hero, 30)
	_check(body.motion == "대기", "alone stands at a wall: " + body.motion)
	_key(KEY_RIGHT, false)
	scene.free()

func _above(view: String, scale: int) -> void:
	var scene := await _open("%s_hero_%d" % [view, scale])
	var hero := scene.get("player") as Sprite2D
	var name := "%s x%d " % [view, scale]
	for enemy: Dictionary in scene.get("fight").enemies:
		enemy.stats.sight = 0.0
	for way: Array in [[KEY_RIGHT], [KEY_LEFT], [KEY_UP], [KEY_DOWN], [KEY_RIGHT, KEY_DOWN]]:
		hero.position = Vector2(200, 150) if view == "top" else Vector2(320, 160)
		await _watch(hero, hero, 10)
		_check(_shown(hero)[0] == "대기", name + "stands")
		for key: Key in way:
			_key(key, true)
		var seen := await _watch(hero, hero, 45)
		_still(_slides(seen, scale), name + "walks %s" % [way], 5 if scale == 1 else 2)
		var expected := "위걷기" if way == [KEY_UP] else "아래걷기" if KEY_DOWN in way else "걷기"
		_check(_shown(hero)[0] == expected, name + "walks with its own picture: %s" % [_shown(hero)])
		for key: Key in way:
			_key(key, false)
		var from := hero.position
		await _watch(hero, hero, 8)
		_check(hero.position.distance_to(from) > 2.0 and hero.position.distance_to(from) < 8.0, name + "slides to a stop")
	_slow(scene.get("fight").player.status)
	hero.position = Vector2(200, 150) if view == "top" else Vector2(320, 160)
	_key(KEY_RIGHT, true)
	var seen := await _watch(hero, hero, 80)
	_still(_slides(seen, scale), name + "walks slowed", 4 if scale == 1 else 1)
	scene.get("fight").player.status.erase("status")
	if view == "top":
		hero.position = Vector2(440, 150)
		await _watch(hero, hero, 40)
		_check(_shown(hero)[0] == "대기", name + "stands at a wall")
	_key(KEY_RIGHT, false)
	scene.free()

## An enemy comes at the hero, then walks about its spot; slowed too.
func _enemy(view: String, scale: int) -> void:
	var scene := await _open("%s_hero_%d" % [view, scale])
	var fight = scene.get("fight")
	var enemy: Dictionary = fight.enemies[0]
	var name := "%s x%d enemy " % [view, scale]
	var seen := await _watch(enemy.sprite, enemy.node, 200)
	_still(_slides(seen, scale), name + "walks about", 4 if scale == 1 else 2)
	_slow(enemy.status)
	seen = await _watch(enemy.sprite, enemy.node, 300)
	_still(_slides(seen, scale), name + "walks slowed", 2 if scale == 1 else 1)
	enemy.status.erase("status")
	# A blow is not a step.
	enemy.node.position = enemy.home
	enemy.dir = 1.0
	await _watch(enemy.sprite, enemy.node, 5)
	var before: float = enemy.pictures_node._stride.px
	var from: Vector2 = enemy.node.position
	await _watch(enemy.sprite, enemy.node, 10, func() -> void: enemy.node.position.x += 1.0)
	var own: float = (enemy.node.position - from - Vector2(10, 0)).length()
	_check(own > 4.0 and absf((enemy.pictures_node._stride.px - before) * scale - own) < 0.05, name + "does not count a blow: %s %s" % [own, enemy.pictures_node._stride.px - before])
	scene.free()

## Two enemies in one spot make room on their own feet.
func _crowd(view: String) -> void:
	var scene := await _open("%s_runner_1" % view)
	var enemies: Array = scene.get("fight").enemies
	_check(enemies.size() == 2, view + " crowd has two enemies")
	var seen := [[], []]
	for i in 240:
		await _step()
		for at in 2:
			seen[at].append({"shown": _shown(enemies[at].sprite), "at": enemies[at].node.position})
	for at in 2:
		# Walking at 48 and giving way at up to 160 px/s, it goes up to 3.5 px on one frame.
		_still(_slides(seen[at], 1.0), "%s crowd %d" % [view, at], 3, 3.5)
	scene.free()

func _run() -> void:
	root.size = Vector2i(640, 360)
	_cases()
	for scale in [1, 2]:
		await _side(scale)
	await _runner()
	await _alone()
	for view: String in ["top", "quarter"]:
		for scale in [1, 2]:
			await _above(view, scale)
	for view: String in ["side", "top", "quarter"]:
		for scale in [1, 2]:
			await _enemy(view, scale)
		if view != "quarter": # There they step aside along the wall, where no foot can be followed.
			await _crowd(view)
	for failure in failures:
		print("FAILED " + failure)
	if failures.is_empty():
		print("STRIDE_OK")
	quit()
