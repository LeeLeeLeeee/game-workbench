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

func _water(name: String, hearts: int, seconds: float) -> void:
	await _open(name)
	scene.life.hp = hearts
	links.task_left = seconds
	scene.player.position = scene.room.cell_center(Vector2i(11, 4))
	await _frames(roundi(seconds / STEP))
	_check(links.task_left == 0.0 and (scene.life.sinking or scene.life.down), "the clock ran out during the fall")

func _ice(name: String) -> void:
	await _open(name)
	await _frames(roundi(links.task_left / STEP) - 1)
	for enemy: Dictionary in fight.enemies:
		enemy.node.position = scene.room.cell_center(Vector2i(11, 4))
	_check(is_equal_approx(links.task_left, STEP) and is_equal_approx(scene.objects._elapsed, 2.0 - STEP), "%s: both clocks have one step left" % name)

func _run() -> void:
	root.size = Vector2i(640, 360)

	await _ice("iceLast")
	await _frames(1)
	_check(fight.enemies.is_empty() and links.task_felled.size() == 1 and links.task_done and scene.ending.won and not scene.life.down, "ice takes the last enemy in time on the deadline")

	for name in ["iceHold", "iceBoth"]:
		await _ice(name)
		scene.life.hp = 1
		scene.player.position = scene.room.cell_center(Vector2i(11, 4))
		await _frames(1)
		_check(links.task_done and scene.ending.won and not scene.life.sinking and scene.life.hp == 1, "%s: holding out wins before the hero falls" % name)
		await _frames(10)
		_check(not scene.life.sinking and not scene.life.down and scene.life.hp == 1, "%s: no fall during the win" % name)

	await _ice("iceHold")
	scene.player.position = scene.room.cell_center(Vector2i(11, 4))
	links.task_left += STEP
	await _frames(1)
	_check(scene.life.sinking and not links.task_done, "ice breaking a step earlier still drops the hero")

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

	await _open("last")
	_kill(fight.enemies[0])
	scene.life.hit(99)
	await _frames(2)
	_check(scene.ending.won, "the last kill and the hero falling in the same step win")
	await _open("last")
	scene.life.hit(99)
	await _frames(1)
	_kill(fight.enemies[0])
	await _frames(2)
	_check(not scene.ending.won and not links.task_done, "a kill one step later cannot win")
	await _open("air")
	links.task_left = STEP
	_throw(fight.enemies[0], Vector2(100, 0))
	scene.life.hit(99)
	_kill(fight.enemies[0])
	await _frames(2)
	_check(scene.ending.won, "a final kill in flight in the same step wins even at the deadline")

	await _water("water", 1, 7 * STEP) # Just before the 0.12 s splash.
	_check(not scene.life.fatal_sink and scene.player.scale == Vector2.ONE and scene.ending.won, "the push before the splash is still safe")
	await _water("water", 1, 9 * STEP)
	_check(scene.life.fatal_sink and scene.player.scale.x < 1.0 and not scene.ending.won and not links.task_done, "the last heart is lost at the splash")
	await _frames(30)
	_check(scene.life.down and not scene.life.fatal_sink and not scene.ending.won, "a lethal fall finishes before restart")
	await _water("water", 2, 0.30)
	_check(scene.player.scale.x < 1.0 and scene.ending.won and links.task_done, "holding out succeeds under water with a heart to spare")
	await _water("late", 2, 0.30)
	_check(scene.life.down and not scene.life.sinking and scene.player.scale == Vector2.ONE, "a missed quota interrupts the fall and restores the hero")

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
	scene.life.hit(99)
	await _frames(2)
	_check(links.task_done and not links._closed.has("out") and links._closed.has("clear") and not scene.ending.won, "a last-step trade opens only the task door")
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

	await _open("groups")
	paused = true
	await _frames(18)
	_check(scene.spawns.left() == 5, "pause stops the first wave")
	paused = false
	scene.talk._start()
	await _frames(18)
	_check(paused and scene.spawns.left() == 5, "a conversation also stops the wave clock")
	scene.talk._advance_line()
	scene.talk._read_keys()
	await _frames(14)
	_check(not paused and fight.enemies.size() == 2, "first two arrive together after the conversation")
	_throw(fight.enemies[0], Vector2(40, 0), 500)
	fight.enemies[1].node.position = Vector2(184, 72)
	await _frames(22)
	_check(links.task_felled.size() == 1 and scene.spawns.left() == 3, "drowning counts once, a live flying enemy keeps the wave waiting")
	_kill(fight.enemies[0])
	await _frames(10)
	_check(scene.spawns.left() == 3, "the break starts only once the count falls")
	await _frames(12)
	_check(fight.enemies.size() == 1 and scene.spawns.left() == 2, "only the first spot joins wave two")
	_kill(fight.enemies[0])
	await _frames(15)
	for enemy in fight.enemies.duplicate():
		_kill(enemy)
	await _frames(3)
	_check(scene.ending.won and links.task_felled.size() == 5, "the last two fall in one frame")
	scene.life.start_over()
	await _frames(18)
	_use(current_scene)
	_check(not links.task_done and scene.spawns.left() == 3 and fight.enemies.size() == 2, "start over repeats the first wave")
	await _open("oneLeft")
	await _frames(30)
	_check(fight.enemies.size() == 2, "two enemies block the next wave")
	_kill(fight.enemies[0])
	await _frames(16)
	_check(fight.enemies.size() == 2 and scene.spawns.left() == 2, "one left allows wave two")
	for enemy in fight.enemies.duplicate():
		_kill(enemy)
	await _frames(16)
	_check(fight.enemies.size() == 2 and scene.spawns.left() == 0, "two deaths together trigger just one wave")
	await _open("short")
	links.task_left = STEP
	await _frames(25)
	_check(scene.ending.won and fight.enemies.is_empty(), "surviving wins before the first wave")
	await _open("through")
	links._run.hasRest = true
	links.task_left = STEP
	await _frames(25)
	_check(links.task_done and scene.spawns.left() == 0 and fight.enemies.is_empty(), "holding out opens the door and cancels all waves")
	set_meta(links.ARRIVAL, {"path": scene.scene_file_path, links.RUN: links._run})
	await _open("through")
	await _frames(25)
	_check(links.task_done and scene.spawns.left() == 0 and fight.enemies.is_empty(), "returning to a cleared room keeps its waves gone")

	await _open("placed")
	await _frames(16)
	_check(fight.enemies.size() == 3, "the first wave does not wait for an enemy that stood there")
	for enemy in fight.enemies.slice(1):
		_kill(enemy)
	await _frames(30)
	_check(fight.enemies.size() == 1 and scene.spawns.left() == 3, "an enemy that stood there counts for the next wave")
	_kill(fight.enemies[0])
	await _frames(5)
	_check(links._closed.has("clear"), "the door waits for the waves still to come")
	for i in 2:
		await _frames(16)
		for enemy in fight.enemies.duplicate():
			_kill(enemy)
	await _frames(5)
	_check(scene.spawns.left() == 0 and not links._closed.has("clear"), "the last wave opens the door for a cleared room")

	await _open("partial")
	await _frames(16)
	_kill(fight.enemies[0])
	set_meta(links.ARRIVAL, {"path": scene.scene_file_path, links.RUN: links._run})
	await _open("partial")
	await _frames(16)
	_check(fight.enemies.size() == 1 and scene.spawns.left() == 3, "only the one left of wave one comes again")
	_kill(fight.enemies[0])
	set_meta(links.ARRIVAL, {"path": scene.scene_file_path, links.RUN: links._run})
	await _open("partial")
	await _frames(16)
	_check(fight.enemies.size() == 1 and scene.spawns.left() == 2, "a wave that fell before is skipped")

	await _open("changed")
	await _frames(20)
	_check(fight.enemies.is_empty() and scene.spawns.left() == 7, "lines that do not match the waves keep their own time")
	await _frames(35)
	_check(fight.enemies.size() == 2 and scene.spawns.left() == 5, "and lose no enemy")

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

	await _open("returning")
	_kill(fight.enemies[0])
	await _frames(2)
	_check(links.task_done and not links._closed.has("out"), "a campfire challenge opens its door")
	var arrival := {"path": scene.scene_file_path, links.RUN: links._run}
	scene.life.start_over()
	await _frames(4)
	_use(current_scene)
	_check(not links.task_done and links._closed.has("out") and fight.enemies.size() == 1, "starting afresh forgets the clear")
	set_meta(links.ARRIVAL, arrival)
	await _open("returning")
	await _frames(90)
	_check(links.task_done and not links._closed.has("out") and not links.is_physics_processing(), "returning keeps the door open and the clock stopped")
	_check(fight.enemies.is_empty() and scene.spawns.left() == 0, "the defeated stay down and the waves do not restart")
	links._pass_campfire(Vector2(24, 40))
	scene.life.hit(99)
	scene.life.restart()
	await _frames(4)
	_use(current_scene)
	_check(not links.task_done and links._closed.has("out") and links.task_left > 9.0, "campfire revival resets the challenge")
	_check(fight.enemies.size() == 1 and scene.spawns.left() == 3 and scene.player.position.y > 32, "enemies and waves return with the hero at the fire")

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
