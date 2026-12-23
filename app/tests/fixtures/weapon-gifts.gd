extends SceneTree
## W168 G4: weapons out of a fallen enemy, a chest and a door's reward, in rooms of every view. One that is not taken
## stays where it lies when the hero leaves and comes back.

var failed := false
var view := ""
var received: Array = []

func _initialize() -> void:
	call_deferred("_run")

func check(ok: bool, what: String) -> void:
	if not ok:
		failed = true
		print("FAILED ", view, " ", what)

func ticks(count: int) -> void:
	for i in count:
		await physics_frame

func press(code: Key) -> void:
	for down: bool in [true, false]:
		var event := InputEventKey.new()
		event.physical_keycode = code
		event.keycode = code
		event.pressed = down
		Input.parse_input_event(event)
		await ticks(3)

func next(old: Node) -> Node:
	for i in 60:
		await process_frame
		if current_scene != old and current_scene != null and current_scene.get("player") != null:
			current_scene.links.item_received.connect(func(item: String, _count: int) -> void: received.append(item))
			await ticks(4)
			return current_scene
	return null

func through(scene: Node, exit: String) -> Node:
	scene.player.position = scene.room.exit_spot(exit) - Vector2(0, 0.01)
	return await next(scene)

func lying(scene: Node, item: String) -> Node2D:
	for pickup: Dictionary in scene.objects._pickups:
		if pickup.asset == item and not pickup.has("shots"):
			return pickup.node
	return null

func stand_at(scene: Node, node: Node2D) -> void:
	scene.player.position = node.position
	await ticks(4)

func _run() -> void:
	for name: String in ["side", "top", "quarter"]:
		view = name
		received = []
		if current_scene != null:
			current_scene.queue_free()
			await ticks(2)
		var before := current_scene
		change_scene_to_file("res://generated/rooms/%s_a/published.tscn" % view)
		var a := await next(before)
		check(a.weapons.held.item == "sword", "starts with the sword")
		a.fight._defeat(a.fight.enemies[0])
		a.player.position = a.room.cell_center(Vector2i(5, 5)) + Vector2(0, 8 if view == "side" else 0)
		await ticks(4)
		await press(KEY_UP)
		await ticks(60)
		check(lying(a, "pistol") != null and lying(a, "axe") != null, "the enemy and the chest gave one each")
		for item: String in ["pistol", "axe"]:
			await stand_at(a, lying(a, item))
			check(a.weapons.held.item == "sword" and lying(a, item) != null, item + " is left lying")
		var b := await through(a, "right")
		check(lying(b, "bow") != null, "the reward lies past the door")
		await stand_at(b, lying(b, "bow"))
		check(b.weapons.held.item == "sword" and lying(b, "bow") != null, "the bow is left lying")
		var spot: Vector2 = lying(b, "bow").position
		check(received.is_empty(), "nothing was received: %s" % [received])

		var c := await through(b, "right")
		b = await through(c, "left")
		check(lying(b, "bow") != null and lying(b, "bow").position == spot, "the bow is still there from the other door")
		a = await through(b, "left")
		check(lying(a, "pistol") != null and lying(a, "axe") != null, "the pistol and the axe are still there")
		b = await through(a, "right")
		check(b.objects._pickups.size() == 1, "one bow, not two")

		await stand_at(b, lying(b, "bow"))
		await press(KEY_UP)
		check(b.weapons.held.item == "bow" and lying(b, "bow") == null, "took the bow: %s" % b.weapons.held)
		a = await through(b, "left")
		for item: String in ["pistol", "axe"]:
			await ticks(30)
			await stand_at(a, lying(a, item))
			await press(KEY_UP)
			check(a.weapons.held.item == item and lying(a, item) == null, "took the %s: %s" % [item, a.weapons.held])
		check(received == ["bow", "pistol", "axe"], "each was received once: %s" % [received])
		b = await through(a, "right")
		check(b.objects._pickups.is_empty(), "the reward is given once")
		a = await through(b, "left")
		check(a.objects._pickups.is_empty(), "nothing comes back")

		a.weapons.hold("")
		a.objects._lay("late", {"item": "pistol", "at": [a.player.position.x, a.player.position.y]})
		await ticks(40)
		check(a.weapons.held == {"item": "pistol", "loaded": 2, "reserve": 3}, "an empty hand takes it by touch: %s" % a.weapons.held)
	if not failed:
		print("WEAPON GIFTS OK")
	quit()
