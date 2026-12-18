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
	var scene := load(args[0]).instantiate() as Node2D
	root.add_child(scene)
	current_scene = scene
	await physics_frame
	await physics_frame
	var fight = scene.get("fight")
	var play = fight.player_play
	if play == null or play.skill.get("id") != args[1] or fight.hint != "Z 공격":
		push_error("The room did not equip the created skill.")
		quit(1)
		return
	var enemy: Node2D = get_first_node_in_group("workbench_enemy")
	var before: int = fight.enemy_hp(enemy)
	_press_z(true)
	await physics_frame
	await physics_frame
	_press_z(false)
	var captured := false
	for frame in 120:
		await physics_frame
		if fight.enemy_hp(enemy) < before:
			break
		var shots: Array = play.state.shots
		if args.size() != 3 or captured or shots.is_empty() or shots[0].x < fight.player.node.position.x + 30:
			continue
		var shot: Dictionary = shots[0]
		var point: Vector2 = root.get_canvas_transform() * Vector2(shot.x, shot.y)
		paused = true
		await RenderingServer.frame_post_draw
		root.get_texture().get_image().save_png(args[2])
		print("PROJECTILE_PIXEL %d %d" % [roundi(point.x), roundi(point.y)])
		captured = true
		paused = false
	var after: int = fight.enemy_hp(enemy)
	print("PROJECTILE_HIT %d %d" % [before, after])
	quit(0 if after < before else 1)
