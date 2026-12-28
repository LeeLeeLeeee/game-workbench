extends SceneTree
## Enemies beside, on and across hazard cells (tests/godot/enemy-hazards.test.ts).

var scene: Node2D
var room: Node2D
var fight: Node

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	print(("ok " if ok else "FAILED ") + name)

func _open(name: String) -> void:
	scene = load("res://rooms/%s/room.tscn" % name).instantiate()
	root.add_child(scene)
	room = scene.get("room")
	fight = scene.get("fight")
	await physics_frame

func _on_hazard(one: Dictionary) -> bool:
	return room.hazard_at(room.cell_at(one.node.position - Vector2(0, 0.001)))

## Runs the room: frames on a hazard after first leaving it, turns of the picture, and the nearest it came to the hero.
func _watch(frames: int) -> Dictionary:
	var seen := {"back": 0, "turns": 0, "near": INF}
	var one: Dictionary = fight.enemies[0]
	var dry := not _on_hazard(one)
	var left: bool = one.left
	for i in frames:
		await physics_frame
		scene.get("life").hp = 5
		var wet := _on_hazard(one)
		dry = dry or not wet
		seen.back += int(dry and wet)
		seen.turns += int(one.left != left)
		left = one.left
		seen.near = minf(seen.near, one.node.position.distance_to(scene.get("player").position))
	return seen

func _run() -> void:
	root.size = Vector2i(640, 360)
	for name: String in ["pool", "poolBite"]:
		await _open(name)
		var seen: Dictionary = await _watch(480)
		_check(seen.near < 40 and seen.back == 0, "%s: leaves the middle of a pool and comes: %s at %s" % [name, seen, fight.enemies[0].node.position])
		scene.free()

	for name: String in ["water", "sideWater", "flyWater"]:
		await _open(name)
		var one: Dictionary = fight.enemies[0]
		var life: Node = scene.get("life")
		var hp: int = life.hp
		await physics_frame
		one.node.position.x = 264 # One push spans the whole strip.
		scene.get("player").position.x = 176 if name == "water" else 216
		await physics_frame
		await process_frame
		await process_frame
		_check(life.sinking and life.hp == hp, "%s: hero sinks before returning" % name)
		_check(fight.enemies.is_empty() == (name != "flyWater"), "%s: only walkers sink" % name)
		if name != "flyWater":
			await create_timer(0.22).timeout
			_check(is_instance_valid(one.node) and one.node.scale.x < 1.0, "%s: shrinks" % name)
			_check(_on_hazard(one), "%s: sinks inside the water" % name)
			await create_timer(0.6).timeout
			_check(not is_instance_valid(one.node), "%s: gone" % name)
		else:
			await create_timer(0.8).timeout
		_check(not life.sinking and life.hp == hp - 2, "%s: hero pays exactly once" % name)
		scene.free()

	# Pushed a little each tick: its shoulder is over the water, or it falls in, before its feet get there.
	for name: String in ["sideEdge", "sidePit"]:
		await _open(name)
		for i in 5:
			await physics_frame
		var one: Dictionary = fight.enemies[0]
		for i in 90:
			await process_frame
			if fight.enemies.is_empty():
				break
			if i < 12:
				one.node.position.x += 4
		_check(fight.enemies.is_empty(), "%s: a slow push sinks it too: %s" % [name, one.node.position])
		scene.free()

	await _open("dashOut")
	for i in 120:
		await physics_frame
	_check(fight.enemies.size() == 1 and fight.enemy_casts > 0, "one that starts in a pool lunges out of it alive")
	scene.free()

	await _open("bossEnd")
	var king: Dictionary = fight.enemies[0]
	await physics_frame
	king.node.position.x = 200
	for i in 120:
		await process_frame
		if paused:
			break
	_check(paused and (not is_instance_valid(king.node) or king.node.scale.x < 0.15), "the end screen waits until the boss is under")
	paused = false
	scene.free()

	# Driven past a strip, out of sight of the hero, its own spot is out of reach.
	await _open("cut")
	fight.enemies[0].node.position = Vector2(400, 72)
	var cut: Dictionary = await _watch(600)
	_check(cut.turns < 12 and cut.back == 0, "walks about where it ended up: %s at %s" % [cut, fight.enemies[0].node.position])
	scene.free()

	await _open("island")
	var island: Dictionary = await _watch(240)
	_check(island.turns < 12 and island.back == 0, "stays on its island: %s" % island)
	scene.free()

	var through := {}
	for name: String in ["lane", "walls"]:
		await _open(name)
		var wet := 0
		for one: Dictionary in fight.enemies:
			one.stats.sight = 30.0
		for i in 900:
			await physics_frame
			scene.get("life").hp = 5
			for one: Dictionary in fight.enemies:
				wet += int(_on_hazard(one))
		through[name] = fight.enemies.filter(func(one: Dictionary) -> bool: return one.node.position.x < 224).size()
		_check(wet == 0 and fight.enemy_casts > 0, "%s: %d on hazards, %d through, %d casts" % [name, wet, through[name], fight.enemy_casts])
		scene.free()
	_check(through.lane >= through.walls, "a lane between hazards lets through as many as one between walls: %s" % through)

	for name: String in ["fly", "flyStart"]:
		await _open(name)
		if name == "flyStart":
			scene.get("player").position.x = 168
		var bat: Dictionary = await _watch(360)
		_check(bat.near < 40, "%s: a flying enemy crosses: %s at %s" % [name, bat, fight.enemies[0].node.position])
		scene.free()
	for name: String in ["flyWalk", "flyRush"]:
		await _open(name)
		var walker: Dictionary = await _watch(360)
		_check(walker.back == 0 and walker.turns < 3, "%s: one on foot stops before it: %s at %s" % [name, walker, fight.enemies[0].node.position])
		scene.free()
	print("HAZARDS_OK")
	quit()
