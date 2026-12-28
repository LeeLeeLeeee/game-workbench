extends Node2D
## A snake: the head is where the enemy stands, and the body and the tail follow the way it
## walked (asset.json trail, character_settings.gd trail). Only what the enemy walks by itself makes it go on; a push
## moves the whole body aside. The room sorts each piece by y, with the head over its own body.
## In a quarter room the way is kept on the floor's own plane, where the drawn y counts double: a piece that goes up the
## screen is drawn shorter, never thinner, lies on its own floor's height, and has its lit side up whichever way it goes.
## top_fight.gd says how the enemy moved (follow). The app's preview places the pieces with the same numbers as pose().

const FILES := {"head": "trail-head.png", "body": "trail-body.png", "tail": "trail-tail.png"}
const MIN_COUNT := 3
const MAX_COUNT := 15
const MAX_EDGE := 512
const MAX_LENGTH := 256
const SHARP := -0.5 # The cosine of a turn (120°) that the head swings round in, while it walks as far as its neck is long.
const SWING_SECONDS := 0.25 # A head that stops in such a turn ends it standing, in this long for a whole one.
const SPACING := 8.0 # The farthest two points of the way are apart, so a push can bend it round a wall.
const BEND := 0.03 # The sine of a bend that needs a point of its own.
const SPARE := 2.0 # Cells of the way kept behind the tail.
const SLIVER := 0.5 # A body piece folded shorter than this is not drawn.
const QUARTER := 0.5 # How high a quarter room draws a length that goes up the screen.
const MIRROR := 0.17 # The part of its way a piece goes back over straight up or down before its picture is mirrored.
const PUSH_RADIUS := 8.0 # As far as a push keeps the head from a wall (combat.gd).

var spec: Dictionary
## Where the enemy can be hit, from where the enemy stands in px of the room; it does not turn.
var box: Rect2
## The head's picture as it was drawn, unseen: it holds the shadow and the status, which do not turn.
var stand := Sprite2D.new()
## The head as it is drawn, its origin at its middle: what is on it turns with it (side_fight.gd, held.gd).
var front := Sprite2D.new()
## How far the painted head reaches from where the enemy stands, in px of the room.
var reach := 0.0
## How far the pieces' middle is drawn above the floor: they lie on it in a quarter room.
var rise := 0.0

var _room: Node2D
var _actor: Node2D
var _tall := 1.0 # QUARTER in a quarter room.
var _sides: Array[float] = [] # There: 1, or -1 when it is mirrored, of the head, the tail and each body piece.
var _scale := 1.0
## The way walked in px of the floor, oldest first; the last point is the head.
var _way := PackedVector2Array()
var _heading := Vector2.RIGHT
var _turned := INF # How far it walked since its last sharp turn.
var _swing := INF # The same, and what it swung standing: at the neck's length the head is round.
var _from := 0.0 # Where the head looked when that turn began.
var _stepped := false # It walked since the last tick.
var _grown := 0 # How many pieces behind the head had room to come out.
var _dirty := true
var _front := Node2D.new()
var _head := front
var _bodies: Array[Sprite2D] = []
var _tail := Sprite2D.new()
var _skin: Material

## asset.json trail when it can be used, {} otherwise.
static func read(raw: Variant) -> Dictionary:
	if not raw is Dictionary or raw.size() != 5 or raw.get("kind") != "snake" or not _whole(raw.get("count"), MIN_COUNT, MAX_COUNT):
		return {}
	var result := {"count": int(raw.count)}
	for name: String in FILES:
		var part: Variant = raw.get(name)
		var points: Array = {"head": ["back"], "body": ["front", "back"], "tail": ["front"]}[name]
		if not part is Dictionary or part.size() != points.size() + 2 or not _whole(part.get("width"), 1, MAX_EDGE) or not _whole(part.get("height"), 1, MAX_EDGE):
			return {}
		var size := Vector2(part.width, part.height)
		var own := {"size": size}
		for point: String in points:
			var at: Variant = part.get(point)
			if not at is Array or at.size() != 2 or not _whole(at[0], 0, int(size.x) - 1) or not _whole(at[1], 0, int(size.y) - 1):
				return {}
			own[point] = Vector2(at[0], at[1])
		result[name] = own
	if result.head.back.x * 2.0 >= result.head.size.x or result.tail.front.x < 1.0:
		return {} # The body has to join behind the head's middle, and the tail to have a length.
	var length: float = result.body.front.x - result.body.back.x
	return result if result.body.front.y == result.body.back.y and length >= 2.0 and length <= MAX_LENGTH else {}

static func _whole(value: Variant, low: int, high: int) -> bool:
	return (value is int or value is float) and value == floor(value) and value >= low and value <= high

## The snake of this enemy, or null when it plays as before: not turned on, or its parts cannot be read.
## actor: what the game moves, when that is not the sprite itself (a room with heights).
static func of(room: Node2D, sprite: Sprite2D, asset: Dictionary, folder: String, settings: Dictionary, left: bool, actor: Node2D = null) -> Node2D:
	var own := parts(room, asset, folder, settings)
	if own.is_empty():
		return null
	var snake := new()
	snake._setup(room, sprite, sprite if actor == null else actor, own.spec, own.textures, settings.trail.get("box", []), left)
	return snake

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
		push_warning("Cannot read the snake parts of %s; it is shown as before." % folder.get_file())
		return {}
	found.count = wanted.get("count", found.count)
	return {"spec": found, "textures": textures}

func _setup(room: Node2D, sprite: Sprite2D, actor: Node2D, found: Dictionary, textures: Dictionary, hit: Array, left: bool) -> void:
	name = "Snake"
	process_priority = 50 # After the fight moved the enemy, before status_look.gd.
	_room = room
	_actor = actor
	_tall = QUARTER if room.view == "quarter" else 1.0
	_scale = sprite.scale.x
	spec = found
	if _tall != 1.0:
		rise = spec.body.size.y / 2.0 * _scale
	var size: Vector2 = spec.head.size
	var middle := size / 2.0
	box = Rect2(-middle, size) if hit.is_empty() else Rect2(hit[0], hit[1], hit[2] - hit[0], hit[3] - hit[1])
	box = Rect2(box.position * _scale, box.size * _scale)
	stand.centered = false
	stand.texture = textures.head
	stand.texture_filter = sprite.texture_filter
	stand.region_enabled = true
	stand.region_rect = Rect2(Vector2.ZERO, size)
	stand.self_modulate.a = 0.0
	var image: Image = textures.head.get_image()
	if image.is_compressed():
		image.decompress()
	var painted := Rect2(image.get_used_rect())
	reach = maxf(maxf(middle.x - painted.position.x, painted.end.x - middle.x), maxf(middle.y - painted.position.y, painted.end.y - middle.y)) * _scale + rise
	# It stands on the lowest painted row, where the shadow and the status belong.
	var foot := maxf(painted.end.y - middle.y, rise / _scale)
	stand.offset = -middle - Vector2(0, foot)
	_head.name = "Head"
	_head.texture = textures.head
	_head.position.y = -foot
	_head.use_parent_material = true # The colours of a status.
	stand.add_child(_head)
	_front.add_child(stand)
	_tail.name = "Tail"
	_tail.texture = textures.tail
	_tail.centered = false
	_tail.offset = -Vector2(spec.tail.front.x / 2.0, spec.tail.front.y)
	add_child(_tail)
	for i in spec.count:
		var piece := Sprite2D.new()
		piece.name = "Body%d" % (i + 1)
		piece.texture = textures.body
		piece.centered = false
		piece.offset = -(spec.body.front + spec.body.back) / 2.0
		_bodies.append(piece)
	for i in range(spec.count - 1, -1, -1): # Of two at the same height the one nearer the head is over the other.
		add_child(_bodies[i])
	add_child(_front)
	y_sort_enabled = true
	var above: Node = sprite
	while above != actor: # The nodes that lift the picture onto a raised floor (map.gd).
		above.y_sort_enabled = true
		above = above.get_parent()
	actor.y_sort_enabled = true
	sprite.self_modulate.a = 0.0 # Its own sheet keeps the time and the sounds of its motions, unseen.
	var parts: Array = [_head, _tail]
	parts.append_array(_bodies)
	actor.set_meta(&"workbench_over", _front)
	sprite.set_meta(&"workbench_parts", parts) # What a flash paints and a trail of copies shows (screen_feel.gd, workbench_play.gd).
	sprite.add_child(self)
	_heading = Vector2.LEFT if left else Vector2.RIGHT
	reset()

## Forgets the way and lies straight behind the head, as far as the floor is open.
func reset() -> void:
	var at := _flat(_actor.position)
	var back := PackedVector2Array([at])
	var length := 0.0
	while length < _needed():
		var next := at - _heading * (length + 2.0)
		if not _open(next + _heading * 2.0, next, 0.0):
			break
		length += 2.0
		if fmod(length, SPACING) == 0.0:
			back.append(next)
	if fmod(length, SPACING) != 0.0:
		back.append(at - _heading * length)
	back.reverse()
	_way = back
	_turned = INF
	_swing = INF
	_grown = 0
	_sides.clear()
	_dirty = true

## A point or a way of the room on the floor's own plane, and back.
func _flat(at: Vector2) -> Vector2:
	return Vector2(at.x, at.y / _tall)

func _drawn(at: Vector2) -> Vector2:
	return Vector2(at.x, at.y * _tall)

## The way behind the head that all pieces take, and some to spare.
func _needed() -> float:
	return (_neck(spec) + _length(spec) * spec.count + spec.tail.front.x) * _scale + SPARE * _room.tile_size

## How far the enemy went since the last call.
func moved() -> Vector2:
	return _actor.position - _drawn(_way[-1])

## Once a tick: a head that stands in a sharp turn swings on, so that it does not strike looking sideways.
func rest() -> void:
	var neck := _neck(spec) * _scale
	if not _stepped and _swing < neck:
		_swing += neck / SWING_SECONDS / Engine.physics_ticks_per_second
		_dirty = true
	_stepped = false

## Takes in how the enemy moved since the last call: its own steps lengthen the way, a push carries the way along.
func follow(walked: bool) -> void:
	var step := _flat(moved())
	if step == Vector2.ZERO:
		return
	_dirty = true
	if walked:
		_walk(step)
		return
	for i in _way.size() - 1:
		_way[i] = _slide(_way[i], step)
	_way[-1] = _flat(_actor.position)

func _walk(step: Vector2) -> void:
	var heading := step.normalized()
	var neck := _neck(spec) * _scale
	var look := _look(_way, neck, _turned, _swing, _from)
	# Also back beside its body: two square turns close together make one sharp turn.
	var sharp := heading.dot(_heading) < SHARP or (_swing >= neck and heading.dot(Vector2.from_angle(look)) < SHARP)
	if sharp:
		_from = look
		_turned = 0.0
		_swing = 0.0
	_turned += step.length()
	_swing += step.length()
	_stepped = true
	_heading = heading
	if not sharp and _way.size() > 1:
		var line := _way[-1] - _way[-2]
		var along := line.normalized()
		if line.length() + step.length() <= SPACING and along.dot(heading) > 0.0 and absf(along.cross(heading)) < BEND:
			_way[-1] = _flat(_actor.position)
			return
	_way.append(_flat(_actor.position))

## A point of the way pushed along the floor, each direction on its own, up to the wall.
func _slide(from: Vector2, push: Vector2) -> Vector2:
	var radius := minf(PUSH_RADIUS, _room.tile_size / 2.0 - 1.0)
	if not _open(from, from, radius):
		radius = 0.0
	var at := from
	for axis in 2:
		var left := push[axis]
		var step := minf(PUSH_RADIUS, _room.tile_size / 2.0)
		while left != 0.0 and step >= 0.5:
			var next := at
			next[axis] += clampf(left, -step, step)
			if _open(at, next, radius):
				left -= clampf(left, -step, step)
				at = next
			else:
				step /= 2.0
	return at

## Whether a piece this wide gets from one point of the floor to the next.
func _open(from: Vector2, at: Vector2, radius: float) -> bool:
	if _tall != 1.0 and not _room.can_move(_drawn(from), _drawn(at)):
		return false
	if radius == 0.0:
		return _walkable(at)
	for side: Vector2 in [Vector2(radius, 0), Vector2(-radius, 0), Vector2(0, radius), Vector2(0, -radius)]:
		if not _walkable(at + side):
			return false
	return true

func _walkable(at: Vector2) -> bool:
	return _room.pass_at(_room.cell_at(_drawn(at)) if _tall != 1.0 else Vector2i((at / _room.tile_size).floor())) == "walk"

func _process(_delta: float) -> void:
	if stand.material != _skin:
		_skin = stand.material
		for piece: Sprite2D in _bodies + [_tail]:
			piece.material = _skin
	if not _dirty:
		return
	_dirty = false
	_place()

func _place() -> void:
	var length := 0.0
	var needed := _needed()
	for i in range(_way.size() - 1, 0, -1):
		length += _way[i].distance_to(_way[i - 1])
		if length >= needed:
			_way = _way.slice(i - 1)
			break
	var place := pose(_way, spec, _scale, _turned, _swing, _from, _grown)
	_grown = place.grown
	if _tall != 1.0:
		_place_quarter(place)
		return
	var at := _way[-1]
	_head.rotation = place.head
	# The room draws what is lower on the screen later, so the head goes just below the pieces it covers.
	var lowest := 0.0
	var near: float = (spec.head.size.length() + spec.body.size.length()) / 2.0 * _scale
	for i in _bodies.size():
		var piece := _bodies[i]
		var ends: Array = place.bodies[i] if i < place.bodies.size() else []
		piece.visible = not ends.is_empty() and ends[0].distance_to(ends[1]) >= SLIVER
		if not piece.visible:
			continue
		var line: Vector2 = ends[0] - ends[1]
		var from: Vector2 = (ends[0] + ends[1]) / 2.0 - at
		piece.transform = Transform2D(line / (_length(spec) * _scale), line.normalized().orthogonal() * -1.0, from / _scale)
		if from.length() < near:
			lowest = maxf(lowest, from.y)
	_tail.visible = place.has("tail")
	if _tail.visible:
		var way := Vector2.from_angle(place.tail[1])
		var from: Vector2 = place.tail[0] - way * spec.tail.front.x / 2.0 * _scale - at
		_tail.transform = Transform2D(place.tail[1], from / _scale)
		if from.length() < near:
			lowest = maxf(lowest, from.y)
	_front.position.y = (lowest + 0.01) / _scale if lowest > 0.0 else 0.0
	stand.position.y = -_head.position.y - _front.position.y

## The same places on the screen of a quarter room. Each piece is sorted by its own floor, and drawn above it.
func _place_quarter(place: Dictionary) -> void:
	if _sides.is_empty():
		_sides.resize(_bodies.size() + 2)
		_sides.fill(0.0)
	var height: float = _room.height_at(_actor.position)
	var origin := _actor.position - Vector2(0, height)
	var sorted: float = _actor.position.y + height * _room.HEIGHT_SORT_RATIO
	var front := _drawn(Vector2.from_angle(place.head))
	var middle := origin - Vector2(0, rise)
	_sides[0] = _side(_sides[0], front.x / front.length())
	_head.transform = Transform2D(front, front.normalized().orthogonal() * -_sides[0], _head.position)
	var neck: Vector2 = middle + _head.transform.basis_xform(spec.head.back - spec.head.size / 2.0) * _scale
	var lowest := sorted
	var near: float = (spec.head.size.length() + spec.body.size.length()) / 2.0 * _scale
	for i in _bodies.size():
		var ends: Array = place.bodies[i] if i < place.bodies.size() else []
		_bodies[i].visible = not ends.is_empty()
		if not ends.is_empty():
			var y := _lay(_bodies[i], i + 2, neck if i == 0 else _above(ends[0]), _above(ends[1]), (ends[0] + ends[1]) / 2.0, _length(spec), -(spec.body.front + spec.body.back) / 2.0, origin)
			if _bodies[i].visible and ((ends[0] + ends[1]) / 2.0).distance_to(_way[-1]) < near:
				lowest = maxf(lowest, y)
	_tail.visible = place.has("tail")
	if _tail.visible:
		var long: float = spec.tail.front.x * _scale
		var end: Vector2 = place.tail[0] - Vector2.from_angle(place.tail[1]) * long
		var y := _lay(_tail, 1, _above(place.tail[0]), _above(end), (place.tail[0] + end) / 2.0, spec.tail.front.x, -Vector2(spec.tail.front.x / 2.0, spec.tail.front.y), origin)
		if ((place.tail[0] + end) / 2.0).distance_to(_way[-1]) < near:
			lowest = maxf(lowest, y)
	_front.position.y = (lowest + (0.01 if lowest > sorted else 0.0) - origin.y) / _scale
	stand.position.y = -_head.position.y - rise / _scale - _front.position.y

## Where a point of the floor is drawn, as high as the pieces lie.
func _above(at: Vector2) -> Vector2:
	var drawn := _drawn(at)
	return drawn - Vector2(0, _room.height_at(drawn) + rise)

## Lays a picture from joint to joint and sorts it by the floor under its middle; gives that y of the room.
func _lay(piece: Sprite2D, i: int, front: Vector2, back: Vector2, middle: Vector2, length: float, offset: Vector2, origin: Vector2) -> float:
	var line := front - back
	var floor_at := _drawn(middle)
	var y: float = floor_at.y + _room.height_at(floor_at) * _room.HEIGHT_SORT_RATIO
	if line.length() < SLIVER:
		piece.visible = false
		return y
	_sides[i] = _side(_sides[i], line.x / line.length())
	var at := (front + back) / 2.0
	var place := Transform2D(line / (length * _scale), line.normalized().orthogonal() * -_sides[i], (Vector2(at.x, y) - origin) / _scale)
	piece.offset = offset + place.affine_inverse().basis_xform(Vector2(0, (at.y - y) / _scale))
	piece.transform = place
	return y

## Which way up a piece is, by how much of its way goes to the right.
static func _side(before: float, right: float) -> float:
	if before == 0.0:
		return -1.0 if right < -0.001 else 1.0 # Rounding must not decide it straight up or down.
	return -before if right * before < -MIRROR else before

## From the head's middle to where the body joins it, and one body piece from joint to joint, in px of the pictures.
static func _neck(parts: Dictionary) -> float:
	return parts.head.size.x / 2.0 - parts.head.back.x

static func _length(parts: Dictionary) -> float:
	return parts.body.front.x - parts.body.back.x

## Where the head looks: along its neck's length of the way; in a sharp turn it swings there from where it looked.
static func _look(way: PackedVector2Array, neck: float, turned: float, swing: float, from: float) -> float:
	var ahead := way[-1] - _behind(way, INF, [minf(neck, turned)] as Array[float])[0]
	var angle := ahead.angle() if ahead.length() > 0.001 else 0.0
	if swing >= neck:
		return angle
	var turn := angle_difference(from, angle)
	return from + (PI if absf(turn) > PI - 0.01 else turn) * swing / neck # Straight back always goes round the same side.

## Where every piece goes. way: the points walked, oldest first. turned: how far the head went since its last sharp turn,
## swing: that and what it swung standing, from: where it looked before.
## grown: the pieces that came out before; they stay out when a push shortens the way, folded back along it.
## Gives head (its angle), bodies ([front joint, back joint] each), tail ([front joint, angle]) once it is out, and grown.
static func pose(way: PackedVector2Array, parts: Dictionary, scale: float, turned := INF, swing := INF, from := 0.0, grown := 0) -> Dictionary:
	var neck := _neck(parts) * scale
	var length := _length(parts) * scale
	var total := 0.0
	for i in range(1, way.size()):
		total += way[i].distance_to(way[i - 1])
	var count: int = parts.count
	var end := neck + length * count + float(parts.tail.front.x) * scale
	var room := count + 1 if end <= total + 0.01 else clampi(floori((total + 0.01 - neck) / length), 0, count)
	grown = maxi(grown, room)
	var asked: Array[float] = [neck]
	for i in range(1, mini(grown, count) + 1):
		asked.append(neck + length * i)
	asked.append(end)
	var points := _behind(way, total, asked)
	var head := _look(way, neck, turned, swing, from)
	var result := {"head": head, "bodies": [], "grown": grown}
	points[0] = way[-1] + (parts.head.back - parts.head.size / 2.0).rotated(head) * scale
	for i in mini(grown, count):
		points[i + 1] = points[i] + (points[i + 1] - points[i]).limit_length(length) # Drawn in, never stretched.
		result.bodies.append([points[i], points[i + 1]])
	if grown > count:
		var joint := points[count]
		result.tail = [joint, (joint - points[count + 1]).angle()]
	return result

## The points these distances (px, rising) back along the way; past its end they come back along it.
static func _behind(way: PackedVector2Array, total: float, asked: Array[float]) -> PackedVector2Array:
	var result := PackedVector2Array()
	var i := way.size() - 1
	var gone := 0.0
	for distance in asked:
		if distance > total:
			var folded := maxf(0.0, 2.0 * total - distance)
			result.append(_behind(way, total, [folded] as Array[float])[0] if total > 0.0 else way[-1])
			continue
		while i > 0 and gone + way[i].distance_to(way[i - 1]) < distance:
			gone += way[i].distance_to(way[i - 1])
			i -= 1
		result.append(way[i] if i == 0 else way[i].move_toward(way[i - 1], distance - gone))
	return result
