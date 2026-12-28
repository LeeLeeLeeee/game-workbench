extends SceneTree
## Room challenges and waves (tests/godot/room-task.test.ts).

const Combat = preload("res://addons/workbench_play/combat.gd")
const STEP := 1.0 / 60.0
var scene: Node2D
var fight: Node
var links: Node

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	print(("ok " if ok else "FAILED ") + name)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _use(one: Node) -> void:
	scene = one
	fight = scene.get("fight")
	links = scene.get("links")

func _open(name: String) -> void:
	if is_instance_valid(scene):
		scene.free()
	paused = false
	_use(load("res://generated/rooms/%s/published.tscn" % name).instantiate())
	root.add_child(scene)
	current_scene = scene
	_use(scene)
	await _frames(2)

func _throw(one: Dictionary, velocity: Vector2, ms := 600) -> void:
	fight._launch(one, Combat.flight({"to": "away", "speed": velocity.length(), "ms": ms, "wall": "stop", "hit": {"damage": 1, "most": 5, "pass": 0}}, velocity, one.id))

func _kill(one: Dictionary) -> void:
	fight._hurt(one, one, 0)

func _run() -> void:
	root.size = Vector2i(640, 360)

	await _open("count")
	var foes: Array = fight.enemies.duplicate()
	_kill(foes[0])
	_kill(foes[0])
	_check(links.task_felled.size() == 1, "one struck twice counts once: %d" % links.task_felled.size())
	_throw(foes[1], Vector2(-200, 0))
	_kill(foes[1])
	await _frames(60)
	_check(links.task_felled.size() == 2, "one killed in flight that ends in the water counts once: %d" % links.task_felled.size())
	_kill(foes[2])
	_kill(foes[3])
	_check(links.task_felled.size() == 4, "a boss counts once: %d" % links.task_felled.size())
	await _frames(20)
	for one: Dictionary in fight.enemies.duplicate():
		_kill(one)
	_check(links.task_felled.size() == 5, "one that came in from a spot counts: %d" % links.task_felled.size())

	# The last blow lands in time, but the enemy is still in the air when the clock ends.
	await _open("air")
	links.task_left = 0.1
	_throw(fight.enemies[0], Vector2(100, 0))
	_kill(fight.enemies[0])
	await _frames(12)
	_check(scene.ending.won and not scene.life.down, "one killed in the air counts when the time ends")
	await _open("king")
	links.task_left = 0.1
	_throw(fight.enemies[0], Vector2(100, 0))
	_kill(fight.enemies[0])
	await _frames(12)
	_check(scene.ending.won and not scene.life.down, "a boss killed in the air ends the game when the time ends")

	await _open("alive")
	var left: float = links.task_left
	paused = true
	await _frames(30)
	_check(links.task_left == left, "the clock stands while the tree is paused")
	paused = false
	links._changing = true
	await _frames(30)
	_check(links.task_left == left, "and while the room changes")
	links._changing = false
	links.task_left = STEP
	scene.life.hit(99)
	await _frames(2)
	_check(scene.life.down and not links.task_done and links._closed.has("out"), "a hero who falls in the last step has not held out")
	await _open("alive")
	links.task_left = STEP
	await _frames(2)
	_check(links.task_done and not links._closed.has("out") and not scene.ending.won, "holding out opens the door and the game goes on")

	await _open("both")
	foes = fight.enemies.duplicate()
	_kill(foes[0])
	_kill(foes[1])
	await _frames(2)
	_check(not links._closed.has("out") and links._closed.has("clear"), "the goal opens its own door only")
	_kill(foes[2])
	await _frames(2)
	await process_frame
	_check(links._closed.is_empty(), "the other door opens once all are down")
	await _open("goal")
	_check(scene.ending.won and not links.task_done, "arriving wins before the time is up")

	await _open("waves")
	await _frames(60)
	_check(fight.enemies.size() == 2 and scene.spawns.left() == 4, "every ready spot sends one: %d" % fight.enemies.size())
	_kill(fight.enemies[0])
	await _frames(60)
	_check(fight.enemies.size() == 1, "and waits while one is left")
	_kill(fight.enemies[0])
	await _frames(2)
	_check(fight.enemies.size() == 2, "then both send together")
	await _open("gaps")
	await _frames(115)
	_check(fight.enemies.size() == 6, "spots without the number keep their own time: %d" % fight.enemies.size())

	# With a campfire in the game.
	await _open("camp")
	links._run.hasRest = true
	links._run.counts = {"coin": 2}
	_kill(fight.enemies[0])
	scene.weapons.held.loaded = 0
	scene.weapons.held.reserve = 0
	scene.life.hit(1)
	links._pass_campfire(Vector2(24, 40))
	_check(links._run.rest.room == "camp" and links._rest_notice_left == 0.0, "its campfire burns without promising a start there")
	links.task_left = STEP
	await _frames(2)
	_check(scene.life.down, "too few in time is a fall")
	scene.life.restart()
	await _frames(4)
	_use(current_scene)
	_check(fight.enemies.size() == 3 and links.task_felled.is_empty() and links.task_left > 0.9, "the challenge starts again")
	_check(scene.life.hp == scene.life.max_hp and links.item_count("coin") == 2, "with full health and what was gathered")
	_check(scene.weapons.held.loaded == 6 and scene.weapons.held.reserve == 12, "and a full weapon: %s" % scene.weapons.held)
	await _open("plain")
	links._run.hasRest = true
	_kill(fight.enemies[0])
	_check(links.task_felled.is_empty() and links._memory("felled").size() == 1, "a room without a challenge only remembers the fallen")
	links._run.rest = {"room": "plain", "at": [24, 56], "path": scene.scene_file_path}
	scene.life.hit(99)
	scene.life.restart()
	await _frames(4)
	_use(current_scene)
	_check(fight.enemies.size() == 3 and scene.player.position.y > 40, "and its campfire brings the hero back")
	scene.free()
	print("TASK_OK")
	quit()
