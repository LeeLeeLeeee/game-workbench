extends SceneTree
## A walker that only ever moves 1.5px towards next_step(position, goal) climbs to the raised floor by a stair, never
## through a closed cell edge (W7-B5). Prints the cells it passed and whether every move was open, as JSON.
## Usage: Godot --headless --path <game> --script res://next-step.gd -- <room folder>

func _initialize() -> void:
	call_deferred("_check")

func _walk(room, from: Vector2i, goal: Vector2i) -> Dictionary:
	var at: Vector2 = room.cell_center(from)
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
	var lone: Vector2 = room.cell_center(Vector2i(3, 3))
	var near: Vector2 = room.cell_center(Vector2i(3, 5))
	out.lone = {"next": room.next_step(near, lone) == lone, "open": room.can_move(near, lone)}
	print("RESULT " + JSON.stringify(out))
	quit()
