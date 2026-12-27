extends "ground_ink.gd"
## Static floor guide. Redraw only when the room changes, independently of the player's thread.

var ink: Color
var thickness: int

func setup(room: MapLoader, style: Dictionary) -> void:
	ground = room
	z_index = -3
	ink = Color(style.color)
	thickness = style.width
	ground.passage_changed.connect(queue_redraw)
	queue_redraw()

func _connected(a: Vector2i, b: Vector2i) -> bool:
	if not ground._standing_cell(b):
		return false
	return ground._levels.is_empty() or ground.can_move(ground.cell_center(a), ground.cell_center(b))

## Keep in sync with roomStitch.ts. End a run at an open plaza, but keep crossings.
func _step(a: Vector2i, d: Vector2i) -> bool:
	if not _connected(a, a + d):
		return false
	var side := Vector2i(-d.y, d.x)
	for i in [0, 1, -1, 2]:
		var cell: Vector2i = a + d * i
		if not ground._standing_cell(cell) or not _connected(cell, cell + side) or not _connected(cell, cell - side):
			return true
	return false

func runs(d: Vector2i, tips := {}) -> Array:
	var diagonal := d.x != 0 and d.y != 0
	var side := Vector2i(-d.y, d.x)
	var result := []
	var candidates := []
	for y in ground.size.y:
		for x in ground.size.x:
			var start := Vector2i(x, y)
			if not ground._standing_cell(start) or _step(start, -d) or not _step(start, d):
				continue
			var at := start
			var narrow := 0
			var inside := false
			while true:
				var more := _step(at, d)
				if not _connected(at, at + side) and not _connected(at, at - side):
					narrow += 1
					inside = inside or (at != start and more)
				if not more:
					break
				at += d
			if not diagonal and narrow > 0:
				# The spare corner of the first/last diagonal step is not a spur.
				var a := start + d if tips.get(start) == start + d else start
				var b := at - d if tips.get(at) == at - d else at
				if a != b:
					result.append([a, b])
			if not diagonal or not inside:
				continue
			# Staircase-shaped passages can yield two parallel diagonals. Prefer the
			# narrower centre line and the one reaching corners and forks.
			for end: Vector2i in [start, at]:
				var across := int(_connected(end, end + Vector2i.RIGHT)) + int(_connected(end, end + Vector2i.LEFT))
				var down := int(_connected(end, end + Vector2i.DOWN)) + int(_connected(end, end + Vector2i.UP))
				if across == 1 or down == 1:
					narrow += 4 - across - down
			candidates.append({"a": start, "b": at, "score": narrow, "order": candidates.size()})
	candidates.sort_custom(func(a, b): return a.order < b.order if a.score == b.score else a.score > b.score)
	var used := {}
	for run in candidates:
		var at: Vector2i = run.a + d
		while at != run.b and not used.has(at + Vector2i.LEFT) and not used.has(at + Vector2i.RIGHT):
			at += d
		if at != run.b:
			continue
		result.append([run.a, run.b])
		for tip: Vector2i in [run.a, run.b]:
			var step := d if tip == run.a else -d
			tips[tip + Vector2i(step.x, 0)] = tip
			tips[tip + Vector2i(0, step.y)] = tip
		while at != run.a:
			used[at] = true
			at -= d
		used[at] = true
	return result

func _draw() -> void:
	super()
	var offset := Vector2.ONE * (0.5 if thickness % 2 else 0.0)
	var directions := [Vector2i.RIGHT] if ground.view == "side" else [Vector2i.ONE, Vector2i(-1, 1), Vector2i.RIGHT, Vector2i.DOWN]
	var tips := {}
	for d in directions:
		for run in runs(d, tips):
			var a := ground.cell_center(run[0])
			var b := ground.cell_center(run[1])
			var axis := a.direction_to(b)
			for t in range(2, ceili(a.distance_to(b)), 8):
				var start := a + axis * t
				var end := start.move_toward(b, 4.0)
				RenderingServer.canvas_item_add_line(_canvas((start + end) * 0.5), _project(start) + offset, _project(end) + offset, ink, thickness)
