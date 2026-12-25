extends SceneTree
## W223: enemies on legs and snakes in quarter rooms (tests/godot/quarter-trail.test.ts). The first argument says what to
## look at; prints FAILED lines and QUARTER_OK. Ways are given on the screen, as the game moves its enemies.

const TICK := 1.0 / 60.0
const WAYS := [Vector2(2, 1), Vector2(-2, 1), Vector2(-2, -1), Vector2(2, -1), Vector2.RIGHT, Vector2.DOWN, Vector2.LEFT, Vector2.UP]
var Walk: GDScript = load("res://addons/workbench_play/walk_trail.gd")
var Snake: GDScript = load("res://addons/workbench_play/snake_trail.gd")
var half := Vector2(0.5, 0.5)

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	root.size = Vector2i(640, 360)
	await call("_" + OS.get_cmdline_user_args()[0])
	print("QUARTER_OK")
	quit()

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _open(room: String, still := true) -> Node2D:
	var scene: Node2D = load("res://rooms/quarter-%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	current_scene = scene
	for i in 3:
		await process_frame
	if still:
		scene.fight.set_physics_process(false)
		scene.fight.set_process(false)
	return scene

func _close(scene: Node2D) -> void:
	current_scene = null
	scene.free()
	await process_frame

func _cell(scene: Node2D, x: float, y: float) -> Vector2:
	return scene.room._project(Vector2(x + 0.5, y + 0.5))

func _put(enemy: Dictionary, at: Vector2, way := Vector2.RIGHT) -> void:
	enemy.node.position = at
	if enemy.snake.has_method("tick"):
		enemy.snake._gait.angle = (way * Vector2(1, 2)).angle()
	else:
		enemy.snake._heading = (way * Vector2(1, 2)).normalized()
	enemy.snake.reset()

## The point of the floor of a joint, in the room as it is drawn.
func _seen(scene: Node2D, piece: Sprite2D, point: Vector2) -> Vector2:
	return scene.room.to_local(piece.to_global(piece.offset + point + half))

## What is seen of an enemy on legs from tick to tick, the worst of it.
class Watch:
	var scene: Node2D
	var enemy: Dictionary
	var test: SceneTree
	var gap := 0.0
	var stretch := 0.0
	var slip := 0.0 # The farthest a foot on the floor went in a tick, as it is drawn.
	var slid := 0.0
	var wall := 0 # Feet in a wall.
	var float_off := 0.0 # A foot on the floor drawn away from it.
	var jump := 0.0
	var spin := 0.0 # The most the picture of the body turns in a tick, without mirroring.
	var lands := []
	var _feet := []
	var _air := []
	var _mirror := 0.0
	var _turn := 0.0

	func _init(one: Dictionary, room_scene: Node2D, tree: SceneTree) -> void:
		enemy = one
		scene = room_scene
		test = tree

	func look() -> void:
		var walker: Node2D = enemy.snake
		var gait: RefCounted = walker._gait
		scene.room._process(0.0)
		walker._process(0.0)
		var spec: Dictionary = walker.spec
		var air := range(spec.count).filter(func(i: int) -> bool: return gait.in_air(i))
		var now := []
		for i in spec.count:
			var upper: Sprite2D = walker._uppers[i]
			var lower: Sprite2D = walker._lowers[i]
			var hip: Vector2 = scene.room.to_local(walker.front.to_global(spec.legs[i].hip + test.half - spec.body.size / 2.0))
			gap = maxf(gap, hip.distance_to(test._seen(scene, upper, spec.head.front)))
			gap = maxf(gap, test._seen(scene, upper, spec.head.back).distance_to(test._seen(scene, lower, spec.tail.front)))
			for piece: Sprite2D in [upper, lower]:
				stretch = maxf(stretch, maxf(absf(piece.scale.x - 1.0), absf(absf(piece.scale.y) - 1.0)))
			now.append(test._seen(scene, lower, spec.tail.back))
			var on_floor := Vector2(gait.feet[i].x, gait.feet[i].y / 2.0)
			if scene.room.pass_at(scene.room.cell_at(on_floor)) != "walk":
				wall += 1
			if i not in air:
				float_off = maxf(float_off, now[i].distance_to(on_floor - Vector2(0, scene.room.height_at(on_floor))))
		if not _feet.is_empty():
			var before := _feet.duplicate()
			var flown := _air.duplicate()
			if gait.mirror != _mirror:
				for i in range(0, spec.count, 2):
					before[i] = _feet[i + 1]
					before[i + 1] = _feet[i]
				flown = _air.map(func(i: int) -> int: return i ^ 1)
			else:
				spin = maxf(spin, absf(angle_difference(_turn, walker.front.rotation)))
			for i in spec.count:
				var went: float = now[i].distance_to(before[i])
				if i in air or i in flown:
					jump = maxf(jump, went)
					if i in flown and i not in air:
						lands.append([i, gait.feet[i]])
				else:
					if went > 3.0 and OS.has_environment("WB_SLIPS"):
						print("SLIP leg=%d went=%.1f at=%s hip=%s from=%s to=%s angle=%.2f mirror=%d/%d reach=%.1f" % [i, went, enemy.node.position.snappedf(0.1), (gait._hip(i, gait.at) as Vector2).snappedf(0.1), before[i].snappedf(0.1), now[i].snappedf(0.1), gait.angle, gait.mirror, _mirror, gait.upper + gait.lower])
					slip = maxf(slip, went)
					slid += went
		_feet = now
		_air = air
		_mirror = gait.mirror
		_turn = walker.front.rotation

	## Of the feet that stand now, those behind a wall or over an edge, seen from the body.
	func behind() -> int:
		return Array(enemy.snake._gait.feet).filter(func(foot: Vector2) -> bool: return not scene.room.can_move(enemy.node.position, foot * Vector2(1, 0.5))).size()

	## It was put somewhere else.
	func forget() -> void:
		_feet = []

	func _to_string() -> String:
		return "gap=%.4f stretch=%.5f slip=%.4f slid=%.2f wall=%d off=%.3f jump=%.2f spin=%.3f" % [gap, stretch, slip, slid, wall, float_off, jump, spin]

	func whole() -> bool:
		return gap < 0.01 and stretch < 0.0001

func _walk(enemy: Dictionary, to: Vector2, step: float, watch: Variant) -> void:
	while enemy.node.position != to:
		enemy.node.position = enemy.node.position.move_toward(to, step)
		enemy.snake.follow(true)
		_tick(enemy, Vector2.ZERO, watch)

func _tick(enemy: Dictionary, face: Vector2, watch: Variant) -> void:
	enemy.snake.follow(false)
	if enemy.snake.has_method("tick"):
		enemy.snake.tick(face, TICK)
	else:
		enemy.snake.rest()
	watch.look()

func _stand(enemy: Dictionary, ticks: int, watch: Variant, face := Vector2.ZERO) -> void:
	for i in ticks:
		_tick(enemy, face, watch)

func _legs_straight() -> void:
	var scene := await _open("wide")
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	_check(walker != null, "on legs")
	var status := Node2D.new()
	status.name = "Status"
	walker.stand.add_child(status)
	var middle := _cell(scene, 14, 14)
	for speed: float in [24.0, 60.0, 160.0]:
		for way: Vector2 in WAYS:
			way = way.normalized()
			var long := 60.0 if absf(way.y) > 0.9 else 90.0
			_put(enemy, middle - way * long, way)
			var watch := Watch.new(enemy, scene, self)
			watch.look()
			_walk(enemy, middle + way * long, speed * TICK, watch)
			var last := {}
			var steps := []
			for land: Array in watch.lands:
				if last.has(land[0]):
					steps.append(last[land[0]].distance_to(land[1]))
				last[land[0]] = land[1]
			steps = steps.slice(walker.spec.count / 2)
			var wanted: float = maxf(walker._gait.stride, minf((way * Vector2(1, 2)).length() * speed * 0.16, walker._gait.limit))
			var off: float = steps.reduce(func(most: float, one: float) -> float: return maxf(most, absf(one - wanted)), 0.0)
			var said := "speed=%d way=%s stride=%.1f/%.1f off=%.3f n=%d %s" % [speed, way.snappedf(0.01), walker._gait.stride, walker._gait.limit, off, steps.size(), watch]
			print("STRAIGHT " + said)
			_check(watch.whole(), "whole: " + said)
			_check(watch.slip < 0.01 and watch.float_off < 0.02, "a foot on the floor slides: " + said)
			_check(off < 0.05 and not steps.is_empty(), "as long as asked: " + said)
			_check(watch.wall == 0, "in a wall: " + said)
			_stand(enemy, 40, watch)
			_check(not walker._gait.stepping, "all feet down: " + said)
			var still := Watch.new(enemy, scene, self)
			still.look()
			_stand(enemy, 20, still)
			_check(still.slid == 0.0 and still.jump == 0.0 and still.spin == 0.0, "stands still: %s" % still)
			# Looking right or left the far legs are behind the body, looking up or down the ones on the far end.
			var at: int = walker.front.get_index()
			for i in walker.spec.count:
				var deep: float = walker._gait._turned(walker._gait._homes[i]).y
				_check((walker._uppers[i].get_index() > at) == (deep > 1.0), "leg %d of way %s is on the wrong side of the body: %.1f" % [i, way, deep])
				var light: Color = walker._uppers[i].self_modulate
				_check(light == walker._lowers[i].self_modulate and light.a == 1.0 and (light.r == 1.0 if deep > 1.001 else light.r >= 0.8199), "the leg shade follows depth and keeps its alpha")
			_check(stand_last(walker), "what is on the stand stays over the legs: %s" % way)
			_check(walker.front.global_transform.basis_xform(Vector2.UP).y < 0.01, "its back is up: %s" % way)
	await _close(scene)

func stand_last(walker: Node2D) -> bool:
	return walker.stand.get_node("Status").get_index() == walker.stand.get_child_count() - 1

func _legs_weight() -> void:
	var scene := await _open("wide")
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	var gait: RefCounted = walker._gait
	_put(enemy, _cell(scene, 14, 14) - Vector2(45, 0))
	var highest := 0.0
	var staggered := false
	var offset := func() -> Vector2: return scene.room.to_local(walker.front.global_position) - (enemy.node.position - Vector2(0, walker.rise))
	for i in 181:
		enemy.node.position.x += 0.5
		walker.follow(true)
		walker.tick(Vector2.ZERO, TICK)
		scene.room._process(0.0)
		walker._process(0.0)
		var shift: Vector2 = offset.call()
		_check(absf(shift.x) < 0.001 and shift.y <= 0.001, "the shift is up from the body anchor")
		highest = maxf(highest, -shift.y)
		var airborne := range(walker.spec.count).filter(func(leg: int) -> bool: return gait.in_air(leg)).size()
		staggered = staggered or (airborne > 0 and airborne < walker.spec.count / 2)
	_check(highest >= 1.0 and highest <= 1.76, "the body rises %.2fpx above its anchor" % highest)
	_check(staggered and (gait.at as Vector2).is_equal_approx(enemy.node.position * Vector2(1, 2)), "a group separates while the body follows the actor")
	var watch := Watch.new(enemy, scene, self)
	for i in 8:
		var before: Vector2 = offset.call()
		_tick(enemy, Vector2.ZERO, watch)
		_check((offset.call() as Vector2).length() <= before.length() + 0.001, "the rise settles")
	_check((offset.call() as Vector2).length() < 0.001, "the body is back at its anchor after stopping")
	await _close(scene)

func _legs_turns() -> void:
	var scene := await _open("wide")
	var enemy: Dictionary = scene.fight.enemies[0]
	var middle := _cell(scene, 14, 14)
	_put(enemy, middle)
	for speed: float in [40.0, 80.0]:
		var watch := Watch.new(enemy, scene, self)
		for to: Vector2 in [Vector2(48, 24), Vector2(-48, 24), Vector2(-48, -24), Vector2(48, -24), Vector2(-48, -24), Vector2(-48, 24), Vector2(0, 40), Vector2(0, -40), Vector2.ZERO]:
			_walk(enemy, middle + to, speed * TICK, watch)
		for i in 240:
			_walk(enemy, middle + Vector2.from_angle(i * TAU / 120.0) * Vector2(40, 20), speed * TICK, watch)
		for i in 8:
			_stand(enemy, 30, watch, Vector2.from_angle(i * TAU / 8.0 * 3.0))
		print("TURNS speed=%d %s" % [speed, watch])
		_check(watch.whole() and watch.wall == 0, "whole in turns: %s" % watch)
	await _close(scene)

func _legs_push() -> void:
	var scene := await _open("wide")
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	for way: Vector2 in [Vector2.RIGHT, Vector2.DOWN, Vector2(-2, -1).normalized()]:
		_put(enemy, _cell(scene, 14, 14))
		var watch := Watch.new(enemy, scene, self)
		watch.look()
		var feet: PackedVector2Array = walker._gait.feet.duplicate()
		enemy.node.position += way * 2.0
		_stand(enemy, 1, watch)
		_check(range(walker.spec.count).filter(func(i: int) -> bool: return walker._gait.feet[i] == feet[i]).size() >= walker.spec.count / 2, "the feet stay when it is pushed")
		for i in 10:
			enemy.node.position += way * 4.0
			_stand(enemy, 1, watch)
		var ticks := 0
		while ticks < 60 and (ticks == 0 or walker._gait.stepping):
			_stand(enemy, 1, watch)
			ticks += 1
		print("PUSH way=%s settled=%d %s" % [way, ticks, watch])
		_check(watch.whole() and ticks <= 30 and walker.look() == 0.0, "whole when pushed: %d %s" % [ticks, watch])
	await _close(scene)

const MAZE := [Vector2(9, 5), Vector2(9, 1), Vector2(13, 1), Vector2(13, 9), Vector2(9, 9), Vector2(9, 5), Vector2(5, 5)]

func _legs_walls() -> void:
	var scene := await _open("corner")
	var enemy: Dictionary = scene.fight.enemies[0]
	var watch := Watch.new(enemy, scene, self)
	for side: Vector2 in [Vector2.ZERO, Vector2(-0.28, -0.28), Vector2(0.28, 0.28)]:
		_put(enemy, _cell(scene, 7 + side.x, 5 + side.y))
		watch.forget()
		for to: Vector2 in MAZE:
			_walk(enemy, _cell(scene, to.x + side.x, to.y + side.y), 0.7, watch)
			_stand(enemy, 20, watch)
			_check(watch.behind() == 0, "through a wall at %s" % to)
	print("WALLS %s" % watch)
	_check(watch.whole() and watch.wall == 0, "between walls: %s" % watch)
	await _close(scene)

## Up and down both stairs, and along the edge of the raised floor.
const CLIMB := [Vector2(5, 4), Vector2(6, 4), Vector2(8, 4), Vector2(8, 7), Vector2(4, 7), Vector2(4, 6), Vector2(4, 4), Vector2(4, 5), Vector2(1, 5), Vector2(1, 1), Vector2(5, 1), Vector2(5, 5), Vector2(4, 5), Vector2(4, 7)]

func _legs_steps() -> void:
	var scene := await _open("steps")
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	_check(scene.room.problems.filter(func(one: String) -> bool: return one.contains("높이 정보")).is_empty(), "the room opens: %s" % [scene.room.problems])
	_check(enemy.node != enemy.sprite, "a room with heights")
	_put(enemy, _cell(scene, 3, 4))
	var watch := Watch.new(enemy, scene, self)
	watch.look()
	var on_top: Vector2 = scene.room.to_local(walker.front.global_position)
	_check(on_top.distance_to(enemy.node.position - Vector2(0, 16 + walker._gait.rise)) < 0.01, "stands on the raised floor: %s %s" % [on_top, enemy.node.position])
	var lean := 0.0
	for to: Vector2 in CLIMB:
		_check(scene.room.can_move(enemy.node.position, _cell(scene, to.x, to.y)), "the way is open to %s" % to)
		_walk(enemy, _cell(scene, to.x, to.y), 0.7, watch)
		lean = maxf(lean, absf(walker._gait.slope))
		_stand(enemy, 20, watch)
		_check(watch.behind() == 0, "over an edge at %s" % to)
	print("STEPS lean=%.3f %s" % [lean, watch])
	_check(watch.whole() and watch.wall == 0, "on the stairs: %s" % watch)
	_check(watch.float_off < 0.02, "its feet stand on their own height: %s" % watch)
	_check(lean > 0.1 or walker.spec.count == 2, "it leans with the stairs: %.3f" % lean)
	await _close(scene)

## What is seen of a snake from tick to tick, the worst of it.
class Trace:
	var scene: Node2D
	var enemy: Dictionary
	var test: SceneTree
	var gap := 0.0
	var stretch := 0.0
	var thick := 0.0
	var wall := 0
	var off := 0.0 # A joint drawn away from the height of its own floor.
	var under := 0 # Pieces whose lit side is down.
	var flips := 0
	var _sides := []

	func _init(one: Dictionary, room_scene: Node2D, tree: SceneTree) -> void:
		enemy = one
		scene = room_scene
		test = tree

	func look() -> void:
		var snake: Node2D = enemy.snake
		scene.room._process(0.0)
		snake._process(0.0)
		var spec: Dictionary = snake.spec
		var joint: Vector2 = scene.room.to_local(snake.front.to_global(spec.head.back - spec.head.size / 2.0))
		var middle: Vector2 = enemy.node.position - Vector2(0, scene.room.height_at(enemy.node.position) + snake.rise)
		off = maxf(off, middle.distance_to(scene.room.to_local(snake.front.global_position)))
		for piece: Sprite2D in snake._bodies + [snake._tail]:
			if not piece.visible:
				continue
			var tail: bool = piece == snake._tail
			var front: Vector2 = spec.tail.front if tail else spec.body.front
			var place: Transform2D = scene.room.global_transform.affine_inverse() * piece.global_transform
			gap = maxf(gap, joint.distance_to(place * (piece.offset + front)))
			joint = place * (piece.offset + (Vector2(0, front.y) if tail else spec.body.back))
			stretch = maxf(stretch, place.x.length() / snake._scale)
			thick = maxf(thick, absf(absf(place.x.normalized().cross(place.y)) / snake._scale - 1.0))
			under += int(place.basis_xform(Vector2.UP).y > 0.18 * snake._scale)
		if not _sides.is_empty():
			for i in snake._sides.size():
				flips += int(_sides[i] != snake._sides[i] and _sides[i] != 0.0)
		_sides = snake._sides.duplicate()
		for point: Vector2 in snake._way:
			wall += int(scene.room.pass_at(scene.room.cell_at(snake._drawn(point))) != "walk")

	func _to_string() -> String:
		return "gap=%.3f stretch=%.3f thick=%.4f wall=%d off=%.3f under=%d flips=%d" % [gap, stretch, thick, wall, off, under, flips]

func _snake_shape() -> void:
	var scene := await _open("wide")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	var middle := _cell(scene, 14, 14)
	for way: Vector2 in WAYS:
		way = way.normalized()
		var long := 50.0 if absf(way.y) > 0.9 else 90.0
		_put(enemy, middle - way * long, way)
		var trace := Trace.new(enemy, scene, self)
		_walk(enemy, middle + way * long, 1.0, trace)
		var shown: float = way.length() / (way * Vector2(1, 2)).length() # How long 1 px of the floor is drawn.
		var piece: Sprite2D = snake._bodies[snake.spec.count - 1]
		print("SNAKE way=%s drawn=%.3f long=%.3f %s" % [way.snappedf(0.01), shown, piece.scale.x, trace])
		_check(absf(piece.scale.x - shown) < 0.01, "a piece is as long as its floor is drawn: %s" % way)
		_check(trace.gap < 1.0 and trace.stretch < 1.001 and trace.thick < 0.001 and trace.wall + trace.under == 0 and trace.off < 0.01, "whole: %s" % trace)
		_check(trace.flips == 0, "no piece flickers on a straight way %s: %d" % [way, trace.flips])
	var trace := Trace.new(enemy, scene, self)
	for i in 240:
		_walk(enemy, middle + Vector2.from_angle(i * TAU / 120.0) * Vector2(40, 20), 1.0, trace)
	print("SNAKE_ROUND %s" % trace)
	_check(trace.gap < 1.0 and trace.stretch < 1.001 and trace.under == 0, "whole round and round: %s" % trace)
	# The room draws what is nearer to the eye later, and the head over its own body.
	var pieces: Array = snake._bodies.filter(func(one: Sprite2D) -> bool: return one.visible)
	for piece: Sprite2D in pieces:
		var place: Vector2 = scene.room.to_local(piece.global_position)
		var near: bool = place.distance_to(enemy.node.position) < 12.0
		_check(not near or snake._front.global_position.y > piece.global_position.y, "the head is over its own body")
	await _close(scene)

func _snake_push() -> void:
	var scene := await _open("corner")
	var enemy: Dictionary = scene.fight.enemies[0]
	var trace := Trace.new(enemy, scene, self)
	_put(enemy, _cell(scene, 7, 5))
	for to: Vector2 in MAZE:
		_walk(enemy, _cell(scene, to.x, to.y), 0.7, trace)
	for way: Vector2 in [Vector2(2, 1), Vector2(-2, -1), Vector2(2, -1), Vector2(-2, 1)]:
		for i in 6:
			enemy.node.position += way.normalized()
			_stand(enemy, 1, trace)
	print("SNAKE_WALLS %s" % trace)
	_check(trace.gap < 1.0 and trace.stretch < 1.001 and trace.wall == 0, "whole between walls: %s" % trace)
	await _close(scene)

func _snake_steps() -> void:
	var scene := await _open("steps")
	var enemy: Dictionary = scene.fight.enemies[0]
	_put(enemy, _cell(scene, 3, 4))
	var trace := Trace.new(enemy, scene, self)
	trace.look()
	var tall := 0.0
	for to: Vector2 in CLIMB:
		_walk(enemy, _cell(scene, to.x, to.y), 0.7, trace)
		tall = maxf(tall, enemy.snake._bodies.reduce(func(most: float, one: Sprite2D) -> float: return maxf(most, one.scale.x), 0.0))
	print("SNAKE_STEPS longest=%.3f %s" % [tall, trace])
	_check(trace.gap < 1.0 and trace.wall == 0 and trace.off < 0.01 and trace.under == 0, "on the stairs: %s" % trace)
	await _close(scene)

## The same whatever the frame rate, by itself through one-cell ways; hit where it stands.
func _chase() -> void:
	var scene := await _open("corner", false)
	var enemy: Dictionary = scene.fight.enemies[0]
	var start: Vector2 = enemy.node.position
	var legs: bool = enemy.snake.has_method("tick")
	var marks: Array[String] = []
	while marks.size() < 6:
		await physics_frame
		var gone := roundi(scene.fight._clock * 60.0)
		scene.fight._process(0.0)
		if gone > 0 and gone % 60 == 0:
			var at: Vector2 = enemy.snake._gait.feet[0] if legs else enemy.snake._way[0]
			marks.append("%.2f,%.2f:%.2f,%.2f" % [enemy.node.position.x, enemy.node.position.y, at.x, at.y])
	_check(start.distance_to(enemy.node.position) > 1.0, "it moves")
	_check(scene.fight.enemy_casts > 0, "it bites")
	print("CHASE " + " ".join(marks))
	await _close(scene)

func _looks() -> void:
	for room: String in ["open", "steps"]:
		var scene := await _open(room)
		var enemy: Dictionary = scene.fight.enemies[0]
		var snake: Node2D = enemy.snake
		var height: float = scene.room.height_at(enemy.node.position)
		_check(snake.box.get_center().is_equal_approx(Vector2.ZERO), "hit round the point it stands on: %s" % snake.box)
		_check(root.find_children("Shadow", "", true, false).size() == 1 and snake.stand.has_node("Shadow"), "one shadow")
		var under: Vector2 = scene.room.to_local(snake.stand.global_position) - enemy.node.position + Vector2(0, height)
		_check(absf(under.x) < 0.01 and under.y >= -0.01 and under.y <= maxf(0.0, snake.reach - 2.0 * (snake.rise if "rise" in snake else snake._gait.rise)) + 0.01, "its shadow is on the floor: %s" % under)
		_check(enemy.sprite.self_modulate.a == 0.0, "its own sheet is not seen")
		_check(enemy.sprite.has_meta(&"workbench_parts"), "all of it flashes")
		print("LOOKS %s under=%s reach=%.1f" % [room, under, snake.reach])
		await _close(scene)

func _spot(p: Vector2) -> Array:
	return [snappedf(p.x, 0.0001), snappedf(p.y, 0.0001)]

## Fixed ticks for the app's preview to compare. The feet are on the floor's own plane, the rest as it is drawn.
func _walk_cases() -> void:
	var result := []
	for one: Dictionary in JSON.parse_string(FileAccess.get_file_as_string("res://cases.json")):
		var closed := {}
		for cell: Array in one.blocked:
			closed[Vector2i(cell[0], cell[1])] = true
		var size: float = one.cell
		# Cells are diamonds: of the drawn point p, x/size ± 2y/size.
		var open := func(_from: Vector2, at: Vector2) -> bool: return not closed.has(Vector2i(floori((at.x + at.y) / size), floori((at.y - at.x) / size)))
		var gait: RefCounted = Walk.Gait.new(Walk.read(one.trail), one.scale, open, 0.5)
		gait.reset(Vector2(one.start[0], one.start[1] * 2.0), one.look)
		var poses := []
		var ticks := 0
		for part: Dictionary in one.moves:
			for i in int(part.ticks):
				var step := Vector2(part.step[0], part.step[1] * 2.0)
				gait.tick(gait.at + step, step if part.walked else Vector2.ZERO, Vector2(part.face[0], part.face[1] * 2.0), TICK)
				ticks += 1
				if ticks % int(one.every) == 0:
					var legs := range(gait.feet.size()).map(func(k: int) -> Array:
						var leg: Dictionary = gait.leg(k, gait.at)
						return [_spot(leg.hip), _spot(leg.knee), _spot(leg.foot), leg.side])
					poses.append({"at": _spot(gait.at * Vector2(1, 0.5)), "body": _spot(gait.body_at(gait.at)), "angle": snappedf(gait.angle, 0.00001), "turn": snappedf(gait.look(), 0.00001), "rise": snappedf(gait.rise, 0.0001), "mirror": gait.mirror, "group": gait.group, "gone": snappedf(gait.gone, 0.0001), "stepping": gait.stepping, "feet": Array(gait.feet).map(_spot), "legs": legs, "order": gait.order()})
		result.append(poses)
	print("CASES " + JSON.stringify(result))

## Ways walked in the open room, and where each picture went: joints, its middle's floor y and which way up.
func _snake_cases() -> void:
	var result := []
	var scene := await _open("wide")
	var enemy: Dictionary = scene.fight.enemies[0]
	var snake: Node2D = enemy.snake
	for one: Dictionary in JSON.parse_string(FileAccess.get_file_as_string("res://cases.json")):
		_put(enemy, Vector2(one.start[0], one.start[1]), Vector2(one.look[0], one.look[1]))
		var trace := Trace.new(enemy, scene, self)
		var poses := []
		var ticks := 0
		for part: Dictionary in one.moves:
			for i in int(part.ticks):
				enemy.node.position += Vector2(part.step[0], part.step[1])
				if part.walked:
					snake.follow(true)
				_tick(enemy, Vector2.ZERO, trace)
				ticks += 1
				if ticks % int(one.every) != 0:
					continue
				var pieces := []
				for piece: Sprite2D in snake._bodies + [snake._tail]:
					if not piece.visible:
						pieces.append(null)
						continue
					var tail: bool = piece == snake._tail
					var front: Vector2 = snake.spec.tail.front if tail else snake.spec.body.front
					var back := Vector2(0, front.y) if tail else snake.spec.body.back as Vector2
					var place: Transform2D = scene.room.global_transform.affine_inverse() * piece.global_transform
					pieces.append([_spot(place * (piece.offset + front)), _spot(place * (piece.offset + back)), signf(place.determinant()), snappedf(place.origin.y, 0.0001)])
				var head: Transform2D = scene.room.global_transform.affine_inverse() * snake.front.global_transform
				poses.append({"at": _spot(enemy.node.position), "head": [_spot(head.origin), _spot(head.x), _spot(head.y)], "pieces": pieces})
		result.append(poses)
	print("CASES " + JSON.stringify(result))
	await _close(scene)

## Draws what it does: args shots <folder> <room>.
func _shots() -> void:
	var folder: String = OS.get_cmdline_user_args()[1]
	var room: String = OS.get_cmdline_user_args()[2]
	var scene := await _open(room)
	var enemy: Dictionary = scene.fight.enemies[0]
	var watch: Variant = Watch.new(enemy, scene, self) if enemy.snake.has_method("tick") else Trace.new(enemy, scene, self)
	if room == "steps":
		_put(enemy, _cell(scene, 3, 4))
		var points: Array = CLIMB
		for k in points.size():
			_walk(enemy, _cell(scene, points[k].x, points[k].y), 0.9, watch)
			await _shoot(folder, room, k)
	else:
		var middle := _cell(scene, 9, 5) if room == "open" else _cell(scene, 14, 14)
		_put(enemy, middle + Vector2(60, 0), Vector2.DOWN)
		for k in 16:
			for i in 12:
				_walk(enemy, middle + Vector2.from_angle((k * 12 + i) * TAU / 192.0) * Vector2(60, 30), 1.0, watch)
			await _shoot(folder, room, k)
	await _close(scene)

func _shoot(folder: String, room: String, k: int) -> void:
	current_scene.player.position = current_scene.fight.enemies[0].node.position + Vector2(70, 10) # The camera goes with the hero.
	for i in 3:
		await process_frame
	await RenderingServer.frame_post_draw
	var picture := root.get_texture().get_image()
	var at: Vector2 = current_scene.fight.enemies[0].sprite.get_global_transform_with_canvas().origin * (picture.get_width() / root.get_visible_rect().size.x)
	var part := Rect2i(Vector2i(at) - Vector2i(80, 60), Vector2i(160, 110)).intersection(Rect2i(Vector2i.ZERO, picture.get_size()))
	picture.get_region(part).save_png(folder.path_join("%s-%02d.png" % [room, k]))

func _cost() -> void:
	var scene := await _open("wide")
	var enemy: Dictionary = scene.fight.enemies[0]
	var middle := _cell(scene, 14, 14)
	_put(enemy, middle)
	var spent := 0
	for i in 1200:
		enemy.node.position = middle + Vector2.from_angle(i * TAU / 300.0) * Vector2(60, 30)
		var before := Time.get_ticks_usec()
		enemy.snake.follow(true)
		if enemy.snake.has_method("tick"):
			enemy.snake.tick(Vector2.ZERO, TICK)
		else:
			enemy.snake.rest()
		enemy.snake._process(0.0)
		spent += Time.get_ticks_usec() - before
	print("COST %.4fms" % (spent / 1200000.0))
	await _close(scene)
