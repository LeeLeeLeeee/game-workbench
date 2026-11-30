extends SceneTree
## Opens a room folder with the add-on's map loader and prints height_at, can_move and closed-edge results as JSON.
## Usage: Godot --headless --path <game> --script res://height-check.gd -- <room folder> <queries.json>

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	var args := OS.get_cmdline_user_args()
	var MapLoader = load("res://addons/workbench_play/map.gd")
	var room = MapLoader.new()
	root.add_child(room)
	var opened: bool = room.open(args[0])
	var queries: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(args[1]))
	var result := {"opened": opened, "heights": [], "moves": [], "segments": [], "edges": room.closed_edges().size() if opened else -1}
	if opened:
		for point in queries.get("heights", []):
			result.heights.append(room.height_at(room.cell_center(Vector2i(int(point[0]), int(point[1]))) + Vector2(point[2], point[3])))
		for move in queries.get("moves", []):
			var from: Vector2 = room.cell_center(Vector2i(int(move[0]), int(move[1])))
			var to: Vector2 = room.cell_center(Vector2i(int(move[2]), int(move[3])))
			result.moves.append([room.can_move(from, to), room.can_move(to, from)])
		# [cell x, cell y, cell x', cell y'] in fractional cell coordinates: one straight move each way.
		for segment in queries.get("segments", []):
			var a: Vector2 = room._project(Vector2(segment[0], segment[1]))
			var b: Vector2 = room._project(Vector2(segment[2], segment[3]))
			result.segments.append([room.can_move(a, b), room.can_move(b, a)])
	print("RESULT " + JSON.stringify(result))
	quit()
