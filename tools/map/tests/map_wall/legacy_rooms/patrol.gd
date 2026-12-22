extends Node2D

# An enemy walking a side-view room's passages, as a game wrote it.
var facing := -1
var room: Node2D

func _patrol(delta: float) -> void:
	for strip: Rect2 in room.passages:
		if absf(strip.position.y - position.y) > 2 or position.x < strip.position.x or position.x > strip.end.x:
			continue
		var left := strip.position.x + 10.0
		var right := strip.end.x - 10.0
		if position.x <= left or position.x >= right:
			facing = 1 if position.x <= left else -1
		position.x = clampf(position.x + facing * 40.0 * delta, left, right)
		return
