extends SceneTree
## W183: doors and enemies that end the game, the end screen and starting over (tests/godot/game-end.test.ts).

const ROOM := "res://generated/rooms/%s/published.tscn"

func _initialize() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _press(key: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = key
	event.pressed = pressed
	Input.parse_input_event(event)

func _mouse(at: Vector2, pressed: bool) -> void:
	var motion := InputEventMouseMotion.new()
	motion.position = at
	motion.global_position = at
	Input.parse_input_event(motion)
	var event := InputEventMouseButton.new()
	event.button_index = MOUSE_BUTTON_LEFT
	event.position = at
	event.global_position = at
	event.pressed = pressed
	Input.parse_input_event(event)

func _next(old: Node, limit := 60) -> Node:
	for i in limit:
		await process_frame
		if current_scene != old and current_scene != null and current_scene.get("player") != null:
			await _frames(3)
			return current_scene
	return null

func _to(scene: Node, exit: String) -> void:
	scene.player.position = scene.room.exit_spot(exit) - Vector2(0, 0.01 if scene.room.view == "side" else 0.0)

func _open(id: String) -> Node:
	var old := current_scene
	change_scene_to_file(ROOM % id)
	return await _next(old)

func _state(scene: Node) -> Dictionary:
	return {"room": scene.links._room_id, "at": [roundi(scene.player.position.x), roundi(scene.player.position.y)], "hp": scene.life.hp,
		"enemies": scene.fight.enemies.size(), "coin": scene.find_child("coin", true, false) != null, "run": scene.links._run.get("counts", {}),
		"rested": scene.links.rest_passed(), "paused": paused}

## Presses a key on the end screen and lets it go; the game must not go on before that.
func _again(scene: Node) -> Node:
	await _frames(45)
	_press(KEY_ENTER, true)
	await _frames(10)
	var held := current_scene == scene
	_press(KEY_ENTER, false)
	var fresh := await _next(scene)
	fresh.set_meta("held", held)
	return fresh

func _wait_end(scene: Node, limit := 200) -> int:
	for i in limit:
		if scene.ending.shown:
			return i
		await physics_frame
	return -1

func _run() -> void:
	var result := {}
	var a := await _open("a")
	var start := _state(a)
	result.start = start
	# Something of everything that has to be gone afterwards: a coin, a fallen enemy, the fire of the next room, health.
	a.fight._defeat(a.fight.enemies[0])
	a.player.position = a.find_child("coin", true, false).position
	await _frames(3)
	a.life.hit(2)
	_to(a, "east")
	var b := await _next(a)
	b.player.position = Vector2(b.links._rest[0], b.links._rest[1]) if b.links._rest is Array else Vector2(104, b.player.position.y)
	await _frames(3)
	result.before = _state(b)

	# The boss: no harm and no way out from its fall on, the screen after its fall.
	var ended := [0]
	b.ending.ended.connect(func() -> void: ended[0] += 1)
	b.fight._defeat(b.fight.enemies[0])
	result.won = [b.ending.won, b.ending.shown, b.life.hit(1)]
	_to(b, "west")
	await _frames(5)
	result.stays = [current_scene == b, b.ending.shown]
	result.waited = (await _wait_end(b)) > 0
	await _frames(2)
	var spot: Vector2 = b.player.position
	_press(KEY_RIGHT, true)
	await _frames(20)
	_press(KEY_RIGHT, false)
	result.still = [paused, b.player.position == spot, b.life.hit(1), ended[0], b.ending.text]
	a = await _again(b)
	result.held = a.get_meta("held")
	result.over = _state(a) == start

	# After falling without passing the fire the beginning is still known.
	_to(a, "east")
	b = await _next(a)
	b.life._safe_left = 0.0
	b.life.hit(9)
	b.life.restart()
	b = await _next(b)
	result.known = b.links.run_start() == ROOM % "a"

	# The hero falls first: nothing ends, and the room starts again.
	var c := await _open("c")
	c.life.hit(9)
	await _frames(2)
	c.fight._defeat(c.fight.enemies[0])
	result.fell_first = [c.ending.won, (await _next(c, 400)) != null]
	# Both in one step, the hero first.
	c = await _open("c")
	await physics_frame
	c.life.hit(9)
	c.fight._defeat(c.fight.enemies[0])
	result.together = [c.ending.won, (await _wait_end(c)) >= 0]
	await _frames(200)
	result.no_restart = current_scene == c
	c = await _again(c)
	result.together_over = [c.links._room_id, c.life.hp]

	# A door that opens once the enemies are down, and one with a link too.
	var d := await _open("d")
	_to(d, "end")
	await _frames(4)
	result.shut = d.ending.won
	d.player.position = d.room.cell_center(Vector2i(5, 3)) + Vector2(0, 8 if d.room.view == "side" else 0)
	await _frames(2)
	d.fight._defeat(d.fight.enemies[0])
	await _frames(3)
	result.not_boss = d.ending.won
	_to(d, "end")
	result.door = (await _wait_end(d, 10)) >= 0
	# A game's own end screen: hidden, no key counts, and it starts over itself.
	d.ending.screen.hide()
	await _frames(45)
	_press(KEY_ENTER, true)
	await _frames(3)
	_press(KEY_ENTER, false)
	await _frames(10)
	result.own = current_scene == d
	d.ending.start_over()
	d = await _next(d)
	result.own_over = [d.links._room_id, paused]
	_to(d, "both")
	d = await _next(d)
	result.link_wins = [d.links._room_id, d.ending.won]
	# The end screen waits for the falling motion, 1.2 seconds, and its fading.
	var e := await _open("e")
	e.fight._character_motion(e.fight.enemies[0]).report_state("defeat") # As the last hit does.
	e.fight._defeat(e.fight.enemies[0])
	var steps := await _wait_end(e)
	result.falls_first = steps >= 80 and steps <= 95
	result.steps = steps
	# The mouse: a press beside 「처음부터 다시」 does nothing, one on it starts over once it is let go.
	await _frames(45)
	var button: Vector2 = e.ending._canvas.get_global_transform_with_canvas() * e.ending._button.get_center()
	_mouse(Vector2(4, 4), true)
	await _frames(5)
	_mouse(Vector2(4, 4), false)
	await _frames(5)
	result.mouse = [current_scene == e]
	_mouse(button, true)
	await _frames(5)
	result.mouse.append(current_scene == e)
	_mouse(button, false)
	var again := await _next(e)
	result.mouse.append(again != null and again.links._room_id == "e" and not paused)
	print("GAME_END " + JSON.stringify(result))
	quit()
