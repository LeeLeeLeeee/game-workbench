extends SceneTree
## A walker that only ever moves 1.5px towards next_step(position, goal) climbs to the raised floor by a stair, never
## through a closed cell edge (W7-B5). Prints the cells it passed and whether every move was open, as JSON.
## Usage: Godot --headless --path <game> --script res://next-step.gd -- <room folder>

func _initialize() -> void:
	call_deferred("_check")

func _walk(room, from: Vector2i, goal: Vector2i) -> Dictionary:
	return _walk_from(room, room.cell_center(from), goal)

func _walk_from(room, from: Vector2, goal: Vector2i) -> Dictionary:
	var at: Vector2 = from
	var to: Vector2 = room.cell_center(goal)
	var cells: Array = []
	var open := true
	for i in 3000:
		var cell: Vector2i = room.cell_at(at)
		if cells.is_empty() or cells.back() != [cell.x, cell.y]:
			cells.append([cell.x, cell.y])
		if at.distance_to(to) < 1.0:
			break
		var step: Vector2 = at.move_toward(room.next_step(at, to), 1.5)
		open = open and room.can_move(at, step)
		at = step
	return {"cells": cells, "open": open, "reached": at.distance_to(to) < 1.0}

func _check() -> void:
	var room = load("res://addons/workbench_play/map.gd").new()
	root.add_child(room)
	var out := {"opened": room.open(OS.get_cmdline_user_args()[0])}
	# From the ground south-west of the 1-step floor (x 6–8, y 4–6) to its middle (7, 5).
	out.up = _walk(room, Vector2i(3, 9), Vector2i(7, 5))
	# Down again, to the ground east of it.
	out.down = _walk(room, Vector2i(7, 5), Vector2i(12, 8))
	# The lone 3-step cell (3, 3) has no stair: next_step gives the goal itself and the straight way stays closed.
	# On flat ground the first answer is the first neighbouring cell, not the far goal (review P2-2).
	var first: Vector2 = room.next_step(room.cell_center(Vector2i(5, 8)), room.cell_center(Vector2i(9, 8)))
	out.first = room.cell_at(first) == Vector2i(6, 8) and first == room.cell_center(Vector2i(6, 8))
	# Many callers, one goal: one search (review P2-1).
	var searches: int = room._flow_searches
	var goal: Vector2 = room.cell_center(Vector2i(7, 5))
	for x in 16:
		for y in [0, 9, 11]:
			room.next_step(room.cell_center(Vector2i(x, y)), goal)
	out.searches = room._flow_searches - searches
	# From exactly the corner (6, 4) of the raised floor (cells (5, 3), (6, 3), (5, 4) ground, (6, 4) raised) a walker
	# still gets out and reaches the ground far away (review P3-2).
	out.corner = _walk_from(room, room._project(Vector2(6, 4)), Vector2i(2, 9))
	var lone: Vector2 = room.cell_center(Vector2i(3, 3))
	var near: Vector2 = room.cell_center(Vector2i(3, 5))
	out.lone = {"next": room.next_step(near, lone) == lone, "open": room.can_move(near, lone)}
	print("RESULT " + JSON.stringify(out))
	quit()
