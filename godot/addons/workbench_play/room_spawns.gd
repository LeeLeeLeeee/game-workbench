extends Node
## Enemies that come in one after another from a spot (map.json actors[].spawn). The spot itself shows nothing.
## A spot can also wait until enough enemies have fallen. In a game with a campfire those that fell
## stay gone; without one they all come again.

const FIRST_SECONDS := 0.8

## {mark, data, wait: seconds to the next one, gap, queue: [{asset, id}]}
const RoomLinks = preload("room_links.gd")
var _wait_for_enemies := false
var _spots: Array[Dictionary] = []
var _waves: Array[Dictionary] = []
var _next_wave := 0
var _left_limit := -1

## A character that is no longer in the game is left out, so it cannot keep a door shut.
func add(mark: Dictionary, id: String, data: Dictionary, links: Node) -> void:
	if links.task_done:
		return
	var queue: Array[Dictionary] = []
	for i in mark.spawn.list.size():
		var asset: String = mark.spawn.list[i]
		var own := "%s#%d" % [id, i + 1]
		if data.get("actorAssets", {}).has(asset) and not links.gone(own):
			queue.append({"asset": asset, "id": own, "index": i})
	_wait_for_enemies = _wait_for_enemies or mark.spawn.has("nextWhenLeft")
	_spots.append({"mark": mark, "data": data, "wait": FIRST_SECONDS, "gap": mark.spawn.gapMs / 1000.0, "queue": queue})

## A room saved by an older editor can have changed lines. Keep the independent
## queues intact until the entire schedule is known to match.
func group_waves(waits: Array) -> void:
	if _spots.is_empty():
		return
	var waves: Array[Dictionary] = []
	for ms in waits:
		waves.append({"wait": ms / 1000.0, "spots": []})
	_left_limit = _spots[0].mark.spawn.get("nextWhenLeft", -1)
	for spot in _spots:
		var spawn: Dictionary = spot.mark.spawn
		var numbers: Array = spawn.get("waveNos", [])
		if numbers.size() != spawn.list.size() or spawn.get("nextWhenLeft", -1) != _left_limit:
			return
		var previous := 0
		for n in numbers:
			if n <= previous or n > waves.size():
				return
			previous = n
		for entry in spot.queue:
			waves[numbers[entry.index] - 1].spots.append(spot)
	for wave in waves:
		if not wave.spots.is_empty():
			_waves.append(wave)

func _step_wave(host: Node, delta: float) -> void:
	if _next_wave >= _waves.size() or host.links._changing or (host.ending != null and host.ending.won):
		return
	if host.links.task_done:
		_next_wave = _waves.size()
		for spot in _spots:
			spot.queue.clear()
		host.links.open_cleared()
		return
	var wave := _waves[_next_wave]
	if _next_wave > 0 and _left_limit >= 0 and get_tree().get_node_count_in_group(RoomLinks.ENEMY) > _left_limit:
		return
	wave.wait -= delta
	if wave.wait > 0.000001:
		return
	_next_wave += 1
	for spot: Dictionary in wave.spots:
		_send(host, spot)

func _send(host: Node, spot: Dictionary) -> void:
	var next: Dictionary = spot.queue.pop_front()
	var mark: Dictionary = spot.mark.merged({"asset": next.asset, "tag": "enemy"}, true)
	host.add_enemy(mark, next.id, spot.data)

## How many are still to come.
func left() -> int:
	return _spots.reduce(func(sum: int, spot: Dictionary) -> int: return sum + spot.queue.size(), 0)

func _physics_process(delta: float) -> void:
	var host := get_parent()
	if host.life != null and host.life.down:
		return
	if not _waves.is_empty():
		_step_wave(host, delta)
		return
	if host.links != null and host.links.task_done and host.ending.won:
		return
	# All spots ready in this step see the same number, before any of them adds an enemy.
	var alive := get_tree().get_node_count_in_group(RoomLinks.ENEMY) if _wait_for_enemies else 0
	for spot in _spots:
		if spot.queue.is_empty():
			continue
		spot.wait -= delta
		if spot.wait > 0.0:
			continue
		if spot.mark.spawn.has("nextWhenLeft"):
			if alive > spot.mark.spawn.nextWhenLeft:
				continue
			spot.wait = spot.gap
		else:
			spot.wait += spot.gap
		_send(host, spot)
