extends SceneTree
## W158: a skill's warning, afterimages, fan and mouse aim in rooms (tests/godot/skill-extras.test.ts).
const Play = preload("res://addons/workbench_play/workbench_play.gd")

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _mouse(at: Vector2) -> void:
	var event := InputEventMouseMotion.new()
	event.position = at
	event.global_position = at
	Input.parse_input_event(event)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

## What each skill warns of every 50 ms, for the app's preview to compare.
func _warnings() -> void:
	for view in ["side", "top"]:
		for skill in ["warn-hit", "warn-dash", "warn-shots", "warn-area"]:
			for left in [false, true]:
				var attacker := Node2D.new()
				attacker.position = Vector2(200, 146)
				var play := Play.new()
				root.add_child(attacker)
				root.add_child(play)
				play.terrain_mask = 0
				play.configure(attacker, "res://assets/skills/%s/skill.json" % skill, "res://assets/characters/hero/asset.json", {"view": view})
				var shown := []
				for time in 700:
					play.step_check({"aimX": 60 if left else 300, "aimY": 100, "dx": 0, "dy": 0, "fire": time == 0})
					if time % 50 == 0:
						shown.append(play._core.warn_shapes())
				print("WARN " + JSON.stringify({"view": view, "skill": skill, "left": left, "shown": shown}))
				play.free()
				attacker.free()

func _run() -> void:
	root.size = Vector2i(640, 360)
	_warnings()
	for view: String in ["side", "top-down", "quarter"]:
		var scene: Node2D = load("res://rooms/%s/room.tscn" % view).instantiate()
		root.add_child(scene)
		await _frames(3)
		var fight: Node = scene.get("fight")
		var hero: Node2D = scene.get("player")
		var play: Node2D = fight.player_keys.Z
		_check(not fight.enemies[0].plays[0].play.combat.has("aim"), view + " an enemy does not follow the mouse")
		_check(play.projectile_display_position(Vector2.ZERO).y == (0.0 if view == "side" else -18.0), view + " a shot's picture is as high as set from above only")
		# The pointer is up and left of the hero, which walks to the right all the while.
		var goal := hero.global_position + Vector2(-60, -50)
		_mouse(root.get_canvas_transform() * goal)
		await _frames(1)
		_check(fight._mouse_at().distance_to(goal) < 2.0, "%s the mouse in the room: %s for %s" % [view, fight._mouse_at(), goal])
		_key(KEY_Z, true)
		await _frames(1)
		_key(KEY_RIGHT, true)
		await _frames(8)
		_check(play._warn.size() == 3 and play.state.shots.is_empty(), "%s warns before it shoots: %d" % [view, play._warn.size()])
		if view == "side":
			_check(fight._facing_left(fight.player), "side looks where it shoots while it walks the other way")
		_check(play.state.casts.back().facing.x < 0, view + " aims left")
		_key(KEY_Z, false)
		_key(KEY_RIGHT, false)
		await _frames(16)
		var shots: Array = play.state.shots
		_check(shots.size() == 3, "%s three shots: %d" % [view, shots.size()])
		if shots.size() == 3:
			_check(shots.all(func(shot: Dictionary) -> bool: return shot.vx < 0 and shot.vy < 0), view + " up and left")
			_check(shots.map(func(shot: Dictionary) -> int: return shot.id) == [1, 1000001, 2000001], view + " each its own number")
		_check(not play._ghosts.is_empty(), view + " leaves afterimages")
		await _frames(60)
		_check(play._warn.is_empty() and play._ghosts.is_empty(), view + " and nothing stays")
		scene.free()
	print("EXTRAS_OK")
	quit()
