extends SceneTree
## Floors that change by the room's clock (tests/godot/timed-props.test.ts).

const Combat = preload("res://addons/workbench_play/combat.gd")
const ScreenFeel = preload("res://addons/workbench_play/screen_feel.gd")
var scene: Node2D
var room: Node2D
var fight: Node
var life: Node
var objects: Node
var hero: Node2D

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	print(("ok " if ok else "FAILED ") + name)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _use(one: Node) -> void:
	scene = one
	room = scene.get("room")
	fight = scene.get("fight")
	life = scene.get("life")
	objects = scene.get("objects")
	hero = scene.get("player")

func _open(name: String) -> void:
	if is_instance_valid(scene):
		scene.free()
	paused = false
	_use(load("res://generated/rooms/%s/published.tscn" % name).instantiate())
	root.add_child(scene)
	current_scene = scene
	_use(scene)
	await _frames(2)

func _run() -> void:
	root.size = Vector2i(640, 360)
	for name: String in ["topFloor", "sideFloor"]:
		await _open(name)
		for enemy: Dictionary in fight.enemies:
			enemy.plays.clear()
		var links: Node = scene.get("links")
		var bat: Dictionary = fight.enemies.filter(func(e: Dictionary) -> bool: return e.mark.asset == "bat")[0]
		var crab: Dictionary = fight.enemies.filter(func(e: Dictionary) -> bool: return e.mark.asset == "crab")[0]
		var ice: Vector2 = room.cell_center(Vector2i(8, 4)) + (Vector2(0, 8) if name == "sideFloor" else Vector2.ZERO)
		objects._elapsed = 1.95
		bat.node.position = ice
		crab.node.position = ice
		await _frames(6)
		_check(room.hazard_at(Vector2i(8, 4)), name + ": the ice breaks")
		_check(bat in fight.enemies and bat.hp > 0, name + ": a flying enemy stays up")
		_check(not crab in fight.enemies and links._memory("felled").size() == 1, name + ": a walking one falls once")

	for dead: bool in [false, true]:
		await _open("topFloor")
		var thrown: Dictionary = fight.enemies.filter(func(e: Dictionary) -> bool: return e.mark.asset == "crab")[0]
		thrown.node.position = room.cell_center(Vector2i(8, 4)) - Vector2(4, 0)
		objects._elapsed = 1.97
		fight._launch(thrown, Combat.flight({"to": "away", "speed": 60.0, "ms": 100, "wall": "stop", "hit": {"damage": 1, "most": 5, "pass": 0}}, Vector2(60, 0), thrown.id))
		if dead:
			fight._hurt(thrown, thrown, 0)
		await _frames(20)
		_check(not thrown in fight.enemies and scene.links._memory("felled").size() == 1, "one thrown over it falls once, dead %s" % dead)

	for less: bool in [false, true]:
		await _open("sideFloor")
		var before_less: bool = ScreenFeel.less
		ScreenFeel.less = less
		var sprite: Sprite2D = room.placed_prop(0).sprite
		var x := sprite.position.x
		objects._elapsed = 1.6
		var moved := false
		for i in 10:
			await _frames(1)
			moved = moved or sprite.position.x != x
		_check(moved != less and sprite.modulate != Color.WHITE and objects._timed[0].lines.size() == 1, "the warning shows from the side, less shaking %s" % less)
		ScreenFeel.less = before_less

	await _open("sideFloor")
	hero.position = room.cell_center(Vector2i(8, 4)) + Vector2(0, 6)
	scene.side_body.velocity = Vector2(0, -200)
	objects._elapsed = 1.999
	await _frames(1)
	await _frames(2)
	_check(life.sinking, "a jumping hero falls in")
	while life.sinking:
		await process_frame
	_check(scene.side_body.velocity == Vector2.ZERO, "and comes back standing: %s" % scene.side_body.velocity)

	await _open("sideTall")
	hero.position = Vector2(136, 48)
	scene.side_body.player_input = false
	objects._elapsed = 1.99
	await _frames(4)
	_check(not scene.side_body._hits_block(hero.position), "a tall prop waits for the hero above its cell")
	hero.position = Vector2(24, 80)
	await _frames(4)
	_check(room.pass_at(Vector2i(8, 4)) == "block" and room.pass_at(Vector2i(8, 2)) == "block", "then closes whole")

	await _open("gifts")
	objects._elapsed = 1.99
	await _frames(4)
	_check(objects._pickups.size() == 1 and not scene.links._closed.has("out"), "opens the door and lays one coin")
	hero.position = objects._pickups[0].node.position
	await _frames(60)
	_check(scene.links.item_count("coin") == 1 and objects._pickups.is_empty(), "the coin is taken: %s" % scene.links.item_count("coin"))
	var arrival := {"path": scene.scene_file_path, scene.links.RUN: scene.links._run}
	set_meta(scene.links.ARRIVAL, arrival)
	await _open("gifts")
	_check(objects._elapsed < 0.1 and room.pass_at(Vector2i(8, 4)) == "walk" and scene.links._closed.has("out"), "coming back starts the clock and the door again")
	objects._elapsed = 1.99
	await _frames(4)
	_check(objects._pickups.is_empty() and scene.links.item_count("coin") == 1, "no second coin")
	life.hit(99)
	var before: float = objects._elapsed
	await _frames(10)
	_check(objects._elapsed == before, "the clock stands while the hero is down")
	life.restart()
	await _frames(4)
	_use(current_scene)
	_check(objects._elapsed < 0.2 and not objects._timed.is_empty(), "a restart begins it again")

	await _open("spawns")
	objects._elapsed = 1.99
	await _frames(80)
	_check(fight.enemies.size() == 1 and room.pass_at(room.cell_at(fight.enemies[0].node.position)) == "walk", "one that comes in later stands beside the closed cell")
	print("TIMED_OK")
	quit()
