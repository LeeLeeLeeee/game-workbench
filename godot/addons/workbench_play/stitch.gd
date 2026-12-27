extends "ground_ink.gd"
## Static floor guide. Redraw only when the room changes, independently of the player's thread.

var ink: Color
var thickness: int:
	set(value):
		thickness = value
		_strokes.clear()
## The cells to stand on, and per cell and neighbour whether the way is open: asked many times for one drawing.
var _stands: Dictionary[Vector2i, bool] = {}
var _ways: Dictionary[Vector4i, bool] = {}
## The strokes on raised floors by their run's two cells: a door changes few of them.
var _strokes: Dictionary[Vector4i, Stroke] = {}

func setup(room: MapLoader, style: Dictionary) -> void:
	ground = room
	z_index = -3
	ink = Color(style.color)
	thickness = style.width
	ground.passage_changed.connect(queue_redraw)
	queue_redraw()

## Read the room again: its cells, ledges or doors may have changed.
func read_room() -> void:
	_stands.clear()
	_ways.clear()
	for y in ground.size.y:
		for x in ground.size.x:
			if ground._standing_cell(Vector2i(x, y)):
				_stands[Vector2i(x, y)] = true

func _connected(a: Vector2i, b: Vector2i) -> bool:
	if not _stands.has(b):
		return false
	var key := Vector4i(a.x, a.y, b.x, b.y)
	if not _ways.has(key):
		_ways[key] = _open(a, b)
	return _ways[key]

func _open(a: Vector2i, b: Vector2i) -> bool:
	if not ground._levels.is_empty():
		return ground.can_move(ground.cell_center(a), ground.cell_center(b))
	# Cells that only touch at a corner are not a way: an actor passes there only when it is lined up to the pixel.
	return a.x == b.x or a.y == b.y or _stands.has(Vector2i(a.x, b.y)) or _stands.has(Vector2i(b.x, a.y))

## Keep in sync with roomStitch.ts. End a run at an open plaza, but keep crossings.
func _step(a: Vector2i, d: Vector2i) -> bool:
	if not _connected(a, a + d):
		return false
	var side := Vector2i(-d.y, d.x)
	for i in [0, 1, -1, 2]:
		var cell: Vector2i = a + d * i
		if not _stands.has(cell) or not _connected(cell, cell + side) or not _connected(cell, cell - side):
			return true
	return false

## `stepped`: the straight steps a chosen diagonal stands for, by the sum of their two cells.
func runs(d: Vector2i, tips := {}, stepped := {}) -> Array:
	var diagonal := d.x != 0 and d.y != 0
	var side := Vector2i(-d.y, d.x)
	var result := []
	var candidates := []
	for y in ground.size.y:
		for x in ground.size.x:
			var start := Vector2i(x, y)
			if not _stands.has(start) or _step(start, -d) or not _step(start, d):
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
			elif not diagonal:
				# A lane that shifts aside has no narrow cell here, but no open floor beside the step either.
				var a := start
				while a != at:
					var b := a + d
					if not stepped.has(a + b) and not (_connected(a, a + side) and _connected(b, b + side)) \
						and not (_connected(a, a - side) and _connected(b, b - side)):
						result.append([a, b])
					a = b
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
			for part: Vector2i in [Vector2i(1, 0), Vector2i(0, 1), Vector2i(1, 2), Vector2i(2, 1)]:
				stepped[at * 2 - part * d] = true
			at -= d
		used[at] = true
	return result

func _exit_tree() -> void:
	_strokes.clear()
	super()

func _draw() -> void:
	super()
	read_room()
	var offset := Vector2.ONE * (0.5 if thickness % 2 else 0.0)
	var directions := [Vector2i.RIGHT] if ground.view == "side" else [Vector2i.ONE, Vector2i(-1, 1), Vector2i.RIGHT, Vector2i.DOWN]
	var tips := {}
	var stepped := {}
	var strokes: Dictionary[Vector4i, Stroke] = {}
	for d in directions:
		for run in runs(d, tips, stepped):
			var a := ground.cell_center(run[0])
			var b := ground.cell_center(run[1])
			if _raised():
				var key := Vector4i(run[0].x, run[0].y, run[1].x, run[1].y)
				strokes[key] = _strokes[key] if _strokes.has(key) else _floor_line(a, b, thickness, true)
				strokes[key].paint(ink)
				continue
			var axis := a.direction_to(b)
			for t in range(2, ceili(a.distance_to(b)), 8):
				var start := a + axis * t
				var end := start.move_toward(b, 4.0)
				RenderingServer.canvas_item_add_line(get_canvas_item(), start.round() + offset, end.round() + offset, ink, thickness)
	_strokes = strokes
