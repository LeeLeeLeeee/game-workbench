extends SceneTree
## A game sets its picture's offset and position itself after add_actor (a new motion with another frame height, a
## sideways nudge). The loader lifts with nodes of its own, so the game's values stay as set and are never added to
## twice (W7-B1 review P3-1, P3-2); taking the actor out of the room puts the picture back as the game left it (P3-3).
## Usage: Godot --headless --path <game> --script res://actor-offset.gd -- <room folder>

var room
var actor: Node2D
var picture: AnimatedSprite2D

func _initialize() -> void:
	call_deferred("_check")

## [drawn foot y − root y, sort item y − root y, picture position, picture offset]
func _row() -> Array:
	var item: Node2D = picture
	while item.get_parent() != actor:
		item = item.get_parent()
	return [picture.global_position.y + picture.offset.y - actor.global_position.y, item.global_position.y - actor.global_position.y,
		[picture.position.x, picture.position.y], [picture.offset.x, picture.offset.y]]

func _check() -> void:
	room = load("res://addons/workbench_play/map.gd").new()
	root.add_child(room)
	var opened: bool = room.open(OS.get_cmdline_user_args()[0])
	actor = Node2D.new()
	actor.position = room.cell_center(Vector2i(7, 5))
	picture = AnimatedSprite2D.new()
	picture.offset = Vector2(0, -10)
	actor.add_child(picture)
	room.add_actor(actor, 0, picture)
	await process_frame
	var rows := [_row()]
	# The game's play_motion: the new motion's frames are taller, so its offset is -20.
	picture.offset = Vector2(0, -20)
	await process_frame
	rows.append(_row())
	# Two sideways nudges of the picture by the game.
	picture.position.x += 1
	await process_frame
	picture.position.x += 1
	await process_frame
	rows.append(_row())
	# In one frame the actor steps down to the ground and the game sets an offset of -34.
	actor.position = room.cell_center(Vector2i(3, 9))
	picture.offset = Vector2(0, -34)
	await process_frame
	rows.append(_row())
	# Back up on the raised floor, then out of the room.
	actor.position = room.cell_center(Vector2i(7, 5))
	await process_frame
	room.remove_child(actor)
	await process_frame
	var out := {"opened": opened, "rows": rows, "backParent": picture.get_parent() == actor,
		"back": [[picture.position.x, picture.position.y], [picture.offset.x, picture.offset.y]], "loaderNodes": actor.get_child_count()}
	print("RESULT " + JSON.stringify(out))
	actor.free()
	quit()
