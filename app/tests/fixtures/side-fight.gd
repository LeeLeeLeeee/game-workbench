extends SceneTree
## W59c: side room fight (tests/godot/side-fight.test.ts).

const SideFight = preload("res://addons/workbench_play/side_fight.gd")

func _initialize() -> void:
	call_deferred("_run")

func _skill(id: String, character: String, kind := "melee") -> Dictionary:
	return {"version": 2, "id": id, "character": character, "combat": {"delivery": {"kind": kind}}}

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

func _attack_y(fighter: Dictionary) -> float:
	var play: Node2D = fighter.plays[0].play
	var input := {"aimX": fighter.node.global_position.x - 1, "aimY": fighter.node.global_position.y, "dx": 0, "dy": 0, "fire": true}
	for i in 220:
		play.step_check(input)
		input.fire = false
		if not play.state.attackShapes.is_empty():
			return play.state.attackShapes[0].corners[0].y - play.state.y
	return INF

func _hurt_y(play: Node2D) -> float:
	var target: Dictionary = play.state.targets[0]
	target.facing = Vector2.LEFT
	return play.get("_core").hurt_shapes(target)[0].shape.corners[0].y - target.y

func _run() -> void:
	root.size = Vector2i(640, 360)
	var b := [_skill("b-10", "b"), _skill("b-2", "b")]
	var c := [_skill("c-9", "c", "projectile"), _skill("c-3", "c")]
	var picks := [SideFight.pick(b, {}, "b").main, SideFight.pick(b, {"b-10": true}, "b").main, SideFight.pick(b, {}, "z").main,
		SideFight.pick(c, {}, "c").main, SideFight.pick(c, {}, "c").ranged]
	# A dash with no box to hit with is a roll, not an attack: never picked, not even when the game names it.
	var roll := _skill("d-1", "d", "dash")
	roll.hitboxes = []
	var lunge := _skill("d-2", "d", "dash")
	lunge.hitboxes = [{"id": "front"}]
	picks.append_array([SideFight.pick([roll, lunge], {"d-1": true}, "d").main, SideFight.pick([roll], {}, "d").main])
	print("PICK " + JSON.stringify(picks))

	# Z next to an enemy: its health drops, and at 0 it leaves the group and the room.
	var scene := await _open("fight")
	var fight = scene.get("fight")
	print("HINT " + str(fight != null and fight.hint == "Z 공격"))
	var enemy := _enemy()
	var fighter: Dictionary = fight.enemies[0]
	var picture: Sprite2D = fighter.sprite
	fight._show(fighter, "attack", 0)
	var attack_y := int(picture.offset.y)
	fight._settle(fighter, [])
	print("ENEMY_GROUND %d %d" % [attack_y, int(picture.offset.y)])
	# An enemy with nothing but an attack has no character_motion.gd: its cuts are apart too.
	var standing := picture.texture
	fighter.asset.display = "smooth"
	fighter.pictures = {}
	fight._show(fighter, "attack", 2)
	var cue: Dictionary = fight._play_options(fighter, "side").attackPose.call("attack", Vector2.ZERO)
	print("SMOOTH_ATTACK %d %s %d %s" % [picture.texture.get_width(), picture.texture.get_image().has_mipmaps(), picture.get_meta(&"workbench_cut"), cue.rect == picture.get_rect() and cue.frames > 1])
	fight._settle(fighter, [])
	print("SMOOTH_SETTLED %s" % (picture.texture == standing))
	fighter.asset.erase("display")
	fighter.pictures = {}
	print("SIDE_HURT_Y %d" % int(_hurt_y(fight.player_play)))
	var before: int = fight.enemy_hp(enemy)
	_press(KEY_Z, true)
	await _frames(2)
	_press(KEY_Z, false)
	await _frames(40)
	print("FIGHT_HP %d %d" % [before, fight.enemy_hp(enemy)])
	for i in 20:
		if _enemy() == null:
			break
		_press(KEY_Z, true)
		await _frames(2)
		_press(KEY_Z, false)
		await _frames(40)
	await _frames(30)
	print("FIGHT_DEFEATED " + str(_enemy() == null and not is_instance_valid(enemy)))
	scene.free()

	# A hero a few cells away on the same floor: the enemy walks up and swings.
	scene = await _open("chase")
	fight = scene.get("fight")
	enemy = _enemy()
	print("SIDE_ATTACK_Y %d" % int(_attack_y(fight.enemies[0])))
	var start := enemy.position.x
	await _frames(240)
	print("CHASE %s %s" % [str(enemy.position.x < start - 8), str(fight.enemy_casts > 0)])
	scene.free()

	# A far hero: the enemy keeps walking near its own spot.
	scene = await _open("far")
	fight = scene.get("fight")
	enemy = _enemy()
	fighter = fight.enemies[0]
	picture = fighter.sprite
	fight._show(fighter, "attack", 0)
	print("ENEMY_ROOM_FEET %d" % int(picture.offset.y))
	fight._settle(fighter, [])
	print("SIDE_OVERRIDE_ATTACK_Y %d" % int(_attack_y(fighter)))
	var home := enemy.position.x
	var low := home
	var high := home
	for i in 300:
		await physics_frame
		low = minf(low, enemy.position.x)
		high = maxf(high, enemy.position.x)
	var reach: float = SideFight.PATROL_TILES * 16 + 1
	print("PATROL %s %s" % [str(high - low > 8), str(low >= home - reach and high <= home + reach)])
	scene.free()

	for check: String in ["rig", "tagged", "scaled"]:
		scene = await _open(check)
		fight = scene.get("fight")
		fighter = fight.enemies[0]
		if check == "tagged":
			var attack: Dictionary = fighter.plays[0].play.skill.hitboxes[0].box
			attack.merge({"y": -34, "groundY": 58}, true)
			var hurt: Dictionary = fight.player_play.state.targets[0].motion.hurtboxes[0].box
			hurt.merge({"y": -26, "groundY": 58}, true)
		print("%s_BOXES %d %d" % [check.to_upper(), int(_attack_y(fighter)), int(_hurt_y(fight.player_play))])
		scene.free()
	quit()
