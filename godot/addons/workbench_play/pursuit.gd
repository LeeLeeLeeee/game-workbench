extends RefCounted
## One distance-sampled path per fight. Followers own places, not copies of the path.
## The lunge queue is independent: even a direct chaser can wait for its turn.
const STILL := 0.55
const DASH_MS := 160
var _path: Array[Vector2] = []
var _last_move := -INF
var _order: Array[String] = []
## How far behind the hero each place in line is, in px.
var _behind := {}
## The ring place (row, slot) each one keeps while the hero stands still and nobody joins or leaves. Row 0: none was free.
var _held := {}
var _next_turn := 0.0
var turn := ""
var targets := {}

func step(fight: Node) -> void:
	turn = ""
	targets.clear()
	if fight._down():
		_path.clear()
		_order.clear()
		return
	var hero: Vector2 = fight.player.node.position
	var side: bool = fight.room.view == "side"
	var followers: Array[Dictionary] = []
	var waiting: Array[Dictionary] = []
	var total := 0.0
	for enemy: Dictionary in fight.enemies:
		if enemy.has("flight") or enemy.has("wet_at"):
			continue
		var lunge: Dictionary = enemy.mark.get("lunge", {})
		var at: Vector2 = enemy.node.position
		if lunge.has("turnMs") and fight._clock >= _next_turn and fight._clock >= enemy.rest_until and not enemy.plays.is_empty():
			if fight._in_lunge_range(enemy, hero - at) and not fight._busy(enemy):
				waiting.append(enemy)
		if not enemy.mark.has("trailCells") or enemy.settings.get("fly", false):
			continue
		if lunge.is_empty() and not enemy.has("standin"):
			if enemy.plays.is_empty():
				continue
			var cells: float = fight.cells_between(at, hero)
			if cells > enemy.stats.sight and fight._clock >= enemy.roused_until:
				# Its own place in line can be out of its sight: it still knows whom it follows.
				if not _order.has(enemy.id) or cells > enemy.stats.sight + fight.cells_between(Vector2.ZERO, Vector2(0, _behind[enemy.id])):
					continue
				enemy.roused_until = fight._clock + 0.1
		followers.append(enemy)
		total += enemy.mark.trailCells * fight.room.tile_size
	var nearer := func(a: Dictionary, b: Dictionary) -> bool:
		return fight._flat(a.node.position - hero).length_squared() < fight._flat(b.node.position - hero).length_squared()
	waiting.sort_custom(nearer)
	for enemy in waiting:
		if fight._lunge_open(enemy, enemy.plays[0].play):
			turn = enemy.id
			break
	if followers.is_empty():
		_order.clear()
		_path.clear()
		return
	if not side or fight._body() != null and fight._body().on_floor:
		_record(hero, fight.room.tile_size, total, fight._clock, side)
	var stopped: bool = _path.is_empty() or fight._clock - _last_move >= STILL
	if stopped:
		if _path.size() > 1:
			_path.resize(1)
		_order.clear()
	followers.sort_custom(nearer)
	var joined := {}
	for enemy in followers:
		joined[enemy.id] = enemy
		if not _order.has(enemy.id):
			_order.append(enemy.id)
	_order = _order.filter(func(id: String) -> bool: return joined.has(id))
	if not stopped or _held.size() != followers.size() or not _order.all(func(id: String) -> bool: return _held.has(id)):
		_held.clear()
	var behind := 0.0
	var cursor := 0
	var length := 0.0
	var places := {}
	for id in _order:
		var enemy: Dictionary = joined[id]
		var gap: float = enemy.mark.trailCells * fight.room.tile_size
		behind += gap
		_behind[id] = behind
		while cursor + 1 < _path.size():
			var segment := _path[cursor].distance_to(_path[cursor + 1])
			if length + segment >= behind:
				break
			cursor += 1
			length += segment
		if stopped or cursor + 1 >= _path.size():
			var tile: float = fight.room.tile_size
			var place := _place(fight.room, hero if stopped else _path.back(), enemy, places, tile, _held if stopped else {})
			# Without a place, or without a lunge to cross the ring with, it comes at the hero itself.
			var arrived: bool = stopped and not enemy.mark.has("lunge") and fight._flat(enemy.node.position - hero).length() <= tile * 1.1
			if place != Vector2.INF and not arrived:
				targets[id] = place
			continue
		var point := _path[cursor].move_toward(_path[cursor + 1], behind - length)
		# A bank can disappear behind the hero. Walk only toward a still safe, newer footprint.
		var newer := cursor
		while not side and newer >= 0 and not _safe(fight.room, point):
			point = _path[newer]
			newer -= 1
		targets[id] = point if side or _safe(fight.room, point) else enemy.node.position
	# Too narrow for a ring: all come at the hero and queue as direct chasers do, instead of pushing past each other.
	if stopped and _held.values().has(Vector2i.ZERO):
		targets.clear()

func started(enemy: Dictionary, now: float) -> void:
	turn = ""
	var lunge: Dictionary = enemy.mark.lunge
	_next_turn = now + maxf(lunge.turnMs, lunge.warnMs + DASH_MS) / 1000.0

func _record(at: Vector2, tile: float, limit: float, now: float, side: bool) -> void:
	if not _path.is_empty() and (_path[0].distance_to(at) > tile * 2 or side and absf(at.y - _path[0].y) > tile * 0.5):
		_path.clear()
	if _path.is_empty():
		_path.append(at)
		_last_move = -INF
		return
	if _path[0].distance_to(at) < tile / 8:
		return
	_last_move = now
	_path.push_front(at)
	_path.resize(mini(_path.size(), ceili(limit * 8 / tile) + 2))

func _safe(room: Node, at: Vector2) -> bool:
	var cell: Vector2i = room.cell_at(at)
	return room.pass_at(cell) == "walk" and not room.hazard_at(cell)

## Use the closest free place on a ring, INF without one. Side enemies stay on their own floor.
func _place(room: Node, center: Vector2, enemy: Dictionary, taken: Dictionary, gap: float, held: Dictionary) -> Vector2:
	var side: bool = room.view == "side"
	var offset: Vector2 = enemy.node.position - center
	var scale := Vector2(1, 2) if room.view == "quarter" else Vector2.ONE
	var origin := (offset * scale).angle()
	var slots := 2 if side else 6
	var first := roundi(origin * slots / TAU)
	var radius: Vector2 = enemy.node.get_meta("foot_radius", Vector2.ZERO)
	var spot := func(key: Vector2i) -> Vector2: return center + Vector2.from_angle(key.y * TAU / slots) * gap * key.x / scale
	var open := func(point: Vector2) -> bool: return side or room.blocked_by(center, point, radius, true).is_empty()
	if held.has(enemy.id):
		if held[enemy.id].x == 0:
			return Vector2.INF
		var kept: Vector2 = spot.call(held[enemy.id])
		if not taken.has(held[enemy.id]) and open.call(kept):
			taken[held[enemy.id]] = true
			return kept
		held.erase(enemy.id)
	for row in range(1, 3 + taken.size() / slots):
		for i in slots:
			var index: int = posmod(first + ceili(i / 2.0) * (1 if i % 2 else -1), slots)
			var key := Vector2i(row, index)
			if taken.has(key):
				continue
			var point: Vector2 = spot.call(key)
			taken[key] = true # A closed one too: nobody tests it again this tick.
			if open.call(point):
				held[enemy.id] = key
				return point
	held[enemy.id] = Vector2i.ZERO
	return Vector2.INF
