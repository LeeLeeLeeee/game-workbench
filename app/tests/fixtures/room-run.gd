extends SceneTree
## W156: campfires, doors with several ways and door rewards over one run (tests/godot/room-run.test.ts).

const ROOM := "res://generated/rooms/%s/published.tscn"

func _initialize() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _next(old: Node, limit := 60) -> Node:
	for i in limit:
		await process_frame
		if current_scene != old and current_scene != null and current_scene.get("player") != null:
			await _frames(3)
			return current_scene
	return null

func _through(scene: Node, exit: String) -> Node:
	scene.player.position = scene.room.exit_spot(exit) - Vector2(0, 0.01 if scene.room.view == "side" else 0.0)
	return await _next(scene)

func _fall(scene: Node) -> Node:
	scene.life.hp = 1
	scene.life._safe_left = 0.0
	scene.life.hit(1)
	var text: String = scene.info_label.text
	scene.life.restart()
	var fresh := await _next(scene)
	fresh.set_meta("fell_text", text)
	return fresh

func _name(scene: Node) -> String:
	return scene.links._room_id if scene != null else "none"

func _state(scene: Node) -> Dictionary:
	return {"room": _name(scene), "at": [roundi(scene.player.position.x), roundi(scene.player.position.y)], "enemies": scene.fight.enemies.size(),
		"coin": scene.find_child("coin", true, false) != null, "hp": scene.life.hp, "reward": scene.find_child("Reward_east", true, false) != null}

func _run() -> void:
	seed(int(OS.get_cmdline_user_args()[0]))
	var result := {}
	change_scene_to_file(ROOM % "a")
	await scene_changed
	await _frames(3)
	var a := current_scene
	result.start = _state(a)
	a.fight._defeat(a.fight.enemies[0])
	a.player.position = a.find_child("coin", true, false).position
	await _frames(3)
	a = await _fall(a)
	result.fell_first = _state(a)
	result.fell_first_text = a.get_meta("fell_text")
	a.fight._defeat(a.fight.enemies[0])

	# Through the east door: its reward lies in front of the hero, once.
	var b := await _through(a, "east")
	result.b = _state(b)
	var gift := b.find_child("ArrivalReward", true, false) as Node2D
	result.gift = [roundi(gift.position.x), roundi(gift.position.y)] if gift != null else []
	b.player.position = gift.position
	await _frames(3)
	result.fire_before = b.links._rest_mark.lit if b.links._rest_mark != null else null
	b.player.position = Vector2(100, 56)
	await _frames(3)
	result.fire_text = b.exit_label.text
	a = await _through(b, "west")
	result.back = _state(a)
	result.counts = a.links._run.get("counts", {})
	b = await _through(a, "east")
	result.second_gift = b.find_child("ArrivalReward", true, false) != null
	a = await _through(b, "west")
	a = await _fall(a)
	result.fell_after = _state(a)
	result.fell_after_text = a.get_meta("fell_text")
	if _name(a) == "b":
		a = await _through(a, "west")
		result.after_fire = _state(a)

	# The south door picks one way for the whole run, and the way back is the way it came.
	var ways: Array[String] = []
	var returns: Array = []
	for i in 3:
		var other := await _through(a, "south")
		ways.append(_name(other))
		a = await _through(other, "west")
		returns.append([_name(a), roundi(a.player.position.x)])
	result.ways = ways
	result.returns = returns
	var alone := await _through(a, "lost")
	result.lost = alone == null and a.exit_label.text.contains("아직 게임에 없습니다")
	print("ROOM_RUN " + JSON.stringify(result))
	quit()
