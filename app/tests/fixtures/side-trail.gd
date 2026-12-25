extends SceneTree
## W223: snakes and legs in a side room (tests/godot/side-trail.test.ts). The first argument says what to look at;
## prints FAILED lines and SIDE_OK.

const TICK := 1.0 / 60.0
var Trail: GDScript = load("res://addons/workbench_play/side_trail.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	root.size = Vector2i(640, 360)
	await call("_" + OS.get_cmdline_user_args()[0])
	print("SIDE_OK")
	quit()

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _open(room: String, runs := false) -> Node2D:
	var scene: Node2D = load("res://rooms/%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	current_scene = scene
	scene.fight.set_physics_process(runs)
	await _frames(2)
	return scene

func _close(scene: Node2D) -> void:
	current_scene = null
	scene.free()
	await _frames(1)

func _spot(piece: Sprite2D, at: Vector2) -> Vector2:
	return piece.to_global(piece.offset + at)

## One tick as side_fight.gd goes through it: a push, gravity, its own steps. False when the way is closed.
func _tick(scene: Node2D, enemy: Dictionary, walk := 0.0, push := 0.0, look := 0.0) -> bool:
	var mover: Node2D = enemy.snake
	enemy.node.position.x += push
	mover.follow(false)
	if not enemy.fly:
		enemy.body.step(TICK, 0, false)
	mover.follow(false)
	var went: bool = walk == 0.0 or (enemy.fly or enemy.body.on_floor) and scene.fight._walk(enemy, walk)
	mover.follow(true)
	mover.tick(Vector2(look, 0), TICK, not enemy.fly and enemy.body.on_floor, Vector2.ZERO if enemy.fly else enemy.body.velocity)
	mover._process(0.0)
	return went

## What is seen of legs from tick to tick, at its worst.
class Watch:
	var mover: Node2D
	var gait: RefCounted
	var test: SceneTree
	var gap := 0.0
	var slip := 0.0 # The farthest a standing foot went in a tick, as it is drawn.
	var off := 0.0 # And how far it is from the floor it stands on.
	var short := 0.0 # How far a drawn foot is from where it should be.
	var inside := 0 # Feet drawn in a block.
	var slid := 0.0 # All of that in one go.
	var jump := 0.0
	var tall := 0.0 # The highest a foot was lifted.
	var lands := {}
	var _feet := []
	var _swung := []
	var _side := 0.0
	var _air := true

	func _init(one: Node2D, tree: SceneTree) -> void:
		mover = one
		gait = one._gait
		test = tree

	func swings() -> Array:
		return range(mover.spec.count).filter(gait.swings)

	func look() -> void:
		var spec: Dictionary = mover.spec
		var half := Vector2(0.5, 0.5)
		var now := []
		var swung := swings()
		for i in spec.count:
			var foot: Vector2 = test._spot(mover._lowers[i], spec.tail.back + half)
			now.append(foot)
			gap = maxf(gap, mover.front.to_global(spec.legs[i].hip + half - spec.body.size / 2.0).distance_to(test._spot(mover._uppers[i], spec.head.front + half)))
			gap = maxf(gap, test._spot(mover._uppers[i], spec.head.back + half).distance_to(test._spot(mover._lowers[i], spec.tail.front + half)))
			if mover._ground.blocks(foot - Vector2(0, 0.1)):
				inside += 1
			if not gait.air and i not in swung:
				off = maxf(off, absf(mover._ground.under(gait.feet[i] - Vector2(0, 0.2)) - gait.feet[i].y))
				short = maxf(short, foot.distance_to(gait.feet[i]))
			elif not gait.air:
				tall = maxf(tall, gait.feet[i].y - foot.y)
		if not _feet.is_empty() and not gait.air and not _air:
			for i in spec.count:
				var from: int = i if gait.side == _side else spec.count - 2 - i / 2 * 2 + i % 2
				var went: float = now[i].distance_to(_feet[from])
				if i in swung or from in _swung:
					jump = maxf(jump, went)
					if i not in swung:
						lands[i] = lands.get(i, []) + [now[i]]
				else:
					slip = maxf(slip, went)
					slid += went if went > 0.02 else 0.0
		_feet = now
		_swung = swung
		_side = gait.side
		_air = gait.air

	func _to_string() -> String:
		return "gap=%.4f slip=%.4f slid=%.1f off=%.4f short=%.4f inside=%d jump=%.2f tall=%.2f" % [gap, slip, slid, off, short, inside, jump, tall]

	func whole(slip_limit := 0.01) -> bool:
		return gap < 0.01 and slip < slip_limit and off < 0.01 and short < 0.02 and inside == 0

## Along a level floor both ways: no standing foot slides, a step is as long as was asked, and all feet come down.
func _straight() -> void:
	var scene := await _open("flat")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	var gait: RefCounted = mover._gait
	var floor_y := 7 * 32.0
	print("SHAPE rise=%.2f reach=%.2f box=%s stride=%.1f limit=%.1f" % [mover.rise, mover.reach, mover.box, gait.stride, gait.limit])
	for speed: float in [24.0, 60.0, 120.0, 240.0]:
		for way: float in [1.0, -1.0]:
			enemy.node.position = Vector2(320 - way * 200, floor_y)
			enemy.body.velocity = Vector2.ZERO
			mover._side = way
			mover.reset()
			var watch := Watch.new(mover, self)
			for i in int(400.0 / speed / TICK):
				_tick(scene, enemy, way * speed * TICK)
				watch.look()
			var wanted: float = maxf(gait.stride, minf(speed * 0.16, gait.limit))
			var most := 0.0
			var steps := 0
			for feet: Array in watch.lands.values():
				for i in range(2, feet.size()):
					most = maxf(most, absf(feet[i].distance_to(feet[i - 1]) - wanted))
					steps += 1
			var said := "speed=%d way=%d %s stride=%.1f off=%.3f steps=%d lean=%.4f" % [speed, way, watch, wanted, most, steps, gait.lean]
			print("STRAIGHT " + said)
			_check(watch.whole(), "whole: " + said)
			_check(steps > 0 and most < 0.05, "as long as asked: " + said)
			_check(gait.lean == 0.0 and gait.side == way, "level: " + said)
			_check(absf(watch.tall - 0.25 * gait.stride) < 0.6 and mover.front.scale.y == way, "lifted: " + said)
			for i in 40:
				_tick(scene, enemy)
				watch.look()
			_check(not gait.stepping and watch.whole(), "stands: %s" % watch)
			for i in mover.spec.count:
				_check(absf(gait.feet[i].x - enemy.node.position.x - gait._homes[i] * way) <= maxf(mover._scale, gait.stride / 8.0) + 0.01, "stands well, foot %d" % i)
	# The far leg of a pair is behind the body and the near one before it.
	for i in mover.spec.count:
		_check((mover._lowers[i].get_index() < mover.front.get_index()) == (i % 2 == 0), "far and near, leg %d" % i)
	await _close(scene)

## On level ground, feet meet the floor at separate times and the body stops loading its legs when it stops walking.
func _weight() -> void:
	var scene := await _open("flat")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	var gait: RefCounted = mover._gait
	var watch := Watch.new(mover, self)
	var most := 0.0
	var landings: Array[Array] = []
	for i in mover.spec.count:
		landings.append([])
	for tick in 100:
		_check(_tick(scene, enemy, 1.0), "unblocked")
		most = maxf(most, mover.front.global_position.y - enemy.node.position.y + gait.rise)
		var down := 0
		for i in mover.spec.count:
			var foot := _spot(mover._lowers[i], mover.spec.tail.back + Vector2(0.5, 0.5))
			if absf(foot.y - enemy.node.position.y) <= 0.02:
				down += 1
				if not landings[i].is_empty() and landings[i][-1] == tick - 1:
					landings[i][-1] = tick
				else:
					landings[i].append(tick)
		_check(down >= mover.spec.count / 2, "planted feet")
		watch.look()
	_check(watch.whole() and most >= 1.0 and most <= 2.0, "body weight %.3f %s" % [most, watch])
	var rear: int = mover.spec.count - 2 + (int(mover.spec.count) / 2 - 1) % 2
	_check(landings[0].size() > 2 and landings[rear].size() > 2 and landings[0][1] != landings[rear][1], "staggered contacts: %s" % [landings])
	var before: float = mover.front.position.y
	for tick in 40:
		_tick(scene, enemy)
		_check(mover.front.position.y <= before + 0.001, "body recovers")
		before = mover.front.position.y
	_check(is_equal_approx(before, -gait.rise / mover._scale) and not gait.stepping, "stands at its resting height")
	await _close(scene)

## Turned round where it stands and in the middle of steps: the feet on the floor stay on it.
func _turns() -> void:
	var scene := await _open("flat")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	var watch := Watch.new(mover, self)
	_tick(scene, enemy)
	watch.look()
	var feet: Array = Array(mover._gait.feet)
	_tick(scene, enemy, 0.0, 0.0, -1.0)
	watch.look()
	var after: Array = Array(mover._gait.feet)
	feet.sort()
	after.sort()
	_check(is_equal_approx(mover.look(), PI) and mover.front.scale.y == -1.0, "looks left")
	print("TURNED %s -> %s" % [feet, after])
	for ticks: int in [7, 11, 18, 23, 31, 5, 13]:
		for way: float in [1.0, -1.0]:
			for i in ticks:
				_tick(scene, enemy, way)
				watch.look()
	print("TURNS %s" % watch)
	# Legs made for a room seen from above stand stretched, so turning they are dragged at most as fast as it walks.
	var from_above: bool = mover.spec.legs.any(func(leg: Dictionary) -> bool: return leg.foot.y < leg.hip.y)
	_check(watch.whole(1.01 if from_above else 0.01) and watch.slid < 10.0, "whole when it turns: %s" % watch)
	await _close(scene)

## Over low steps, gaps and platforms: each foot on a floor of its own, none in a block, and the body leans with them.
func _terrain() -> void:
	var scene := await _open("steps")
	for home: Vector2 in [Vector2(232, 160), Vector2(104, 208), Vector2(416, 160), Vector2(344, 208)]:
		var enemy: Dictionary = scene.fight.enemies[0]
		var mover: Node2D = enemy.snake
		enemy.node.position = home
		enemy.body.velocity = Vector2.ZERO
		mover.reset()
		var watch := Watch.new(mover, self)
		var way := 1.0
		var lean := [0.0, 0.0]
		var heights := {}
		var turns := 0
		for i in 1200:
			if not _tick(scene, enemy, way * 0.8, 0.0, way):
				way = -way
				turns += 1
			watch.look()
			lean = [minf(lean[0], mover._gait.lean), maxf(lean[1], mover._gait.lean)]
			for foot: Vector2 in mover._gait.feet:
				heights[roundi(foot.y - enemy.node.position.y)] = true
		print("TERRAIN home=%s turns=%d lean=%.3f..%.3f heights=%s %s" % [home, turns, lean[0], lean[1], heights.keys(), watch])
		_check(turns > 1 and watch.whole(), "whole on it: %s" % watch)
	await _close(scene)

## Pushed over an edge it hangs its legs, comes down on its feet and stands again.
func _fall() -> void:
	var scene := await _open("ledge")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	var gait: RefCounted = mover._gait
	enemy.node.position = Vector2(7.6 * 32, 3 * 32)
	mover.reset()
	var watch := Watch.new(mover, self)
	var aired := 0
	var lean := 0.0
	var landed := -1
	var dip := 0.0
	var before := 0.0
	var snap := 0.0
	for i in 200:
		_tick(scene, enemy, 0.0, 4.0 if i < 8 else 0.0, 1.0)
		watch.look()
		if gait.air:
			aired += 1
			lean = maxf(lean, gait.lean)
			var low := -INF
			for foot: Vector2 in gait.feet:
				low = maxf(low, foot.y)
			before = low
		elif aired > 0 and landed < 0:
			landed = i
			snap = absf(enemy.node.position.y - before)
		dip = maxf(dip, gait.dip)
	print("FALL aired=%d landed=%d lean=%.3f dip=%.2f snap=%.2f %s" % [aired, landed, lean, dip, snap, watch])
	_check(aired > 10 and landed > 0 and lean > 0.05 and gait.lean == 0.0, "falls and stands level again")
	_check(gait.dip == 0.0 and not gait.stepping and enemy.node.position.y == 8 * 32.0, "stands: dip=%s" % gait.dip)
	_check(watch.gap < 0.01 and watch.inside == 0 and watch.off < 0.01, "whole in the fall: %s" % watch)
	await _close(scene)

## The joints of a snake that do not meet, how far its belly is from the floor, and pieces in a block.
class Look:
	var mover: Node2D
	var gap := 0.0
	var off := 0.0
	var inside := 0
	var step := 0.0 # The farthest a piece went in a tick beside what the head went.
	var stretch := 0.0
	var upside := 0
	var _at := []
	var _head := Vector2.ZERO

	func _init(one: Node2D) -> void:
		mover = one

	func look(level := true) -> void:
		var spec: Dictionary = mover.spec
		var joint: Vector2 = mover._way.points[-1] - Vector2(0, mover.rise)
		var now := []
		var far: float = mover._scale * (spec.body.front.x - spec.body.back.x)
		var last := Vector2.INF
		for i in spec.count:
			var piece: Sprite2D = mover._bodies[i]
			if not piece.visible:
				last = Vector2.INF
				now.append(null)
				continue
			var front: Vector2 = piece.to_global(piece.offset + spec.body.front)
			var back: Vector2 = piece.to_global(piece.offset + spec.body.back)
			if last != Vector2.INF:
				gap = maxf(gap, front.distance_to(last))
			last = back
			stretch = maxf(stretch, front.distance_to(back) - far)
			now.append((front + back) / 2.0)
			if mover._ground.blocks(now[-1]):
				inside += 1
			var up: Vector2 = piece.global_transform.y
			if up.y < -0.2 * mover._scale:
				upside += 1
			if level and i > 0: # The first one comes down from the head.
				off = maxf(off, absf(now[-1].y + mover._way._belly - mover._ground.under(now[-1])))
		for i in mini(now.size(), _at.size()):
			if now[i] != null and _at[i] != null:
				step = maxf(step, now[i].distance_to(_at[i]) - mover._way.points[-1].distance_to(_head))
		_at = now
		_head = mover._way.points[-1]

	func _to_string() -> String:
		return "gap=%.4f off=%.3f inside=%d step=%.2f stretch=%.4f upside=%d" % [gap, off, inside, step, stretch, upside]

func _snake() -> void:
	var scene := await _open("flat")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	print("SHAPE rise=%.2f reach=%.2f box=%s" % [mover.rise, mover.reach, mover.box])
	var watch := Look.new(mover)
	_tick(scene, enemy)
	watch.look()
	for ticks: int in [120, 160, 7, 5, 90, 30, 200]:
		for way: float in [1.0, -1.0]:
			for i in ticks:
				_tick(scene, enemy, way * 1.0)
				watch.look()
			for i in 10:
				_tick(scene, enemy)
				watch.look()
			_check(mover.front.scale.y == way and absf(mover._way.lean) < 0.001, "the head looks where it goes: %s" % mover.look())
	print("SNAKE %s points=%d" % [watch, mover._way.points.size()])
	_check(watch.gap < 0.01 and watch.stretch < 0.001 and watch.inside == 0 and watch.off < 0.6 and watch.upside == 0, "whole on the floor: %s" % watch)
	await _close(scene)

## Over the edge: the front comes down, the rest hangs over it, and all of it follows down.
func _drape() -> void:
	var scene := await _open("ledge")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	enemy.node.position = Vector2(7.6 * 32, 3 * 32)
	mover.reset()
	var watch := Look.new(mover)
	var down := 0.0
	for i in 60:
		_tick(scene, enemy, 0.0, 3.0 if i < 10 else 0.0, 1.0)
		watch.look(false)
		down = maxf(down, mover._way.lean)
		_check(mover._way.lean > -0.01, "never looks up in the fall: %s" % mover._way.lean)
	_check(down > 0.5, "looks down in the fall: %s" % down)
	print("HANGS head=%s tail=%s %s" % [enemy.node.position, mover._way.points[0], watch])
	_check(enemy.node.position.y == 8 * 32.0 and mover._way.points[0].y == 3 * 32.0, "its tail is still up there")
	_check(mover._way.lean <= 0.36, "the head is level on the floor: %s" % mover._way.lean)
	for i in 330:
		_tick(scene, enemy, 0.8)
		watch.look(false)
	print("DRAPE %s ends=%s" % [watch, mover._way.points[0]])
	_check(watch.gap < 0.01 and watch.stretch < 0.001 and watch.inside == 0, "whole over the edge: %s" % watch)
	_check(mover._bodies.slice(1).all(func(piece: Sprite2D) -> bool: return absf(piece.global_position.y + mover._way._belly - 256.0) < 0.6), "all of it is down")
	await _close(scene)

## Let go in the air with its tail at the wall of the room: the wall is no floor, all of it comes down.
func _wall() -> void:
	var scene := await _open("flat")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	enemy.node.position = Vector2(60, 110)
	mover.reset()
	_check(mover._way.points[0].x < 8.0, "its tail is at the wall: %s" % mover._way.points[0])
	for i in 120:
		_tick(scene, enemy)
	print("WALL %s" % mover._way.points)
	_check(Array(mover._way.points).all(func(point: Vector2) -> bool: return absf(point.y - enemy.node.position.y) < 0.01), "all of it is down by the wall")
	await _close(scene)

## Blows on the floor: the whole snake goes aside, stays on the floor and out of the walls. Legs step after the body.
func _push() -> void:
	var scene := await _open("steps")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	enemy.node.position = Vector2(344, 208)
	mover.reset()
	var walks: bool = mover.spec.has("legs")
	var watch: RefCounted = Watch.new(mover, self) if walks else Look.new(mover)
	for i in 90:
		_tick(scene, enemy, -0.6)
		watch.look()
	for push: float in [4.0, -4.0]:
		var look: float = mover._side
		var tail: Vector2 = mover.stand.global_position if walks else mover._way.points[0]
		for i in 40:
			_tick(scene, enemy, 0.0, push if i < 6 else 0.0)
			watch.look()
		if not walks:
			print("PUSHED tail %s -> %s" % [tail, mover._way.points[0]])
		_check(mover._side == look, "a push does not turn it")
	print("PUSH %s" % watch)
	_check(watch.gap < 0.01 and watch.inside == 0, "whole when pushed: %s" % watch)
	await _close(scene)

## One that flies: no floor holds or pulls it.
func _fly() -> void:
	var scene := await _open("flat")
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	_check(mover.flies, "it flies")
	enemy.node.position = Vector2(320, 110)
	mover.reset()
	var walks: bool = mover.spec.has("legs")
	var watch: RefCounted = Watch.new(mover, self) if walks else Look.new(mover)
	var low := -INF
	for i in 400:
		var way := Vector2.from_angle(i * TAU / 200.0)
		mover.follow(false)
		enemy.node.position += way * 1.2
		mover.follow(true)
		mover.tick(Vector2(signf(way.x), 0), TICK, false, Vector2.ZERO)
		mover._process(0.0)
		if walks:
			watch.look()
			for foot: Vector2 in mover._gait.feet:
				low = maxf(low, foot.y - enemy.node.position.y)
		else:
			watch.look(false)
	print("FLY %s lowest foot=%.2f" % [watch, low])
	_check(watch.gap < 0.01 and watch.inside == 0 and (not walks or mover._gait.air and low < 0.0), "whole in the air: %s" % watch)
	await _close(scene)

## By itself, the same whatever the frame rate.
func _alone() -> void:
	var scene := await _open("steps", true)
	var enemy: Dictionary = scene.fight.enemies[0]
	var mover: Node2D = enemy.snake
	var marks: Array[String] = []
	while marks.size() < 6:
		await physics_frame
		var gone := roundi(scene.fight._clock * 60.0)
		if gone > 0 and gone % 60 == 0:
			mover._process(0.0)
			var foot: Vector2 = mover._gait.feet[0] if mover.spec.has("legs") else mover._way.points[0]
			marks.append("%.2f,%.2f:%.2f,%.2f" % [enemy.node.position.x, enemy.node.position.y, foot.x, foot.y])
	print("ALONE " + " ".join(marks))
	await _close(scene)

## What twelve of them cost in a tick, walking and falling.
func _cost() -> void:
	var scene := await _open("steps")
	var asset: Dictionary = scene.fight.enemies[0].asset
	var movers := []
	for i in 12:
		var sprite := Sprite2D.new()
		sprite.position = Vector2(180 + i * 9, 160)
		scene.room.add_child(sprite)
		movers.append(Trail.of(scene.room, sprite, asset, "res://assets/characters/snake", {"trail": {"enabled": true}}, false))
	var took: Array[int] = []
	for i in 600:
		var before := Time.get_ticks_usec()
		for one: Node2D in movers:
			one._actor.position += Vector2(0.4 if i % 200 < 100 else -0.4, 0)
			one.follow(true)
			one.tick(Vector2.ZERO, TICK, true, Vector2.ZERO)
			one._process(0.0)
		took.append(Time.get_ticks_usec() - before)
	var most: int = took.max()
	var when := took.find(most)
	took.sort()
	print("COST twelve median=%.3fms 99%%=%.3fms most=%.3fms at tick %d" % [took[300] / 1000.0, took[594] / 1000.0, most / 1000.0, when])
	await _close(scene)

## Fixed ticks, for the app's preview to compare: cases.json, printed with what came of them.
func _cases() -> void:
	var result := []
	var spot := func(p: Vector2) -> Array: return [snappedf(p.x, 0.0001), snappedf(p.y, 0.0001)]
	for one: Dictionary in JSON.parse_string(FileAccess.get_file_as_string("res://cases.json")):
		var rows: Array = one.rows
		var pass_at := func(cell: Vector2i) -> String:
			if cell.x < 0 or cell.x >= rows[0].length():
				return "block"
			return "walk" if cell.y < 0 or cell.y >= rows.size() else {"#": "block", "=": "platform"}.get(rows[cell.y][cell.x], "walk")
		var ground: RefCounted = Trail.Ground.new(one.cell, rows.size(), pass_at)
		var walks: bool = one.trail.kind == "walk"
		var spec: Dictionary = (Trail.Walk if walks else Trail.Snake).read(one.trail)
		var state: RefCounted = Trail.Gait.new(spec, one.scale, ground) if walks else Trail.Way.new(spec, one.scale, ground, one.flies)
		var at := Vector2(one.start[0], one.start[1])
		if walks:
			state.reset(at, one.look, one.flies)
		else:
			state.reset(at, one.look)
		var poses := []
		var ticks := 0
		for part: Dictionary in one.moves:
			for i in int(part.ticks):
				var step := Vector2(part.step[0], part.step[1])
				var velocity := Vector2(0, part.fall)
				at += step
				if walks:
					state.tick(at, step.x if part.walked else 0.0, part.face, part.floor, velocity, TICK)
				else:
					if step != Vector2.ZERO:
						state.follow(at, part.walked)
					state.tick(part.face, part.floor, part.fall, TICK)
				ticks += 1
				if ticks % int(one.every) != 0:
					continue
				if walks:
					var legs := range(state.feet.size()).map(func(k: int) -> Array:
						var leg: Dictionary = state.leg(k)
						return [spot.call(leg.hip), spot.call(leg.knee), spot.call(leg.foot), leg.side])
					poses.append({"at": spot.call(at), "middle": spot.call(state.middle()), "side": state.side, "lean": snappedf(state.lean, 0.00001), "dip": snappedf(state.dip, 0.0001), "air": state.air,
						"group": state.group, "gone": snappedf(state.gone, 0.0001), "stepping": state.stepping, "feet": Array(state.feet).map(spot), "legs": legs})
				else:
					var pose: Dictionary = state.pose()
					var drawn := {"at": spot.call(at), "side": state.side, "lean": snappedf(state.lean, 0.00001), "bodies": pose.bodies.map(func(ends: Array) -> Array: return ends.map(spot))}
					if pose.has("tail"):
						drawn.tail = [spot.call(pose.tail[0]), snappedf(pose.tail[1], 0.00001)]
					poses.append(drawn)
		result.append(poses)
	print("CASES " + JSON.stringify(result))

## Draws the rooms: args shots <folder> <name>.
func _shots() -> void:
	var folder: String = OS.get_cmdline_user_args()[1]
	var title: String = OS.get_cmdline_user_args()[2]
	for room: String in ["flat", "steps", "ledge"]:
		var scene := await _open(room)
		scene.info_label.hide()
		scene.set_process(false)
		var enemy: Dictionary = scene.fight.enemies[0]
		if room == "ledge":
			enemy.node.position.x = 7.2 * 32
		elif room == "steps":
			enemy.node.position = Vector2(104, 208)
		enemy.snake.reset()
		var way := 1.0
		for shot in 12:
			for i in 6 if room == "ledge" else 14:
				if room == "ledge":
					_tick(scene, enemy, 0.0 if shot < 8 else 1.0, 3.0 if shot < 3 else 0.0, 1.0)
				elif not _tick(scene, enemy, way, 0.0, way) or room == "flat" and shot == 6 and i == 0:
					way = -way
			scene.side_camera.position = enemy.node.position - Vector2(0, 40)
			await process_frame
			await RenderingServer.frame_post_draw
			root.get_texture().get_image().save_png(folder.path_join("%s-%s-%02d.png" % [title, room, shot]))
		await _close(scene)
