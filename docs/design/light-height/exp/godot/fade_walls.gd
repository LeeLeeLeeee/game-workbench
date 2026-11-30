extends TileMapLayer
## Wall pieces drawn in front of the player and overlapping its body turn see-through.

var player: Node2D
var room: Node2D

func _process(_delta: float) -> void:
	notify_runtime_tile_data_update()

func _use_tile_data_runtime_update(coords: Vector2i) -> bool:
	if player == null:
		return false
	var center: Vector2 = room.cell_center(coords)
	if center.y <= player.position.y:
		return false
	var atlas := tile_set.get_source(get_cell_source_id(coords)) as TileSetAtlasSource
	var height := atlas.texture_region_size.y - 16
	var piece := Rect2(center.x - 16, center.y - 8 - height, 32, height + 16)
	var body := Rect2(player.position.x - 14, player.position.y - 56, 28, 56)
	return piece.intersects(body)

func _tile_data_runtime_update(_coords: Vector2i, tile_data: TileData) -> void:
	tile_data.modulate = Color(1, 1, 1, 0.35)
