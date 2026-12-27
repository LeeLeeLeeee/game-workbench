extends SceneTree
## W154 E4: shots at walls and many enemies at once (tests/godot/enemy-crowd.test.ts).

var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		failures.append(name)

func _open(room: String) -> Node2D:
	var scene := load("res://rooms/%s/room.tscn" % room).instantiate() as Node2D
	root.add_child(scene)
	return scene

func _frames(scene: Node2D, count: int) -> void:
	for i in count:
		await physics_frame
		scene.get("life").hp = 5 # Falling would start the room again.

## Room distance as the eye reads it: a quarter room is drawn at half height.
func _apart(room: Node2D, a: Vector2, b: Vector2) -> float:
	return ((a - b) * (Vector2(1, 2) if room.view == "quarter" else Vector2.ONE)).length()

func _run() -> void:
	root.size = Vector2i(640, 360)
	var scene := _open("walled")
	await _frames(scene, 240)
	_check(scene.get("fight").enemy_casts == 0, "does not shoot at the wall: %d" % scene.get("fight").enemy_casts)
	scene.free()

	scene = _open("open")
	await _frames(scene, 120)
	var fight = scene.get("fight")
	_check(fight.enemy_casts > 0, "shoots with nothing between")
	# 12 cells is the last distance it shoots from.
	var enemy: Dictionary = fight.enemies[0]
	var room: Node2D = scene.get("room")
	await _frames(scene, 60)
	fight.set_physics_process(false)
	var hero: Node2D = scene.get("player")
	var cell := Vector2(16, 8) if room.view == "quarter" else Vector2(16, 0)
	for step: Array in [[12.0, true], [12.1, false]]:
		hero.position = Vector2(16, 64) if room.view == "side" else Vector2(120, 40)
		enemy.node.position = hero.position + cell * step[0]
		for i in 60:
			await physics_frame
		fight._clock += 10.0
		var before: int = fight.enemy_casts
		if room.view == "side":
			fight._think(enemy, 0.0)
		else:
			fight._think_top(enemy, 0.0)
		_check((fight.enemy_casts > before) == step[1], "%s cells away: %s" % [step[0], step[1]])
	scene.free()

	scene = _open("crowd")
	room = scene.get("room")
	await _frames(scene, 5)
	fight = scene.get("fight")
	var target: Vector2 = scene.get("player").position
	var outside := 0
	var closest := INF
	for i in 420:
		await _frames(scene, 1)
		for one: Dictionary in fight.enemies:
			if room.pass_at(room.cell_at(one.node.position - (Vector2(0, 0.001) if room.view == "side" else Vector2.ZERO))) == "block":
				outside += 1
			if i < 180:
				continue
			for other: Dictionary in fight.enemies:
				if one.id < other.id:
					closest = minf(closest, _apart(room, one.node.position, other.node.position))
	_check(fight.enemies.size() == 20 and outside == 0, "nobody is pushed into a wall: %d" % outside)
	# They line up 9 to 18 px apart; in a corner with no room to give way they may come nearer for a moment.
	_check(closest > 4.0, "nobody stands on another: %.1f px" % closest)
	_check(fight.enemy_casts > 3, "they still reach the hero: %d" % fight.enemy_casts)
	var near := INF
	for one: Dictionary in fight.enemies:
		near = minf(near, _apart(room, one.node.position, target))
	_check(near < 26, "the first stands before the hero: %.1f px" % near)
	print("CROWD closest %.1f near %.1f casts %d" % [closest, near, fight.enemy_casts])
	var quarter: bool = room.view == "quarter"
	scene.free()
	if quarter:
		scene = _open("crowd")
		await _queue(scene)
		scene.free()

	for failure in failures:
		print("FAILED " + failure)
	if failures.is_empty():
		print("ENEMY_CROWD_OK")
	quit()

# Two small enemies queue behind a boss. The last straddles the edge of two diamonds.
func _queue(scene: Node2D) -> void:
	var fight = scene.fight
	var room = scene.room
	room.tile_size = 16
	fight.enemies.resize(3)
	scene.player.position = room.cell_center(Vector2i(4, 5))
	var cells := [Vector2i(7, 5), Vector2i(8, 5), Vector2i(9, 6)]
	for i in cells.size():
		var e: Dictionary = fight.enemies[i]
		e.node.position = room.cell_center(cells[i])
		e.mark.scale = 2.0 if i == 0 else 0.5
		e.settings = {"attacks": [{"to": 2, "skill": "bite"}]}
		e.roused_until = 1000.0
	await _frames(scene, 300)
	var last: Node2D = fight.enemies[2].node
	var spot := last.position
	_check(spot.distance_to(room.cell_center(cells[2])) > 5.0, "the last enemy walked up before waiting")
	var moved := 0
	for i in 120:
		await _frames(scene, 1)
		if spot != last.position:
			moved += 1
	_check(moved == 0, "last enemy keeps still in line: %d moving frames" % moved)
	scene.player.position = room.cell_center(Vector2i(4, 9))
	await _frames(scene, 30)
	_check(spot.distance_to(last.position) > 2.0, "last enemy follows when the hero moves")
