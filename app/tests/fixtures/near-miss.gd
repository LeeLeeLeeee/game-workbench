extends SceneTree
## W278: the cue for a near pass in a room (tests/godot/near-miss.test.ts).

## The room's own near_miss.gd with every cue counted.
const COUNTED := """extends "res://rooms/%s/near_miss.gd"
var cues := 0
func finish(open := true) -> bool:
	var play := super.finish(open)
	cues += int(play)
	return play
"""

var scene: Node2D
var enemy: Dictionary
var near: RefCounted

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _open(room: String) -> void:
	change_scene_to_file("res://rooms/%s/room.tscn" % room)
	await scene_changed
	for i in 3:
		await physics_frame
	scene = current_scene
	enemy = scene.get("fight").enemies[0]
	enemy.rest_until = INF
	var counted := GDScript.new()
	counted.source_code = COUNTED % room
	counted.reload()
	near = counted.new(8.0)
	scene.get("fight")._near = near

## Keeps the hero this far from the enemy. The boxes are 10 px to each side of the feet.
func _beside(x: float, frames := 5) -> void:
	for i in frames:
		scene.get("player").position = enemy.node.position + Vector2(x, 0)
		await physics_frame

func _pass(x: float) -> int:
	var before: int = near.cues
	await _beside(60)
	await _beside(x)
	await _beside(60)
	return near.cues - before

func _run() -> void:
	await _open("touch")
	_check(await _pass(24) == 1, "a near pass of one that hurts by touch")
	_check(await _pass(30) == 0, "too far")
	_check(await _pass(15) == 0 and scene.get("life").hp == 4, "a touch is no near pass")
	_check(await _pass(24) == 0, "nor what goes by in the safe time after it")
	await _beside(60, 70)
	await _beside(24)
	var before: int = near.cues
	scene.get("fight")._defeat(enemy)
	for i in 5:
		await physics_frame
	_check(near.cues == before, "one felled beside the hero did not go by")
	for room in ["plain", "top"]:
		await _open(room)
		_check(await _pass(24) == 0, "a body that does not hurt: " + room)
	print("NEAR_OK")
	quit()
