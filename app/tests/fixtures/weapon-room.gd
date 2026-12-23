extends SceneTree
## W168 G4: Z, its damage and its shots follow the weapon in the hand.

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

func press(code: Key, hold := 2) -> void:
	for down: bool in [true, false]:
		var event := InputEventKey.new()
		event.physical_keycode = code
		event.keycode = code
		event.pressed = down
		Input.parse_input_event(event)
		await ticks(hold)

func fired(scene: Node) -> String:
	for play in scene.fight.player_plays:
		if not play.state.casts.is_empty() and not play.state.casts.back().ready:
			return play.skill.id
	return ""

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top"]:
		var scene: Node2D = load("res://rooms/%s/room.tscn" % view).instantiate()
		root.add_child(scene)
		await ticks(3)
		var weapons: Node = scene.weapons
		check(weapons.held == {"item": "pistol", "loaded": 2, "reserve": 3}, "%s start %s" % [view, weapons.held])
		check(scene.screen_hud != null and scene.screen_hud._ammo_words() == "2 / 3", view + " ammo on screen")
		check(scene.controls.contains("Z shoot") and scene.info_label.text.contains("Z shoot"), view + " keys line: " + scene.controls)
		for shot in 2:
			await press(KEY_Z)
			check(fired(scene) == "shoot", "%s shot %d: %s" % [view, shot, fired(scene)])
			check(weapons.held.loaded == 1 - shot, "%s after shot %d: %s" % [view, shot, weapons.held])
			await ticks(28 if shot == 0 else 1)
		check(weapons.reloading(), view + " reloads by itself")
		await ticks(18)
		await press(KEY_X)
		check(fired(scene) == "punch", view + " other keys go on")
		await ticks(32)
		check(weapons.held.loaded == 2 and weapons.held.reserve == 1, "%s reloaded %s" % [view, weapons.held])
		await press(KEY_Z)
		await ticks(30)
		await press(KEY_R)
		check(weapons.reloading(), view + " R reloads early")
		await press(KEY_Z)
		check(fired(scene) == "" and weapons.held.loaded == 1, view + " no shot while reloading")
		await ticks(25)
		check(weapons.held.loaded == 2 and weapons.held.reserve == 0, "%s took the last %s" % [view, weapons.held])
		for shot in 2:
			await press(KEY_Z)
			await ticks(30)
		await press(KEY_Z)
		check(fired(scene) == "" and weapons.short_left > 0.0 and not weapons.reloading(), view + " dry")
		var before: Dictionary = weapons.hold("sword")
		check(before == {"item": "pistol", "loaded": 0, "reserve": 0}, "%s put down %s" % [view, before])
		check(weapons.held == {"item": "sword"} and not weapons.counts_shots(), view + " the sword counts nothing")
		check(scene.controls.contains("Z slash") and scene.info_label.text.contains("Z slash"), view + " keys line after: " + scene.controls)
		var enemy: Dictionary = scene.fight.enemies[0]
		var hp: int = enemy.hp
		await press(KEY_Z)
		check(fired(scene) == "slash", view + " slash: " + fired(scene))
		await ticks(20)
		check(enemy.hp == hp - 5, "%s the sword's damage: %d to %d" % [view, hp, enemy.hp])
		await ticks(20)
		weapons.hold("broken")
		await press(KEY_Z)
		check(fired(scene) == "punch" and not weapons.counts_shots(), view + " a weapon without its skill leaves Z alone")
		weapons.hold("pistol", {"loaded": 1, "reserve": 0})
		weapons.add()
		check(weapons.held == {"item": "pistol", "loaded": 1, "reserve": 5}, "%s same weapon %s" % [view, weapons.held])
		await ticks(30)
		scene.queue_free()
		await ticks(3)
	if not failed:
		print("WEAPON ROOM OK")
	quit()
