extends SceneTree
## W219: an enemy drawn as a snake that follows its own way (tests/godot/snake-trail.test.ts). The first argument says
## what to look at; prints FAILED lines and SNAKE_OK.

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _steps(count: int) -> void:
	for i in count:
		await physics_frame

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _open(room: String) -> Node2D:
	var scene: Node2D = load("res://rooms/%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	current_scene = scene
	await _frames(3)
	return scene

func _close(scene: Node2D) -> void:
	current_scene = null
	scene.free()
	await _frames(1)

func _pieces(snake: Node2D) -> Array:
	return snake._bodies.filter(func(piece: Sprite2D) -> bool: return piece.visible)

## The drawn joints that do not meet, in px of the pictures: [the head's, the largest of the others].
func _gaps(snake: Node2D) -> Array:
	var spec: Dictionary = snake.spec
	var at: Vector2 = snake._head.to_global(spec.head.back - spec.head.size / 2.0)
	var worst := [0.0, 0.0]
	for i in snake._bodies.size():
		var piece: Sprite2D = snake._bodies[i]
		if not piece.visible: # Folded to nothing: the next one starts where it does.
			at = Vector2.INF
			continue
		var front := piece.to_global(piece.offset + spec.body.front)
		if at != Vector2.INF:
			worst[mini(i, 1)] = maxf(worst[mini(i, 1)], at.distance_to(front) / snake._scale)
		at = piece.to_global(piece.offset + spec.body.back)
	if snake._tail.visible and at != Vector2.INF:
		worst[1] = maxf(worst[1], at.distance_to(snake._tail.to_global(snake._tail.offset + spec.tail.front)) / snake._scale)
	return worst

## The longest a body piece is drawn, 1.0 as its picture is.
func _longest(snake: Node2D) -> float:
	return _pieces(snake).reduce(func(most: float, piece: Sprite2D) -> float: return maxf(most, piece.scale.x), 0.0)

func _inside(scene: Node2D, snake: Node2D) -> bool:
	for piece: Node2D in _pieces(snake) + ([snake._tail] if snake._tail.visible else []):
		if scene.room.pass_at(scene.room.cell_at(piece.global_position)) != "walk":
			return false
	return true

func _still(enemy: Dictionary) -> void:
	enemy.rest_until = INF # It does not think, so the check moves it.

func _walk(enemy: Dictionary, to: Vector2, step: float, each := Callable()) -> void:
	while enemy.node.position != to:
		enemy.node.position = enemy.node.position.move_toward(to, step)
		enemy.snake.follow(true)
		enemy.snake._process(0.0)
		if each.is_valid():
			each.call()

func _run() -> void:
	root.size = Vector2i(640, 360)
	var what := OS.get_cmdline_user_args()[0]
	await call("_" + what)
	print("SNAKE_OK")
	quit()

func _shape() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	_check(snake != null, "a snake")
	_check(_pieces(snake).size() == 9 and snake._tail.visible, "all pieces out where the floor is open")
	_check(enemy.sprite.self_modulate.a == 0.0 and enemy.sprite.visible, "its own sheet is not seen")
	_check(snake._head.global_position.is_equal_approx(enemy.node.global_position), "the head's middle where it stands")
	_check(_gaps(snake).max() < 0.01, "joined in a line: %s" % [_gaps(snake)])
	_still(enemy)
	var before: Array = snake._bodies.map(func(piece: Node2D) -> Vector2: return piece.global_position)
	await _steps(30)
	_check(before == snake._bodies.map(func(piece: Node2D) -> Vector2: return piece.global_position), "a still snake keeps still")

	# Square corners, one after another, and then straight back over itself.
	var start: Vector2 = enemy.node.position
	var worst := {"gap": 0.0, "head": 0.0, "long": 0.0, "jump": 0.0, "last": []}
	var look := func() -> void:
		var gaps := _gaps(snake)
		worst.head = maxf(worst.head, gaps[0])
		worst.gap = maxf(worst.gap, gaps[1])
		worst.long = maxf(worst.long, _longest(snake))
		var now: Array = snake._bodies.slice(1).map(func(piece: Node2D) -> Vector2: return piece.global_position if piece.visible else Vector2.INF)
		if not worst.last.is_empty():
			for i in now.size():
				if now[i] != Vector2.INF and worst.last[i] != Vector2.INF: # Folded to nothing, it is not placed.
					worst.jump = maxf(worst.jump, now[i].distance_to(worst.last[i]))
		worst.last = now
	for to: Vector2 in [Vector2(40, 0), Vector2(40, 60), Vector2(100, 60), Vector2(100, -40)]:
		_walk(enemy, start + to, 0.7, look)
	_check(worst.gap < 0.01 and worst.head < 0.01 and worst.long < 1.001, "joined round square corners: %s" % worst)
	_check(worst.jump < 1.1, "no piece jumps round corners: %s" % worst.jump)
	# A piece turns only where the head turned: the last ones still lie on the way before.
	var joint: Vector2 = snake._tail.to_global(snake._tail.offset + snake.spec.tail.front)
	_check(joint.distance_to(_on_way(snake, (14.0 + 144.0) * snake._scale)) < 0.01, "the tail keeps to the way: %s" % joint)
	print("CORNER_GAP %.4f %.4f %.3f" % [worst.head, worst.gap, worst.jump])
	worst.merge({"gap": 0.0, "head": 0.0, "long": 0.0, "jump": 0.0, "last": []}, true)
	var facing: float = snake._head.rotation
	_walk(enemy, enemy.node.position + Vector2(0, 0.7), 0.7, look)
	_check(absf(angle_difference(snake._head.rotation, facing)) < 0.3, "the head does not flip")
	_walk(enemy, enemy.node.position + Vector2(0, 2.8), 0.7, look)
	_check(absf(angle_difference(snake._head.rotation, PI / 2.0)) > 1.0, "it is still turning")
	# It stops in the turn: standing, the head comes round by itself, and nothing comes apart.
	for i in 20:
		await physics_frame
		snake._process(0.0)
		look.call()
	_check(absf(angle_difference(snake._head.rotation, PI / 2.0)) < 0.01, "standing, the head comes round: %s" % snake._head.rotation)
	_walk(enemy, start + Vector2(100, 60), 0.7, look)
	_check(worst.gap < 0.01 and worst.head < 0.01, "joined when it doubles back: %s" % worst)
	_check(worst.long < 1.001, "not stretched when it doubles back: %s" % worst.long)
	_check(worst.jump < 3.5 * snake._scale, "no piece jumps when it doubles back: %s" % worst.jump)
	print("BACK_GAP %.4f %.4f %.3f %.4f" % [worst.head, worst.gap, worst.jump, worst.long])
	# Over its own body, also where the body is lower on the screen.
	var front: Node2D = snake._front
	for piece: Node2D in _pieces(snake):
		if piece.global_position.distance_to(enemy.node.global_position) < 24.0:
			_check(front.global_position.y >= piece.global_position.y, "the head is over its body")

	# Back a little beside its body: turned round as smoothly.
	enemy.node.position = start
	await _frames(2)
	worst.merge({"gap": 0.0, "head": 0.0, "long": 0.0, "jump": 0.0, "last": []}, true)
	var spin := [0.0, snake._head.rotation]
	for to: Vector2 in [Vector2(60, 0), Vector2(60, 3), Vector2(0, 3)]:
		_walk(enemy, start + to, 0.7, func() -> void:
			look.call()
			spin[0] = maxf(spin[0], absf(angle_difference(spin[1], snake._head.rotation)))
			spin[1] = snake._head.rotation)
	_check(worst.gap < 0.01 and worst.head < 0.01 and worst.long < 1.001 and worst.jump < 1.6 * snake._scale and spin[0] < 0.2, "whole when it goes back beside itself: %s %s" % [worst, spin[0]])

	# Put somewhere else, it lies down anew.
	snake._heading = Vector2.RIGHT
	enemy.node.position = start + Vector2(-60, 90)
	await _frames(2)
	_check(_gaps(snake).max() < 0.01 and _pieces(snake).size() == 9, "whole after a leap")
	_check(snake._tail.global_position.distance_to(enemy.node.global_position) < 180.0 * snake._scale, "nothing left behind after a leap")
	await _close(scene)

func _on_way(snake: Node2D, distance: float) -> Vector2:
	var way: PackedVector2Array = snake._way
	for i in range(way.size() - 1, 0, -1):
		var length := way[i].distance_to(way[i - 1])
		if distance <= length:
			return snake._room.to_global(way[i].move_toward(way[i - 1], distance))
		distance -= length
	return Vector2.INF

func _tight() -> void:
	var scene := await _open("tight")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	_still(enemy)
	_check(_pieces(snake).is_empty() and not snake._tail.visible, "no body in the wall behind it: %d" % _pieces(snake).size())
	var start: Vector2 = enemy.node.position
	var counts: Array[int] = []
	var seen := func() -> void:
		var count := _pieces(snake).size() + int(snake._tail.visible)
		if counts.is_empty() or counts[-1] != count:
			counts.append(count)
		_check(_inside(scene, snake), "comes out of the open floor")
	for to: Vector2 in [Vector2(96, 0), Vector2(96, 64), Vector2(-16, 64)]:
		_walk(enemy, start + to, 0.7, seen)
	_check(counts == ([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as Array[int]), "the pieces come out one by one: %s" % [counts])
	# Pushed into walls every way: no piece in a wall, none lost, all joined.
	for push: Vector2 in [Vector2(12, 0), Vector2(0, 30), Vector2(-40, 0), Vector2(0, -50), Vector2(60, 0)]:
		for i in 6:
			var at: Vector2 = enemy.node.position
			enemy.node.position = snake._slide(at, push / 6.0)
			snake.follow(false)
			snake._process(0.0)
		_check(_inside(scene, snake), "no piece in a wall after a push %s" % push)
		_check(_pieces(snake).size() >= 7 and snake._tail.visible, "none lost by a push %s: %d" % [push, _pieces(snake).size()])
		_check(_gaps(snake).max() < 0.01 and _longest(snake) < 1.001, "joined after a push %s: %s" % [push, _gaps(snake)])
	await _close(scene)

func _hits() -> void:
	var scene := await _open("open")
	var fight: Node2D = scene.fight
	var enemy: Dictionary = fight.enemies[0]
	var snake: Node2D = enemy.snake
	var play: Node2D = fight.player_play
	_still(enemy)
	var target: Dictionary = play.state.targets[0]
	var corners := func() -> Array:
		return play._core.hurt_shapes(target)[0].shape.corners.map(func(p: Dictionary) -> Vector2: return Vector2(p.x, p.y) - enemy.node.global_position)
	var expected := Rect2(snake.box)
	_check(play._core.hurt_shapes(target).size() == 1 and corners.call()[0] == expected.position and corners.call()[2] == expected.end, "only the head can be hit: %s %s" % [corners.call(), expected])
	target.facing = Vector2.DOWN
	_check(corners.call()[0] == expected.position, "the box does not turn")
	target.reaction = "light"
	_check(corners.call()[0] == expected.position, "nor change with a hit")
	target.erase("reaction")
	play.target_pose(enemy.id, "공격", 1, Vector2.UP)
	_check(corners.call()[0] == expected.position, "nor with a pose the game sets")
	print("BOX %s" % expected)

	# The hero strikes a middle piece, and nothing is hit; then the head.
	var hero: Node2D = scene.player
	hero.position = snake._bodies[4].global_position + Vector2(-20, 20)
	await _strike()
	_check(enemy.hp == enemy.max_hp, "the body cannot be hit")
	_walk(enemy, enemy.node.position + Vector2(0, 40), 0.7)
	hero.position = enemy.node.position + Vector2(-34, 0)
	var way: PackedVector2Array = snake._way
	var length := _length(way)
	var from: Vector2 = enemy.node.position
	var tail: Vector2 = snake._tail.global_position
	_key(KEY_Z, true)
	var flashed := false
	for i in 40:
		await process_frame
		flashed = flashed or enemy.sprite.modulate != Color.WHITE
		_check(enemy.sprite.self_modulate.a == 0.0, "its sheet stays unseen while it is hit")
	_key(KEY_Z, false)
	await _frames(10)
	_check(enemy.hp == enemy.max_hp - 1, "the head can be hit: %d" % enemy.hp)
	_check(flashed, "all of it flashes")
	var pushed: Vector2 = enemy.node.position - from
	_check(pushed.x > 20.0, "it was pushed: %s" % pushed)
	_check((snake._tail.global_position - tail).is_equal_approx(pushed), "a push moves the whole body: %s %s" % [snake._tail.global_position - tail, pushed])
	_check(absf(_length(snake._way) - length) < 0.1, "a push is not walking: %s %s" % [length, _length(snake._way)])
	# Felled: all of it fades and goes.
	enemy.roused_until = 0.0
	var node: Node2D = enemy.node
	for i in 6:
		if not is_instance_valid(node) or node.is_queued_for_deletion():
			break
		hero.position = node.position + Vector2(-34, 0)
		await _strike()
	await _frames(60)
	_check(not is_instance_valid(node) and not is_instance_valid(snake), "felled, all of it goes")
	await _close(scene)

## Its own dash is a way it went: the tail does not slide along, and the pieces stay joined.
func _dash() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	var dashed := 0.0
	var gone := Vector2.ZERO # How far the head and the tail went, all in all.
	var joint := func() -> Vector2: return snake._tail.to_global(snake._tail.offset + snake.spec.tail.front)
	for i in 900:
		var before: Vector2 = enemy.node.position
		var tail: Vector2 = joint.call()
		await process_frame
		var step: float = enemy.node.position.distance_to(before)
		if step > 3.0: # Faster than it walks.
			dashed += step
		gone += Vector2(step, joint.call().distance_to(tail))
		_check(joint.call().distance_to(tail) < 5.5, "the tail does not jump: %s" % joint.call().distance_to(tail))
		_check(_gaps(snake).max() < 0.01 and _longest(snake) < 1.001, "joined in a dash: %s" % [_gaps(snake)])
		_check(_pieces(snake).size() == 9 and snake._tail.visible, "whole in a dash")
		if dashed > 50.0:
			break
	_check(dashed > 50.0, "it dashed: %s" % dashed)
	_check(gone.y > 0.0 and gone.y <= gone.x + 0.5, "the tail goes no farther than the head: %s" % gone)
	print("DASH %s" % dashed)
	await _close(scene)

func _length(way: PackedVector2Array) -> float:
	var length := 0.0
	for i in range(1, way.size()):
		length += way[i].distance_to(way[i - 1])
	return length

func _strike() -> void:
	scene_face()
	_key(KEY_Z, true)
	await _frames(2)
	_key(KEY_Z, false)
	await _frames(40)

func scene_face() -> void:
	current_scene.fight.facing = Vector2.RIGHT

## Straight back in one-cell ways, also stopping in the turn: joined, not stretched, and no piece in a wall.
func _back() -> void:
	var scene := await _open("corner")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	_still(enemy)
	var cell := func(x: int, y: int) -> Vector2: return Vector2(x * 32 + 16, y * 32 + 16)
	var look := func() -> void:
		_check(_gaps(snake).max() < 0.01 and _longest(snake) < 1.001, "joined and not stretched: %s %s" % [_gaps(snake), _longest(snake)])
		_check(_inside(scene, snake), "in a wall at %s" % enemy.node.position)
	for x in [16.0, 9.0, 23.0]: # In the middle of the way and as near to its walls as anyone gets.
		var side := Vector2(x - 16.0, 0)
		for to: Vector2 in [cell.call(9, 5) + side, cell.call(9, 1) + side, cell.call(9, 8) + side, cell.call(9, 7) + side, cell.call(9, 9) + side, cell.call(9, 5) + side]:
			_walk(enemy, to, 0.7, look)
			for i in 4:
				await physics_frame
				snake._process(0.0)
				look.call()
	await _close(scene)

## By itself through one-cell ways: the same whatever the frame rate, joined, and out of the walls.
func _chase() -> void:
	var scene := await _open("corner")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	var worst := [0.0]
	var marks: Array[String] = []
	while marks.size() < 7:
		await physics_frame
		var gone := roundi(scene.fight._clock * 60.0)
		scene.fight._process(0.0)
		snake._process(0.0)
		worst[0] = maxf(worst[0], _gaps(snake).max())
		_check(_longest(snake) < 1.001, "stretched at %d" % gone)
		_check(_inside(scene, snake), "in the walls at %d" % gone)
		if gone > 0 and gone % 60 == 0:
			marks.append("%.2f,%.2f:%.2f,%.2f" % [enemy.node.position.x, enemy.node.position.y, snake._tail.global_position.x, snake._tail.global_position.y])
	_check(worst[0] < 0.01, "joined: %s" % worst[0])
	_check(enemy.plays.is_empty() or scene.fight.enemy_casts > 0, "it bites")
	print("CHASE " + " ".join(marks))
	await _close(scene)

func _looks() -> void:
	var scene := await _open("open")
	_check(scene.fight._apart_width(scene.fight.enemies[0]) == 32.0, "snakes part by the head that is drawn, not the hidden sheet")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	_still(enemy)
	_check(root.find_children("Shadow", "", true, false).size() == 1 and snake.stand.has_node("Shadow"), "one shadow, under the head")
	var Status: GDScript = load("res://addons/workbench_play/status.gd")
	Status.put(enemy.status, scene.fight.player_play._core.rules.status, enemy.status.clock)
	await _frames(20)
	_check(enemy.has("look") and snake.stand.material != null, "the status is on the head")
	_check(snake._bodies.all(func(piece: Sprite2D) -> bool: return piece.material == snake.stand.material), "and on the body")
	Status.end(enemy.status, enemy.status.clock)
	await _frames(20)
	_check(snake._bodies.all(func(piece: Sprite2D) -> bool: return piece.material == null), "and leaves it")
	await _close(scene)

## A snake from aixel in the open room: whole, joined and hit on the head, whatever its size.
func _real() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	_check(snake != null, "its parts can be used")
	if snake == null:
		return
	_still(enemy)
	_check(snake._head.visible and _gaps(snake).max() < 0.01, "joined: %s" % [_gaps(snake)])
	_check(scene.fight.player_play.state.targets[0].hurtboxes.size() == 1, "hit on the head only")
	print("REAL %s %s" % [snake.spec, snake.box])
	await _close(scene)

## Not turned on, or without parts it can use.
func _plain() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	_check(enemy.snake == null and enemy.sprite.self_modulate.a == 1.0 and not enemy.sprite.y_sort_enabled and not enemy.sprite.has_meta(&"workbench_parts"), "as before")
	_check(not scene.fight.player_play.state.targets[0].has("hurtboxes"), "hit where asset.json says")
	await _close(scene)

## The places of the pieces on fixed ways, for the app's preview to compare.
func _cases() -> void:
	var Snake: GDScript = load("res://addons/workbench_play/snake_trail.gd")
	var cases: Array = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	var result := []
	for one: Dictionary in cases:
		var way := PackedVector2Array(one.way.map(func(p: Array) -> Vector2: return Vector2(p[0], p[1])))
		var parts: Dictionary = Snake.read(one.trail)
		var place: Dictionary = Snake.pose(way, parts, one.scale, INF if one.turned == null else one.turned, INF if one.turned == null else one.get("swing", one.turned), one.get("from", 0.0))
		var spot := func(p: Vector2) -> Array: return [p.x, p.y]
		result.append({"head": place.head, "bodies": place.bodies.map(func(ends: Array) -> Array: return ends.map(spot)), "tail": [spot.call(place.tail[0]), place.tail[1]]})
	print("CASES " + JSON.stringify(result))

func _crowd() -> void:
	var scene := await _open("crowd")
	var fight: Node2D = scene.fight
	for enemy: Dictionary in fight.enemies:
		enemy.stats.sight = 99.0
	await _steps(30)
	var took := 0.0
	var ticks := 0
	var start := Engine.get_physics_frames()
	var most := 0.0
	while ticks < 400:
		var before := Time.get_ticks_usec()
		fight._physics_process(1.0 / 60.0)
		fight._process(0.0)
		for enemy: Dictionary in fight.enemies:
			if enemy.snake != null:
				enemy.snake._process(0.0)
		var spent := (Time.get_ticks_usec() - before) / 1000.0
		took += spent
		most = maxf(most, spent)
		ticks += 1
		if ticks % 20 == 0:
			await process_frame
	print("COST enemies=%d average=%.3fms most=%.3fms nodes=%d memory=%d" % [fight.enemies.size(), took / ticks, most, Performance.get_monitor(Performance.OBJECT_NODE_COUNT), OS.get_static_memory_usage()])
	await _close(scene)

## Draws the rooms: args shots <folder>.
func _shots() -> void:
	var folder: String = OS.get_cmdline_user_args()[1]
	for room: String in ["corner", "open", "tight", "back"]:
		var scene := await _open("open" if room == "back" else room)
		var enemy: Dictionary = scene.fight.enemies[0]
		if room == "back": # Straight back, a picture every 2 px and one after it stopped in the turn.
			_still(enemy)
			_walk(enemy, enemy.node.position + Vector2(-2, 0), 0.7)
			for i in 12:
				if i == 3:
					await _steps(20)
				else:
					_walk(enemy, enemy.node.position + Vector2(-2, 0), 0.7)
				await process_frame
				await RenderingServer.frame_post_draw
				root.get_texture().get_image().save_png(folder.path_join("back-%02d.png" % i))
			await _close(scene)
			continue
		enemy.stats.sight = 99.0
		enemy.stats.speed = 80.0
		for i in 12:
			await _steps(30)
			await RenderingServer.frame_post_draw
			root.get_texture().get_image().save_png(folder.path_join("%s-%02d.png" % [room, i]))
		await _close(scene)
