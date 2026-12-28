extends SceneTree
## W62b: fights in a room seen from above and in a quarter-view room (tests/godot/top-fight.test.ts).
## Prints "<CHECK> <view> ..." lines for each view given after "--".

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
	await _frames(2)
	return scene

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
		# Z next to an enemy: its health drops, at 0 it leaves the group and the room, and the 「적을 다 잡으면」 gate opens.
		var scene := await _open(view + "_fight")
		var fight = scene.get("fight")
		print("HINT %s %s" % [view, str(fight != null and fight.get("hint") == "Z 공격" and (scene.get("info_label") as Label).text.begins_with("↑ ↓ ← → 이동 · Z 공격"))])
		var enemy := _enemy()
		print("GATE_CLOSED %s %s" % [view, str(enemy != null and _gate_closed(scene))])
		var before: int = fight.enemy_hp(enemy) if fight != null else -1
		await _swing()
		print("FIGHT_HP %s %d %d" % [view, before, fight.enemy_hp(enemy) if fight != null else -1])
		for i in 20:
			if _enemy() == null:
				break
			await _swing()
		await _frames(30)
		print("FIGHT_DEFEATED %s %s" % [view, str(_enemy() == null and not is_instance_valid(enemy))])
		print("GATE_OPEN %s %s" % [view, str(not _gate_closed(scene))])
		scene.free()

		# A hero a few cells away, not in a straight line: the enemy comes at it and swings.
		scene = await _open(view + "_chase")
		fight = scene.get("fight")
		enemy = _enemy()
		var hero: Node2D = scene.get("player")
		var start := enemy.position.distance_to(hero.position)
		await _frames(240)
		print("CHASE %s %s %s" % [view, str(enemy.position.distance_to(hero.position) < start - 8), str(fight != null and fight.enemy_casts > 0)])
		scene.free()

		# The hero swings the way it last walked: facing away misses, after a step toward the enemy it hits.
		scene = await _open(view + "_aim")
		fight = scene.get("fight")
		enemy = _enemy()
		var fighter: Dictionary = fight.enemies[0]
		fight._show(fighter, "attack", 0, Vector2.UP if view == "top" else Vector2(-1, -1))
		print("ATTACK_DIRECTION %s %s %d %s" % [view, fighter.sheet, int(fighter.sprite.offset.y), str(fighter.sprite.flip_h)])
		fight._settle(fighter, [])
		var full: int = fight.enemy_hp(enemy) if fight != null else -1
		await _swing()
		var away: int = fight.enemy_hp(enemy) if fight != null else -1
		_press(KEY_UP, true)
		await _frames(4)
		_press(KEY_UP, false)
		await _frames(2)
		for i in 5:
			await _swing()
			if fight == null or fight.enemy_hp(enemy) < away:
				break
		print("AIM %s %d %d %d" % [view, full, away, fight.enemy_hp(enemy) if fight != null else -1])
		scene.free()
	for damage in [0, 1, 2]:
		var room := await _open("top_fight")
		var launch := {"to": "away", "speed": 500, "ms": 1200, "wall": "return", "hit": {"damage": 0, "most": 0, "pass": 0}}
		if damage:
			launch.again = {"missHurts": damage}
		room.fight.player_plays[0].combat.launch = launch
		await _swing()
		# The slime can strike before launch. Isolate its first return from that hit and its immunity.
		if damage == 2:
			room.fight.enemies[0].hp = 0
		var hp: int = room.life.hp
		room.life._safe_left = 0.0
		await _frames(10)
		print("RETURN ", damage, " ", hp - room.life.hp, " ", _enemy().position.x < room.player.position.x)
		room.free()
	quit()
