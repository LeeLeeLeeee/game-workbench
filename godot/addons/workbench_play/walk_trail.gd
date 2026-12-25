extends Node2D
## An enemy that walks on legs of its own (asset.json trail, kind walk; character_settings.gd trail): the body's middle is
## where it stands, the feet stay where they were set down, and the legs bend between the two. The legs step in two
## groups, by how far it walked; standing or pushed, they step back under the body one group after the other.
## One picture of the body turns with the way it goes, and is mirrored when it looks left, so that its lit side stays up.
## top_fight.gd says how the enemy moved (follow) and lets it step once a tick (tick). The app's preview steps with the
## same numbers (app/tests/fixtures/walk-poses.json).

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
const LIFT := 0.1607 # Of a stride: a quarter of it up from the floor, seen from 50° above.
const REACH_STEP := 4.0 # How finely the floor is followed out to a foot, in px of the room.
const TINY := 1e-9
const NEARLY := 0.001 # Rounding must not decide when a foot lands or which group goes first: the preview rounds otherwise.

var spec: Dictionary
## Where the enemy can be hit, from the body's middle in px of the room; it does not turn.
var box: Rect2
## The body's picture as it was drawn, unseen: it holds the shadow and the status, which do not turn.
var stand := Sprite2D.new()
## The body as it is drawn, its origin at its middle: turned, and mirrored by scale.y −1.
var front := Sprite2D.new()
## How far the painted body reaches from its middle, in px of the room.
var reach := 0.0

var _room: Node2D
var _actor: Node2D
var _scale := 1.0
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
static func of(room: Node2D, actor: Sprite2D, asset: Dictionary, folder: String, settings: Dictionary, left: bool) -> Node2D:
	var wanted: Dictionary = settings.get("trail", {})
	if not wanted.get("enabled", false) or not asset.has("trail"):
		return null
	var found := read(asset.trail)
	var textures := {}
	for name: String in FILES if not found.is_empty() else {}:
		var texture: Texture2D = room._texture(folder.path_join(FILES[name]))
		if texture != null and texture.get_size() == found[name].size and not texture.get_image().is_invisible():
			textures[name] = texture
	if textures.size() < FILES.size():
		push_warning("Cannot read the leg parts of %s; it is shown as before." % folder.get_file())
		return null
	found.stride = wanted.get("stride", found.stride)
	var walker := new()
	walker._setup(room, actor, found, textures, wanted.get("walkBox", []), left)
	return walker

func _setup(room: Node2D, actor: Sprite2D, found: Dictionary, textures: Dictionary, hit: Array, left: bool) -> void:
	name = "Walker"
	process_priority = 50 # After the fight moved the enemy, before status_look.gd.
	_room = room
	_actor = actor
	_scale = actor.scale.x
	_left = left
	spec = found
	var size: Vector2 = spec.body.size
	var middle := size / 2.0
	box = Rect2(-middle, size) if hit.is_empty() else Rect2(hit[0], hit[1], hit[2] - hit[0], hit[3] - hit[1])
	box = Rect2(box.position * _scale, box.size * _scale)
	_gait = Gait.new(spec, _scale, func(at: Vector2) -> bool: return _room.pass_at(Vector2i((at / _room.tile_size).floor())) == "walk")
	var image: Image = textures.body.get_image()
	if image.is_compressed():
		image.decompress()
	var painted := Rect2(image.get_used_rect())
	reach = maxf(maxf(middle.x - painted.position.x, painted.end.x - middle.x), maxf(middle.y - painted.position.y, painted.end.y - middle.y)) * _scale
	for i in spec.count:
		_lowers.append(_leg("Lower%d" % (i + 1), textures.tail, spec.tail))
		_uppers.append(_leg("Upper%d" % (i + 1), textures.head, spec.head))
	# It stands on the lowest painted row, where the shadow and the status belong.
	var foot := painted.end.y - middle.y
	stand.centered = false
	stand.texture = textures.body
	stand.region_enabled = true
	stand.region_rect = Rect2(Vector2.ZERO, size)
	stand.self_modulate.a = 0.0
	stand.offset = -middle - Vector2(0, foot)
	stand.position.y = foot
	front.name = "Body"
	front.texture = textures.body
	front.position.y = -foot
	front.use_parent_material = true # The colours of a status.
	stand.add_child(front)
	add_child(stand)
	actor.self_modulate.a = 0.0 # Its own sheet keeps the time and the sounds of its motions, unseen.
	var parts: Array = [front]
	parts.append_array(_uppers + _lowers)
	actor.set_meta(&"workbench_parts", parts) # What a flash paints and a trail of copies shows (screen_feel.gd, workbench_play.gd).
	actor.add_child(self)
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
	_gait.reset(_actor.position, (PI if _left else 0.0) if _seen == Vector2.INF else _gait.angle)
	_seen = _actor.position
	_walked = Vector2.ZERO
	_dirty = true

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
	_dirty = _gait.tick(_actor.position, _walked, face, delta) or _dirty
	_walked = Vector2.ZERO

## Where the drawn body looks, 0 to the right.
func look() -> float:
	return _gait.angle

func _process(_delta: float) -> void:
	if stand.material != _skin:
		_skin = stand.material
		for piece: Sprite2D in _uppers + _lowers:
			piece.material = _skin
	if _dirty or _gait.at != _actor.position:
		_dirty = false
		_place()

func _place() -> void:
	var at := _actor.position
	front.rotation = _gait.angle
	front.scale.y = _gait.mirror
	for i in spec.count:
		var leg := _gait.leg(i, at)
		_join(_uppers[i], spec.head, leg.hip - at, leg.knee - at, leg.side)
		_join(_lowers[i], spec.tail, leg.knee - at, leg.foot - at, leg.side)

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

	var _first := false # The first step from standing is half as long.
	var _scale := 1.0
	var _open: Callable
	var _hips := PackedVector2Array()
	var _homes := PackedVector2Array() # Where the feet stand at rest, from the body's middle, looking right.
	var _bends: Array[float] = []
	var _round := 0.0 # How far the feet are from the middle, on average.

	## open: whether a foot can stand at a point of the room.
	func _init(spec: Dictionary, scale: float, open: Callable) -> void:
		_scale = scale
		_open = open
		upper = spec.head.front.distance_to(spec.head.back) * scale
		lower = spec.tail.front.distance_to(spec.tail.back) * scale
		var middle: Vector2 = spec.body.size / 2.0 - Vector2(0.5, 0.5)
		limit = INF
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

	func reset(to: Vector2, look: float) -> void:
		at = to
		angle = look
		mirror = -1.0 if cos(look) < 0.0 else 1.0
		group = 0
		gone = 0.0
		stepping = false
		feet.clear()
		for home in _homes:
			feet.append(_stand(to + _turned(home), to))

	func _turned(local: Vector2) -> Vector2:
		return Vector2(local.x, local.y * mirror).rotated(angle)

	static func group_of(i: int) -> int:
		return (i / 2 + i % 2) % 2

	## The farthest open point on the way from the body out to a foot's place: feet stay off walls, and on this side of them.
	func _stand(target: Vector2, from: Vector2) -> Vector2:
		var steps := ceili(from.distance_to(target) / REACH_STEP)
		var last := from
		for step in range(1, steps + 1):
			var next := from.lerp(target, float(step) / steps)
			if not _open.call(next):
				return last
			last = next
		return last

	## to: where the body is now. walk: what of that it walked by itself. face: where it looks when it did not walk.
	## False when nothing changed.
	func tick(to: Vector2, walk: Vector2, face: Vector2, delta: float) -> bool:
		var turn := _turn(walk if walk != Vector2.ZERO else face, delta)
		var walks := walk != Vector2.ZERO
		var half := maxf(maxf(stride / 2.0, minf(walk.length() / delta * SWING_SECONDS, limit / 2.0)), 2.0 * _scale)
		var lead := walk.normalized() * half / 2.0
		var left := (walk.length() + 0.5 * _round * absf(turn)) / half
		if not walks:
			left = maxf(left, delta / SETTLE_SECONDS)
		var whole := left
		var from := at
		var changed := turn != 0.0 or to != from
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
				if group_of(i) == group:
					var goal := _goal(i, body, lead)
					feet[i] = goal if lands else _stand(feet[i].lerp(goal, part / (1.0 - gone)), body) # Nor over a wall's corner.
			gone += part
			if lands:
				gone = 0.0
				_first = false
				stepping = walks
				if walks:
					group = 1 - group
		at = to
		_draw_in()
		return changed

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
		return _stand(body + _turned(_homes[i]) + lead, body)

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
			var hip := at + _turned(_hips[i])
			var leg := feet[i] - hip
			if leg.length() <= upper + lower:
				continue
			var foot := hip + leg.limit_length(upper + lower)
			feet[i] = foot if _open.call(foot) else _stand(foot, at)

	## Leg i as it is drawn with the body here: its hip, knee and foot, and the side its picture is mirrored to.
	func leg(i: int, body: Vector2) -> Dictionary:
		var hip := body + _turned(_hips[i])
		var foot := feet[i]
		if stepping and group_of(i) == group:
			foot.y -= LIFT * stride * sin(PI * gone)
		var line := foot - hip
		var way := line.normalized() if line != Vector2.ZERO else _turned(_homes[i] - _hips[i]).normalized()
		var length := clampf(line.length(), absf(upper - lower) + 0.01, upper + lower - 0.01)
		var along := clampf((upper * upper + length * length - lower * lower) / (2.0 * upper * length), -1.0, 1.0)
		var side := _bends[i] * mirror
		var knee := hip + way * upper * along + Vector2(-way.y, way.x) * side * upper * sqrt(1.0 - along * along)
		return {"hip": hip, "knee": knee, "foot": hip + way * length, "side": side}
