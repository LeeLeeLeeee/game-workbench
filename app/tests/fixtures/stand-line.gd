extends SceneTree
## Rooms with a line drawn on a prop, opened as the game opens them (tests/godot/stand-line.test.ts).

var scene: Node2D
var room: Node2D

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	print(("ok " if ok else "FAILED ") + name)

func _open(name: String) -> void:
	scene = load("res://rooms/%s/room.tscn" % name).instantiate()
	root.add_child(scene)
	room = scene.get("room")
	await physics_frame

func _run() -> void:
	root.size = Vector2i(640, 360)
	await _open("roof")
	var line: Rect2 = room._stand_lines[0] if not room._stand_lines.is_empty() else Rect2()
	_check(line.position == Vector2(144, 148) and line.end.x == 184, "the line is where the editor draws it: %s" % line)
	var one: Dictionary = scene.get("fight").enemies[0]
	var low := 0.0
	var turns := 0
	var left: bool = one.left
	for i in 600:
		await physics_frame
		if i > 60:
			low = maxf(low, absf(one.node.position.y - line.position.y))
		turns += int(left != one.left)
		left = one.left
	_check(low < 0.01 and turns >= 2 and one.node.position.x >= line.position.x and one.node.position.x < line.end.x,
		"an enemy walks to and fro on the line: off by %s, %d turns" % [low, turns])
	var body = scene.get("side_body")
	var hero: Node2D = scene.get("player")
	for hz in [30, 60]:
		# From below: up through the line, and down onto it.
		hero.position = Vector2(line.get_center().x, 192)
		body.velocity = Vector2.ZERO
		body.on_floor = true
		body.jump_cells = 4.0
		var top := 999.0
		for i in hz * 3:
			body.step(1.0 / hz, 0, i == 0, true)
			top = minf(top, hero.position.y)
		_check(top < line.position.y and hero.position.y == line.position.y, "%d Hz: up through and onto the line: top %s, at %s" % [hz, top, hero.position])
		# The fastest fall, from the top of the room.
		hero.position = Vector2(line.end.x - 0.5, 20)
		body.velocity = Vector2(0, 2000)
		body.on_floor = false
		for i in hz:
			body.step(1.0 / hz, 0, false, true)
		_check(hero.position.y == line.position.y, "%d Hz: a fast fall stops on the line: %s" % [hz, hero.position])
		for i in hz:
			body.step(1.0 / hz, 1, false, true)
		_check(hero.position.y == 192.0, "%d Hz: past the end it falls: %s" % [hz, hero.position])
	scene.free()

	await _open("flip")
	var turned: Rect2 = room._stand_lines[0]
	_check(turned.position == Vector2(155, 150) and turned.end.x == 195, "turned round and moved, it keeps to the picture")
	scene.free()

	await _open("broken")
	hero = scene.get("player")
	for i in 60:
		await physics_frame
	_check(hero.position.y == line.position.y, "the hero stands on it: %s" % hero.position)
	room.change_prop(0)
	for i in 60:
		await physics_frame
	_check(room._stand_lines.is_empty() and hero.position.y == 192.0, "broken, it lets go: %s" % hero.position)
	scene.free()

	await _open("cells")
	_check(room._stand_lines.is_empty() and room.problems.is_empty() and room.ledge_at(Vector2(168, 192)).size.x > 0, "a room without lines opens as before")
	scene.free()
	print("STAND_LINE_OK")
	quit()
