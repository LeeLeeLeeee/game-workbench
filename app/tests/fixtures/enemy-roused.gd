extends SceneTree
## W182: enemies hit from out of their sight (tests/godot/enemy-roused.test.ts).

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top", "quarter"]:
		for who: String in ["biter", "picker", "bat", "body"]:
			await _play(view, who)
	print("ROUSED_OK")
	quit()

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _play(view: String, who: String) -> void:
	var name := "%s-%s" % [view, who]
	var scene: Node2D = load("res://rooms/%s/room.tscn" % name).instantiate()
	root.add_child(scene)
	var fight: Node2D = scene.get("fight")
	var hero: Node2D = scene.get("player")
	var life: Node = scene.get("life")
	var enemy: Dictionary = fight.enemies[0]
	# What comes at the hero: the hand of a body with hands.
	var mover: Dictionary = enemy.parts[0] if who == "body" else enemy
	for i in 60:
		await physics_frame
	_check(enemy.hp == 50 and fight.enemy_casts == 0, name + ": leaves a hero out of its sight alone")
	# A real shot from 12 cells away; it walks about, so it is put back in the line of fire.
	enemy.node.position = enemy.home
	hero.position.y = enemy.home.y
	if "facing" in fight:
		fight.facing = Vector2.RIGHT
	_check(fight.player_attack(), name + ": the hero shoots")
	for i in 90:
		await physics_frame
		if enemy.hp < 50:
			break
	_check(enemy.hp < 50, name + ": the shot lands")
	var far: float = fight.cells_between(mover.node.position, hero.position)
	_check(far > enemy.stats.sight, name + ": from out of its sight, %.1f cells" % far)
	for i in 60:
		await physics_frame
	var near: float = fight.cells_between(mover.node.position, hero.position)
	_check(near < far - 0.8, name + ": comes nearer, %.1f to %.1f cells" % [far, near])
	for i in 420:
		life.hp = 5
		await physics_frame
		if fight.enemy_casts > 0:
			break
	_check(fight.enemy_casts > 0, name + ": strikes")
	# It has found the hero, so one who gets away is lost as before and it stays about its own spot.
	enemy.node.position = enemy.home
	hero.position.x = enemy.home.x - 200.0
	for i in 900 if who == "body" else 150: # A hand looks from its place on the body, so it goes on for the whole time.
		await physics_frame
	fight.enemy_casts = 0
	var strayed := 0.0
	for i in 240:
		await physics_frame
		strayed = maxf(strayed, fight.cells_between(mover.node.position, enemy.home))
	_check(strayed < 3.6 and fight.enemy_casts == 0, name + ": loses a hero who got away, %.1f cells from its spot" % strayed)
	print("%s hit at %.1f cells, a second later %.1f, later at most %.1f from its spot" % [name, far, near, strayed])
	scene.free()
