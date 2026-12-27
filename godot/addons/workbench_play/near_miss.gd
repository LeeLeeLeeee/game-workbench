extends RefCounted
## A pass is complete only after every box of the same body, swing or shot has left the margin.
## Combat samples in milliseconds, bodies once per physics tick. A contact cancels the whole pass.
var margin: float
## By "<whose>/<what>", so a body, its hands and its attacks that go by together count once.
var _inside := {}
var _last := {}
var _contact := false

func _init(pixels: float) -> void:
	margin = pixels

func _sample(id: String, gap: float, contact: bool) -> void:
	if gap > margin: return
	_inside[id] = contact or _inside.get(id, false) or _last.get(id, false)
	_contact = _contact or contact

func body(id: String, boxes: Array, hero: Array) -> void:
	for box: Rect2 in boxes:
		for own: Rect2 in hero:
			var delta := (box.position - own.end).max(own.position - box.end).max(Vector2.ZERO)
			_sample(id.get_slice("-hand-", 0) + "/" + id, delta.length(), box.intersects(own))

## Shortest Euclidean distance, including a rotated melee box or a circular projectile.
static func _to_edges(p: Vector2, corners: Array) -> float:
	var best := INF
	for i in 4:
		best = minf(best, p.distance_squared_to(Geometry2D.get_closest_point_to_segment(p, corners[i], corners[(i + 1) % 4])))
	return sqrt(best)

static func _points(shape: Dictionary) -> Array:
	return shape.corners.map(func(p: Dictionary) -> Vector2: return Vector2(p.x, p.y))

static func gap(attack: Dictionary, hurt: Dictionary) -> float:
	var b := _points(hurt)
	if attack.kind == "circle":
		return _to_edges(Vector2(attack.x, attack.y), b) - float(attack.radius)
	var a := _points(attack)
	var best := INF
	for i in 4:
		best = minf(best, minf(_to_edges(a[i], b), _to_edges(b[i], a)))
	return best

func attack(id: int, shape: Dictionary, hurt: Dictionary, contact: bool, source: int, whose := "") -> void:
	_sample("%s/%d/%d" % [whose.get_slice("-hand-", 0), source, id], 0.0 if contact else gap(shape, hurt), contact)

## One that was felled did not go by.
func forget(whose: String) -> void:
	for ids: Dictionary in [_last, _inside]:
		for id: String in ids.keys():
			if id.get_slice("/", 0) == whose:
				ids.erase(id)

## open: a hit would hurt the hero now. What comes near in the safe time after a hit was not dodged.
func finish(open := true) -> bool:
	_contact = _contact or not open
	var passed := false
	for id: String in _last:
		if not _last[id] and not _inside.has(id):
			passed = true
			for other: String in _inside:
				if other.get_slice("/", 0) == id.get_slice("/", 0):
					_inside[other] = true
	if _contact:
		for id: String in _inside:
			_inside[id] = true
	_last = _inside
	_inside = {}
	var play := passed and not _contact
	_contact = false
	return play
