extends SceneTree
## W62b review: side-made kit skills, the hero's health, shots cast while walking and a hero with no attack, in a room
## seen from above and a quarter-view room (tests/godot/top-fight-kit.test.ts). Prints "<CHECK> <view> ..." lines for
## each view given after "--".

func _initialize() -> void:
	call_deferred("_run")

func _press(key: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = key
	event.pressed = pressed
	Input.parse_input_event(event)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _open(room: String) -> Node2D:
	var scene := load("res://rooms/%s/room.tscn" % room).instantiate() as Node2D
	root.add_child(scene)
	current_scene = scene
	await _frames(2)
	return scene

func _close() -> void:
	var scene := current_scene
	current_scene = null
	if scene != null:
		scene.free()
	await _frames(1)

func _enemy() -> Node2D:
	var found := root.get_tree().get_nodes_in_group("workbench_enemy")
	return found[0] if not found.is_empty() else null

func _swing() -> void:
	_press(KEY_Z, true)
	await _frames(2)
	_press(KEY_Z, false)
	await _frames(40)

func _gate_closed(scene: Node2D) -> bool:
	var room = scene.get("room")
	return room.pass_at(room.cell_at(room.exit_spot("gate") - Vector2(0, 0.001))) == "block"

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in OS.get_cmdline_user_args():
		# Face to face with the kit's 「추 내려치기」 (a box above the feet): the enemy's swing takes a heart, the hero's
		# takes the enemy's health, and with the enemy gone the 「적을 다 잡으면」 gate opens.
		var scene := await _open(view + "_kit")
		var fight = scene.get("fight")
		var life = scene.get("life")
		var enemy := _enemy()
		for i in 300:
			await physics_frame
			if life.hp < life.max_hp:
				break
		print("HERO_HIT %s %s" % [view, str(life.hp < life.max_hp)])
		await _frames(30) # Out of the hit's stun (320 ms).
		var before: int = fight.enemy_hp(enemy)
		await _swing()
		print("ENEMY_HIT %s %d %d" % [view, before, fight.enemy_hp(enemy)])
		var closed := _gate_closed(scene)
		for i in 20:
			if _enemy() == null:
				break
			await _swing()
		await _frames(30)
		print("KIT_DEFEATED %s %s %s" % [view, str(_enemy() == null and closed), str(not _gate_closed(scene))])
		await _close()

		# The last heart goes to the enemy's swing: the hero falls, and R starts the room again as it was.
		scene = await _open(view + "_kit")
		life = scene.get("life")
		var start: Vector2 = scene.get("player").position
		life.hp = 1
		for i in 400:
			await physics_frame
			if life.down:
				break
		print("FELL %s %s" % [view, str(life.down)])
		_press(KEY_R, true)
		var fresh: Node = null
		for i in 30:
			await process_frame
			if current_scene != scene and current_scene != null and current_scene.get("player") != null:
				fresh = current_scene
				break
		_press(KEY_R, false)
		await _frames(2)
		if fresh == null:
			print("RESTART %s false" % view)
		else:
			var again = fresh.get("life")
			print("RESTART %s %s %d %s %s %d" % [view, str(not is_instance_valid(scene)), again.hp, str(again.down),
				str(fresh.get("player").position.is_equal_approx(start)), get_nodes_in_group("workbench_enemy").size()])
		await _close()

		# A shot with a long wind-up, cast while walking right: by the time it leaves, the hero has walked past where it
		# stood plus 16 px (the old aim), and the shot still flies right.
		scene = await _open(view + "_shot")
		var hero: Node2D = scene.get("player")
		var play: Node2D = scene.get("fight").get("player_play")
		_press(KEY_RIGHT, true)
		await _frames(5)
		_press(KEY_Z, true)
		await physics_frame
		var from := hero.position
		await physics_frame
		_press(KEY_Z, false)
		var flying: Variant = null
		var walked := 0.0
		for i in 60:
			await physics_frame
			var casts: Array = play.state.casts
			if not casts.is_empty() and casts.back().shot != null:
				flying = casts.back().shot
				walked = hero.position.x - from.x
				break
		_press(KEY_RIGHT, false)
		print("SHOT %s %s %s" % [view, str(walked > 16.0), str(flying != null and flying.vx > 0.0)])
		await _close()

		# A hero with no attack skill and an enemy in the room: the guide line says so.
		scene = await _open(view + "_bare")
		var info := scene.get("info_label") as Label
		print("BARE %s %s" % [view, str(info != null and info.text.contains("주인공에게 공격 스킬이 없어 적을 잡을 수 없습니다"))])
		await _close()
	quit()
