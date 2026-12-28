extends Node2D
## An enemy that walks on legs of its own (asset.json trail, kind walk; character_settings.gd trail): the body's middle is
## where it stands, the feet stay where they were set down, and the legs bend between the two. The legs step in two
## groups, by how far it walked; standing or pushed, they step back under the body one group after the other.
## One picture of the body turns with the way it goes, and is mirrored when it looks left, so that its lit side stays up.
## In a quarter room it walks on the floor's own plane, where the drawn y counts double, and is drawn from there: the body
## stands above its feet and leans half as far as its way does, the legs nearer to the eye are over it, and every foot
## stands on the height of its own floor.
## top_fight.gd says how the enemy moved (follow) and lets it step once a tick (tick). The app's preview steps with the
## same numbers (app/tests/fixtures/walk-poses.json, walk-poses-quarter.json).

const FILES := {"head": "trail-head.png", "body": "trail-body.png", "tail": "trail-tail.png"} # Upper leg, body, lower leg.
const COUNTS := [2, 4, 6, 8]
const MAX_EDGE := 512
const MAX_AT := 1024
const MAX_STRIDE := 256
const EASE := 12.0 # How much of the turn that is left it makes in a second.
const TURN := 9.4248 # And at most this many radians a second (540°).
const MIRROR := 0.17 # The cosine past straight up or down at which the picture is mirrored, so that it does not flicker there.
const SWING_SECONDS := 0.08 # A foot is not set down sooner than this; a faster body takes longer strides.
const SETTLE_SECONDS := 0.12 # A step of one that stands.
const AT_EASE := 0.95 # Of a leg's length: no foot stands farther from its hip than this at rest.
const AT_EASE_QUARTER := 0.85 # Legs that were painted for a view from above would have no reach left to step with.
const LIFT := 0.06
const LIFT_QUARTER := 0.2165
const STAGGER := 0.18
const LIFT_PEAK := 0.42
const BODY_MAX := 1.75
const BODY_RAMP := 0.1
const QUARTER := 0.5 # How high a quarter room draws a length that goes up the screen.
const LEAN := 0.5 # Of its way's slope on the screen the body leans this much, up to
const STEEP := PI / 4.0 # this slope. From there on it catches up, so that it is mirrored straight up or down without a jump.
const NEARER := 1.0 # A leg this far in front of the body, in px of the floor, is drawn over it.
const REACH_STEP := 4.0 # How finely the floor is followed out to a foot, in px of the room.
const TINY := 1e-9
const NEARLY := 0.001 # Rounding must not decide when a foot lands or which group goes first: the preview rounds otherwise.

var spec: Dictionary
## Where the enemy can be hit, from where it stands in px of the room; it does not turn.
var box: Rect2
## The body's picture as it was drawn, unseen: it holds the shadow and the status, which do not turn.
var stand := Sprite2D.new()
## The body as it is drawn, its origin at its middle: turned, and mirrored by scale.y −1.
var front := Sprite2D.new()
## How far the painted body reaches from where the enemy stands, in px of the room.
var reach := 0.0
## How far the body's middle is drawn above the floor it stands on, in a quarter room.
var rise := 0.0

var _room: Node2D
var _actor: Node2D
var _tall := 1.0 # QUARTER in a quarter room.
var _order: Array = [] # Of the legs, as they are drawn there.
var _scale := 1.0
var _body_rest := Vector2.ZERO
var _left := false
var _gait: Gait
var _walked := Vector2.ZERO # What it walked by itself since the last tick.
var _seen := Vector2.INF # Where the enemy was when follow() last looked.
var _dirty := true
var _uppers: Array[Sprite2D] = []
var _lowers: Array[Sprite2D] = []
var _skin: Material

## asset.json trail when it can be used, {} otherwise.
static func read(raw: Variant) -> Dictionary:
	if not raw is Dictionary or raw.size() != 7 or raw.get("kind") != "walk" or not _whole(raw.get("count"), 2, 8) or int(raw.count) not in COUNTS:
		return {}
	if not _whole(raw.get("stride"), 1, MAX_STRIDE):
		return {}
	var result := {"count": int(raw.count), "stride": int(raw.stride), "legs": []}
	for name: String in FILES:
		var part: Variant = raw.get(name)
		var points: Array = [] if name == "body" else ["front", "back"]
		if not part is Dictionary or part.size() != points.size() + 2 or not _whole(part.get("width"), 1, MAX_EDGE) or not _whole(part.get("height"), 1, MAX_EDGE):
			return {}
		var own := {"size": Vector2(part.width, part.height)}
		for point: String in points:
			if not _inside(part.get(point), own.size):
				return {}
			own[point] = Vector2(part[point][0], part[point][1])
		if not points.is_empty() and own.front == own.back:
			return {}
		result[name] = own
	if not raw.get("legs") is Array or raw.legs.size() != result.count:
		return {}
	for leg: Variant in raw.legs:
		if not leg is Dictionary or leg.size() != 3 or not _inside(leg.get("hip"), result.body.size) or not _spot(leg.get("foot"), -MAX_AT, MAX_AT) \
				or not (_whole(leg.get("bend"), 1, 1) or _whole(leg.get("bend"), -1, -1)):
			return {}
		result.legs.append({"hip": Vector2(leg.hip[0], leg.hip[1]), "foot": Vector2(leg.foot[0], leg.foot[1]), "bend": int(leg.bend)})
	return result

static func _whole(value: Variant, low: int, high: int) -> bool:
	return (value is int or value is float) and value == floor(value) and value >= low and value <= high

static func _spot(at: Variant, low: int, high: int) -> bool:
	return at is Array and at.size() == 2 and _whole(at[0], low, high) and _whole(at[1], low, high)

static func _inside(at: Variant, size: Vector2) -> bool:
	return _spot(at, 0, MAX_EDGE) and at[0] < size.x and at[1] < size.y

## The legs of this enemy, or null when it plays as before: not turned on, or its parts cannot be read.
## actor: what the game moves, when that is not the sprite itself (a room with heights).
static func of(room: Node2D, sprite: Sprite2D, asset: Dictionary, folder: String, settings: Dictionary, left: bool, actor: Node2D = null) -> Node2D:
	var own := parts(room, asset, folder, settings)
	if own.is_empty():
		return null
	var walker := new()
	walker._setup(room, sprite, sprite if actor == null else actor, own.spec, own.textures, settings.trail.get("walkBox", []), left)
	return walker

## What it is made of: spec (read, with what a person set) and textures, or {} when it plays as before.
static func parts(room: Node2D, asset: Dictionary, folder: String, settings: Dictionary) -> Dictionary:
	var wanted: Dictionary = settings.get("trail", {})
	if not wanted.get("enabled", false) or not asset.has("trail"):
		return {}
	var found := read(asset.trail)
	var textures := {}
	for name: String in FILES if not found.is_empty() else {}:
		var texture: Texture2D = room._texture(folder.path_join(FILES[name]))
		if texture != null and texture.get_size() == found[name].size and not texture.get_image().is_invisible():
			textures[name] = room._display_texture(texture, asset.get("display") == "smooth")
	if textures.size() < FILES.size():
		push_warning("Cannot read the leg parts of %s; it is shown as before." % folder.get_file())
		return {}
	found.stride = wanted.get("stride", found.stride)
	return {"spec": found, "textures": textures}

## A leg from its hip toward a foot: [knee, foot], no longer and no shorter than it is. side: which way the knee goes,
## 1 clockwise of the way to the foot. rest: that way when the foot is at the hip.
static func bend(hip: Vector2, foot: Vector2, upper: float, lower: float, side: float, rest := Vector2.DOWN) -> PackedVector2Array:
	return Gait.bend(hip, foot, upper, lower, side, rest)

func _setup(room: Node2D, sprite: Sprite2D, actor: Node2D, found: Dictionary, textures: Dictionary, hit: Array, left: bool) -> void:
	name = "Walker"
	process_priority = 50 # After the fight moved the enemy, before status_look.gd.
	_room = room
	_actor = actor
	_tall = QUARTER if room.view == "quarter" else 1.0
	_scale = sprite.scale.x
	_left = left
	spec = found
	var size: Vector2 = spec.body.size
	var middle := size / 2.0
	box = Rect2(-middle, size) if hit.is_empty() else Rect2(hit[0], hit[1], hit[2] - hit[0], hit[3] - hit[1])
	box = Rect2(box.position * _scale, box.size * _scale)
	if _tall == 1.0:
		_gait = Gait.new(spec, _scale, func(_from: Vector2, at: Vector2) -> bool: return _room.pass_at(Vector2i((at / _room.tile_size).floor())) == "walk")
	else:
		_gait = Gait.new(spec, _scale, func(from: Vector2, at: Vector2) -> bool: return _room.can_move(_drawn(from), _drawn(at)),
			_tall, func(at: Vector2) -> float: return _room.height_at(_drawn(at)))
	rise = _gait.rise
	var image: Image = textures.body.get_image()
	if image.is_compressed():
		image.decompress()
	var painted := Rect2(image.get_used_rect())
	reach = maxf(maxf(middle.x - painted.position.x, painted.end.x - middle.x), maxf(middle.y - painted.position.y, painted.end.y - middle.y)) * _scale + rise
	for i in spec.count:
		_lowers.append(_leg("Lower%d" % (i + 1), textures.tail, spec.tail))
		_uppers.append(_leg("Upper%d" % (i + 1), textures.head, spec.head))
	# It stands on the lowest painted row, where the shadow and the status belong, or on the floor below that.
	var foot := maxf(painted.end.y - middle.y, rise / _scale)
	stand.centered = false
	stand.texture = textures.body
	stand.texture_filter = sprite.texture_filter
	stand.region_enabled = true
	stand.region_rect = Rect2(Vector2.ZERO, size)
	stand.self_modulate.a = 0.0
	stand.offset = -middle - Vector2(0, foot)
	stand.position.y = foot - rise / _scale
	front.name = "Body"
	front.texture = textures.body
	_body_rest.y = -foot
	front.position = _body_rest
	front.use_parent_material = true # The colours of a status.
	stand.add_child(front)
	add_child(stand)
	if _tall != 1.0: # Over the shadow, which is behind the stand, and on both sides of the body.
		for piece: Sprite2D in _uppers + _lowers:
			piece.reparent(stand, false)
	sprite.self_modulate.a = 0.0 # Its own sheet keeps the time and the sounds of its motions, unseen.
	var parts: Array = [front]
	parts.append_array(_uppers + _lowers)
	sprite.set_meta(&"workbench_parts", parts) # What a flash paints and a trail of copies shows (screen_feel.gd, workbench_play.gd).
	sprite.add_child(self)
	reset()

func _leg(title: String, texture: Texture2D, part: Dictionary) -> Sprite2D:
	var piece := Sprite2D.new()
	piece.name = title
	piece.texture = texture
	piece.centered = false
	piece.offset = -(part.front + Vector2(0.5, 0.5)) # It turns about its near joint.
	add_child(piece)
	return piece

## Stands anew where the enemy is, looking the way it looks.
func reset() -> void:
	_gait.reset(_flat(_actor.position), (PI if _left else 0.0) if _seen == Vector2.INF else _gait.angle)
	_seen = _actor.position
	_walked = Vector2.ZERO
	_dirty = true

## A point or a way of the room on the floor's own plane, and back.
func _flat(at: Vector2) -> Vector2:
	return Vector2(at.x, at.y / _tall)

func _drawn(at: Vector2) -> Vector2:
	return Vector2(at.x, at.y * _tall)

## How far the enemy went since the last call of follow.
func moved() -> Vector2:
	return _actor.position - _seen

## Takes in how the enemy moved since the last call: only its own steps are walked, a push leaves the feet behind.
func follow(walked: bool) -> void:
	if walked:
		_walked += moved()
	_seen = _actor.position

## Once a tick, after the enemy moved. face: where it looks when it did not walk.
func tick(face: Vector2, delta: float) -> void:
	_dirty = _gait.tick(_flat(_actor.position), _flat(_walked), _flat(face), delta) or _dirty
	_walked = Vector2.ZERO

## Where the body looks on the floor, 0 to the right.
func look() -> float:
	return _gait.angle

func _process(_delta: float) -> void:
	if stand.material != _skin:
		_skin = stand.material
		for piece: Sprite2D in _uppers + _lowers:
			piece.material = _skin
	if _dirty or _gait.at != _flat(_actor.position):
		_dirty = false
		_place()

func _place() -> void:
	var at := _flat(_actor.position)
	var from := _gait.drawn(at)
	if _tall != 1.0:
		from += stand.position * _scale # The legs are under the stand.
	front.rotation = _gait.look()
	front.scale.y = _gait.mirror
	front.position = _body_rest + _gait.offset / _scale
	for i in spec.count:
		var leg := _gait.leg(i, at)
		_join(_uppers[i], spec.head, leg.hip - from, leg.knee - from, leg.side)
		_join(_lowers[i], spec.tail, leg.knee - from, leg.foot - from, leg.side)
		if _tall != 1.0:
			var light := _gait.light(i)
			_uppers[i].self_modulate = Color(light, light, light)
			_lowers[i].self_modulate = _uppers[i].self_modulate
	if _tall != 1.0:
		_sort_legs()

## The legs behind the body, the body, and those in front of it, the farthest first.
func _sort_legs() -> void:
	var order := _gait.order()
	if order == _order:
		return
	_order = order.duplicate()
	order.reverse()
	for i: int in order: # -1 is the body. What a status puts on the stand stays over them all.
		for piece: Sprite2D in [front] if i < 0 else [_uppers[i], _lowers[i]]:
			stand.move_child(piece, 0)

## Lays a leg's picture from one joint to the other, in px of the room from the body's middle.
func _join(piece: Sprite2D, part: Dictionary, near: Vector2, far: Vector2, side: float) -> void:
	var drawn := Transform2D((part.back - part.front).angle(), Vector2.ZERO)
	var mirrored := Transform2D(Vector2.RIGHT, Vector2(0, side), Vector2.ZERO)
	piece.transform = Transform2D((far - near).angle(), near / _scale) * mirrored * drawn.affine_inverse()

## Where the body and its feet are, in px of the room, and how they go on from tick to tick. Nothing in it is drawn.
class Gait:
	var at := Vector2.ZERO
	var angle := 0.0
	var mirror := 1.0
	var feet := PackedVector2Array() # On the floor, also while they are lifted.
	var group := 0 # The one that steps, or stepped last.
	var gone := 0.0 # The part of that step made.
	var stepping := false
	var stride := 0.0
	var limit := 0.0 # The longest stride every leg can take.
	var upper := 0.0
	var lower := 0.0
	var offset := Vector2.ZERO # How far the drawn body shifts from its usual middle.

	var rise := 0.0 # How far the body's middle is drawn above where it stands.
	var slope := 0.0 # How much the floor climbs along the body, in a room with heights.

	var _tall := 1.0
	var _height: Callable
	var _first := false # The first step from standing is half as long.
	var _scale := 1.0
	var _open: Callable
	var _hips := PackedVector2Array()
	var _homes := PackedVector2Array() # Where the feet stand at rest, from the body's middle, looking right.
	var _bends: Array[float] = []
	var _hips_now := PackedVector2Array() # From the body's place on the screen, as it looks now.
	var _homes_now := PackedVector2Array() # From its place on the floor.
	var _wanted := 0.0 # The stride that was asked for.
	var _round := 0.0 # How far the feet are from the middle, on average.
	var _motion := 0.0

	## open: whether a foot gets from one point of the floor to the next. tall: how high a length up the floor is drawn.
	## height: how high the floor is at a point of it.
	func _init(spec: Dictionary, scale: float, open: Callable, tall := 1.0, height := Callable()) -> void:
		_scale = scale
		_open = open
		_tall = tall
		_height = height
		upper = spec.head.front.distance_to(spec.head.back) * scale
		lower = spec.tail.front.distance_to(spec.tail.back) * scale
		var middle: Vector2 = spec.body.size / 2.0 - Vector2(0.5, 0.5)
		limit = INF
		if tall != 1.0:
			_init_quarter(spec, middle)
			return
		for one: Dictionary in spec.legs:
			var hip: Vector2 = (one.hip - middle) * scale
			var leg: Vector2 = (one.foot - one.hip) * scale
			var way := leg.normalized() if leg != Vector2.ZERO else Vector2.DOWN
			leg = way * clampf(leg.length(), absf(upper - lower), AT_EASE * (upper + lower))
			limit = minf(limit, 4.0 * (sqrt((upper + lower) ** 2 - leg.y ** 2) - absf(leg.x)))
			_hips.append(hip)
			_homes.append(hip + leg)
			_bends.append(float(one.bend))
			_round += (hip + leg).length() / spec.count
		stride = minf(spec.stride * scale, limit)

	## The feet stand on the floor as they are painted, and the body as far above them.
	func _init_quarter(spec: Dictionary, middle: Vector2) -> void:
		var ground := 0.0
		for one: Dictionary in spec.legs:
			ground += (one.foot.y - middle.y) / spec.count
		rise = maxf(0.0, ground * _scale)
		for one: Dictionary in spec.legs:
			var home := Vector2(one.foot.x - middle.x, (one.foot.y - middle.y - ground) / _tall) * _scale
			_hips.append((one.hip - middle) * _scale)
			_homes.append(home)
			_bends.append(float(one.bend))
			_round += home.length() / spec.count
		_wanted = spec.stride * _scale

	## Where a point of the floor is drawn.
	func drawn(to: Vector2) -> Vector2:
		return Vector2(to.x, to.y * _tall - (_height.call(to) if _height.is_valid() else 0.0))

	func body_at(to: Vector2) -> Vector2:
		return drawn(to) - Vector2(0, rise) + offset

	## How the body's picture is turned.
	func look() -> float:
		if _tall == 1.0:
			return angle
		var way := atan2(_tall * sin(angle) - slope, mirror * cos(angle))
		var past := maxf(0.0, absf(way) - STEEP)
		var lean := signf(way) * (LEAN * (absf(way) - past) + past * (PI / 2.0 - LEAN * STEEP) / (PI / 2.0 - STEEP))
		return lean if mirror > 0.0 else PI - lean

	## Of the legs as they are drawn, the farthest first, with the body among them as -1.
	func order() -> Array:
		var deep := func(i: int) -> float: return snappedf(_turned(_homes[i]).y, NEARLY)
		var all := range(_homes.size())
		all.sort_custom(func(i: int, k: int) -> bool: return deep.call(i) < deep.call(k) or (deep.call(i) == deep.call(k) and i < k))
		return all.filter(func(i: int) -> bool: return deep.call(i) <= NEARER) + [-1] + all.filter(func(i: int) -> bool: return deep.call(i) > NEARER)

	func light(i: int) -> float:
		var deep := snappedf(_turned(_homes[i]).y, NEARLY)
		return 0.82 + 0.18 * clampf(1.0 + (deep - NEARER) / (8.0 * _scale), 0.0, 1.0)

	## Hips, homes and the longest stride for the way it looks now: how far a leg reaches over the floor depends on it.
	func _aim() -> void:
		if _tall == 1.0:
			return
		_hips_now.resize(_hips.size())
		_homes_now.resize(_hips.size())
		limit = INF
		var turn := look()
		var along := Vector2(cos(angle), _tall * sin(angle))
		for i in _hips.size():
			var hip := Vector2(_hips[i].x, _hips[i].y * mirror).rotated(turn) - Vector2(0, rise)
			var leg := _turned(_homes[i]) * Vector2(1, _tall) - hip
			var way := leg.normalized() if leg != Vector2.ZERO else Vector2.DOWN
			leg = way * clampf(leg.length(), absf(upper - lower), AT_EASE_QUARTER * (upper + lower))
			var over := absf(leg.dot(along))
			var square := along.length_squared()
			limit = minf(limit, 4.0 * (sqrt(over * over + square * ((upper + lower) ** 2 - leg.length_squared())) - over) / square)
			_hips_now[i] = hip
			_homes_now[i] = (hip + leg) / Vector2(1, _tall)
		stride = minf(_wanted, limit)

	func _hip(i: int, body: Vector2) -> Vector2:
		return body + _turned(_hips[i]) if _tall == 1.0 else drawn(body) + _hips_now[i]

	func _home(i: int) -> Vector2:
		return _turned(_homes[i]) if _tall == 1.0 else _homes_now[i]

	func reset(to: Vector2, look: float) -> void:
		at = to
		angle = look
		slope = 0.0
		mirror = -1.0 if cos(look) < 0.0 else 1.0
		_aim()
		group = 0
		gone = 0.0
		stepping = false
		offset = Vector2.ZERO
		_motion = 0.0
		feet.clear()
		for i in _homes.size():
			feet.append(_stand(to + _home(i), to))
		if _height.is_valid():
			_draw_in() # A stair beside it can be too low to reach.

	func _turned(local: Vector2) -> Vector2:
		return Vector2(local.x, local.y * mirror).rotated(angle)

	static func group_of(i: int) -> int:
		return (i / 2 + i % 2) % 2

	func _delay(i: int) -> float:
		return 0.0 if feet.size() < 6 else STAGGER * (1.0 - floorf(i / 2.0) / (feet.size() / 2.0 - 1.0))

	func _swing_length() -> float:
		return 1.0 if feet.size() < 6 else 1.0 - STAGGER

	static func _local_part(phase: float, delay: float, length: float) -> float:
		return clampf((phase - delay) / length, 0.0, 1.0)

	static func _smooth(u: float) -> float:
		return u * u * (3.0 - 2.0 * u)

	func _swing(i: int) -> float:
		return _local_part(gone, _delay(i), _swing_length()) if stepping and group_of(i) == group else 0.0

	func in_air(i: int) -> bool:
		var u := _swing(i)
		return u > 0.0 and u < 1.0

	## The farthest open point on the way from the body out to a foot's place: feet stay off walls, and on this side of them.
	func _stand(target: Vector2, from: Vector2) -> Vector2:
		var steps := ceili(from.distance_to(target) / REACH_STEP)
		var last := from
		for step in range(1, steps + 1):
			var next := from.lerp(target, float(step) / steps)
			if not _open.call(last, next):
				return last
			last = next
		return last

	## to: where the body is now. walk: what of that it walked by itself. face: where it looks when it did not walk.
	## False when nothing changed.
	func tick(to: Vector2, walk: Vector2, face: Vector2, delta: float) -> bool:
		var turn := _turn(walk if walk != Vector2.ZERO else face, delta)
		var climbs := _climb(delta)
		_aim()
		var walks := walk != Vector2.ZERO
		var half := maxf(maxf(stride / 2.0, minf(walk.length() / delta * SWING_SECONDS, limit / 2.0)), 2.0 * _scale)
		var direction := walk.normalized()
		var lead := direction * half / 2.0
		# Position rounding on a straight diagonal must not add walking distance.
		var round := 0.5 * _round * absf(turn) / half if absf(turn) > 0.0001 else 0.0
		var left := walk.length() / half + round
		if _tall != 1.0: # Feet painted far out go a long way round: they are not set down sooner for that.
			left = walk.length() / half + minf(round, delta / SWING_SECONDS)
		if not walks:
			left = maxf(left, delta / SETTLE_SECONDS)
		var whole := left
		var from := at
		var length := _swing_length()
		var changed := turn != 0.0 or climbs or to != from
		while left > 0.0:
			if not stepping and not _lift(from.lerp(to, 1.0 - left / whole), lead, walks):
				break
			changed = true
			var rate := 2.0 if _first else 1.0
			var part := minf(1.0 - gone, left * rate)
			left -= part / rate
			if left < TINY:
				left = 0.0
			var body := from.lerp(to, 1.0 - left / whole)
			var lands := gone + part >= 1.0 - NEARLY
			for i in feet.size():
				var delay := _delay(i)
				var end := delay + length
				if group_of(i) != group or gone >= end or gone + part <= delay:
					continue
				var touches := lands or gone + part >= end
				var sample := from.lerp(to, 1.0 - (left + maxf(0.0, gone + part - end) / rate) / whole) if touches else body
				# Aim ahead by the distance the body still walks after this foot lands.
				var goal := _goal(i, sample, lead + direction * half * (1.0 - end) / rate)
				var before := _smooth(_local_part(gone, delay, length))
				var after := _smooth(_local_part(gone + part, delay, length))
				feet[i] = goal if touches else _stand(feet[i].lerp(goal, (after - before) / (1.0 - before)), sample)
			gone += part
			if lands:
				gone = 0.0
				_first = false
				stepping = walks
				if walks:
					group = 1 - group
		at = to
		_draw_in()
		var previous := offset
		_shift_body(walks, delta)
		return changed or previous != offset

	func _shift_body(walks: bool, delta: float) -> void:
		var most := BODY_MAX * _scale
		_motion = minf(1.0, _motion + delta / BODY_RAMP) if walks else 0.0
		var across := mirror if group == 0 else -mirror
		var side := Vector2.UP if _tall != 1.0 else Vector2(-sin(angle), cos(angle)) * across
		var wanted := side * minf(stride / 10.0, most) * sin(PI * gone) ** 2 * _motion if walks else offset.move_toward(Vector2.ZERO, most * delta / SETTLE_SECONDS)
		var length := wanted.length()
		var direction := wanted.normalized()
		if length > 0.0:
			# The body can shift only as far as every leg still reaches its drawn foot.
			for i in feet.size():
				var line := _lifted_foot(i) - _hip(i, at)
				var along := line.dot(direction)
				length = minf(length, along + sqrt(maxf(0.0, (upper + lower) ** 2 - line.length_squared() + along ** 2)))
		offset = direction * maxf(0.0, length)

	## The body leans with the floor from its hind feet to its front ones. True while that changes.
	func _climb(delta: float) -> bool:
		if not _height.is_valid():
			return false
		var last := feet.size() - 2
		var long := (_homes[0].x + _homes[1].x - _homes[last].x - _homes[last + 1].x) / 2.0
		var wanted := 0.0
		if long > 1.0:
			wanted = (_height.call(feet[0]) + _height.call(feet[1]) - _height.call(feet[last]) - _height.call(feet[last + 1])) / 2.0 / long
		if absf(wanted - slope) < NEARLY:
			var settles := slope != wanted
			slope = wanted
			return settles
		slope = lerpf(slope, wanted, minf(1.0, EASE * delta))
		return true

	func _turn(way: Vector2, delta: float) -> float:
		if way == Vector2.ZERO:
			return 0.0
		var left := angle_difference(angle, way.angle())
		if absf(left) > PI - 0.01:
			left = PI # Straight back always goes round the same side.
		var turn := left if absf(left) < 0.001 else clampf(left * EASE * delta, -TURN * delta, TURN * delta)
		angle = wrapf(angle + turn, -PI, PI)
		if cos(angle) * mirror < -MIRROR:
			mirror = -mirror
			# The hips change sides, the feet on the floor do not: each pair swaps its feet, and with them the group that steps.
			for i in range(0, feet.size(), 2):
				var foot := feet[i]
				feet[i] = feet[i + 1]
				feet[i + 1] = foot
			group = 1 - group
		return turn

	func _goal(i: int, body: Vector2, lead: Vector2) -> Vector2:
		return _stand(body + _home(i) + lead, body)

	## Picks the group to step next; false when all stand well.
	func _lift(body: Vector2, lead: Vector2, walks: bool) -> bool:
		var off := [0.0, 0.0]
		for i in feet.size():
			off[group_of(i)] = maxf(off[group_of(i)], feet[i].distance_to(_goal(i, body, lead)))
		if walks:
			group = 1 if off[1] > off[0] + NEARLY else 0
		else:
			var enough := maxf(_scale, stride / 8.0)
			if off[1 - group] > enough:
				group = 1 - group
			elif off[group] <= enough:
				return false
		gone = 0.0
		stepping = true
		_first = walks
		return true

	## A foot no leg can reach any more slides along behind the body.
	func _draw_in() -> void:
		for i in feet.size():
			var hip := _hip(i, at)
			for tries in 4 if _height.is_valid() else 1: # Where it comes to stand can be higher or lower.
				var stands := drawn(feet[i])
				var leg := stands - hip
				if leg.length() <= upper + lower:
					break
				var foot := hip + leg.limit_length(upper + lower)
				if _tall != 1.0:
					foot = feet[i] + (foot - stands) / Vector2(1, _tall)
				feet[i] = foot if _open.call(feet[i], foot) else _stand(foot, at)

	func _lifted_foot(i: int) -> Vector2:
		var u := _swing(i)
		var v := 0.5 * u / LIFT_PEAK if u <= LIFT_PEAK else 0.5 + 0.5 * (u - LIFT_PEAK) / (1.0 - LIFT_PEAK)
		var foot := drawn(feet[i])
		foot.y -= 16.0 * v ** 2 * (1.0 - v) ** 2 * stride * (LIFT if _tall == 1.0 else LIFT_QUARTER)
		return foot

	## Leg i as it is drawn with the body here: its hip, knee and foot, and the side its picture is mirrored to.
	func leg(i: int, body: Vector2) -> Dictionary:
		var hip := _hip(i, body) + offset
		var foot := _lifted_foot(i)
		var side := _bends[i] * mirror
		var ends := bend(hip, foot, upper, lower, side, _turned(_homes[i] - _hips[i]).normalized() if _tall == 1.0 else Vector2.DOWN)
		return {"hip": hip, "knee": ends[0], "foot": ends[1], "side": side}

	static func bend(hip: Vector2, foot: Vector2, upper: float, lower: float, side: float, rest: Vector2) -> PackedVector2Array:
		var line := foot - hip
		var way := line.normalized() if line != Vector2.ZERO else rest
		var length := clampf(line.length(), absf(upper - lower) + 0.01, upper + lower - 0.01)
		var along := clampf((upper * upper + length * length - lower * lower) / (2.0 * upper * length), -1.0, 1.0)
		return [hip + way * upper * along + Vector2(-way.y, way.x) * side * upper * sqrt(1.0 - along * along), hip + way * length]
