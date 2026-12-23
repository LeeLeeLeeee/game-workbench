extends SceneTree
## W155: health, speed, sight and motions from workbench-characters.json (tests/godot/character-values.test.ts).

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

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _open(room: String) -> Node2D:
	var scene := load("res://rooms/%s/room.tscn" % room).instantiate() as Node2D
	root.add_child(scene)
	await _frames(3)
	return scene

func _shown(node: Node2D) -> String:
	return str(node.get_meta(&"workbench_motion", ""))

## The farthest a character got in one second, in px/s.
func _speed(node: Node2D) -> float:
	var from := node.position.x
	await _frames(60)
	return absf(node.position.x - from)

func _near(value: float, wanted: float) -> bool:
	return absf(value - wanted) <= maxf(1.5, wanted * 0.05)

func _fight(view: String) -> void:
	var scene := await _open(view + "-set")
	var life: Node = scene.get("life")
	var hero: Node2D = scene.get("player")
	var foes: Array = scene.get("fight").enemies.duplicate()
	_check(life.hp == 20 and life.max_hp == 20, view + " the hero has its own health")
	_check(life._hearts.size.x < 90 and life._hearts.position.x + life._hearts.size.x == 632, "%s twenty hearts become one and a number: %s" % [view, life._hearts.get_rect()])
	_check(foes.map(func(foe: Dictionary) -> int: return foe.hp) == [8, 2, 8], view + " health: the room's, then the character's")
	_check(_shown(hero) == "숨쉬기", "%s the hero stands with its chosen motion: %s" % [view, _shown(hero)])
	_check(_shown(foes[0].node) == "달리기", "%s an enemy walks with its chosen motion: %s" % [view, _shown(foes[0].node)])
	_key(KEY_RIGHT, true)
	await _frames(2)
	var speed: float = await _speed(hero)
	_check(_near(speed, 160), "%s the hero's speed: %.1f" % [view, speed])
	_check(_shown(hero) == "달리기", view + " the hero moves with its chosen motion")
	_key(KEY_RIGHT, false)
	# About its spot at 60%, then at the hero from ten cells, or from three and a half for the one the room changed.
	hero.position.x = 40
	await _frames(1)
	speed = 0.0
	for i in 60:
		var before: float = foes[0].node.position.x
		await physics_frame
		speed = maxf(speed, absf(foes[0].node.position.x - before) * 60)
	_check(_near(speed, 36), "%s walks about at 60%% of its speed: %.1f" % [view, speed])
	hero.position.x = foes[0].node.position.x - 9.5 * 16
	await _frames(1)
	speed = await _speed(foes[0].node)
	_check(_near(speed, 60), "%s chases at its speed from nine cells: %.1f" % [view, speed])
	var far: Dictionary = foes[1]
	hero.position.x = far.node.position.x - 5 * 16
	var x: float = far.node.position.x
	await _frames(60)
	_check(absf(far.node.position.x - x) < 14, view + " the one the room changed does not notice from five cells")
	hero.position.x = far.node.position.x - 3 * 16
	await _frames(1)
	x = far.node.position.x
	await _frames(30)
	_check(_near(x - far.node.position.x, 10), "%s and chases at the room's speed from three: %.1f" % [view, x - far.node.position.x])
	# A motion the character does not have falls back to the next name.
	var pictures: Node = foes[2].pictures_node
	_check(pictures.report_state("hit") and _shown(foes[2].node) == "맞기", view + " a missing hit motion falls back: " + _shown(foes[2].node))
	_check(pictures.report_state("defeat") and _shown(foes[2].node) == "쿵쓰러짐", view + " falls with its chosen motion")
	life._safe_left = 0.0
	life.hp = 20 # An enemy may have struck by now.
	life.hit(1)
	_check(life.hp == 19 and _shown(hero) == "움찔", view + " the hero flinches with its chosen motion")
	scene.free()

func _plain(view: String) -> void:
	var scene := await _open(view + "-plain")
	var life: Node = scene.get("life")
	var hero: Node2D = scene.get("player")
	var foes: Array = scene.get("fight").enemies.duplicate()
	_check(life.max_hp == 5 and foes.map(func(foe: Dictionary) -> int: return foe.hp) == [3, 10], view + " usual health")
	_check(life._hearts.size == Vector2(86, 14), view + " usual hearts")
	_check(_shown(hero) == "대기", view + " usual standing motion")
	_key(KEY_RIGHT, true)
	await _frames(2)
	var speed: float = await _speed(hero)
	_key(KEY_RIGHT, false)
	_check(_near(speed, 80), "%s usual hero speed: %.1f" % [view, speed])
	hero.position.x = foes[0].node.position.x - 4.5 * 16
	await _frames(1)
	var x: float = foes[0].node.position.x
	await _frames(30)
	_check(_near(x - foes[0].node.position.x, 20), "%s usual chasing speed: %.1f" % [view, x - foes[0].node.position.x])
	scene.free()

func _jump() -> void:
	var scene := await _open("side-set")
	var hero: Node2D = scene.get("player")
	var seen: Array[String] = []
	_key(KEY_SPACE, true)
	for i in 80:
		await process_frame
		if seen.is_empty() or seen.back() != _shown(hero):
			seen.append(_shown(hero))
	_key(KEY_SPACE, false)
	_check(seen.slice(-3) == ["도약", "쿵", "숨쉬기"], "jumps and lands with its chosen motions: %s" % [seen])
	await _frames(2)
	scene.free()

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top-down"]:
		await _fight(view)
		await _plain(view)
	await _jump()
	print("VALUES_OK")
	quit()
