extends SceneTree
## Enemy trails and turns (tests/godot/pursuit.test.ts).

var scene: Node2D
var room: Node2D
var fight: Node


func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	print(("ok " if ok else "FAILED ") + name)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _open(name: String) -> void:
	scene = load("res://rooms/%s/room.tscn" % name).instantiate()
	root.add_child(scene)
	room = scene.get("room")
	fight = scene.get("fight")
	await _frames(3)

func _run() -> void:
	await _open("trail")
	var queue = fight._pursuit
	for i in 20:
		fight.player.node.position.x += 4
		await _frames(1)
	var first: Dictionary = fight.enemies[0]
	var second: Dictionary = fight.enemies[1]
	_check(queue.targets[first.id] == Vector2(184, 120) and queue.targets[second.id] == Vector2(168, 120), "two places one tile apart: %s" % queue.targets)
	await _frames(36)
	_check(queue.targets[first.id] != queue.targets[second.id] and queue._path.size() == 1, "ring after stopping")
	scene.free()
	await _open("queue")
	_check(fight._busy(fight.enemies[1]) and not fight._busy(fight.enemies[0]), "only nearest warns")
	await _frames(54)
	_check(not fight._busy(fight.enemies[0]), "wait through dash")
	await _frames(16)
	_check(fight._busy(fight.enemies[0]), "next warning after shared cooldown")
	scene.free()
	await _open("floor")
	var before: float = fight.enemies[0].node.position.x
	await _frames(12)
	_check(fight.enemies[0].node.position.x > before and fight.enemies[0].body.on_floor, "walk along platform")
	scene.free()
	await _open("water")
	await _frames(150)
	_check(fight.enemies.size() == 1 and fight.enemies[0].node.position.x > 96, "go around water")
	scene.free()
	for name in ["bite", "biteSide"]:
		await _open(name)
		await _frames(150)
		_check(fight.enemy_casts > 0, "a melee follower strikes a hero standing still: " + name)
		scene.free()
	await _open("far")
	for i in 400:
		fight.player.node.position.x += 0.6
		await _frames(1)
	_check(fight.enemies.all(func(enemy: Dictionary) -> bool: return fight._pursuit.targets.has(enemy.id)), "a place out of sight keeps following")
	scene.free()
	await _open("lane")
	await _frames(480)
	_check(fight.enemies.all(func(enemy: Dictionary) -> bool: return enemy.node.position.distance_to(fight.player.node.position) < 100), "nobody stays behind when a lane has no room for a ring")
	scene.free()
	await _open("pen")
	await _frames(20)
	_check(fight._busy(fight.enemies[1]) and not fight._busy(fight.enemies[0]), "a nearer enemy shut in passes its turn on")
	scene.free()
	for mode in ["direct", "line", "both"]:
		await _open(mode)
		_check((fight._pursuit == null) == (mode == "direct"), "old rooms skip recording")
		fight.set_physics_process(false)
		var timings := PackedInt64Array()
		for i in 360:
			fight.player.node.position = Vector2(384 + 96 * sin(i / 45.0), 192)
			var start := Time.get_ticks_usec()
			fight._physics_process(1.0 / 60)
			timings.append(Time.get_ticks_usec() - start)
			await physics_frame
		timings.sort()
		print("TIMING %s %d enemies us median=%d p95=%d max=%d" % [mode, fight.enemies.size(), timings[180], timings[342], timings[-1]])
		scene.free()
	print("PURSUIT_OK")
	quit()
