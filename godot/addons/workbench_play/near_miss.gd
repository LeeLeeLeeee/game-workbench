extends RefCounted
## A pass is complete only after every box of the same body, swing or shot has left the margin.
## Combat samples in milliseconds, bodies once per physics tick. A contact cancels the whole pass.
var margin: float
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
			_sample(id, delta.length(), box.intersects(own))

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

func attack(id: int, shape: Dictionary, hurt: Dictionary, contact: bool, source: int) -> void:
	_sample("%d/%d" % [source, id], 0.0 if contact else gap(shape, hurt), contact)

func finish() -> bool:
	var passed := false
	for id: String in _last:
		if not _last[id] and not _inside.has(id):
			passed = true
	if _contact:
		for id: String in _inside:
			_inside[id] = true
	_last = _inside
	_inside = {}
	var play := passed and not _contact
	_contact = false
	return play
