extends SceneTree
## W192: a skill's status on an enemy, a boss and the hero in the three views (tests/godot/room-status.test.ts).
## W231: a status made from an effect on an enemy that stands beside the middle of its picture, turned either way.

const Status = preload("res://addons/workbench_play/status.gd")

var failures: Array[String] = []
var room := ""
var scene: Node2D
var fight: Node2D
var life: Node
var enemy: Dictionary
var home_at: Vector2

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		failures.append("%s: %s" % [room, name])

func _open(name: String) -> void:
	room = name
	scene = load("res://rooms/%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	await _wait(2)
	fight = scene.fight
	life = scene.life
	life.max_hp = 100
	life.hp = 100
	enemy = fight.enemies[0]
	home_at = fight.player.node.position
	enemy.hp = 50
	fight.player_play.set_target_hp(enemy.id, 50)

func _wait(count: int) -> void:
	for i in count:
		await physics_frame
		await process_frame

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _with(play: Node2D, more: Dictionary) -> void:
	play._core.rules.status = play._core.rules.status.merged(more, true)

## The hero hits the enemy once.
func _strike() -> void:
	enemy.rest_until = INF
	var before: int = enemy.hp
	for i in 200:
		if "facing" in fight:
			fight.facing = (enemy.node.position - fight.player.node.position).normalized()
		fight.player_attack()
		await _wait(1)
		if enemy.hp < before:
			return
	_check(false, "the hero hits")

func _shown(one: Dictionary) -> String:
	return "%s %s %s" % [one.sprite.get_meta(&"workbench_motion", ""), one.sprite.get_meta(&"workbench_cut", ""), one.node.position]

func _enemy(view: String) -> void:
	await _open(view + "_enemy")
	_check(not enemy.has("look"), "nothing is made before a hit")
	await _strike()
	_check(enemy.status.has("status") and enemy.status.status.look.name == "얼림", "the shared status of the skill")
	await _wait(3)
	_check(enemy.has("look") and enemy.sprite.material != null, "the look is on")
	var start: int = enemy.status.status.at
	while enemy.status.clock < start + 300: # The push of the hit is over.
		await _wait(1)
	var shown := _shown(enemy)
	var changed := 0
	while not enemy.status.status.has("endedAt"):
		if _shown(enemy) != shown:
			changed += 1
		_check(not enemy.plays[0].play.can_act(), "a stopped enemy cannot attack")
		await _wait(1)
	_check(changed == 0, "a stopped enemy keeps its place and its cut, changed %d" % changed)
	_check(enemy.status.status.endedAt - start == 1500, "it lasts as long as set: %d" % (enemy.status.status.endedAt - start))
	await _wait(20)
	_check(_shown(enemy) != shown, "it goes on afterwards")
	_check(enemy.sprite.material == null, "its colours are its own again")
	await _wait(40)
	_check(not enemy.status.has("status") and not enemy.look._front.visible, "nothing is left of it")

	# Slowed, it comes 40% as far.
	fight.player.node.position.x = 40.0 if view != "quarter" else 100.0
	enemy.rest_until = 0.0
	var went := []
	for move: String in ["keep", "slow"]:
		enemy.node.position = enemy.home
		Status.put(enemy.status, fight.player_play._core.rules.status.merged({"move": move, "ms": 5000}, true), enemy.status.clock)
		await _wait(2)
		var from: Vector2 = enemy.node.position
		await _wait(20)
		went.append(from.distance_to(enemy.node.position))
	_check(went[0] > 3.0 and absf(went[1] / went[0] - 0.4) < 0.05, "slowed it walks at 40%%: %s" % [went])
	Status.end(enemy.status, enemy.status.clock)

	# Its damage counts by itself, and can be the last.
	enemy.node.position = enemy.home
	fight.player.node.position = home_at
	_with(fight.player_play, {"kind": "fire", "move": "keep", "ms": 3000, "damagePerSecond": 2})
	await _strike()
	var after: int = enemy.hp
	await _wait(65)
	_check(enemy.hp == after - 2 and fight.player_play.target_hp(enemy.id) == after - 2, "2 a second: %d from %d" % [enemy.hp, after])
	enemy.hp = 1
	fight.player_play.set_target_hp(enemy.id, 1)
	await _wait(65)
	_check(fight.enemies.is_empty() and enemy.status.get("status", {"endedAt": 0}).has("endedAt"), "it can defeat the enemy")
	await _wait(90)
	scene.free()

func _boss(view: String) -> void:
	await _open(view + "_boss")
	_with(fight.player_play, {"ms": 3000})
	await _strike()
	var start: int = enemy.status.status.at
	var moves := {}
	while not enemy.status.status.has("endedAt"):
		moves[enemy.status.status.move] = enemy.status.clock - start
		await _wait(1)
	_check(moves.get("stop", 0) in range(1980, 2001) and moves.get("slow", 0) > 2900, "a boss stops for 2 seconds and slows down: %s" % [moves])
	scene.free()

func _hero(view: String) -> void:
	await _open(view + "_enemy")
	var play: Node2D = enemy.plays[0].play
	var hero: Dictionary = fight.player
	for i in 300:
		await _wait(1)
		if hero.status.has("status"):
			break
	_check(hero.status.has("status") and life.hp == 99, "an enemy's skill puts it on the hero")
	var until: int = hero.status.status.until
	_check(not life.open(), "the hero is safe for a moment")
	play.state.targets[0].takesStatus.call()
	_check(not play.state.targets[0].takesStatus.call(), "nothing new while safe")
	await _wait(3)
	_check(hero.sprite.material != null, "the look is on the hero")
	enemy.rest_until = INF
	while hero.status.clock < until - 1900:
		await _wait(1)
	_check(life.hp == 97, "2 a second also while safe: %d" % life.hp)
	Status.end(hero.status, hero.status.clock)
	enemy.node.position = enemy.home
	enemy.status.stopLimit = {"until": 0, "restUntil": 0}

	# Walks at 40%, and not at all while it is stopped.
	var way := KEY_LEFT
	var went := []
	for move: String in ["keep", "slow", "stop"]:
		hero.node.position = home_at
		Status.put(hero.status, play._core.rules.status.merged({"move": move, "damagePerSecond": 0, "ms": 5000}, true), hero.status.clock)
		_key(way, true)
		await _wait(2)
		var from: float = hero.node.position.x
		await _wait(15)
		went.append(from - hero.node.position.x)
		if move == "stop":
			_check(not fight.player_attack(), "a stopped hero cannot attack")
		_key(way, false)
		await _wait(2)
	_check(went[0] > 10.0 and absf(went[1] / went[0] - 0.4) < 0.05 and went[2] == 0.0, "the hero walks: %s" % [went])
	life.hp = 1
	Status.end(hero.status, hero.status.clock)
	Status.put(hero.status, play._core.rules.status, hero.status.clock)
	await _wait(65)
	_check(life.down and hero.status.status.has("endedAt"), "it can defeat the hero")
	scene.free()

func _effect(view: String) -> void:
	await _open(view + "_effect")
	_with(fight.player_play, {"move": "keep", "ms": 6000, "effect": {"id": "aura", "colour": "#ff8000", "at": "middle"}})
	await _strike()
	var spots := []
	for left: bool in [false, true]:
		# It turns to the hero by itself.
		fight.player.node.position.x = enemy.node.position.x + (-24.0 if left else 24.0)
		enemy.rest_until = 0.0
		for i in 120:
			await _wait(1)
			if enemy.sprite.flip_h == left:
				break
		enemy.rest_until = INF
		await _wait(3)
		var sprite: Sprite2D = enemy.sprite
		var way := "left" if left else "right"
		_check(sprite.flip_h == left, "the enemy looks " + way)
		var picture := sprite.texture.get_image()
		var used := picture.get_region(Rect2i(Vector2(sprite.frame_coords) * sprite.get_rect().size, sprite.get_rect().size)).get_used_rect()
		var from: float = sprite.get_rect().size.x - used.end.x if left else used.position.x
		var middle := sprite.global_position + sprite.get_rect().position + Vector2(from, used.position.y) + used.size / 2.0
		spots.append(roundi(middle.x - sprite.global_position.x))
		var turning: Array = enemy.look._turning
		_check(turning.size() == 2, "both layers are there, looking %s: %d" % [way, turning.size()])
		for entry: Dictionary in turning:
			var name := "%s, looking %s" % [entry.layer.id, way]
			_check(entry.sprite.is_visible_in_tree() and entry.sprite.texture != null, name + " is seen")
			_check(entry.sprite.global_position.distance_to(middle) <= 1.0, "%s is on the body: %s for %s" % [name, entry.sprite.global_position, middle])
			_check(entry.sprite.get_parent().show_behind_parent == (entry.layer.id == "back"), name + " is on its side of the body")
			_check(entry.sprite.get_parent().get_parent() == sprite and entry.sprite.z_index == 0, name + " goes with the body")
	_check(spots[0] == -spots[1] and spots[0] != 0, "turned, the place turns too: %s" % [spots])

	# Its one round is 100 ms: it goes on while the status does, and is gone with it.
	var turns := 0
	var back: Sprite2D = enemy.look._turning.filter(func(entry: Dictionary) -> bool: return entry.layer.id == "back")[0].sprite
	var shown := back.texture
	for i in 60:
		await _wait(1)
		turns += int(back.texture != shown)
		shown = back.texture
	_check(turns in range(18, 22), "it goes round and round: %d" % turns)
	Status.end(enemy.status, enemy.status.clock)
	await _wait(2)
	_check(enemy.look._turning.is_empty() and enemy.sprite.material == null, "it ends with the status")
	scene.free()

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in OS.get_cmdline_user_args():
		await _enemy(view)
		await _boss(view)
		await _hero(view)
		await _effect(view)
	for failure in failures:
		print("FAILED " + failure)
	if failures.is_empty():
		print("ROOM_STATUS_OK")
	quit()
