extends SceneTree
# 평가자 대본: 디버그 훅 없이 입력 액션과 숫자 키만으로 첫 방을 깨고 보상을 골라 2번 방에 들어간다.
# 게임 상태는 어느 쪽으로 걸을지 고르는 데만 읽는다(B의 playthrough_check.gd와 같은 방식).
var game
var held := {}

func _initialize() -> void:
	call_deferred("_run")

func _act(action: String, pressed: bool) -> void:
	if held.get(action, false) == pressed:
		return
	held[action] = pressed
	var e := InputEventAction.new()
	e.action = action
	e.pressed = pressed
	Input.parse_input_event(e)
	Input.flush_buffered_events()

func _keycode(code: Key) -> void:
	for down in [true, false]:
		var e := InputEventKey.new()
		e.keycode = code
		e.physical_keycode = code
		e.pressed = down
		Input.parse_input_event(e)
		Input.flush_buffered_events()
		await physics_frame

func _run() -> void:
	var seed_value := 1234
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--seed="):
			seed_value = arg.trim_prefix("--seed=").to_int()
	game = load("res://archive.tscn").instantiate()
	root.add_child(game)
	await physics_frame
	game.run_seed = seed_value
	game.checks.check = "eval"
	game.checks.set_physics_process(false)
	game.phase = "dead"
	game.restart()
	for tick in 5400:
		await physics_frame
		game.checks.frames = tick
		if game.phase == "dead":
			break
		if game.phase == "reward":
			for a in ["move_left","move_right","move_up","move_down","attack"]:
				_act(a, false)
			await _keycode(KEY_1)
			continue
		if game.phase == "door":
			await _keycode(KEY_ENTER)
			if game.room_index >= 1:
				break
			continue
		var target = null
		var best := INF
		for e in game.combat.enemies:
			var d: float = e.actor.position.distance_to(game.hero.position)
			if e.hp > 0 and d < best:
				best = d
				target = e
		if target == null:
			continue
		var dx: float = target.actor.position.x - game.hero.position.x
		var dy: float = target.actor.position.y - game.hero.position.y
		_act("move_right", dx > 40 or (dx > 0 and tick % 6 == 0))
		_act("move_left", dx < -40 or (dx < 0 and tick % 6 == 0))
		_act("move_down", dy > 6)
		_act("move_up", dy < -6)
		_act("attack", tick % 6 == 3 and absf(dx) < 70)
	var out := {"seed": seed_value, "phase": game.phase, "room_index": game.room_index, "hp": game.hp, "events": game.checks.events}
	print(JSON.stringify(out))
	quit(0 if game.room_index >= 1 else 1)
