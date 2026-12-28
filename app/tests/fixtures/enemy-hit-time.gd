extends SceneTree
## An enemy whose dash stops hitting early (tests/godot/skill-additions.test.ts).

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	for view: String in ["side", "top"]:
		var scene: Node2D = load("res://rooms/%s/room.tscn" % view).instantiate()
		root.add_child(scene)
		var fight: Node2D = scene.get("fight")
		var life: Node = scene.get("life")
		var full: int = life.hp
		print("REACH %s %.3f" % [view, fight.enemies[0].usual[0].reach])
		for i in 600:
			await physics_frame
			if fight.enemy_casts > 0:
				break
		for i in 15: # The first dash, before a second one.
			await physics_frame
		if fight.enemy_casts != 1 or life.hp >= full:
			print("FAILED %s: the first dash lands, casts %d hp %d/%d" % [view, fight.enemy_casts, life.hp, full])
		scene.queue_free()
		await process_frame
	print("HIT_TIME_OK")
	quit()
