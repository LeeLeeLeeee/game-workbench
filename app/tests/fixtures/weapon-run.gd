extends SceneTree
## W168 G4: the weapon and its shots go through doors, stay after a campfire and start over without one.

var failed := false

func _initialize() -> void:
	call_deferred("_run")

func check(ok: bool, what: String) -> void:
	if not ok:
		failed = true
		print("FAILED ", what)

func ticks(count: int) -> void:
	for i in count:
		await physics_frame

func next(old: Node) -> Node:
	for i in 60:
		await process_frame
		if current_scene != old and current_scene != null and current_scene.get("player") != null:
			await ticks(4)
			return current_scene
	return null

func through(scene: Node, exit: String) -> Node:
	scene.player.position = scene.room.exit_spot(exit) - Vector2(0, 0.01)
	return await next(scene)

func press(code: Key) -> void:
	for down: bool in [true, false]:
		var event := InputEventKey.new()
		event.physical_keycode = code
		event.keycode = code
		event.pressed = down
		Input.parse_input_event(event)
		await ticks(3)

func _run() -> void:
	change_scene_to_file("res://generated/rooms/a/published.tscn")
	await scene_changed
	await ticks(4)
	var a := current_scene
	var fire: bool = a.links.has_rest()
	check(a.weapons.held.item == "sword", "starts with its own weapon")
	a.player.position.x = 112
	await ticks(4)
	await press(KEY_UP)
	await press(KEY_Z)
	await ticks(10)
	check(a.weapons.held == {"item": "pistol", "loaded": 1, "reserve": 3} and a.find_child("PutDown", true, false) != null, "swapped and shot: %s" % a.weapons.held)
	a.weapons.held.reserve = 2
	a.weapons.held.loaded = 0
	await ticks(3)
	check(a.weapons.reloading(), "reloading at the door")
	var b := await through(a, "right")
	check(b.links._room_id == "b" and b.weapons.held.item == "pistol" and b.weapons.held.loaded == 0 and b.weapons.held.reserve == 2, "through the door: %s" % b.weapons.held)
	check(b.player.find_child("Held", true, false) != null, "in the hand there too")
	check(b.weapons.reloading() and b.weapons.reload_part() < 0.5, "the reload starts over")
	await ticks(60)
	check(b.weapons.held == {"item": "pistol", "loaded": 2, "reserve": 0}, "reloaded there: %s" % b.weapons.held)
	a = await through(b, "left")
	check(a.weapons.held == {"item": "pistol", "loaded": 2, "reserve": 0}, "and back: %s" % a.weapons.held)
	check(a.find_child("PutDown", true, false) == null, "what was put down is gone")
	check(a.objects._pickups.any(func(pickup: Dictionary) -> bool: return pickup.asset == "pistol") != fire, "a room without a campfire fills up again")
	a.life.hp = 1
	a.life._safe_left = 0.0
	a.life.hit(1)
	a.life.restart()
	var fresh := await next(a)
	check(fresh.weapons.held == ({"item": "pistol", "loaded": 2, "reserve": 3} if fire else {"item": "sword"}), "after falling, campfire %s: %s" % [fire, fresh.weapons.held])
	if not failed:
		print("WEAPON RUN OK")
	quit()
