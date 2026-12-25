extends SceneTree
## W222: an enemy that walks on legs of its own (tests/godot/walk-trail.test.ts). The first argument says what to look
## at; prints FAILED lines and WALK_OK.

const TICK := 1.0 / 60.0
var Walk: GDScript = load("res://addons/workbench_play/walk_trail.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	root.size = Vector2i(640, 360)
	await call("_" + OS.get_cmdline_user_args()[0])
	print("WALK_OK")
	quit()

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

func _open(room: String, run_fight := true) -> Node2D:
	var scene: Node2D = load("res://rooms/%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	current_scene = scene
	if not run_fight:
		scene.fight.set_physics_process(false)
	await _frames(3)
	return scene

func _close(scene: Node2D) -> void:
	current_scene = null
	scene.free()
	await _frames(1)

func _still(enemy: Dictionary) -> void:
	enemy.rest_until = INF # It does not think, so the check moves it.

## The drawn joints that do not meet, in px of the room: hip to body, knee to knee.
func _gaps(walker: Node2D) -> Vector2:
	var spec: Dictionary = walker.spec
	var half := Vector2(0.5, 0.5)
	var worst := Vector2.ZERO
	for i in spec.count:
		var upper: Sprite2D = walker._uppers[i]
		var lower: Sprite2D = walker._lowers[i]
		var hip: Vector2 = walker.front.to_global(spec.legs[i].hip + half - spec.body.size / 2.0)
		worst.x = maxf(worst.x, hip.distance_to(upper.to_global(upper.offset + spec.head.front + half)))
		worst.y = maxf(worst.y, upper.to_global(upper.offset + spec.head.back + half).distance_to(lower.to_global(lower.offset + spec.tail.front + half)))
	return worst

func _foot(walker: Node2D, i: int) -> Vector2:
	var lower: Sprite2D = walker._lowers[i]
	return lower.to_global(lower.offset + walker.spec.tail.back + Vector2(0.5, 0.5))

func _air(walker: Node2D) -> Array:
	var gait: RefCounted = walker._gait
	return range(walker.spec.count).filter(func(i: int) -> bool: return gait.in_air(i))

## Follows an enemy from tick to tick and keeps the worst of what is seen.
class Watch:
	var walker: Node2D
	var test: SceneTree
	var gap := Vector2.ZERO
	var slip := 0.0 # The farthest a foot on the floor went in a tick, as it is drawn.
	var slid := 0.0 # And all in all.
	var stretch := 0.0
	var wall := 0 # Feet on the floor in a wall, and lifted ones over one.
	var over := 0
	var jump := 0.0 # The farthest a lifted foot went in a tick.
	var lands := [] # [foot, place]
	var _feet := []
	var _air := []
	var _mirror := 0.0

	func _init(one: Node2D, tree: SceneTree) -> void:
		walker = one
		test = tree

	func look() -> void:
		walker._process(0.0)
		var spec: Dictionary = walker.spec
		var now := []
		for i in spec.count:
			now.append(test._foot(walker, i))
			stretch = maxf(stretch, maxf(absf(walker._uppers[i].scale.x - 1.0), absf(walker._lowers[i].scale.x - 1.0)))
			if walker._room.pass_at(walker._room.cell_at(walker._gait.feet[i])) != "walk":
				if i in test._air(walker):
					over += 1
				else:
					wall += 1
		gap = gap.max(test._gaps(walker))
		var air: Array = test._air(walker)
		if not _feet.is_empty():
			var before := _feet.duplicate()
			var flown := _air.duplicate()
			if walker._gait.mirror != _mirror: # Each pair took the other's feet.
				for i in range(0, spec.count, 2):
					before[i] = _feet[i + 1]
					before[i + 1] = _feet[i]
				flown = _air.map(func(i: int) -> int: return i ^ 1)
			for i in spec.count:
				var went: float = now[i].distance_to(before[i])
				if i in air or i in flown:
					jump = maxf(jump, went)
					if i in flown and i not in air:
						lands.append([i, now[i]])
				else:
					slip = maxf(slip, went)
					slid += went
		_feet = now
		_air = air
		_mirror = walker._gait.mirror

	func _to_string() -> String:
		return "gap=%.4f,%.4f slip=%.4f slid=%.2f stretch=%.5f wall=%d over=%d jump=%.2f" % [gap.x, gap.y, slip, slid, stretch, wall, over, jump]

func _walk(enemy: Dictionary, to: Vector2, step: float, watch: Watch) -> void:
	while enemy.node.position != to:
		enemy.node.position = enemy.node.position.move_toward(to, step)
		enemy.snake.follow(true)
		enemy.snake.tick(Vector2.ZERO, TICK)
		watch.look()

func _stand(enemy: Dictionary, ticks: int, watch: Watch, face := Vector2.ZERO) -> void:
	for i in ticks:
		enemy.snake.follow(false)
		enemy.snake.tick(face, TICK)
		watch.look()

## Straight ways at several speeds: no foot on the floor slides, the groups take turns, and a step is as long as was asked.
func _straight() -> void:
	var scene := await _open("open", false)
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	_check(walker != null, "on legs")
	_check(walker._gait != null and _gaps(walker).length() < 0.01, "joined as it stands")
	_check(enemy.sprite.self_modulate.a == 0.0 and enemy.sprite.visible, "its own sheet is not seen")
	_check(walker.front.global_position.is_equal_approx(enemy.node.global_position), "the body's middle where it stands")
	for speed: float in [24.0, 40.0, 80.0, 160.0, 300.0]:
		for way: Vector2 in [Vector2.RIGHT, Vector2.DOWN, Vector2.LEFT, Vector2.UP, Vector2(1, 1).normalized()]:
			enemy.node.position = Vector2(320, 160) - way * 120.0
			walker._gait.reset(enemy.node.position, way.angle())
			walker._seen = enemy.node.position
			walker._dirty = true
			var watch := Watch.new(walker, self)
			watch.look()
			_walk(enemy, Vector2(320, 160) + way * 120.0, speed * TICK, watch)
			var feet := {}
			var long := []
			for land: Array in watch.lands:
				if feet.has(land[0]):
					long.append(feet[land[0]].distance_to(land[1]))
				feet[land[0]] = land[1]
			var wanted: float = maxf(walker._gait.stride, minf(speed * 0.16, walker._gait.limit))
			long = long.slice(walker.spec.count / 2) # The first strides are from standing.
			var off: float = long.reduce(func(most: float, one: float) -> float: return maxf(most, absf(one - wanted)), 0.0)
			var said := "%s speed=%d way=%s stride=%.1f off=%.3f steps=%d" % [watch, speed, way, wanted, off, watch.lands.size()]
			_check(watch.gap.x < 0.01 and watch.gap.y < 0.01 and watch.stretch < 0.0001, "whole: " + said)
			_check(watch.slip < 0.01, "a foot on the floor slides: " + said)
			_check(off < 0.05 and not long.is_empty(), "as long as asked: " + said)
			_check(watch.wall == 0, "in a wall: " + said)
			_check(_air(walker).size() <= walker.spec.count / 2, "half of the feet stand")
			# It stops: every foot comes down, back under the body, and then nothing moves.
			_stand(enemy, 40, watch)
			_check(_air(walker).is_empty(), "all feet down: " + said)
			var rest: float = maxf(walker._scale, walker._gait.stride / 8.0) + 0.01
			for i in walker.spec.count:
				var home: Vector2 = enemy.node.position + walker._gait._turned(walker._gait._homes[i])
				_check(walker._gait.feet[i].distance_to(home) <= rest, "stands well, foot %d: %s" % [i, walker._gait.feet[i].distance_to(home)])
			var last := Watch.new(walker, self)
			last.look()
			_stand(enemy, 30, last)
			_check(last.slid == 0.0 and last.jump == 0.0, "stands still: %s" % last)
			print("STRAIGHT " + said)
	await _close(scene)

func _weight() -> void:
	var scene := await _open("open", false)
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	var gait: RefCounted = walker._gait
	var low := 0.0
	var high := 0.0
	var staggered := false
	for i in 181:
		enemy.node.position.x += 0.5
		walker.follow(true)
		walker.tick(Vector2.ZERO, TICK)
		walker._process(0.0)
		var offset: Vector2 = walker.front.global_position - enemy.node.global_position
		_check(absf(offset.x) < 0.001, "the shift is across the way")
		low = minf(low, offset.y)
		high = maxf(high, offset.y)
		var airborne := _air(walker).size()
		staggered = staggered or (airborne > 0 and airborne < walker.spec.count / 2)
	_check(low < -0.5 and high > 0.5 and high <= 1.76 and low >= -1.76, "weight shifts to both sides: %.2f–%.2f" % [low, high])
	_check(staggered and gait.at == enemy.node.position, "a group separates while the body follows the actor")
	for i in 8:
		var before: float = walker.front.global_position.distance_to(enemy.node.global_position)
		walker.tick(Vector2.ZERO, TICK)
		walker._process(0.0)
		_check(walker.front.global_position.distance_to(enemy.node.global_position) <= before + 0.001, "the shift settles")
	_check(walker.front.global_position.is_equal_approx(enemy.node.global_position), "the body is centered after stopping")
	await _close(scene)

## Square corners, straight back, round and round, and round on the spot.
func _turns() -> void:
	var scene := await _open("open")
	scene.fight.set_physics_process(false)
	var enemy: Dictionary = scene.fight.enemies[0]
	var start := Vector2(320, 160)
	enemy.node.position = start
	enemy.snake.reset()
	for speed: float in [40.0, 80.0]:
		var watch := Watch.new(enemy.snake, self)
		for to: Vector2 in [Vector2(60, 0), Vector2(60, 60), Vector2(-60, 60), Vector2(-60, -60), Vector2(60, -60), Vector2(-60, -60), Vector2(-60, 60), Vector2(-60, -60), Vector2.ZERO]:
			_walk(enemy, start + to, speed * TICK, watch)
		print("CORNERS speed=%d %s" % [speed, watch])
		_check(watch.gap.x < 0.01 and watch.gap.y < 0.01 and watch.stretch < 0.0001, "whole round corners: %s" % watch)
		var round := Watch.new(enemy.snake, self)
		for i in 240:
			_walk(enemy, start + Vector2.from_angle(i * TAU / 120.0) * 40.0, speed * TICK, round)
		print("ROUND speed=%d %s" % [speed, round])
		_check(round.gap.x < 0.01 and round.gap.y < 0.01, "whole round a circle: %s" % round)
		var spin := Watch.new(enemy.snake, self)
		for i in 8:
			_stand(enemy, 30, spin, Vector2.from_angle(i * TAU / 8.0 * 3.0))
		print("SPIN %s" % spin)
		_check(spin.gap.x < 0.01 and spin.gap.y < 0.01, "whole on the spot: %s" % spin)
		_check(absf(angle_difference(enemy.snake.look(), 21.0 * TAU / 8.0)) < 0.01, "looks where it was told: %s" % enemy.snake.look())
	await _close(scene)

## A push leaves the feet where they are as long as the legs reach, and then they step after the body.
func _push() -> void:
	var scene := await _open("open")
	scene.fight.set_physics_process(false)
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	var start := Vector2(320, 160)
	for way: Vector2 in [Vector2.RIGHT, Vector2.DOWN, Vector2.LEFT]:
		enemy.node.position = start
		walker.reset()
		var watch := Watch.new(walker, self)
		watch.look()
		var feet: PackedVector2Array = walker._gait.feet.duplicate()
		enemy.node.position += way * 5.0
		_stand(enemy, 1, watch)
		var left := range(walker.spec.count).filter(func(i: int) -> bool: return walker._gait.feet[i] == feet[i])
		_check(left.size() >= walker.spec.count / 2, "the feet stay when it is pushed: %s" % [left])
		for i in 8:
			enemy.node.position += way * 5.0
			_stand(enemy, 1, watch)
		_check(watch.gap.x < 0.01 and watch.gap.y < 0.01 and watch.stretch < 0.0001, "whole when pushed: %s" % watch)
		var ticks := 0
		while ticks < 60 and (ticks == 0 or walker._gait.stepping):
			_stand(enemy, 1, watch)
			ticks += 1
		print("PUSH way=%s settled=%d %s" % [way, ticks, watch])
		_check(ticks <= 30, "stands again soon: %d" % ticks)
		_check(walker.look() == 0.0, "a push does not turn it")
	await _close(scene)

## Ways one cell wide: no foot in or behind a wall, wherever it walks, turns or is pushed.
func _walls() -> void:
	var scene := await _open("corner")
	scene.fight.set_physics_process(false)
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	var watch := Watch.new(walker, self)
	var cell := func(x: int, y: int) -> Vector2: return Vector2(x * 32 + 16, y * 32 + 16)
	for side: Vector2 in [Vector2.ZERO, Vector2(-9, -9), Vector2(9, 9)]:
		for to: Vector2 in [cell.call(9, 5), cell.call(9, 1), cell.call(13, 1), cell.call(13, 9), cell.call(9, 9), cell.call(9, 5), cell.call(5, 5)]:
			_walk(enemy, to + side, 0.7, watch)
			_stand(enemy, 20, watch)
			for i in walker.spec.count: # Nor on the far side of one.
				var foot: Vector2 = walker._gait.feet[i]
				for k in 21:
					_check(scene.room.pass_at(scene.room.cell_at(enemy.node.position.lerp(foot, k / 20.0))) == "walk", "through a wall")
	print("WALLS %s" % watch)
	_check(watch.wall + watch.over == 0, "in a wall: %s" % watch)
	_check(watch.gap.x < 0.01 and watch.gap.y < 0.01 and watch.stretch < 0.0001, "whole between walls: %s" % watch)
	await _close(scene)

## By itself through one-cell ways, the same whatever the frame rate.
func _chase() -> void:
	var scene := await _open("corner")
	var enemy: Dictionary = scene.fight.enemies[0]
	var start: Vector2 = enemy.node.position
	var walker: Node2D = enemy.snake
	var watch := Watch.new(walker, self)
	var marks: Array[String] = []
	while marks.size() < 7:
		await physics_frame
		var gone := roundi(scene.fight._clock * 60.0)
		scene.fight._process(0.0)
		watch.look()
		if gone > 0 and gone % 60 == 0:
			var foot: Vector2 = walker._gait.feet[0]
			marks.append("%.2f,%.2f:%.2f,%.2f" % [enemy.node.position.x, enemy.node.position.y, foot.x, foot.y])
	print("CHASED %s" % watch)
	_check(watch.gap.x < 0.01 and watch.gap.y < 0.01 and watch.wall == 0, "whole and out of the walls: %s" % watch)
	_check(start.distance_to(enemy.node.position) > 1.0, "it moves")
	# The installed character alone has no attack skill. The fixture with bite must still attack.
	if FileAccess.file_exists("res://assets/skills/bite/skill.json"):
		_check(scene.fight.enemy_casts > 0, "it bites")
	print("CHASE " + " ".join(marks))
	await _close(scene)

func _strike() -> void:
	current_scene.fight.facing = Vector2.RIGHT
	_key(KEY_Z, true)
	await _frames(2)
	_key(KEY_Z, false)
	await _frames(40)

func _hits() -> void:
	var scene := await _open("open")
	var fight: Node2D = scene.fight
	var enemy: Dictionary = fight.enemies[0]
	var walker: Node2D = enemy.snake
	_still(enemy)
	var target: Dictionary = fight.player_play.state.targets[0]
	var corners: Array = fight.player_play._core.hurt_shapes(target)[0].shape.corners.map(func(p: Dictionary) -> Vector2: return Vector2(p.x, p.y) - enemy.node.global_position)
	_check(fight.player_play._core.hurt_shapes(target).size() == 1 and corners[0] == walker.box.position and corners[2] == walker.box.end, "only the body can be hit: %s" % [corners])
	print("BOX %s" % walker.box)
	var hero: Node2D = scene.player
	hero.position = enemy.node.position + Vector2(-20, 60) # Beside its feet.
	await _strike()
	_check(enemy.hp == enemy.max_hp, "the legs cannot be hit")
	hero.position = enemy.node.position + Vector2(-34, 0)
	var from: Vector2 = enemy.node.position
	_key(KEY_Z, true)
	var flashed := false
	var watch := Watch.new(walker, self)
	for i in 60:
		await process_frame
		watch.look()
		flashed = flashed or enemy.sprite.modulate != Color.WHITE
	_key(KEY_Z, false)
	_check(enemy.hp == enemy.max_hp - 1 and flashed, "the body can be hit and flashes: %d" % enemy.hp)
	_check(enemy.node.position.x - from.x > 20.0, "it was pushed")
	_check(watch.gap.x < 0.01 and watch.gap.y < 0.01, "whole when it is hit: %s" % watch)
	print("HIT %s" % watch)
	var node: Node2D = enemy.node
	for i in 6:
		if not is_instance_valid(node) or node.is_queued_for_deletion():
			break
		hero.position = node.position + Vector2(-34, 0)
		await _strike()
	await _frames(60)
	_check(not is_instance_valid(node) and not is_instance_valid(walker), "felled, all of it goes")
	await _close(scene)

func _dash() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	var watch := Watch.new(enemy.snake, self)
	var dashed := 0.0
	for i in 900:
		var before: Vector2 = enemy.node.position
		await process_frame
		var step: float = enemy.node.position.distance_to(before)
		dashed += step if step > 3.0 else 0.0
		watch.look()
		if dashed > 50.0:
			break
	print("DASH %.1f %s" % [dashed, watch])
	_check(dashed > 50.0 and watch.gap.x < 0.01 and watch.gap.y < 0.01, "whole in a dash: %s" % watch)
	await _close(scene)

func _looks() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	var walker: Node2D = enemy.snake
	_still(enemy)
	_check(root.find_children("Shadow", "", true, false).size() == 1 and walker.stand.has_node("Shadow"), "one shadow, under the body")
	var Status: GDScript = load("res://addons/workbench_play/status.gd")
	Status.put(enemy.status, scene.fight.player_play._core.rules.status, enemy.status.clock)
	await _frames(20)
	_check(enemy.has("look") and walker.stand.material != null, "the status is on the body")
	_check((walker._uppers + walker._lowers).all(func(piece: Sprite2D) -> bool: return piece.material == walker.stand.material), "and on the legs")
	Status.end(enemy.status, enemy.status.clock)
	await _frames(20)
	_check(walker._uppers.all(func(piece: Sprite2D) -> bool: return piece.material == null), "and leaves them")
	# Put somewhere else, it stands there anew.
	enemy.node.position += Vector2(-120, 60)
	await _frames(3)
	_check(walker._gait.feet[0].distance_to(enemy.node.position) < 80.0 * walker._scale and not walker._gait.stepping, "whole after a leap")
	await _close(scene)

func _plain() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	_check(enemy.snake == null and enemy.sprite.self_modulate.a == 1.0 and not enemy.sprite.has_meta(&"workbench_parts"), "as before")
	_check(not scene.fight.player_play.state.targets[0].has("hurtboxes"), "hit where asset.json says")
	await _close(scene)

## Walks made in aixel: whole, and by itself in the room.
func _real() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	_check(enemy.snake != null and enemy.snake.get_script() == load("res://rooms/open/walk_trail.gd"), "its parts can be used")
	if enemy.snake != null:
		print("REAL %s box=%s stride=%.1f limit=%.1f" % [enemy.snake.spec, enemy.snake.box, enemy.snake._gait.stride, enemy.snake._gait.limit])
	await _close(scene)

## Fixed ticks, for the app's preview to compare: cases.json, printed with what came of them.
func _cases() -> void:
	var result := []
	for one: Dictionary in JSON.parse_string(FileAccess.get_file_as_string("res://cases.json")):
		var closed := {}
		for cell: Array in one.blocked:
			closed[Vector2i(cell[0], cell[1])] = true
		var cell_size: float = one.cell
		var gait: RefCounted = Walk.Gait.new(Walk.read(one.trail), one.scale, func(_from: Vector2, at: Vector2) -> bool: return not closed.has(Vector2i((at / cell_size).floor())))
		gait.reset(Vector2(one.start[0], one.start[1]), one.look)
		var poses := []
		var spot := func(p: Vector2) -> Array: return [snappedf(p.x, 0.0001), snappedf(p.y, 0.0001)]
		var ticks := 0
		for part: Dictionary in one.moves:
			for i in int(part.ticks):
				var step := Vector2(part.step[0], part.step[1])
				gait.tick(gait.at + step, step if part.walked else Vector2.ZERO, Vector2(part.face[0], part.face[1]), TICK)
				ticks += 1
				if ticks % int(one.every) == 0:
					var legs := range(gait.feet.size()).map(func(k: int) -> Array:
						var leg: Dictionary = gait.leg(k, gait.at)
						return [spot.call(leg.hip), spot.call(leg.knee), spot.call(leg.foot), leg.side])
					poses.append({"at": spot.call(gait.at), "body": spot.call(gait.body_at(gait.at)), "angle": snappedf(gait.angle, 0.00001), "mirror": gait.mirror, "group": gait.group, "gone": snappedf(gait.gone, 0.0001), "stepping": gait.stepping, "feet": Array(gait.feet).map(spot), "legs": legs})
		result.append(poses)
	print("CASES " + JSON.stringify(result))

func _crowd() -> void:
	var scene := await _open("crowd")
	var fight: Node2D = scene.fight
	for enemy: Dictionary in fight.enemies:
		enemy.stats.sight = 99.0
	await _steps(30)
	var took := 0.0
	var most := 0.0
	for i in 400:
		var before := Time.get_ticks_usec()
		fight._physics_process(TICK)
		fight._process(0.0)
		for enemy: Dictionary in fight.enemies:
			if enemy.snake != null:
				enemy.snake._process(0.0)
		var spent := (Time.get_ticks_usec() - before) / 1000.0
		took += spent
		most = maxf(most, spent)
		if i % 20 == 19:
			await process_frame
	print("COST enemies=%d average=%.3fms most=%.3fms nodes=%d memory=%d" % [fight.enemies.size(), took / 400, most, Performance.get_monitor(Performance.OBJECT_NODE_COUNT), OS.get_static_memory_usage()])
	await _close(scene)

## Draws the rooms: args shots <folder>.
func _shots() -> void:
	var folder: String = OS.get_cmdline_user_args()[1]
	for room: String in ["open", "corner", "turn"]:
		var scene := await _open("open" if room == "turn" else room)
		var enemy: Dictionary = scene.fight.enemies[0]
		enemy.stats.sight = 99.0
		enemy.stats.speed = 60.0
		if room == "turn":
			_still(enemy)
			scene.fight.set_physics_process(false)
			enemy.node.position = Vector2(320, 160)
			enemy.snake.reset()
		var watch := Watch.new(enemy.snake, self)
		for i in 24:
			if room == "turn":
				for k in 10:
					_walk(enemy, enemy.node.position + Vector2.from_angle((i * 10 + k) * TAU / 240.0), 1.0, watch)
				await process_frame
			else:
				await _steps(8)
			await RenderingServer.frame_post_draw
			root.get_texture().get_image().save_png(folder.path_join("%s-%02d.png" % [room, i]))
		await _close(scene)
