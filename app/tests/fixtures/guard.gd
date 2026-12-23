extends SceneTree
## W155: 「막기」 (tests/godot/guard.test.ts).

var scene: Node2D

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _play_of(id: String) -> Node2D:
	for play in scene.get("fight").get_children():
		if "skill" in play and play.skill.get("id") == id:
			return play
	return null

## Both start together; foe_x is where the foe stands. [the hero's health lost, the foe's]
func _both(hero_skill: String, foe_skill: String, foe_x: float) -> Array:
	await _frames(60)
	var fight: Node = scene.get("fight")
	var hero: Node2D = scene.get("player")
	var enemy: Dictionary = fight.enemies[0]
	hero.position.x = 200
	enemy.node.position.x = foe_x
	scene.get("life").hp = 5
	scene.get("life")._safe_left = 0.0
	var before: int = enemy.hp
	await _frames(1)
	if hero_skill != "":
		_play_of(hero_skill).cast(hero.global_position + Vector2(16, 0))
	if foe_skill != "":
		_play_of(foe_skill).cast(enemy.node.global_position + Vector2(-16, 0))
	await _frames(20)
	return [5 - scene.get("life").hp, before - enemy.hp]

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top-down"]:
		scene = load("res://rooms/%s/room.tscn" % view).instantiate()
		root.add_child(scene)
		await _frames(3)
		var one := await _both("", "foe-hit", 260)
		_check(one == [1, 0], "%s without a guard: %s" % [view, one])
		one = await _both("hero-guard", "foe-hit", 260)
		_check(one == [0, 0], "%s from the front: %s" % [view, one])
		one = await _both("hero-guard", "foe-hit", 140)
		_check(one == [1, 0], "%s from behind: %s" % [view, one])
		one = await _both("hero-short", "foe-hit", 260)
		_check(one == [1, 0], "%s after the guard: %s" % [view, one])
		one = await _both("hero-hit", "", 260)
		_check(one == [0, 1], "%s an enemy without a guard: %s" % [view, one])
		one = await _both("hero-hit", "foe-guard", 260)
		_check(one == [0, 0], "%s an enemy guards too: %s" % [view, one])
		one = await _both("hero-hit", "foe-guard", 140)
		_check(one == [0, 1], "%s and not its back: %s" % [view, one])
		scene.free()
	print("GUARD_OK")
	quit()
