extends Node
## Enemies that come in one after another from a spot (map.json actors[].spawn, W159). The spot itself shows nothing.
## Each spot counts by itself and does not wait for the enemy before to fall. In a game with a campfire those that fell
## stay gone; without one they all come again.

const FIRST_SECONDS := 0.8

## {mark, data, wait: seconds to the next one, gap, queue: [{asset, id}]}
var _spots: Array[Dictionary] = []

## A character that is no longer in the game is left out, so it cannot keep a door shut.
func add(mark: Dictionary, id: String, data: Dictionary, links: Node) -> void:
	var queue: Array[Dictionary] = []
	for i in mark.spawn.list.size():
		var asset: String = mark.spawn.list[i]
		var own := "%s#%d" % [id, i + 1]
		if data.get("actorAssets", {}).has(asset) and not links.gone(own):
			queue.append({"asset": asset, "id": own})
	_spots.append({"mark": mark, "data": data, "wait": FIRST_SECONDS, "gap": mark.spawn.gapMs / 1000.0, "queue": queue})

## How many are still to come.
func left() -> int:
	return _spots.reduce(func(sum: int, spot: Dictionary) -> int: return sum + spot.queue.size(), 0)

func _physics_process(delta: float) -> void:
	var host := get_parent()
	if host.life != null and host.life.down:
		return
	for spot in _spots:
		if spot.queue.is_empty():
			continue
		spot.wait -= delta
		if spot.wait > 0.0:
			continue
		spot.wait += spot.gap
		var next: Dictionary = spot.queue.pop_front()
		var mark: Dictionary = spot.mark.merged({"asset": next.asset, "tag": "enemy"}, true)
		host.add_enemy(mark, next.id, spot.data)
