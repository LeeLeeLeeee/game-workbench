extends SceneTree

func _initialize() -> void:
	call_deferred("_run")

func _press_z(pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = KEY_Z
	event.pressed = pressed
	Input.parse_input_event(event)

func _run() -> void:
	var args := OS.get_cmdline_user_args()
	var room_scene := load(args[0]).instantiate() as Node2D
	root.add_child(room_scene)
	current_scene = room_scene
	await physics_frame
	await physics_frame
	var fight = room_scene.get("fight")
	var play = fight.player_play
	if play == null or play.skill.get("id") != args[1] or fight.hint != "Z 공격":
		push_error("The room did not equip the created skill.")
		quit(1)
		return
	var enemy: Node2D = get_first_node_in_group("workbench_enemy")
	if args[2] == "enemy":
		var enemy_play: Node2D = fight.enemies[0].plays[0].play
		for frame in 120:
			await physics_frame
			if await _capture_shot(enemy_play, enemy, args[3]):
				quit()
				return
		push_error("The enemy did not fire a visible shot.")
		quit(1)
		return

	var before: int = fight.enemy_hp(enemy)
	_press_z(true)
	await physics_frame
	await physics_frame
	_press_z(false)
	var captured := false
	var east_attack := false
	for frame in 120:
		await physics_frame
		east_attack = east_attack or room_scene.character_motion.motion == "attack-e"
		if fight.enemy_hp(enemy) < before:
			break
		if args.size() == 4 and not captured:
			captured = await _capture_shot(play, fight.player.node, args[3])
	var after: int = fight.enemy_hp(enemy)
	print("ATTACK_HIT %d %d" % [before, after])
	if args[2] == "melee" and not east_attack:
		push_error("The melee attack did not display the facing variant.")
		quit(1)
		return
	quit(0 if after < before and (args.size() < 4 or captured) else 1)

func _capture_shot(play: Node2D, shooter: Node2D, path: String) -> bool:
	var shots: Array = play.state.shots
	if shots.is_empty():
		return false
	var position := Vector2(shots[0].x, shots[0].y)
	if position.distance_to(shooter.global_position) < 30:
		return false
	var point: Vector2 = root.get_canvas_transform() * position
	paused = true
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(path)
	print("PROJECTILE_PIXEL %d %d" % [roundi(point.x), roundi(point.y)])
	paused = false
	return true
