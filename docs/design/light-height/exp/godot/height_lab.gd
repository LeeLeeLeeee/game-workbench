extends SceneTree
## Wave 6 B height experiment (design.md section 7, 2nd edition). Draws raised floors, stairs, walls, door frames,
## props and actors in the sort order the design proposes, then saves the 480×270 view.
##   Godot --path <game> --script res://exp/height_lab.gd -- stairs <variant> <bottom|middle|top> <out.png>
##   Godot --path <game> --script res://exp/height_lab.gd -- order <tile> <out.png>
## Sort keys (ground y): wall, raised block and stair pieces at their cell centre c; door frames at c + H/2;
## actors and props at c + H/2 + (y − c)/4 where H = tile/4 is the centre-to-centre step to the front neighbour.

const GROUND := "res://generated/rooms/archive_room_3/1/map-ground.png"
const HERO := "res://assets/characters/archive_hero/idle.png"
const FACE_LEFT := Color8(0x46, 0x59, 0x7d)
const FACE_RIGHT := Color8(0x2e, 0x3a, 0x55)
const RIM := Color8(0xe0, 0xb2, 0x7a)
const SEAM := Color8(0x3b, 0x2a, 0x1e)

var tile := 32
var rows := 12
var world: Node2D
var items: Array[Dictionary] = []
var ground_texture: Texture2D

func _initialize() -> void:
	call_deferred("_go")

func _go() -> void:
	var args := OS.get_cmdline_user_args()
	world = Node2D.new()
	world.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	root.add_child(world)
	var focus := Vector2.ZERO
	var out: String = args[-1]
	if args[0] == "stairs":
		focus = _stairs(args[1], args[2])
	else:
		focus = _order(int(args[1]))
	_flush()
	var camera := Camera2D.new()
	camera.zoom = Vector2.ONE * (2.0 if args[0] == "stairs" else 64.0 / tile)
	camera.position = focus
	world.add_child(camera)
	camera.make_current()
	for i in 4:
		await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(out)
	quit()

# --- geometry -----------------------------------------------------------------------------------------------------

func center(cell: Vector2) -> Vector2:
	return Vector2((cell.x - cell.y + rows) * tile / 2.0, (cell.x + cell.y + 1) * tile / 4.0)

## A point inside a cell given cell-local (u, v) in 0..1, u along +x, v along +y.
func local(cell: Vector2i, u: float, v: float) -> Vector2:
	return center(Vector2(cell) + Vector2(u - 0.5, v - 0.5))

## 3rd edition: ground foot y plus half the height under the foot. Flat ground (h = 0) keeps the 2nd-edition-free v2 order.
func sort_key(at: Vector2, _cell: Vector2i, h := 0.0) -> float:
	return at.y + h / 2.0

var named := {}

func add(key: float, node: Node2D, label := "") -> void:
	items.append({"key": key, "index": items.size(), "node": node})
	if not label.is_empty():
		named[label] = items.size() - 1

func drawn_before(a: String, b: String) -> bool:
	var x: Dictionary = items[named[a]]
	var y: Dictionary = items[named[b]]
	return x.key < y.key or (x.key == y.key and x.index < y.index)

func _flush() -> void:
	items.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.key < b.key or (a.key == b.key and a.index < b.index))
	for item in items:
		world.add_child(item.node)

func poly(points: Array, color: Color, texture: Texture2D = null, uv: Array = []) -> Polygon2D:
	var p := Polygon2D.new()
	p.polygon = PackedVector2Array(points)
	p.color = color
	if texture != null:
		p.texture = texture
		p.uv = PackedVector2Array(uv)
	return p

func line(points: Array, color: Color) -> Line2D:
	var l := Line2D.new()
	l.points = PackedVector2Array(points)
	l.width = 1
	l.default_color = color
	return l

func diamond(cell: Vector2i) -> Array:
	return [local(cell, 0, 0), local(cell, 1, 0), local(cell, 1, 1), local(cell, 0, 1)]

func lifted(points: Array, h: float) -> Array:
	return points.map(func(p: Vector2) -> Vector2: return p - Vector2(0, h))

## Floor of one cell, lifted by h. Textured with the room floor when there is one, else a flat checker colour.
func floor_top(cell: Vector2i, h: float) -> Polygon2D:
	var d := diamond(cell)
	if ground_texture != null:
		return poly(lifted(d, h), Color(1.08, 1.05, 1.0), ground_texture, d)
	return poly(lifted(d, h), Color8(0x8a, 0x5a, 0x34) if (cell.x + cell.y) % 2 == 0 else Color8(0x7c, 0x51, 0x32))

## A block standing on a cell: the two faces the camera sees, then its top. Raised floor has a floor top and rim.
## `same` holds the cells of the same raised floor: faces and edge lines are drawn only where the neighbour is lower.
func block(cell: Vector2i, h: float, top_color: Variant = null, same := {}) -> Node2D:
	var node := Node2D.new()
	var d := diamond(cell)
	var open := func(dx: int, dy: int) -> bool: return not same.has(cell + Vector2i(dx, dy))
	if open.call(0, 1):
		node.add_child(poly([d[3] - Vector2(0, h), d[2] - Vector2(0, h), d[2], d[3]], FACE_LEFT))
	if open.call(1, 0):
		node.add_child(poly([d[2] - Vector2(0, h), d[1] - Vector2(0, h), d[1], d[2]], FACE_RIGHT))
	if top_color is Color:
		node.add_child(poly(lifted(d, h), top_color))
		return node
	node.add_child(floor_top(cell, h))
	for edge in [[Vector2i(0, 1), d[3], d[2], RIM], [Vector2i(1, 0), d[2], d[1], RIM], [Vector2i(-1, 0), d[3], d[0], SEAM], [Vector2i(0, -1), d[0], d[1], SEAM]]:
		if open.call(edge[0].x, edge[0].y):
			node.add_child(line(lifted([edge[1], edge[2]], h), edge[3]))
	return node

## A one-level stair on `cells` rising toward `up` (N, E, S, W) from h0 to h1 in `treads` steps spread over the cells.
func stair(cells: Array, up: String, h0: float, h1: float, treads: int) -> void:
	var count := cells.size()
	for index in count:
		var cell: Vector2i = cells[index]
		var node := Node2D.new()
		var per := treads / count
		var parts: Array[Node2D] = []
		for k in per:
			var a := float(k) / per
			var b := float(k + 1) / per
			var step := index * per + k
			var h := h0 + (h1 - h0) * (step + 1) / treads
			var low := h0 + (h1 - h0) * step / treads
			# Strip corners in cell-local (u, v), ordered low edge first.
			var strip: Array
			match up:
				"N": strip = [Vector2(0, 1 - b), Vector2(1, 1 - b), Vector2(1, 1 - a), Vector2(0, 1 - a)]
				"S": strip = [Vector2(0, a), Vector2(1, a), Vector2(1, b), Vector2(0, b)]
				"E": strip = [Vector2(a, 0), Vector2(b, 0), Vector2(b, 1), Vector2(a, 1)]
				"W": strip = [Vector2(1 - b, 0), Vector2(1 - a, 0), Vector2(1 - a, 1), Vector2(1 - b, 1)]
			var pts: Array = strip.map(func(q: Vector2) -> Vector2: return local(cell, q.x, q.y))
			var tread := Node2D.new()
			tread.add_child(poly(lifted(pts, h), Color.WHITE, ground_texture, pts) if ground_texture != null else poly(lifted(pts, h), Color8(0x8a, 0x5a, 0x34)))
			# The riser faces the low side; the camera sees it only for stairs rising away (N, W).
			if up == "N":
				tread.add_child(poly([pts[3] - Vector2(0, h), pts[2] - Vector2(0, h), pts[2] - Vector2(0, low), pts[3] - Vector2(0, low)], FACE_LEFT))
				tread.add_child(line(lifted([pts[3], pts[2]], h), RIM))
			elif up == "W":
				tread.add_child(poly([pts[1] - Vector2(0, h), pts[2] - Vector2(0, h), pts[2] - Vector2(0, low), pts[1] - Vector2(0, low)], FACE_RIGHT))
				tread.add_child(line(lifted([pts[1], pts[2]], h), RIM))
			else:
				tread.add_child(line(lifted([pts[0], pts[3]] if up == "E" else [pts[0], pts[1]], h), RIM))
			parts.append(tread)
			# Side face under this tread on the visible side: E side for N/S stairs, S side for E/W stairs.
			var side: Array
			match up:
				"N", "S": side = [pts[1], pts[2]]
				"E", "W": side = [pts[3], pts[2]]
			var color := FACE_RIGHT if up in ["N", "S"] else FACE_LEFT
			parts.append(poly([side[0] - Vector2(0, h), side[1] - Vector2(0, h), side[1], side[0]], color))
		# Painter order inside the cell: far treads first. Rising toward the back (N, W) puts the high tread behind.
		if up in ["N", "W"]:
			var ordered: Array[Node2D] = []
			for k in range(per - 1, -1, -1):
				ordered.append(parts[k * 2])
			for k in range(per - 1, -1, -1):
				ordered.append(parts[k * 2 + 1])
			parts = ordered
		for part in parts:
			node.add_child(part)
		add(center(Vector2(cell)).y + (h0 + (h1 - h0) * index / count) / 2.0, node)

func hero(at: Vector2, h: float, cell: Vector2i) -> void:
	var sprite := Sprite2D.new()
	sprite.centered = false
	sprite.texture = load(HERO)
	sprite.region_enabled = true
	sprite.region_rect = Rect2(0, 0, 72, 64)
	sprite.offset = -Vector2(36, 64)
	sprite.position = at - Vector2(0, h)
	add(sort_key(at, cell, h), sprite)

## A flat-coloured stand-in actor (for the small-tile order tests).
func figure(at: Vector2, h: float, cell: Vector2i, color: Color, label := "") -> void:
	var w := tile * 0.5
	var tall := tile * 1.25
	var foot := at - Vector2(0, h)
	add(sort_key(at, cell, h), poly([foot + Vector2(-w / 2, -tall), foot + Vector2(w / 2, -tall), foot + Vector2(w / 2, 0), foot + Vector2(-w / 2, 0)], color), label)

# --- scenes -------------------------------------------------------------------------------------------------------

## A 3×3 dais (one level, 16px) at cells x 6–8, y 4–6 of room 3, with a stair on one side and the hero on it.
func _stairs(variant: String, where: String) -> Vector2:
	ground_texture = ImageTexture.create_from_image(Image.load_from_file(GROUND))
	var ground := Sprite2D.new()
	ground.centered = false
	ground.texture = ground_texture
	ground.z_index = -1
	world.add_child(ground)
	var step := 16.0
	var cells: Array = []
	var up := variant.substr(0, 1)
	var length := int(variant.substr(1))
	match up:
		"N": cells = [Vector2i(7, 7)] if length == 1 else [Vector2i(7, 8), Vector2i(7, 7)]
		"W": cells = [Vector2i(9, 5)] if length == 1 else [Vector2i(10, 5), Vector2i(9, 5)]
		"E": cells = [Vector2i(5, 5)] if length == 1 else [Vector2i(4, 5), Vector2i(5, 5)]
		"S": cells = [Vector2i(7, 3)] if length == 1 else [Vector2i(7, 2), Vector2i(7, 3)]
	var dais := {}
	for x in range(6, 9):
		for y in range(4, 7):
			dais[Vector2i(x, y)] = true
	for cell in dais:
		add(center(Vector2(cell)).y, block(cell, step, null, dais))
	stair(cells, up, 0, step, 4 * length)
	# Bottom, middle and top of the whole stair along its centre line.
	var t := {"bottom": 0.12, "middle": 0.5, "top": 0.88}[where] as float
	var direction := {"N": Vector2(0, -1), "S": Vector2(0, 1), "E": Vector2(1, 0), "W": Vector2(-1, 0)}[up] as Vector2
	var start := Vector2(cells[0]) + Vector2(0.5, 0.5) - direction * 0.5
	var cell_point := start + direction * length * t
	var at := center(cell_point - Vector2(0.5, 0.5))
	hero(at, step * t, Vector2i(cell_point.floor()))
	return at - Vector2(0, 32)

## Sort checks at one tile size: back wall → actor on a raised floor → front wall, a half-hidden actor behind a side
## wall, a door frame with actors on either half, and a 2×2 crate on the raised floor with actors behind and in front.
func _order(size: int) -> Vector2:
	tile = size
	rows = 10
	for x in 10:
		for y in 10:
			var floor_cell := floor_top(Vector2i(x, y), 0)
			floor_cell.z_index = -1
			world.add_child(floor_cell)
	var step := tile / 2.0
	var wall := tile * 2.0
	# Raised floor 4×3 at x 2–5, y 3–5.
	var raised := {}
	for x in range(2, 6):
		for y in range(3, 6):
			raised[Vector2i(x, y)] = true
	for cell in raised:
		add(center(Vector2(cell)).y, block(cell, step, null, raised))
	# Back wall behind it (y = 2) and a low front wall in front of it (y = 6).
	for x in range(2, 6):
		add(center(Vector2(x, 2)).y, block(Vector2i(x, 2), wall, Color8(0xc7, 0xd2, 0xe8)), "back%d" % x)
		add(center(Vector2(x, 6)).y, block(Vector2i(x, 6), step, Color8(0xc7, 0xd2, 0xe8)), "front%d" % x)
	# Actor A on the raised floor, back half of (3, 3), against the back wall.
	figure(local(Vector2i(3, 3), 0.5, 0.2), step, Vector2i(3, 3), Color8(0xd6, 0x5a, 0x4f), "A")
	# Actor B on the raised floor, front half of (4, 5), right behind the low front wall.
	figure(local(Vector2i(4, 5), 0.5, 0.85), step, Vector2i(4, 5), Color8(0x6f, 0xa3, 0x8a), "B")
	# 2×2 crate on the raised floor at (2..3, 4..5): sorts by its front cell (3, 5) at the front corner.
	var crate := Node2D.new()
	var base := [local(Vector2i(2, 4), 0, 0), local(Vector2i(3, 4), 1, 0), local(Vector2i(3, 5), 1, 1), local(Vector2i(2, 5), 0, 1)]
	var top := tile * 0.75
	crate.add_child(poly([base[3] - Vector2(0, step + top), base[2] - Vector2(0, step + top), base[2] - Vector2(0, step), base[3] - Vector2(0, step)], Color8(0x8a, 0x5a, 0x34)))
	crate.add_child(poly([base[2] - Vector2(0, step + top), base[1] - Vector2(0, step + top), base[1] - Vector2(0, step), base[2] - Vector2(0, step)], Color8(0x5a, 0x3b, 0x24)))
	crate.add_child(poly(lifted(base, step + top), Color8(0xb9, 0x82, 0x52)))
	var crate_front := local(Vector2i(3, 5), 1, 1)
	add(crate_front.y + step / 2.0, crate, "crate")
	# Actor C on the raised floor behind the crate (2, 3), back half; actor D in front of the crate on (2, 6)? (6 is the
	# low wall), so D stands beside it at (4, 4).
	figure(local(Vector2i(2, 3), 0.5, 0.6), step, Vector2i(2, 3), Color8(0xf0, 0xc7, 0x5e), "C")
	figure(local(Vector2i(4, 4), 0.4, 0.5), step, Vector2i(4, 4), Color8(0x5b, 0x3f, 0x6e), "D")
	for x in range(2, 6):
		add(center(Vector2(x, 3)).y, Node2D.new(), "raised%d" % x)
	# Side wall: a high wall at (8, 3); actor E at (7, 4), same centre y, back half.
	add(center(Vector2(8, 3)).y, block(Vector2i(8, 3), wall, Color8(0xc7, 0xd2, 0xe8)))
	figure(local(Vector2i(7, 4), 0.7, 0.25), 0, Vector2i(7, 4), Color8(0xa8, 0x32, 0x3a), "E")
	# Door frame on exit cell (8, 6) (no wall): F in the back half goes behind it, G in the front half stays in front.
	# H stands in the cell behind (8, 5), front half, and must stay behind both.
	var frame := Node2D.new()
	var c := center(Vector2(8, 6))
	var w := tile * 0.4
	var tall := tile * 1.6
	frame.add_child(poly([c + Vector2(-w, -tall), c + Vector2(w, -tall), c + Vector2(w, -tall + 3 * tile / 32.0), c + Vector2(-w, -tall + 3 * tile / 32.0)], Color8(0x7d, 0x65, 0x44)))
	frame.add_child(poly([c + Vector2(-w, -tall), c + Vector2(-w + 3 * tile / 32.0, -tall), c + Vector2(-w + 3 * tile / 32.0, 0), c + Vector2(-w, 0)], Color8(0x7d, 0x65, 0x44)))
	frame.add_child(poly([c + Vector2(w - 3 * tile / 32.0, -tall), c + Vector2(w, -tall), c + Vector2(w, 0), c + Vector2(w - 3 * tile / 32.0, 0)], Color8(0x7d, 0x65, 0x44)))
	add(c.y, frame, "frame")
	figure(local(Vector2i(8, 6), 0.3, 0.3), 0, Vector2i(8, 6), Color8(0x3e, 0x6b, 0x5a), "F")
	figure(local(Vector2i(8, 6), 0.75, 0.75), 0, Vector2i(8, 6), Color8(0xf2, 0xe8, 0xcf), "G")
	figure(local(Vector2i(8, 5), 0.6, 0.9), 0, Vector2i(8, 5), Color8(0x1c, 0x22, 0x33), "H")
	# Reviewer P2-2: A in the back cell's front part, B in the east neighbour's back part; A's foot is lower, so A is drawn last.
	figure(center(Vector2(6, 7)) + Vector2(4, tile * 3 / 16.0), 0, Vector2i(6, 7), Color8(0xff, 0xff, 0xff), "flatA")
	figure(center(Vector2(6, 7)) + Vector2(tile / 4.0, tile / 16.0), 0, Vector2i(7, 7), Color8(0x00, 0x00, 0x00), "flatB")
	figure(center(Vector2(3, 4)) + Vector2(4, tile * 3 / 16.0), step, Vector2i(3, 4), Color8(0xff, 0x00, 0xff), "highA")
	figure(center(Vector2(3, 4)) + Vector2(tile / 4.0, tile / 16.0), step, Vector2i(4, 4), Color8(0x00, 0xff, 0xff), "highB")
	add(center(Vector2(8, 3)).y + 0.001, Node2D.new(), "sidewall")
	var checks := {
		"back wall → A on raised floor": drawn_before("back3", "A"),
		"A on raised floor → its own raised cell drawn first": drawn_before("raised3", "A"),
		"front low wall as high as the raised floor → B on it (its feet are level with the wall top)": drawn_before("front4", "B"),
		"C behind the crate": drawn_before("C", "crate"),
		"D beside the crate's back cell (old rule too)": drawn_before("crate", "D"),
		"flat ground: B (east neighbour, foot higher) → A (foot lower), as in v2": drawn_before("flatB", "flatA"),
		"same raised floor: B → A, as on flat ground": drawn_before("highB", "highA"),
		"E in the back half beside a side wall: E → wall, as in v2": drawn_before("E", "sidewall"),
		"H (cell behind, front half) → F (exit cell, back half)": drawn_before("H", "F"),
		"F (back half) → door frame → G (front half)": drawn_before("F", "frame") and drawn_before("frame", "G"),
	}
	for name in checks:
		print("CHECK tile=%d %s: %s" % [tile, "PASS" if checks[name] else "FAIL", name])
	var order: Array = items.duplicate()
	order.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.key < b.key or (a.key == b.key and a.index < b.index))
	print("ORDER tile=%d: %s" % [tile, ", ".join(order.map(func(i: Dictionary) -> String: return "%.2f" % i.key))])
	return center(Vector2(5, 4.5)) - Vector2(0, tile * 0.6)
