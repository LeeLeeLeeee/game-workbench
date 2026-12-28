extends RefCounted
## An enemy of a side room that walks on legs of its own or goes as a snake (asset.json trail; walk_trail.gd and
## snake_trail.gd do it in the other views). It stands with its feet, or its belly, on the floor point the game moves.
## The body never turns round: it is mirrored, and leans with the floor under it and with a fall. Feet find the tops of
## blocks and platforms, hang in the air and come down again; a snake lies on what is under it and hangs over an edge.
## side_fight.gd says how the enemy moved (follow) and lets it go on once a tick (tick). The app's preview steps with the
## same numbers (app/tests/fixtures/walk-poses-side.json, snake-poses-side.json).

const Walk = preload("walk_trail.gd")
const Snake = preload("snake_trail.gd")

const LEAN_EASE := 10.0 # How much of the lean and of the dip after a landing that is left goes in a second.
const FLOOR_LEAN := 0.3 # The most a body leans with the floor, in radians.
const FALL_LEAN := 0.2 # And in a fall of FALL_SPEED px/s.
const FALL_SPEED := 600.0
const FOLD := 0.2 # Of its height: how far one that flies or rises draws its feet up, and at most trails them.
const TRAIL := 0.03 # s its feet are behind it in the air.
const HANG_EASE := 12.0
const DIP := 0.02 # s of the fall that a landing goes on into the knees,
const MAX_DIP := 0.3 # at most this much of its height.
const LIFT := 0.25 # Of a stride, seen from the side.
const STAGGER := 0.18 # Of a group step, from the front pair to the rear pair.
const LOAD := 1.5 # Walking compression in px of the pictures.
const FAR_SHADE := Color(0.72, 0.72, 0.72)
const KNEE_GAP := 4.0 # Close knees part by up to half this many px of the pictures.
const CLIMB := 0.6 # Of its height: the highest step up a foot takes.
const SPREAD := 0.65 # Of a leg's length: how far beside its hip a foot rests at most.
const APART := 0.2 # Of a leg's length: how far beside each other the feet of a pair drawn from above come to stand.
const INSET := 1.0 # px a foot keeps from the edge or the wall that stops it.
const HEAD_LEAN := 0.35 # The most a snake's head leans on the floor, and in the air.
const HEAD_FALL := 0.9
const HEAD_EASE := 12.0
const SETTLE_CELLS := 8.0 # Cells a second at which a body left in the air comes down at least.

## The walker or the snake of this enemy, or null when it plays as before: not turned on, or its parts cannot be read.
static func of(room: Node2D, sprite: Sprite2D, asset: Dictionary, folder: String, settings: Dictionary, left: bool, actor: Node2D = null) -> Node2D:
	var walks: bool = asset.get("trail") is Dictionary and is_same(asset.trail.get("kind"), "walk")
	var made: Dictionary = Walk.parts(room, asset, folder, settings) if walks else Snake.parts(room, asset, folder, settings)
	if made.is_empty():
		return null
	var one: Mover = Walker.new() if walks else Slither.new()
	one.flies = settings.get("fly", false)
	one.start(room, sprite, sprite if actor == null else actor, made.spec, made.textures, settings.trail.get("walkBox" if walks else "box", []), left)
	return one

## Measures of the pictures, in their own px.
class Shape:
	## How high the middle of the body or the head is over the floor at rest, in px of the pictures.
	static func rise_of(spec: Dictionary) -> float:
		if not spec.has("legs"):
			return spec.head.size.y / 2.0
		var middle: float = (spec.body.size.y - 1.0) / 2.0
		var long: float = leg_length(spec)
		var wanted := -INF
		var reached := INF
		for leg: Dictionary in spec.legs:
			var hip: float = leg.hip.y - middle
			wanted = maxf(wanted, hip + absf(leg.foot.y - leg.hip.y))
			reached = minf(reached, hip + sqrt((Walk.AT_EASE * long) ** 2 - beside(leg, long) ** 2))
		return maxf(spec.body.size.y / 2.0, minf(wanted, reached))

	static func leg_length(spec: Dictionary) -> float:
		return spec.head.front.distance_to(spec.head.back) + spec.tail.front.distance_to(spec.tail.back)

	static func beside(leg: Dictionary, long: float) -> float:
		return clampf(leg.foot.x - leg.hip.x, -SPREAD * long, SPREAD * long)

## What of a side room can be stood on. pass_at: "walk", "block" or "platform" of a cell; rows: how many the room has.
class Ground:
	var cell: float
	var _rows: int
	var _pass_at: Callable

	func _init(size: float, rows: int, pass_at: Callable) -> void:
		cell = size
		_rows = rows
		_pass_at = pass_at

	func blocks(at: Vector2) -> bool:
		return _pass_at.call(Vector2i((at / cell).floor())) == "block"

	## The top of what is stood on in this column, coming from a floor at y: up a block, on the level or down. INF without one.
	func beside(column: int, y: float, climb: float) -> float:
		var row := roundi(y / cell)
		if _pass_at.call(Vector2i(column, row - 1)) == "block":
			while _pass_at.call(Vector2i(column, row - 1)) == "block":
				row -= 1
				if y - row * cell > climb:
					return INF
			return row * cell
		return _down(column, row)

	func _down(column: int, row: int) -> float:
		for down in range(row, _rows):
			if _pass_at.call(Vector2i(column, down)) != "walk":
				return down * cell
		return INF

	## The first floor at or below a point, as wide as side_body.gd stands.
	func under(at: Vector2) -> float:
		var row := ceili(at.y / cell - 0.01)
		var top := INF
		for column: int in columns(at.x):
			if column == floori(at.x / cell) or _pass_at.call(Vector2i(column, row - 1)) != "block": # A wall beside it is no floor.
				top = minf(top, _down(column, row))
		return top

	func columns(x: float) -> Array:
		return range(floori(x / cell - 0.25), floori(x / cell + 0.2499) + 1)

	## The column that holds a body here, its own one first; -1 in the air.
	func holds(at: Vector2) -> int:
		var own := floori(at.x / cell)
		for column: int in [own] + columns(at.x):
			if absf(beside(column, at.y, 0.0) - at.y) < 0.5:
				return column
		return -1

	## How far one can go along this height from x to to_x before a wall.
	func along(x: float, to_x: float, y: float) -> float:
		var row := floori((y - 0.01) / cell)
		var column := floori(x / cell)
		var last := floori(to_x / cell)
		while column != last:
			var next := column + signi(last - column)
			if _pass_at.call(Vector2i(next, row)) == "block":
				return edge(column, next)
			column = next
		return to_x

	## Where a foot stops in this column on the way to the next one.
	func edge(column: int, next: int) -> float:
		return (column + 1) * cell - INSET if next > column else column * cell + INSET

	## Up out of the blocks.
	func out(at: Vector2) -> Vector2:
		var spot := Vector2i((at / cell).floor())
		while _pass_at.call(spot) == "block" and spot.y > 0:
			at.y = spot.y * cell
			spot.y -= 1
		return at

## What both have: the picture that can be hit, over the floor point the game moves.
class Mover extends Node2D:
	var spec: Dictionary
	## Where the enemy can be hit when it looks right, from the floor point in px of the room; combat.gd mirrors it.
	var box: Rect2
	## The body's or the head's picture as it was drawn, unseen, on the floor point: it holds the shadow and the status.
	var stand := Sprite2D.new()
	## The same picture as it is drawn, its origin at its middle: turned, and mirrored by scale.y −1.
	var front := Sprite2D.new()
	## How far its middle and its top are over the floor point, in px of the room.
	var rise := 0.0
	var reach := 0.0
	var flies := false

	var _room: Node2D
	var _actor: Node2D
	var _scale := 1.0
	var _side := 1.0 # 1 looks right, −1 left.
	var _seen := Vector2.ZERO # Where the enemy was when follow() last looked.
	var _ground: Ground
	var _pieces: Array[Sprite2D] = []
	var _dirty := true
	var _skin: Material

	func start(room: Node2D, sprite: Sprite2D, actor: Node2D, found: Dictionary, textures: Dictionary, hit: Array, left: bool) -> void:
		process_priority = 50 # After the fight moved the enemy, before status_look.gd.
		spec = found
		_room = room
		_actor = actor
		_scale = sprite.scale.x
		_side = -1.0 if left else 1.0
		_ground = Ground.new(room.tile_size, room.size.y, _pass)
		rise = Shape.rise_of(spec) * _scale
		var texture: Texture2D = textures.body if spec.has("legs") else textures.head
		var size := texture.get_size()
		var middle := size / 2.0
		box = Rect2(-middle, size) if hit.is_empty() else Rect2(hit[0], hit[1], hit[2] - hit[0], hit[3] - hit[1])
		box = Rect2(box.position * _scale - Vector2(0, rise), box.size * _scale)
		var image := texture.get_image()
		if image.is_compressed():
			image.decompress()
		reach = rise + (middle.y - image.get_used_rect().position.y) * _scale
		stand.centered = false
		stand.texture = texture
		stand.texture_filter = sprite.texture_filter
		stand.region_enabled = true
		stand.region_rect = Rect2(Vector2.ZERO, size)
		stand.self_modulate.a = 0.0
		stand.offset = -middle - Vector2(0, rise / _scale)
		front.texture = texture
		front.use_parent_material = true # The colours of a status.
		_dress(textures)
		add_child(stand)
		sprite.self_modulate.a = 0.0 # Its own sheet keeps the time and the sounds of its motions, unseen.
		var parts: Array = [front]
		parts.append_array(_pieces)
		sprite.set_meta(&"workbench_parts", parts) # What a flash paints and a trail of copies shows (screen_feel.gd, workbench_play.gd).
		sprite.add_child(self)
		reset()

	## The room's sides are walls; above and below it is open air (side_body.gd).
	func _pass(cell: Vector2i) -> String:
		if cell.x < 0 or cell.x >= _room.size.x:
			return "block"
		return "walk" if cell.y < 0 or cell.y >= _room.size.y else _room.pass_at(cell)

	func _piece(title: String, texture: Texture2D, near: Vector2) -> Sprite2D:
		var piece := Sprite2D.new()
		piece.name = title
		piece.texture = texture
		piece.centered = false
		piece.offset = -near
		_pieces.append(piece)
		stand.add_child(piece)
		return piece

	## How far the enemy went since the last call of follow.
	func moved() -> Vector2:
		return _actor.position - _seen

	## Where it looks, 0 to the right.
	func look() -> float:
		return front.rotation

	func _process(_delta: float) -> void:
		if stand.material != _skin:
			_skin = stand.material
			for piece in _pieces:
				piece.material = _skin
		if _dirty:
			_dirty = false
			stand.flip_h = _side < 0.0
			_place()

	func _dress(_textures: Dictionary) -> void: pass
	func reset() -> void: pass
	func follow(_walked: bool) -> void: pass
	func tick(_way: Vector2, _delta: float, _on_floor: bool, _velocity: Vector2) -> void: pass
	func _place() -> void: pass

## One on legs. The left leg of each pair is behind the body, the right one before it, whichever way it looks.
class Walker extends Mover:
	var _gait: Gait
	var _walked := 0.0 # What it walked by itself since the last tick.
	var _uppers: Array[Sprite2D] = []
	var _lowers: Array[Sprite2D] = []

	func _dress(textures: Dictionary) -> void:
		name = "Walker"
		front.name = "Body"
		_gait = Gait.new(spec, _scale, _ground)
		_uppers.resize(spec.count)
		_lowers.resize(spec.count)
		var half := Vector2(0.5, 0.5)
		for near in 2:
			for i in range(near, spec.count, 2):
				_lowers[i] = _piece("Lower%d" % (i + 1), textures.tail, spec.tail.front + half)
				_uppers[i] = _piece("Upper%d" % (i + 1), textures.head, spec.head.front + half)
				if near == 0:
					_lowers[i].self_modulate = FAR_SHADE
					_uppers[i].self_modulate = FAR_SHADE
			if near == 0:
				stand.add_child(front)

	func reset() -> void:
		_seen = _actor.position
		_walked = 0.0
		_gait.reset(_seen, _side, flies)
		_dirty = true

	## Takes in how the enemy moved since the last call: only its own steps are walked, a push leaves the feet behind.
	func follow(walked: bool) -> void:
		if walked:
			_walked += moved().x
		_seen = _actor.position

	func tick(way: Vector2, delta: float, on_floor: bool, velocity: Vector2) -> void:
		_dirty = _gait.tick(_actor.position, _walked, way.x, on_floor, velocity, delta) or _dirty
		_side = _gait.side
		_walked = 0.0

	func _place() -> void:
		var at := _gait.at
		front.position = (_gait.middle() - at) / _scale
		front.rotation = _gait.lean + (PI if _side < 0.0 else 0.0)
		front.scale.y = _side
		for i in spec.count:
			var leg := _gait.leg(i)
			_join(_uppers[i], spec.head, leg.hip - at, leg.knee - at, leg.side)
			_join(_lowers[i], spec.tail, leg.knee - at, leg.foot - at, leg.side)

	## Lays a leg's picture from one joint to the other, in px of the room from the floor point.
	func _join(piece: Sprite2D, part: Dictionary, near: Vector2, far: Vector2, side: float) -> void:
		var drawn: Vector2 = part.back - part.front
		var line := far - near
		var along := line.length() / (drawn.length() * _scale)
		piece.transform = Transform2D(line.angle(), near / _scale) * Transform2D(Vector2(along, 0), Vector2(0, side), Vector2.ZERO) * Transform2D(-drawn.angle(), Vector2.ZERO)

## Where the body and its feet are, in px of the room, and how they go on from tick to tick. Nothing in it is drawn.
class Gait:
	var at := Vector2.ZERO # The floor point.
	var side := 1.0
	var lean := 0.0
	var dip := 0.0 # How far the body is down in its knees.
	var load := 0.0 # The weight on the planted legs while walking.
	var air := false
	var feet := PackedVector2Array() # On what they stand on, also while they are lifted; in the air where they hang.
	var group := 0 # The one that steps, or stepped last.
	var gone := 0.0 # The part of that step made.
	var stepping := false
	var stride := 0.0
	var limit := 0.0 # The longest stride every leg can take.
	var rise := 0.0
	var upper := 0.0
	var lower := 0.0

	var _first := false # The first step from standing is half as long.
	var _step_side := 1.0 # Which way it looked when this group began its step.
	var _fall := 0.0 # How fast it last fell.
	var _scale := 1.0
	var _low := 0.0 # How far down the body can go.
	var _from_above := false
	var _stagger := 0.0
	var _ground: Ground
	var _hips := PackedVector2Array() # From the body's middle, looking right.
	var _homes := PackedFloat32Array() # Where the feet stand at rest, beside the floor point.
	var _bends: Array[float] = []

	func _init(spec: Dictionary, scale: float, ground: Ground) -> void:
		_scale = scale
		_ground = ground
		upper = spec.head.front.distance_to(spec.head.back) * scale
		lower = spec.tail.front.distance_to(spec.tail.back) * scale
		rise = Shape.rise_of(spec) * scale
		_low = minf(MAX_DIP * rise, rise - spec.body.size.y / 2.0 * scale)
		var middle: Vector2 = spec.body.size / 2.0 - Vector2(0.5, 0.5)
		_from_above = spec.legs.any(func(one: Dictionary) -> bool: return one.foot.y < one.hip.y)
		_stagger = STAGGER if spec.count >= 6 and not _from_above else 0.0
		limit = INF
		for i: int in spec.count:
			var one: Dictionary = spec.legs[i]
			var hip: Vector2 = (one.hip - middle) * scale
			var beside := Shape.beside(one, Shape.leg_length(spec)) * scale
			var out := -1.0 if beside < 0.0 else 1.0
			if _from_above: # The far one nearer to the body's middle, or it would be hidden behind the near one.
				var apart := APART * (upper + lower)
				if beside == 0.0:
					beside = apart / 2.0 * (1.0 if i % 2 else -1.0)
				elif i % 2 == 0:
					beside -= out * apart
			limit = minf(limit, 4.0 * (sqrt(maxf(0.0, (upper + lower) ** 2 - (rise - hip.y) ** 2)) - absf(beside)))
			_hips.append(hip)
			_homes.append(hip.x + beside)
			# Legs drawn to both sides of the body are folded down, their knees out over the floor.
			_bends.append(float(one.bend) if not _from_above else -out)
		limit = maxf(limit, 0.0)
		stride = minf(spec.stride * scale, limit)

	func reset(to: Vector2, look: float, flies := false) -> void:
		at = to
		side = look
		lean = 0.0
		dip = 0.0
		load = 0.0
		group = 0
		gone = 0.0
		stepping = false
		_first = false
		_step_side = side
		_fall = 0.0
		air = flies or _ground.holds(to) < 0
		feet.clear()
		for i in _homes.size():
			var x := to.x + _homes[i] * side
			feet.append(Vector2(_ground.along(to.x, x, to.y), to.y - (FOLD * rise if flies else 0.0)) if air else _stand(i, x, to))

	static func group_of(i: int) -> int:
		return Walk.Gait.group_of(i)

	func middle() -> Vector2:
		return at + Vector2(0, minf(_low, dip + load) - rise)

	func _hip(i: int) -> Vector2:
		return middle() + Vector2(_hips[i].x * side, _hips[i].y).rotated(lean)

	## Where foot i comes to stand on the way from the body to x: over steps it can take, short of walls, edges and what
	## the leg does not reach.
	func _stand(i: int, x: float, body: Vector2, posed := false) -> Vector2:
		var column := _ground.holds(body)
		if column < 0:
			return Vector2(x, body.y)
		var long := upper + lower
		var hip := _hip(i) if posed else body + Vector2(_hips[i].x * side, _hips[i].y - rise)
		var y := body.y
		var near := clampf(body.x, column * _ground.cell + INSET, (column + 1) * _ground.cell - INSET)
		var last := floori(x / _ground.cell)
		while column != last:
			var next := column + signi(last - column)
			var top := _ground.beside(next, y, CLIMB * rise - (body.y - y))
			var first := Vector2(maxi(column, next) * _ground.cell + (0.0 if next > column else -0.01), top)
			if top == INF or hip.distance_to(first) > long:
				return Vector2(_ground.edge(column, next), y)
			column = next
			y = top
			near = first.x
		var wide := sqrt(maxf(0.0, long ** 2 - (y - hip.y) ** 2))
		var reached := clampf(x, hip.x - wide, hip.x + wide)
		return Vector2(x if reached == x else clampf(reached, minf(near, x), maxf(near, x)), y)

	## to: where the floor point is now. walk: how far of that it walked by itself. face: the side it looks to when it did
	## not walk. False when nothing changed.
	func tick(to: Vector2, walk: float, face: float, on_floor: bool, velocity: Vector2, delta: float) -> bool:
		var before := [at, side, lean, dip, load, stepping]
		var way := walk if walk != 0.0 else face
		if way * side < 0.0:
			_turn()
		if not on_floor:
			_hang(to, velocity, delta)
			return true
		if air:
			_land(to)
		_step(Vector2(at.x, to.y), to, walk, delta)
		at = to
		_ease_lean(_slope(), delta)
		dip = move_toward(dip, 0.0, maxf(dip * LEAN_EASE * delta, 0.01))
		var compression := minf(_low, minf(LOAD * _scale, stride / 10.0))
		load = compression * sin(PI * gone) ** 2 if walk != 0.0 else move_toward(load, 0.0, compression * delta / Walk.SETTLE_SECONDS)
		if walk != 0.0 and side != _step_side:
			# Until the turning step lands, give the planted feet just enough reach to stay where they are.
			var needed := 0.0
			for i in feet.size():
				if swings(i):
					continue
				var line := feet[i] - _hip(i)
				var high := sqrt(maxf(0.0, (upper + lower) ** 2 - line.x ** 2))
				needed = maxf(needed, line.y - high)
			load = minf(load + needed, compression)
		_draw_in()
		return stepping or before != [at, side, lean, dip, load, stepping]

	## Mirrored on the spot. The feet stay where they are: the front pairs take over those of the back ones.
	func _turn() -> void:
		side = -side
		var count := feet.size()
		for i in count / 2 if count > 2 else 0:
			var other := count - 2 - i / 2 * 2 + i % 2
			if i < other:
				var foot := feet[i]
				feet[i] = feet[other]
				feet[other] = foot
		if count % 4 == 0:
			group = 1 - group

	func _step(from: Vector2, to: Vector2, walk: float, delta: float) -> void:
		var walks := walk != 0.0
		var half := maxf(maxf(stride / 2.0, minf(absf(walk) / delta * Walk.SWING_SECONDS, limit / 2.0)), 2.0 * _scale)
		var lead := signf(walk) * half / 2.0
		var left := absf(walk) / half if walks else delta / Walk.SETTLE_SECONDS
		var whole := left
		while left > 0.0:
			var before := from.lerp(to, 1.0 - left / whole)
			if not stepping and not _lift(before, lead, walks):
				return
			var rate := 2.0 if _first else 1.0
			var part := minf(1.0 - gone, left * rate)
			left -= part / rate
			if left < Walk.TINY:
				left = 0.0
			var body := from.lerp(to, 1.0 - left / whole)
			var lands := gone + part >= 1.0 - Walk.NEARLY
			var after := 1.0 if lands else gone + part
			for i in feet.size():
				if group_of(i) != group:
					continue
				var delay := _delay(i)
				var end := 1.0 - _stagger + delay
				if gone >= end or after <= delay:
					continue
				var sample := before.lerp(body, clampf((minf(after, end) - gone) / part, 0.0, 1.0))
				var goal := _goal(i, sample, lead)
				var a := _advance(gone, delay, end)
				var b := _advance(after, delay, end)
				feet[i] = goal if after >= end else feet[i].lerp(goal, (b - a) / (1.0 - a))
			gone += part
			if lands:
				gone = 0.0
				_first = false
				stepping = walks
				_step_side = side
				if walks:
					group = 1 - group

	func _goal(i: int, body: Vector2, lead: float) -> Vector2:
		return _stand(i, body.x + _homes[i] * side + lead, body)

	func _delay(i: int) -> float:
		var last: int = feet.size() / 2 - 1
		if last < 2:
			return 0.0
		var pair: int = i / 2
		return _stagger * (pair if side == _step_side else last - pair) / last

	func _advance(part: float, start: float, end: float) -> float:
		var u := clampf((part - start) / (end - start), 0.0, 1.0)
		return u * u * (3.0 - 2.0 * u)

	func swings(i: int) -> bool:
		var delay := _delay(i)
		return stepping and group_of(i) == group and gone >= delay and gone < 1.0 - _stagger + delay

	## Picks the group to step next; false when all stand well.
	func _lift(body: Vector2, lead: float, walks: bool) -> bool:
		var off := [0.0, 0.0]
		for i in feet.size():
			off[group_of(i)] = maxf(off[group_of(i)], feet[i].distance_to(_goal(i, body, lead)))
		if walks:
			group = 1 if off[1] > off[0] + Walk.NEARLY else 0
		else:
			var enough := maxf(_scale, stride / 8.0)
			if off[1 - group] > enough:
				group = 1 - group
			elif off[group] <= enough:
				return false
		gone = 0.0
		stepping = true
		_first = walks
		_step_side = side
		return true

	## A foot no leg can reach any more slides along behind the body.
	func _draw_in() -> void:
		for i in feet.size():
			var hip := _hip(i)
			if feet[i].distance_to(hip) <= upper + lower:
				continue
			var wide := sqrt(maxf(0.0, (upper + lower) ** 2 - (feet[i].y - hip.y) ** 2))
			feet[i] = _stand(i, clampf(feet[i].x, hip.x - wide, hip.x + wide), at, true)

	## In the air the feet hang from the body: down to the floor point in a fall, drawn up while it flies or rises.
	func _hang(to: Vector2, velocity: Vector2, delta: float) -> void:
		var speed := (to.x - at.x) / delta
		var drop := 0.0 if velocity.y > 0.0 else -FOLD * rise
		for i in feet.size():
			var goal := to + Vector2(_homes[i] * side - clampf(speed * TRAIL, -FOLD * rise, FOLD * rise), drop)
			var foot := (feet[i] + to - at).lerp(goal, minf(1.0, HANG_EASE * delta))
			feet[i] = Vector2(_ground.along(to.x, foot.x, foot.y), foot.y)
		at = to
		air = true
		stepping = false
		gone = 0.0
		_fall = velocity.y
		_ease_lean(side * clampf(velocity.y / FALL_SPEED, -1.0, 1.0) * FALL_LEAN, delta)
		dip = 0.0
		load = 0.0

	func _land(to: Vector2) -> void:
		air = false
		for i in feet.size():
			feet[i] = _stand(i, feet[i].x, to)
		dip = clampf(_fall * DIP, 0.0, _low)

	## How the floor under the resting feet lies, by least squares.
	func _slope() -> float:
		var spots := PackedVector2Array()
		var mean := Vector2.ZERO
		for i in _homes.size():
			spots.append(_goal(i, at, 0.0) - at)
			mean += spots[i] / _homes.size()
		var across := 0.0
		var wide := 0.0
		for spot in spots:
			across += (spot.x - mean.x) * (spot.y - mean.y)
			wide += (spot.x - mean.x) ** 2
		return clampf(atan(across / wide), -FLOOR_LEAN, FLOOR_LEAN) if wide > _scale ** 2 else 0.0

	func _ease_lean(goal: float, delta: float) -> void:
		lean = goal if absf(goal - lean) < 0.001 else lerpf(lean, goal, minf(1.0, LEAN_EASE * delta))

	## Leg i as it is drawn: its hip, knee and foot, and the side its picture is mirrored to.
	func leg(i: int) -> Dictionary:
		var hip := _hip(i)
		var joints := _joints(i, hip)
		var knee := joints[0]
		if not _from_above and i % 2 == 0:
			var near := _joints(i + 1, _hip(i + 1))[0]
			knee.x -= side * maxf(0.0, KNEE_GAP * _scale - knee.distance_to(near)) / 2.0
		return {"hip": hip, "knee": knee, "foot": joints[1], "side": _bends[i] * side}

	func _joints(i: int, hip: Vector2) -> PackedVector2Array:
		var foot := feet[i]
		if swings(i):
			var u := (gone - _delay(i)) / (1.0 - _stagger)
			foot = _ground.out(foot - Vector2(0, LIFT * stride * sin(PI * u) ** 2))
		return Walk.bend(hip, foot, upper, lower, _bends[i] * side)

## A snake. The way it went lies on the floor; the body follows it, and what has no floor under it comes down.
class Slither extends Mover:
	var _way: Way
	var _bodies: Array[Sprite2D] = []
	var _tail: Sprite2D
	var _flips := PackedFloat32Array() # The side each body piece and the tail is mirrored to.

	func _dress(textures: Dictionary) -> void:
		name = "Snake"
		front.name = "Head"
		_way = Way.new(spec, _scale, _ground, flies)
		_tail = _piece("Tail", textures.tail, Vector2(spec.tail.front.x / 2.0, spec.tail.front.y))
		_bodies.resize(spec.count)
		for i in range(spec.count - 1, -1, -1): # The one nearer the head is over the other.
			_bodies[i] = _piece("Body%d" % (i + 1), textures.body, (spec.body.front + spec.body.back) / 2.0)
		stand.add_child(front)

	func reset() -> void:
		_seen = _actor.position
		_way.reset(_seen, _side)
		_flips.resize(spec.count + 1)
		_flips.fill(_side)
		_dirty = true

	## Takes in how the enemy moved since the last call: its own steps lengthen the way, a push carries the way along.
	func follow(walked: bool) -> void:
		if moved() == Vector2.ZERO:
			return
		_seen = _actor.position
		_way.follow(_seen, walked)
		_dirty = true

	func tick(way: Vector2, delta: float, on_floor: bool, velocity: Vector2) -> void:
		_dirty = _way.tick(way.x, on_floor, velocity.y, delta) or _dirty
		_side = _way.side

	func _place() -> void:
		var at: Vector2 = _way.points[-1]
		var pose := _way.pose()
		front.position = Vector2(0, -rise / _scale)
		front.rotation = _way.lean + (PI if _side < 0.0 else 0.0)
		front.scale.y = _side
		for i in _bodies.size():
			var ends: Array = pose.bodies[i] if i < pose.bodies.size() else []
			_bodies[i].visible = not ends.is_empty() and ends[0].distance_to(ends[1]) >= Snake.SLIVER
			if _bodies[i].visible:
				var line: Vector2 = ends[0] - ends[1]
				_lay(_bodies[i], i, line.normalized(), line.length() / (Snake._length(spec) * _scale), (ends[0] + ends[1]) / 2.0 - at)
		_tail.visible = pose.has("tail")
		if _tail.visible:
			var way := Vector2.from_angle(pose.tail[1])
			_lay(_tail, spec.count, way, 1.0, pose.tail[0] - way * spec.tail.front.x / 2.0 * _scale - at)

	## Its back stays up; hanging straight down it keeps the side it had.
	func _lay(piece: Sprite2D, i: int, way: Vector2, long: float, middle: Vector2) -> void:
		if way.x * _flips[i] < -Walk.MIRROR:
			_flips[i] = -_flips[i]
		piece.transform = Transform2D(way * long, way.orthogonal() * -_flips[i], middle / _scale)

## The way a snake lies on, in px of the room, oldest first; the last point is the floor point of the head.
class Way:
	var points := PackedVector2Array()
	var side := 1.0
	var lean := 0.0
	var turned := INF # How far it went since it last turned round.
	var swing := INF # The same, and what it swung standing: at the neck's length the neck is behind the head.
	var grown := 0 # How many pieces behind the head had room to come out.

	var _spec: Dictionary
	var _scale := 1.0
	var _ground: Ground
	var _flies := false
	var _neck := 0.0
	var _rise := 0.0
	var _belly := 0.0 # How far the body's joints are over the floor.
	var _stepped := false
	var _loose := false # Some of it may have no floor under it.

	func _init(spec: Dictionary, scale: float, ground: Ground, flies: bool) -> void:
		_spec = spec
		_scale = scale
		_ground = ground
		_flies = flies
		_neck = Snake._neck(spec) * scale
		_rise = Shape.rise_of(spec) * scale
		_belly = (spec.body.size.y - spec.body.front.y) * scale

	## Lies straight behind the head, as far as there is room.
	func reset(to: Vector2, look: float) -> void:
		side = look
		lean = 0.0
		turned = INF
		swing = INF
		grown = 0
		_loose = false
		var lies := not _flies and _ground.holds(to) >= 0
		var back := PackedVector2Array([to])
		var length := 0.0
		while length < _needed():
			var next := to - Vector2(side * (length + 2.0), 0)
			if _ground.blocks(next - Vector2(0, 1)) or lies and _ground.holds(next) < 0:
				break
			length += 2.0
			if fmod(length, Snake.SPACING) == 0.0:
				back.append(next)
		if fmod(length, Snake.SPACING) != 0.0:
			back.append(to - Vector2(side * length, 0))
		back.reverse()
		points = back

	func _needed() -> float:
		return (_length() * _spec.count + _spec.tail.front.x * _scale + _neck) + Snake.SPARE * _ground.cell

	func _length() -> float:
		return Snake._length(_spec) * _scale

	func follow(to: Vector2, walked: bool) -> void:
		var step := to - points[-1]
		if walked and (_flies or step.x != 0.0):
			_walk(to, step)
			return
		if step.x != 0.0 or _flies:
			for i in points.size() - 1:
				var next := Vector2(_ground.along(points[i].x, points[i].x + step.x, points[i].y), points[i].y)
				if _flies and not _ground.blocks(next + Vector2(0, step.y)):
					next.y += step.y
				points[i] = next
		points[-1] = to
		_loose = not _flies

	func _walk(to: Vector2, step: Vector2) -> void:
		if absf(step.x) > Walk.MIRROR * step.length():
			_face(signf(step.x))
		turned += step.length()
		swing += step.length()
		_stepped = true
		_loose = not _flies
		if points.size() > 1:
			var line := points[-1] - points[-2]
			var along := line.normalized()
			var heading := step.normalized()
			if line.length() + step.length() <= Snake.SPACING and along.dot(heading) > 0.0 and absf(along.cross(heading)) < Snake.BEND:
				points[-1] = to
				return
		points.append(to)

	## The head is mirrored on the spot; its neck goes through under it.
	func _face(look: float) -> void:
		if look == side or look == 0.0:
			return
		side = look
		turned = 0.0
		swing = _neck - minf(swing, _neck)

	func tick(face: float, on_floor: bool, fall: float, delta: float) -> bool:
		var changed := swing < _neck
		if not _stepped:
			var before := side
			_face(signf(face))
			changed = changed or side != before
			if swing < _neck:
				swing += _neck / Snake.SWING_SECONDS * delta
		_stepped = false
		if _loose:
			_loose = _come_down(maxf(fall, SETTLE_CELLS * _ground.cell) * delta, on_floor)
			changed = true
		_cut()
		var goal := _aim(HEAD_LEAN if on_floor else HEAD_FALL)
		if absf(goal - lean) > 0.001:
			lean = lerpf(lean, goal, minf(1.0, HEAD_EASE * delta))
			return true
		return changed

	## What has no floor under it falls, not past a head that falls as well; true when something did.
	func _come_down(step: float, on_floor: bool) -> bool:
		var fell := not on_floor
		var head := points[-1].y
		for i in points.size() - 1:
			var floor_y := _ground.under(points[i])
			if floor_y - points[i].y > 0.01:
				var most := head if not on_floor and points[i].y <= head else INF
				points[i] = Vector2(points[i].x, minf(points[i].y + step, minf(floor_y, most)))
				fell = true
		return fell

	func _cut() -> void:
		var length := 0.0
		var needed := _needed()
		for i in range(points.size() - 1, 0, -1):
			length += points[i].distance_to(points[i - 1])
			if length >= needed:
				points = points.slice(i - 1)
				return

	## The lean of a head that looks along its neck's length of the way.
	func _aim(most: float) -> float:
		var ahead := points[-1] - Snake._behind(points, INF, [minf(_neck, turned)] as Array[float])[0]
		return side * clampf(atan2(ahead.y, absf(ahead.x)), -most, most) if ahead.length() > 0.001 else 0.0

	## Where every piece goes: bodies ([front joint, back joint] each) and tail ([front joint, angle]) once it is out.
	func pose() -> Dictionary:
		var length := _length()
		var count: int = _spec.count
		var total := 0.0
		for i in range(1, points.size()):
			total += points[i].distance_to(points[i - 1])
		var end: float = _neck + length * count + _spec.tail.front.x * _scale
		grown = maxi(grown, count + 1 if end <= total + 0.01 else clampi(floori((total + 0.01 - _neck) / length), 0, count))
		var asked: Array[float] = [_neck]
		for i in range(1, mini(grown, count) + 1):
			asked.append(_neck + length * i)
		asked.append(end)
		var spots := Snake._behind(points, total, asked)
		for i in spots.size():
			spots[i].y -= _belly
		var joint: Vector2 = (_spec.head.back - _spec.head.size / 2.0) * _scale
		joint.x *= side * (minf(swing / _neck, 1.0) * 2.0 - 1.0)
		spots[0] = points[-1] - Vector2(0, _rise) + joint.rotated(lean)
		var result := {"bodies": []}
		for i in mini(grown, count):
			var to_next := spots[i + 1] - spots[i]
			# Drawn in, never stretched: first down to its floor, the rest of it along. One that flies has none.
			if _flies:
				to_next = to_next.limit_length(length)
			elif to_next.length() > length:
				to_next.y = clampf(to_next.y, -length, length)
				to_next.x = signf(to_next.x) * sqrt(length ** 2 - to_next.y ** 2)
			spots[i + 1] = spots[i] + to_next
			result.bodies.append([spots[i], spots[i + 1]])
		if grown > count:
			result.tail = [spots[count], (spots[count] - spots[count + 1]).angle()]
		return result
