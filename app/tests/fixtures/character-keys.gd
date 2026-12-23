extends SceneTree
## W155 C1, H3: the hero's skills by key and the one without a key (tests/godot/character-keys.test.ts).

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

func _click(button: MouseButton) -> void:
	for down: bool in [true, false]:
		var event := InputEventMouseButton.new()
		event.button_index = button
		event.pressed = down
		Input.parse_input_event(event)
		await _frames(2)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _tap(code: Key) -> void:
	_key(code, true)
	await _frames(2)
	_key(code, false)
	await _frames(1)

var casts: Array[String] = []

func _open(room: String) -> Node2D:
	var scene := load("res://rooms/%s/room.tscn" % room).instantiate() as Node2D
	root.add_child(scene)
	casts = []
	for play in scene.get("fight").get_children():
		if "skill" in play and play.has_signal("combat_event"):
			play.combat_event.connect(func(event: Dictionary) -> void:
				if event.kind == "cast": casts.append(event.skillId))
	await _frames(3)
	return scene

func _shown(node: Node2D) -> String:
	return str(node.get_meta(&"workbench_motion", ""))

func _keyed(view: String) -> void:
	var scene := await _open(view + "-keyed")
	var fight: Node = scene.get("fight")
	var hero: Node2D = scene.get("player")
	var enemy: Dictionary = fight.enemies[0]
	_check(str(scene.get("controls")).contains("Shift 구르기 · Z 베기 · X 쏘기") and not str(scene.get("controls")).contains("C "),
		"%s names the keys that work: %s" % [view, scene.get("controls")])
	await _tap(KEY_X)
	await _frames(25)
	_check(casts == ["keyed-shot"] and enemy.hp == 8, "%s X shoots: %s %d" % [view, casts, enemy.hp])
	await _tap(KEY_Z)
	_check(_shown(hero) == "공격", view + " Z shows its motion")
	await _tap(KEY_X)
	_check(casts == ["keyed-shot", "keyed-strike"], "%s one body does one thing at a time: %s" % [view, casts])
	await _frames(20)
	_check(enemy.hp == 7, "%s both skills take from one health: %d" % [view, enemy.hp])
	_check(_shown(hero) != "공격", view + " the swing ends before its cooldown does")
	await _tap(KEY_Z)
	await _tap(KEY_X)
	await _frames(25)
	_check(casts == ["keyed-shot", "keyed-strike", "keyed-shot"] and enemy.hp == 6, "%s each skill has its own cooldown: %s %d" % [view, casts, enemy.hp])
	for play in fight.player_plays:
		_check(play.target_hp(enemy.id) == 6, view + " every skill knows the health left")
	for key: Key in [KEY_C, KEY_Q, KEY_E]:
		await _tap(key)
	_check(casts.size() == 3, "%s a missing or another's skill leaves its key empty: %s" % [view, casts])
	# Defeated by one skill, gone for all of them.
	enemy.hp = 1
	for play in fight.player_plays:
		play.set_target_hp(enemy.id, 1)
	await _tap(KEY_X)
	await _frames(25)
	_check(fight.enemies.is_empty() and fight.player_plays.all(func(play: Node2D) -> bool: return play.state.targets.is_empty()), view + " the defeated leave every skill")
	# One press at a switch opens the door and does not swing; the next press swings.
	await _frames(100)
	hero.position.x = 488
	await _frames(2)
	casts.clear()
	await _tap(KEY_Z)
	_check(casts.is_empty() and not scene.get("links")._closed.has("gate"), "%s Z at a switch only opens the door: %s" % [view, casts])
	await _tap(KEY_Z)
	_check(casts == ["keyed-strike"], "%s and swings when nothing is left to use: %s" % [view, casts])
	scene.free()

# W158: a skill on a mouse button goes with that button only, and a game without one never hears the mouse.
func _moused(view: String) -> void:
	var scene := await _open(view + "-moused")
	_check(str(scene.get("controls")).contains("마우스 왼쪽 쏘기 · 마우스 오른쪽 베기"), "%s names the buttons: %s" % [view, scene.get("controls")])
	await _click(MOUSE_BUTTON_LEFT)
	_check(casts == ["moused-shot"], "%s the left button shoots once: %s" % [view, casts])
	await _frames(40)
	await _click(MOUSE_BUTTON_RIGHT)
	_check(casts == ["moused-shot", "moused-strike"], "%s the right button strikes: %s" % [view, casts])
	await _frames(40)
	await _click(MOUSE_BUTTON_MIDDLE)
	await _tap(KEY_Z)
	_check(casts.size() == 2, "%s nothing else casts: %s" % [view, casts])
	scene.free()
	scene = await _open(view + "-left-only")
	await _click(MOUSE_BUTTON_RIGHT)
	_check(casts.is_empty(), "%s an empty button does nothing: %s" % [view, casts])
	scene.free()
	for room: String in ["-keyed", "-none", "-plain"]:
		scene = await _open(view + room)
		await _click(MOUSE_BUTTON_LEFT)
		await _click(MOUSE_BUTTON_RIGHT)
		_check(casts.is_empty(), "%s%s does nothing on a click: %s" % [view, room, casts])
		scene.free()

func _others(view: String) -> void:
	var scene := await _open(view + "-none")
	await _tap(KEY_Z)
	_check(casts.is_empty() and scene.get("fight").player_plays.is_empty(), view + " an empty list has no attack")
	scene.free()

	scene = await _open(view + "-plain")
	_check(str(scene.get("controls")).contains("Z 공격"), view + " the usual hint")
	await _tap(KEY_Z)
	_check(casts == ["plain-1"], "%s the first attack on Z as before: %s" % [view, casts])
	scene.free()

	scene = await _open(view + "-auto")
	var fight: Node = scene.get("fight")
	await _frames(40)
	_check(casts.count("auto-shot") == 2, "%s goes without a key, once every cooldown: %s" % [view, casts])
	await _tap(KEY_Z)
	_check(casts.has("auto-1"), "%s and Z keeps the first attack: %s" % [view, casts])
	scene.get("life")._down_left = 99.0 # No fresh room while this looks.
	scene.get("life").down = true
	casts.clear()
	await _frames(40)
	_check(casts.is_empty(), view + " stops when the hero is down")
	scene.free()

	scene = await _open(view + "-same")
	await _frames(5)
	for i in 6:
		await _tap(KEY_X)
	_check(casts.size() == 1 and scene.get("fight").player_plays.size() == 1, "%s a key and no key share one cooldown: %s" % [view, casts])
	scene.free()

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top-down"]:
		await _keyed(view)
		await _moused(view)
		await _others(view)
	print("KEYS_OK")
	quit()
