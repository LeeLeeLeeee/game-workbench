extends SceneTree
## Launched enemies in rooms (tests/godot/launch-room.test.ts).

const Combat = preload("res://addons/workbench_play/combat.gd")
var scene: Node2D
var room: Node2D
var fight: Node

class Blow extends Node2D:
	var combat := {"hitstopTarget": "attacker", "launch": {"speed": 300, "ms": 600, "hit": {"damage": 1, "most": 5, "pass": 80}}}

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

func _throw(one: Dictionary, velocity: Vector2, changes := {}) -> void:
	var launch := {"to": "away", "speed": velocity.length(), "ms": 600, "wall": "stop", "hit": {"damage": 1, "most": 5, "pass": 80}}
	launch.merge(changes, true)
	fight._launch(one, Combat.flight(launch, velocity, one.id))

func _run() -> void:
	root.size = Vector2i(640, 360)

	await _open("flyWall")
	var bat: Dictionary = fight.enemies[0]
	_throw(bat, Vector2(400, 0))
	await _frames(60)
	_check(not bat.has("flight") and not bat.body._hits_block(bat.node.position), "a flying one stops with its whole body before a wall: %s" % bat.node.position)
	_throw(bat, Vector2(0, 400))
	await _frames(60)
	_check(not bat.body._hits_block(bat.node.position), "and above the floor: %s" % bat.node.position)
	scene.free()

	await _open("post")
	var wide: Dictionary = fight.enemies[0]
	var feet := Vector2(7, 3)
	wide.node.set_meta("foot_radius", feet)
	room._prop_blocks[Vector2i(15, 4)] = [PackedVector2Array([Vector2(240, 64), Vector2(256, 64), Vector2(256, 80), Vector2(240, 80)])]
	_throw(wide, Vector2(400, 0))
	await _frames(60)
	_check(wide.node.position.x > 200 and not room.hits_prop(wide.node.position, wide.node.position, feet), "its feet stop before a prop: %s" % wide.node.position)
	scene.free()

	await _open("pool")
	var wet: Dictionary = fight.enemies[0]
	_throw(wet, Vector2(100, 0), {"ms": 60})
	await _frames(20)
	_check(fight.enemies.is_empty(), "one struck in the water sinks, as a push sinks it")
	scene.free()

	await _open("archer")
	var archer: Dictionary = fight.enemies[0]
	var shots := []
	for i in 240:
		await physics_frame
		shots = archer.plays[0].play.state.shots
		if not shots.is_empty():
			break
	var before: float = shots[0].x if not shots.is_empty() else 0.0
	_throw(archer, Vector2(0, -60), {"ms": 900})
	await _frames(12)
	shots = archer.plays[0].play.state.shots
	_check(shots.is_empty() or absf(shots[0].x - before) > 5.0, "its arrow flies on: %.0f, %s" % [before, shots.map(func(s: Dictionary) -> float: return s.x)])
	scene.free()

	await _open("biters")
	var pair: Array = fight.enemies.duplicate()
	var last := {"wall": "return", "again": {"returning": "last", "missHurts": 1}}
	_throw(pair[0], Vector2(300, 0), last)
	fight._launch(pair[1], Combat.transfer(pair[0].flight, pair[1].id))
	for target in [pair[0], pair[1]]:
		Combat.rebound(target.flight, Vector2(-1, 1), true, false)
	_check(pair[0].flight.has("miss") and pair[0].flight.velocity.y > 0, "a direct hit returns")
	_check(not pair[1].flight.has("miss") and pair[1].flight.velocity.y == 0, "its neighbour bounces")
	_throw(pair[1], Vector2(300, 0), last)
	_check(not pair[0].flight.has("miss") and not pair[0].flight.has("primary"), "a newer hit cancels the previous return penalty")
	_throw(pair[0], Vector2(300, 0), last)
	_throw(pair[1], Vector2(300, 0), last)
	pair[1].node.position = pair[0].node.position + Vector2(4, 0)
	fight._hit_bodies(pair[0], pair[0].flight)
	_check(pair[1].flight.chain.count == 1 and pair[1].flight.has("primary") and not pair[0].flight.has("primary"), "the last one hit still returns after another bumps it")
	_throw(pair[0], Vector2(300, 0), {"wall": "return", "again": {"returning": "all", "missHurts": 0}})
	fight._launch(pair[1], Combat.transfer(pair[0].flight, pair[1].id))
	Combat.rebound(pair[1].flight, Vector2(-1, 1), true, false)
	_check(pair[1].flight.has("miss") and pair[1].flight.velocity.y > 0, "all also returns the neighbour without a penalty")
	scene.free()

	await _open("biters")
	pair = fight.enemies.duplicate()
	_throw(pair[0], Vector2(300, 0), {"ms": 1200, "wall": "bounce", "hit": {"damage": 1, "most": 100, "pass": 100}})
	var hps := pair.map(func(one: Dictionary) -> int: return one.hp)
	await _frames(150)
	_check(pair.all(func(one: Dictionary) -> bool: return not one.has("flight")), "a crowd comes to rest")
	_check(range(pair.size()).all(func(i: int) -> bool: return hps[i] - pair[i].hp <= 1), "and each is hit once: %s" % [pair.map(func(one: Dictionary) -> int: return one.hp)])
	scene.free()

	await _open("hold")
	var sender: Dictionary = fight.enemies[0]
	var guard: Dictionary = fight.enemies[1]
	var boss: Dictionary = fight.enemies[2]
	var blow := Blow.new()
	var event := {"kind": "hit", "launchWay": Vector2.RIGHT, "hpAfter": 1}
	fight._on_enemy_hit(guard.node, event, blow)
	_check(guard.hp == 1 and not guard.has("flight"), "a checked enemy takes the blow without flying")
	fight._on_enemy_hit(sender.node, event, blow)
	_check(sender.has("flight"), "its unchecked twin still flies")
	var hp: int = boss.hp
	var at: Vector2 = boss.node.position
	sender.node.position = at
	guard.node.position = at
	if sender.has("flight"):
		fight._hit_bodies(sender, sender.flight)
		fight._hit_bodies(sender, sender.flight)
	_check(not fight.enemies.has(guard), "a checked enemy dies at once on contact")
	_check(boss.hp == hp - 1 and not boss.has("flight") and boss.node.position == at, "the next boss takes one collision without flying")
	_check(boss.sprite.modulate == fight.FLASH, "and shows the hit")
	blow.free()
	scene.free()

	await _open("line")
	await _frames(70)
	_throw(fight.enemies[0], Vector2(100, 0))
	_check(fight.enemies[0].has("flight"), "one that comes in from a spot flies, whatever an older app left on the spot")
	scene.free()

	await _open("waterDeath")
	var falls := []
	var dead: Dictionary = fight.enemies[0]
	_throw(dead, Vector2(300, 0))
	fight._hurt(dead, dead, 0)
	_check(fight.enemies.size() == 1 and dead.hp == 0, "a dead one flies on")
	await _frames(40)
	_check(fight.enemies.is_empty() and fight._leaving.count(dead) <= 1, "and falls once")
	scene.free()

	await _open("leave")
	var links: Node = scene.get("links")
	var run: Dictionary = links._run
	run.hasRest = true
	var gone: Dictionary = fight.enemies[0]
	var king: Dictionary = fight.enemies[1]
	for one: Dictionary in [gone, king]:
		_throw(one, Vector2(0, -40), {"ms": 5000})
		fight._hurt(one, one, 0)
	await _frames(2)
	links._exits = {"door": {"cell": [0, 0], "link": {"room": "nowhere", "exit": "west"}}}
	links._travel("door", {"path": "", "packed": load("res://rooms/pool/room.tscn"), "exit": "west", "title": ""})
	_check(links.gone(gone.placement), "one killed in flight stays dead when the hero leaves")
	_check(not links.gone(king.placement), "a boss that ends the game comes back instead of ending nothing")
	scene.free()
	print("LAUNCH_OK")
	quit()
