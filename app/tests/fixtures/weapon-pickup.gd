extends SceneTree
## W168 G4: taking weapons off the floor, swapping with ↑, and what ↑ does when something else is there too.

var failed := false
var received: Array = []

func _initialize() -> void:
	call_deferred("_run")

func check(ok: bool, what: String) -> void:
	if not ok:
		failed = true
		print("FAILED ", what)

func ticks(count: int) -> void:
	for i in count:
		await physics_frame

func key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func press(code: Key, hold := 3) -> void:
	key(code, true)
	await ticks(hold)
	key(code, false)
	await ticks(3)

func open(name: String) -> Node2D:
	var scene: Node2D = load("res://rooms/%s/room.tscn" % name).instantiate()
	root.add_child(scene)
	received = []
	scene.links.item_received.connect(func(item: String, count: int) -> void: received.append([item, count]))
	await ticks(4)
	return scene

func close(scene: Node2D) -> void:
	scene.queue_free()
	await ticks(3)

func stand(scene: Node2D, x: float) -> void:
	scene.player.position = Vector2(x, 96 if scene.room.view == "side" else 88)
	await ticks(4)

func lying(scene: Node2D) -> Array:
	return scene.objects._pickups.map(func(pickup: Dictionary) -> String: return pickup.asset)

func marked(scene: Node2D) -> bool:
	return is_instance_valid(scene.objects._up_mark) and scene.objects._up_mark.visible

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top"]:
		# The hero starts with nothing: sword at 48, pistol at 112, another pistol at 176, a key at 240.
		var scene := await open(view)
		var weapons: Node = scene.weapons
		var ground: float = scene.player.position.y
		check(weapons.held.item == "", view + " starts with an empty hand")
		await stand(scene, 48)
		check(weapons.held == {"item": "sword"} and received == [["sword", 1]], "%s empty hand takes it by touch: %s %s" % [view, weapons.held, received])
		check(not marked(scene), view + " nothing to swap with")
		await stand(scene, 112)
		check(weapons.held.item == "sword" and "pistol" in lying(scene) and received.size() == 1, view + " a held weapon stays when another is touched")
		check(marked(scene), view + " the mark is over it")
		await press(KEY_Z)
		await ticks(30)
		check(weapons.held.item == "sword", view + " Z does not swap")
		if view == "side":
			await press(KEY_SPACE)
			check(not scene.side_body.on_floor and weapons.held.item == "sword", "Space jumps")
			await ticks(60)
			key(KEY_RIGHT, true)
			await ticks(1)
			await press(KEY_UP)
			key(KEY_RIGHT, false)
			check(not scene.side_body.on_floor and weapons.held.item == "sword", "↑ jumps while walking")
			await ticks(60)
			await stand(scene, 112)
		else:
			key(KEY_UP, true)
			await ticks(24)
			key(KEY_UP, false)
			await ticks(3)
			check(weapons.held.item == "sword" and scene.player.position.y < ground - 8.0, "a long ↑ walks")
			await stand(scene, 112)
		await press(KEY_UP)
		check(weapons.held == {"item": "pistol", "loaded": 2, "reserve": 3}, "%s ↑ swaps: %s" % [view, weapons.held])
		check(received == [["sword", 1], ["pistol", 1]], "%s counted %s" % [view, received])
		check(lying(scene).count("sword") == 1 and marked(scene), "%s the sword lies there: %s" % [view, lying(scene)])
		if view == "side":
			check(scene.side_body.on_floor, "the ↑ that swaps does not jump")
		await stand(scene, 112)
		await press(KEY_Z)
		await ticks(30)
		await press(KEY_UP)
		check(weapons.held == {"item": "sword"} and received.size() == 2, "%s taken again, not counted: %s %s" % [view, weapons.held, received])
		await stand(scene, 80)
		await stand(scene, 112)
		await press(KEY_UP)
		check(weapons.held == {"item": "pistol", "loaded": 1, "reserve": 3}, "%s with the shots it was put down with: %s" % [view, weapons.held])
		await press(KEY_R)
		check(weapons.reloading(), view + " reloading")
		await stand(scene, 240)
		check(scene.links.hud_key_count() == 1 and weapons.held.item == "pistol" and weapons.reloading(), view + " a key is a key and the reload goes on")
		await ticks(30)
		check(weapons.held == {"item": "pistol", "loaded": 2, "reserve": 2}, "%s reloaded %s" % [view, weapons.held])
		await stand(scene, 176)
		check(weapons.held == {"item": "pistol", "loaded": 2, "reserve": 7} and received[-1] == ["pistol", 2], "%s the same weapon is ammunition: %s %s" % [view, weapons.held, received])
		await stand(scene, 112)
		await press(KEY_Z)
		await ticks(30)
		await press(KEY_Z)
		check(weapons.reloading(), view + " empty and reloading")
		await press(KEY_UP)
		check(weapons.held.item == "sword" and not weapons.reloading(), view + " swapping stops the reload")
		await stand(scene, 80)
		await stand(scene, 112)
		await press(KEY_UP)
		check(weapons.held.loaded == 0 or weapons.reloading(), "%s empty as it was put down: %s" % [view, weapons.held])
		await close(scene)
	await overlaps()
	if not failed:
		print("WEAPON PICKUP OK")
	quit()

## The sword is held. A pistol lies at each of: the switch (40), the talker (112), the key door (360).
func overlaps() -> void:
	for view: String in ["side", "top"]:
		var scene := await open(view + "-crowd")
		var weapons: Node = scene.weapons
		await stand(scene, 72)
		check(weapons.held.item == "sword", view + " took the sword")
		await stand(scene, 40)
		var closed: int = scene.links.closed_count()
		await press(KEY_UP)
		check(scene.links.closed_count() == closed - 1 and weapons.held.item == "sword", view + " the switch goes first")
		await ticks(20)
		await stand(scene, 40)
		await press(KEY_UP)
		check(weapons.held.item == "pistol", view + " then the weapon")
		await stand(scene, 80)
		weapons.hold("sword")
		await stand(scene, 112)
		await press(KEY_UP)
		check(weapons.held.item == "pistol" and scene.talk.line == "", view + " the weapon goes before talk")
		await press(KEY_Z)
		check(scene.talk.line == "안녕", view + " Z talks")
		await press(KEY_Z)
		await ticks(3)
		weapons.hold("sword")
		await stand(scene, 360)
		await press(KEY_UP)
		check(weapons.held.item == "pistol" and scene.links.closed_count() == closed - 1, view + " a key door without a key leaves the weapon")
		await close(scene)
