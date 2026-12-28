extends RefCounted
## Where what a fallen enemy leaves comes to lie: on the floor under it, a platform included. Over a pit, on a
## hazard or in a wall it goes to the nearest floor the hero can walk or jump to instead.

const MapLoader = preload("map.gd")
const NOWHERE := Vector2.INF
const NO_CELL := Vector2i(-1, -1)

## One place for each of `count` things, side by side where there is room. All in the room's own pixels.
static func spots(room: MapLoader, from: Vector2, count: int, hero: Vector2, body: Object) -> Array[Vector2]:
	var first := _under(room, from)
	if first == NOWHERE:
		first = _nearest(room, from, hero, body)
	var result: Array[Vector2] = []
	var ends := {-1: first, 1: first}
	for i in count:
		var side := 1 if i % 2 == 1 else -1
		if i > 0:
			# Half a cell further on; where the floor ends the rest lie on the last one.
			var next := _under(room, ends[side] + Vector2(side * room.tile_size / 2.0, 0))
			if next != NOWHERE and next.y == first.y and room.height_at(next) == room.height_at(first):
				ends[side] = next
		result.append(ends[side])
	return result

## The floor under a point, NOWHERE over a pit, on a hazard or in a wall.
static func _under(room: MapLoader, at: Vector2) -> Vector2:
	if room.view != "side":
		var here := room.cell_at(at)
		return at if room.pass_at(here) == "walk" and not room.hazard_at(here) and not room.hits_prop(at, at, room.hero_radius) else NOWHERE
	var tile := float(room.tile_size)
	var cell := room.cell_at(at - Vector2(0, 0.001)) # Feet on a cell's top edge stand in the cell above.
	if _pass(room, cell + Vector2i.DOWN) == "walk":
		# Its middle is past the edge of what it stands on (side_body.gd's box is half a cell wide).
		for x: float in [at.x - tile / 4.0, at.x + tile / 4.0]:
			var beside := Vector2i(floori(x / tile), cell.y)
			if is_equal_approx(at.y, (cell.y + 1) * tile) and _pass(room, beside) != "block" and _pass(room, beside + Vector2i.DOWN) != "walk":
				at.x = x
				cell = beside
				break
	var floor_cell := _floor_cell(room, cell)
	return NOWHERE if floor_cell == NO_CELL else Vector2(at.x, (floor_cell.y + 1) * tile)

## The cell a thing let go in this one comes to rest in.
static func _floor_cell(room: MapLoader, cell: Vector2i) -> Vector2i:
	if _pass(room, cell) == "block":
		return NO_CELL
	while cell.y < room.size.y:
		if room.hazard_at(cell):
			return NO_CELL
		if _pass(room, cell + Vector2i.DOWN) != "walk":
			return cell
		cell.y += 1
	return NO_CELL

## As side_body.gd: the sides of the room are walls, above and below it is open air.
static func _pass(room: MapLoader, cell: Vector2i) -> String:
	if cell.x >= 0 and cell.x < room.size.x and (cell.y < 0 or cell.y >= room.size.y):
		return "walk"
	return "block" if room._prop_blocks.has(cell) else room.pass_at(cell)

static func _nearest(room: MapLoader, from: Vector2, hero: Vector2, body: Object) -> Vector2:
	var best := hero
	var nearest := INF
	for cell: Vector2i in _reached_by_jumps(room, hero, body) if room.view == "side" and body != null else _reached_on_foot(room, hero):
		var at := room.cell_center(cell) + (Vector2(0, room.tile_size / 2.0) if room.view == "side" else Vector2.ZERO)
		if at.distance_squared_to(from) < nearest:
			nearest = at.distance_squared_to(from)
			best = at
	return best

static func _reached_on_foot(room: MapLoader, hero: Vector2) -> Array:
	var seen := {room.cell_at(hero): true}
	var queue: Array = seen.keys()
	while not queue.is_empty():
		var cell: Vector2i = queue.pop_back()
		for step: Vector2i in [Vector2i.LEFT, Vector2i.RIGHT, Vector2i.UP, Vector2i.DOWN]:
			var next := cell + step
			if not seen.has(next) and room._edge_open(cell, next) and not room.hazard_at(next):
				seen[next] = true
				queue.append(next)
	return seen.keys().filter(func(cell: Vector2i) -> bool: return room.pass_at(cell) == "walk" and not room.hazard_at(cell) and not room._prop_blocks.has(cell))

## Up, across and down: the cells the hero can stand in, going by how high and far side_body.gd jumps.
static func _reached_by_jumps(room: MapLoader, hero: Vector2, body: Object) -> Array:
	var from := _under(room, hero)
	if from == NOWHERE:
		from = _under(room, body.start) # In the air over a pit.
	if from == NOWHERE:
		return []
	var rise := float(body.jump_cells)
	var across := float(body.speed) * float(body.rise_seconds) / room.tile_size # Cells passed until the top of a jump.
	var floors := {} # What each cell falls to.
	var seen := {room.cell_at(from - Vector2(0, 0.001)): true}
	var queue: Array = seen.keys()
	while not queue.is_empty():
		var cell: Vector2i = queue.pop_back()
		for up in floori(rise) + 1:
			var top := cell - Vector2i(0, up)
			if not _is_open(room, top):
				break
			for side: int in [-1, 1]:
				var over := top
				var steps := 0
				while _is_open(room, over):
					if not floors.has(over):
						floors[over] = _floor_cell(room, over)
					var land: Vector2i = floors[over]
					var reach := across * (1.0 + sqrt(maxf(0.0, 1.0 - (cell.y - land.y) / rise)))
					if land != NO_CELL and not seen.has(land) and steps <= maxf(1.0, reach):
						seen[land] = true
						queue.append(land)
					over.x += side
					steps += 1
					if steps > across * (1.0 + sqrt(1.0 + room.size.y / rise)) and steps > 1:
						break
	return seen.keys()

static func _is_open(room: MapLoader, cell: Vector2i) -> bool:
	return _pass(room, cell) != "block" and not room.hazard_at(cell)
