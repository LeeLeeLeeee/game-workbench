extends SceneTree
const SKILL := "res://assets/skills/slash/skill.json"
const PEOPLE := "res://workbench-characters.json"
const HERO := "res://assets/characters/hero/asset.json"
const LIVE := "res://.workbench/live.json"

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	change_scene_to_file("res://generated/rooms/hall/published.tscn")
	await _wait(10)
	if "--workbench-live" in OS.get_cmdline_user_args():
		await _live()
	else:
		await _plain()
	print("LIVE GAME OK")
	quit()

func _plain() -> void:
	_check(not Engine.has_meta(&"workbench_live") and root.get_node_or_null("WorkbenchLiveGame") == null, "a game started any other way has no button")
	_change(SKILL, '"damage":1', '"damage":3')
	var room := current_scene
	await _press_f5()
	_check(current_scene == room, "F5 does nothing")
	room.life.restart()
	await _wait(5)
	_check(_damage() == 3, "starting again after a fall reads the files, as before")
	_check(not FileAccess.file_exists(LIVE), "nothing is written for the app")

func _live() -> void:
	var live: Node = Engine.get_meta(&"workbench_live")
	var skill := _text(SKILL)
	var people := _text(PEOPLE)
	_check(_damage() == 1 and current_scene.life.max_hp == 6, "starts with the values of the files")
	_check(live._button.text == "이 방 처음부터  F5" and live._button.is_visible_in_tree() and not live._notice.visible, "the button shows")
	var told := _told()
	_check(told.pid == OS.get_process_id() and told.failed == null and told.reopen == [], "the app hears who plays")
	_check(told.files["assets/skills/slash/skill.json"].data.damage == 1 and told.files["assets/skills/slash/skill.json"].sha256 == FileAccess.get_sha256(SKILL), "and with what")
	_check(told.files.has("workbench-characters.json") and told.files["assets/characters/hero/asset.json"].sha256 == FileAccess.get_sha256(HERO)
		and not told.files["assets/characters/hero/asset.json"].has("data"), "a character's file comes without its content")
	_check(await _hit() == 1, "a hit takes 1")

	# Saved, but not asked for yet.
	_change(SKILL, '"damage":1', '"damage":3')
	_change(PEOPLE, '"hp":6', '"hp":8')
	current_scene.life.restart()
	await _wait(5)
	_check(_damage() == 1 and current_scene.life.max_hp == 6, "a fall does not bring new values in")
	_check(_told().files["assets/skills/slash/skill.json"].data.damage == 1, "the app still hears the old ones")
	var before := current_scene
	await _press_f5()
	_check(current_scene != before and _damage() == 3 and current_scene.life.hp == 8, "F5 reads the new values")
	_check(live._notice.text == "값을 새로 읽었습니다. 「베기」 피해 3" and live._notice.visible, "and says so: " + live._notice.text)
	_check(_enemy().hp == 9 and await _hit() == 3, "a hit takes 3")
	_check(_told().files["assets/skills/slash/skill.json"].sha256 == FileAccess.get_sha256(SKILL), "the app hears the new ones")
	await _wait(200)
	_check(not live._notice.visible, "the good news goes away")

	# One broken file: nothing of the new is taken.
	var good := _text(SKILL)
	_write(SKILL, good.left(300))
	_change(PEOPLE, '"hp":8', '"hp":9')
	await _press_f5()
	_check(_damage() == 3 and current_scene.life.max_hp == 8 and _enemy().hp == 9, "the room starts again with the old values")
	_check(live._notice.text == "「베기」 스킬 값을 읽지 못했습니다. 파일이 중간에서 끊겼습니다. 앞의 값(피해 3)으로 계속합니다.", "the game says why: " + live._notice.text)
	_check(await _hit() == 3, "and a hit still takes 3")
	told = _told()
	_check(told.failed.files == [{"path": "assets/skills/slash/skill.json", "why": "파일이 중간에서 끊겼습니다."}] and told.files["assets/skills/slash/skill.json"].data.damage == 3, "the app hears it")
	await _wait(200)
	_check(live._notice.visible, "bad news stays")
	_write(PEOPLE, '{\n"version": 1,\n"characters": {,\n}\n}\n')
	_write(SKILL, good)
	await _press_f5()
	_check(live._notice.text == "캐릭터 설정 값을 읽지 못했습니다. 3번째 줄이 잘못됐습니다. 앞의 값으로 계속합니다.", "the line: " + live._notice.text)
	_write(SKILL, skill)
	_write(PEOPLE, people)
	await _press_f5()
	_check(_damage() == 1 and current_scene.life.max_hp == 6 and _told().failed == null, "put right, it reads again")

	# Through a door: what the hero came in with, not a new run.
	current_scene.life.hp = 4
	current_scene.links._run["picked"] = {"hall": {"gem": "gem"}}
	current_scene.links.talk_memory().heroes.hero = {"idle": "empty"}
	current_scene.links._leave("east")
	await _wait(10)
	_check(current_scene.scene_file_path.contains("yard") and current_scene.life.hp == 4, "the hero is in the yard")
	_check(current_scene.links.talk_memory().heroes.get("hero") == {"idle": "empty"}, "dialogue changes follow a character through the door")
	var spot: Vector2 = current_scene.player.position
	current_scene.life.hp = 2
	current_scene.links._run.picked["yard"] = {"key": "key"}
	current_scene.links.talk_memory().heroes.hero = {"idle": "other"}
	current_scene.player.position.x += 60
	paused = true
	live._button.pressed.emit()
	await _wait(5)
	_check(current_scene.scene_file_path.contains("yard") and current_scene.life.hp == 4 and current_scene.player.position == spot, "back at the door with the health it had")
	_check(current_scene.links._run.picked == {"hall": {"gem": "gem"}}, "what was taken in this room is back, what was taken before stays: %s" % current_scene.links._run.picked)
	_check(current_scene.links.talk_memory().heroes.get("hero") == {"idle": "empty"}, "a dialogue change made before entry stays, one made in this room is undone")
	_check(not paused, "also out of a stopped game")
	current_scene.life.hp = 1
	var box: Node = load("res://addons/workbench_play/sound_box.gd").of(current_scene.get_viewport())
	box.add_child(AudioStreamPlayer2D.new())
	await _press_f5()
	_check(current_scene.life.hp == 4, "again and again")
	_check(is_instance_valid(box) and box.get_child_count() == 0, "what was still heard is cut off")
	current_scene.life.restart()
	live.again()
	await _wait(5)
	_check(root.get_children().filter(func(node: Node) -> bool: return node.scene_file_path != "").size() == 1, "two ways to start again at once open one room")

	# Pictures stay in Godot's memory.
	_change(HERO, '"frameCount":3', '"frameCount":2')
	await _press_f5()
	_check(live._notice.text.ends_with("의 그림이 바뀌었습니다. 게임을 다시 켜면 보입니다."), "says a picture waits: " + live._notice.text)
	_check(_told().reopen == ["assets/characters/hero/asset.json"] and _told().files["assets/characters/hero/asset.json"].sha256 != FileAccess.get_sha256(HERO), "and the app hears it")

	# A game with its own F5.
	InputMap.add_action("map")
	var event := InputEventKey.new()
	event.physical_keycode = KEY_F5
	InputMap.action_add_event("map", event)
	var room := current_scene
	await _press_f5()
	_check(current_scene == room, "a game's own F5 is left alone")

func _press_f5() -> void:
	for down in [true, false]:
		var event := InputEventKey.new()
		event.physical_keycode = KEY_F5
		event.pressed = down
		Input.parse_input_event(event)
		await _wait(3)

func _damage() -> int:
	return int(current_scene.fight.player_play.skill.damage)

func _enemy() -> Dictionary:
	return current_scene.fight.enemies[0]

func _hit() -> int:
	var enemy := _enemy()
	var hp: int = enemy.hp
	current_scene.player.position = enemy.node.position - Vector2(20, 0)
	current_scene.side_body._face(1)
	var event := InputEventKey.new()
	event.physical_keycode = KEY_Z
	event.pressed = true
	Input.parse_input_event(event)
	await _wait(3)
	event = event.duplicate()
	event.pressed = false
	Input.parse_input_event(event)
	await _wait(20)
	return hp - enemy.hp

func _told() -> Dictionary:
	return JSON.parse_string(_text(LIVE))

func _text(path: String) -> String:
	return FileAccess.get_file_as_string(path)

func _write(path: String, words: String) -> void:
	var file := FileAccess.open(path, FileAccess.WRITE)
	file.store_string(words)
	file.close()

func _change(path: String, from: String, to: String) -> void:
	_check(_text(path).contains(from), "%s has %s" % [path, from])
	_write(path, _text(path).replace(from, to))

func _wait(frames: int) -> void:
	for i in frames:
		await physics_frame

func _check(value: bool, message: String) -> void:
	if not value:
		push_error("FAILED: " + message)
