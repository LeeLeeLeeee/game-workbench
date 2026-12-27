extends Node2D

const MapLoader = preload("map.gd")

var ground: MapLoader
var _overlays: Dictionary[Vector2i, RID] = {}

## A raised tile is sorted with actors and props. Put its strokes directly
## above that tile, in room coordinates, so the next cliff can still cover them.
func _canvas(at: Vector2) -> RID:
	if ground == null:
		return get_canvas_item()
	var cell := ground.cell_at(at)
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
