extends SceneTree

const ROOM := "res://generated/rooms/a/published.tscn"
const Music = preload("res://generated/workbench_room_runtime/room_music.gd")
const SoundBox = preload("res://generated/workbench_room_runtime/sound_box.gd")

func _initialize() -> void:
	_run.call_deferred()

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.keycode = code
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)
	Input.flush_buffered_events()

func _tap(code: Key) -> void:
	_key(code, true)
	_key(code, false)

func _next(room: Node) -> Node:
	for i in 60:
		await process_frame
		if current_scene != null and current_scene != room:
			return current_scene
	return null

func _silent() -> bool:
	return not root.has_meta(Music.META) and not root.has_meta(Music.AMBIENCE)

func _run() -> void:
	change_scene_to_file(ROOM)
	await scene_changed
	var room := current_scene
	var menu := room.get_node("ScreenMenu")
	if "--workbench-live" in OS.get_cmdline_user_args():
		print("START ", JSON.stringify({"skipped": not paused and not menu.visible}))
		quit()
		return
	if "--workbench-start" in OS.get_cmdline_user_args():
		if menu.visible:
			_tap(KEY_ENTER)
			for i in 3: await physics_frame
			_tap(KEY_ESCAPE)
			print("START ", JSON.stringify({"forced": not paused and not menu.visible}))
			quit()
			return
		_tap(KEY_ESCAPE)
		print("START ", JSON.stringify({"off": paused and menu._buttons.size() == 3}))
		quit()
		return
	var report := {}
	var enemy: Node2D = room.fight.enemies[0].node
	var before := enemy.position
	var start: Vector2 = room.player.position
	room.life._safe_left = 0.5
	room.ending.set_goal({"item": null, "count": 0, "area": [0, 0, 12, 6]})
	_tap(KEY_ESCAPE)
	_tap(KEY_DOWN)
	_tap(KEY_ENTER)
	report.settings = menu._settings and paused and not room._hud_rows.visible
	_tap(KEY_ESCAPE)
	_tap(KEY_UP)
	_key(KEY_SPACE, true)
	for i in 60: await physics_frame
	report.held = paused and menu.visible and not room.ending.won and enemy.position == before and room.life._safe_left == 0.5 and _silent()
	room.ending.goal = {}
	_key(KEY_SPACE, false)
	for i in 5: await physics_frame
	report.playing = not paused and room._hud_rows.visible and not menu.visible and room.life._safe_left < 0.5 and room.player.position.is_equal_approx(start) \
		and root.get_meta(Music.META).player.playing and root.get_meta(Music.AMBIENCE).player.playing and room.talk._talk.is_empty()
	room.life._safe_left = 0
	room.life.hit(5)
	room.life.restart()
	room = await _next(room)
	report.fell = not paused and not room.get_node("ScreenMenu").visible
	room.fight._defeat(room.fight.enemies[0])
	room.player.position = room.room.exit_spot("east") - Vector2(0, 0.01 if room.side_body != null else 0.0)
	room = await _next(room)
	report.door = not paused and room.links._room_id == "b"
	var heard := AudioStreamPlayer2D.new()
	SoundBox.of(root).add_child(heard)
	_tap(KEY_ESCAPE)
	_tap(KEY_UP)
	_tap(KEY_ENTER)
	room = await _next(room)
	await process_frame
	report.returned = paused and room.get_node("ScreenMenu").visible and _silent() and not is_instance_valid(heard)
	_tap(KEY_DOWN)
	_key(KEY_UP, true)
	_tap(KEY_ENTER)
	for i in 5: await physics_frame
	report.held_up = paused and _silent() and room.player.position.is_equal_approx(start) and room.talk._talk.is_empty()
	_key(KEY_UP, false)
	await physics_frame
	report.fresh = not paused and room.links._room_id == "a" and room.player.position.is_equal_approx(start) \
		and room.fight.enemies.size() == 1 and room.links.item_count("gem") == 0 and room.life.hp == 5
	room.ending.start_over()
	room = await _next(room)
	report.again = not paused and not room.get_node("ScreenMenu").visible
	print("START ", JSON.stringify(report))
	quit()
