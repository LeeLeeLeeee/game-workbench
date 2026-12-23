extends SceneTree
## W155 E4, F3: attacks by distance and by phase (tests/godot/character-attacks.test.ts).

var casts: Array[String] = []
var scene: Node2D
var enemy: Dictionary

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _open(room: String) -> void:
	scene = load("res://rooms/%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	enemy = scene.get("fight").enemies[0]
	for play in scene.get("fight").get_children():
		if play.has_signal("combat_event"):
			play.combat_event.connect(func(event: Dictionary) -> void:
				if event.kind == "cast": casts.append(event.skillId))
	for i in 3:
		await physics_frame

## The first attack from this many cells away, "" when none comes in time; moved is how far it walked toward the hero.
func _first(cells: float, frames := 40) -> Dictionary:
	for i in 60:
		await physics_frame
	enemy.node.position = enemy.home
	scene.get("player").position.x = enemy.home.x - cells * 16
	scene.get("life").hp = 5
	enemy.rest_until = 0.0
	casts.clear()
	for i in frames:
		await physics_frame
		if not casts.is_empty():
			break
	return {"skill": casts[0] if not casts.is_empty() else "", "moved": enemy.home.x - enemy.node.position.x}

func _away() -> void:
	scene.get("player").position.x = 40

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top-down"]:
		await _open(view + "-giant")
		_check(enemy.hp == 10, view + " health")
		var near := await _first(2.9)
		_check(near.skill == "giant-stomp", "%s the near one: %s" % [view, near])
		var far := await _first(3.6, 4)
		_check(far.skill == "giant-throw" and far.moved < 2, "%s the far one, without walking up: %s" % [view, far])
		var beyond := await _first(9.6, 4)
		_check(beyond.skill == "" and absf(beyond.moved) < 4, "%s beyond its farthest attack it does not notice: %s" % [view, beyond])
		for step: Array in [[6, "giant-stomp"], [5, "giant-rage"], [3, "giant-rage"], [2, ""]]:
			_away()
			enemy.hp = step[0]
			var one := await _first(2.5)
			_check(one.skill == step[1], "%s with %d left: %s" % [view, step[0], one])
		enemy.hp = 5
		beyond = await _first(8, 60)
		_check(beyond.skill == "giant-rage" and absf(beyond.moved - 32) < 4, "%s walks up until an attack of the phase reaches: %s" % [view, beyond])
		scene.free()

		await _open(view + "-late")
		var one := await _first(2.0, 90)
		_check(one.skill == "late-1", "%s before its phase it picks as before: %s" % [view, one])
		_away()
		enemy.hp = 5
		one = await _first(4.5, 4)
		_check(one.skill == "late-rage", "%s and in the phase as set: %s" % [view, one])
		scene.free()

		await _open(view + "-gone")
		one = await _first(5.0, 30)
		_check(one.skill == "" and one.moved > 10, "%s nothing takes the place of a missing skill: %s" % [view, one])
		one = await _first(8.0, 4)
		_check(one.skill == "gone-throw", "%s and the others stay: %s" % [view, one])
		scene.free()

		await _open(view + "-calm")
		one = await _first(1.0)
		_check(one.skill == "", "%s an empty list never attacks: %s" % [view, one])
		scene.free()

		await _open(view + "-plain")
		one = await _first(8.0, 4)
		_check(one.skill == "plain-2", "%s a boss without settings throws from afar: %s" % [view, one])
		one = await _first(1.5, 10)
		_check(one.skill == "plain-1", "%s and strikes up close: %s" % [view, one])
		scene.free()

		# A wall between them (cell 20, x 320 to 336): it comes nearer instead of throwing at the wall.
		await _open(view + "-walled")
		enemy.home.x = 390.0
		one = await _first(8.0, 30)
		_check(one.skill == "" and one.moved > 5, "%s does not throw at a wall: %s" % [view, one])
		scene.free()
	print("ATTACKS_OK")
	quit()
