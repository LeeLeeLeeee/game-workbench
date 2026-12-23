extends SceneTree
## W155 E5: flying enemies (tests/godot/flying-enemy.test.ts).

var scene: Node2D
var enemy: Dictionary

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _open(room: String) -> void:
	scene = load("res://rooms/%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	enemy = scene.get("fight").enemies[0]
	await _frames(3)

func _shown() -> String:
	return str(enemy.node.get_meta(&"workbench_motion", ""))

func _run() -> void:
	root.size = Vector2i(640, 360)
	await _open("side")
	var hero: Node2D = scene.get("player")
	var least := INF
	var most := -INF
	for i in 300:
		await physics_frame
		least = minf(least, enemy.node.position.x)
		most = maxf(most, enemy.node.position.x)
	_check(enemy.node.position.y == 72 and most - least > 30 and least > 430 and most < 530, "keeps its height and its place: %s %.0f %.0f" % [enemy.node.position, least, most])
	_check(_shown() == "걷기", "moving picture in the air: " + _shown())
	# 3 cells to the left, 3.5 below: straight at the hero, down to its height, and strikes.
	enemy.node.position = Vector2(480, 72)
	hero.position.x = 432
	await _frames(30)
	var gone: Vector2 = enemy.node.position - Vector2(480, 72)
	_check(gone.x < -8 and gone.y > 8 and absf(gone.length() - 20) < 3, "straight at the hero: %s" % gone)
	scene.get("life").hp = 5
	await _frames(100)
	_check(scene.get("life").hp < 5, "strikes at the hero's height: %s" % enemy.node.position)
	# Out of sight: back to its own height and place.
	hero.position.x = 40
	await _frames(300)
	_check(enemy.node.position.y == 72 and absf(enemy.node.position.x - 480) < 50, "goes back: %s" % enemy.node.position)
	# Defeated in the air it comes down.
	var node: Node2D = enemy.node
	enemy.hp = 0
	enemy.pictures_node.report_state("defeat")
	scene.get("fight")._defeat(enemy)
	await _frames(10)
	_check(is_instance_valid(node) and node.position.y > 73, "falls when defeated")
	scene.free()

	# The wall (x 352 to 368, under y 48) between them stops it.
	await _open("walled")
	hero = scene.get("player")
	hero.position.x = 336
	enemy.node.position.x = 390 # Near enough to notice the hero past the wall.
	least = INF
	for i in 120:
		await physics_frame
		least = minf(least, enemy.node.position.x)
	_check(least >= 372 and least < 376, "a wall stops it: %.1f" % least)
	scene.free()

	await _open("top")
	hero = scene.get("player")
	hero.position = Vector2(440, 72)
	await _frames(60)
	_check(enemy.node.position.x < 478 and enemy.node.position.y == 72, "from above it walks like the others: %s" % enemy.node.position)
	scene.free()
	print("FLY_OK")
	quit()
