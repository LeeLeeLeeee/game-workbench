extends Node2D

const MapLoader = preload("map.gd")

var ground: MapLoader
var _overlays: Dictionary[Vector2i, RID] = {}

## A raised tile is sorted with actors and props. Put its strokes directly
## above that tile, in room coordinates, so the next cliff can still cover them.
func _canvas(at: Vector2) -> RID:
	if ground == null:
		return get_canvas_item()
	return _cell_canvas(ground.cell_at(at))

func _cell_canvas(cell: Vector2i) -> RID:
	if not ground._pieces_by_cell.has(cell):
		return get_canvas_item()
	if not _overlays.has(cell):
		var piece: Node2D = ground._pieces_by_cell[cell].back()
		var canvas := RenderingServer.canvas_item_create()
		RenderingServer.canvas_item_set_parent(canvas, piece.get_canvas_item())
		RenderingServer.canvas_item_set_transform(canvas, Transform2D(0.0, -piece.position))
		RenderingServer.canvas_item_set_draw_index(canvas, get_index())
		_overlays[cell] = canvas
	return _overlays[cell]

func _exit_tree() -> void:
	for canvas: RID in _overlays.values():
		RenderingServer.free_rid(canvas)
	_overlays.clear()

func _project(at: Vector2) -> Vector2:
	return (at - Vector2(0, ground.height_at(at))).round() if ground != null else at.round()

func _draw() -> void:
	for canvas: RID in _overlays.values():
		RenderingServer.canvas_item_clear(canvas)

func _raised() -> bool:
	return ground != null and not ground._pieces_by_cell.is_empty()

## Merge neighbours into scanlines. The thread reuses the unchanged segments while walking.
class Stroke:
	var canvases: Array[RID] = []
	var spans: Array[Rect2] = []

	func add(canvas: RID, x: int, y: int) -> void:
		if not spans.is_empty() and canvases[-1] == canvas and spans[-1].end == Vector2(x, y + 1):
			spans[-1].size.x += 1
			return
		canvases.append(canvas)
		spans.append(Rect2(x, y, 1, 1))

	func paint(color: Color) -> void:
		for i in spans.size():
			RenderingServer.canvas_item_add_rect(canvases[i], spans[i], color)

## Sample the unlifted stroke as stitchGround does, then lift each pixel with its own
## tread. A stroke may extend onto a connected tile, never across a drop.
func _floor_line(a: Vector2, b: Vector2, width: int, dashed := false) -> Stroke:
	var stroke := Stroke.new()
	var length := sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2)
	if length == 0.0:
		return stroke
	var dx := (b.x - a.x) / length
	var dy := (b.y - a.y) / length
	var half := width * 0.5
	var offset := 0.5 if width % 2 else 0.0
	var start := 2.0 if dashed else 0.0
	while start < length:
		var end := minf(start + 4.0, length) if dashed else length
		var left := floori(a.x + minf(dx * start, dx * end) - half)
		var right := ceili(a.x + maxf(dx * start, dx * end) + half)
		var top := floori(a.y + minf(dy * start, dy * end) - half)
		var bottom := ceili(a.y + maxf(dy * start, dy * end) + half)
		for y in range(top, bottom):
			for x in range(left, right):
				var px := x + 0.5 - a.x - offset
				var py := y + 0.5 - a.y - offset
				var along := px * dx + py * dy
				if absf(px * dy - py * dx) >= half:
					continue
				if along < start or along >= end:
					if dashed:
						continue
					# Round caps join consecutive pieces of the thread, including sharp turns.
					along = clampf(along, start, end)
					if (px - along * dx) ** 2 + (py - along * dy) ** 2 >= half * half:
						continue
				_lift_pixel(stroke, Vector2i(x, y), a + Vector2(dx * along, dy * along))
		start = end + 4.0
	return stroke

func _lift_pixel(stroke: Stroke, pixel: Vector2i, center: Vector2) -> void:
	var from := ground.cell_at(center)
	var cell := ground.cell_at(Vector2(pixel) + Vector2(0.5, 0.5))
	if from != cell and not ground._height_edge_open(from, cell):
		return
	if not ground._pieces_by_cell.has(cell):
		stroke.add(get_canvas_item(), pixel.x, pixel.y)
		return
	var piece: MapLoader.HeightPiece = ground._pieces_by_cell[cell].back()
	var rise := piece.ink_rise(pixel)
	if rise == 0:
		return
	var canvas := _cell_canvas(cell)
	stroke.add(canvas, pixel.x, pixel.y - rise)
	if piece.upper_tread.has(pixel):
		stroke.add(canvas, pixel.x, pixel.y - piece.upper_tread[pixel])
