extends SceneTree
## W216: an enemy that hurts by touch (tests/godot/enemy-touch.test.ts).

var scene: Node2D
var enemy: Dictionary
var hero: Node2D
var life: Node

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _press(key: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = key
	event.pressed = pressed
	Input.parse_input_event(event)

func _take() -> void:
	scene = current_scene
	enemy = scene.get("fight").enemies[0]
	hero = scene.get("player")
	life = scene.get("life")

func _open(room: String) -> void:
	change_scene_to_file("res://rooms/%s/room.tscn" % room)
	await scene_changed
	await _frames(3)
	_take()

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

## Keeps the hero this far from the enemy, wherever it walks.
func _beside(offset: Vector2, frames: int) -> void:
	for i in frames:
		hero.position = enemy.node.position + offset
		scene.get("side_body").velocity = Vector2.ZERO
		await physics_frame

## Waits for the fresh room; the frames it took, or -1.
func _again(limit: int) -> int:
	var old := scene
	for i in limit:
		await physics_frame
		if current_scene != null and current_scene != old and current_scene.get("player") != null:
			await _frames(2)
			_take()
			return i
	return -1

func _run() -> void:
	root.size = Vector2i(640, 360)
	# Without the setting nothing changes: two bodies in one place and no harm.
	await _open("plain")
	await _beside(Vector2.ZERO, 90)
	_check(life.hp == 2, "an enemy without the setting hurts nobody: %d" % life.hp)

	await _open("touch")
	_check(enemy.plays.is_empty() and life.hp == 2 and life.max_hp == 2, "no attack of its own, health 2")
	# The hero stands on its floor in its sight: it goes on walking its round.
	var least := INF
	var most := -INF
	for i in 600:
		hero.position.x = enemy.home.x - 60.0
		await physics_frame
		least = minf(least, enemy.node.position.x)
		most = maxf(most, enemy.node.position.x)
	_check(least >= enemy.home.x - 32.5 and most <= enemy.home.x + 32.5 and most - least > 60.0, "does not go after the hero: %.1f to %.1f" % [least, most])
	_check(life.hp == 2, "nor hurts one it does not touch")
	# The boxes: 10 px of the hero's and 12 of the enemy's from their feet to each side, 8 high.
	await _beside(Vector2(23, 0), 20)
	_check(life.hp == 2, "a pixel beside it is safe")
	await _beside(Vector2(0, -9), 20)
	_check(life.hp == 2, "a pixel over it is safe")
	await _beside(Vector2(21, 0), 2)
	_check(life.hp == 1, "a touch takes one: %d" % life.hp)
	await _beside(Vector2(21, 0), 50)
	_check(life.hp == 1, "and no more for a second: %d" % life.hp)
	await _beside(Vector2(21, 0), 20)
	_check(life.hp == 0 and life.down, "the second one fells the hero: %d" % life.hp)
	var waited := await _again(400)
	_check(waited > 130 and waited < 160, "starts again by itself after 2.5 s: %d frames" % waited)
	_check(life.hp == 2 and not life.down and hero.position.distance_to(Vector2(40, 128)) < 1.0, "whole again at the door: %d %s" % [life.hp, hero.position])
	_check(absf(enemy.node.position.x - enemy.home.x) < 3.0, "and the enemy is back on its spot")

	life.hp = 1
	await _beside(Vector2.ZERO, 3)
	_check(life.down, "felled by a touch again")
	await _frames(10)
	_press(KEY_R, true)
	waited = await _again(60)
	_press(KEY_R, false)
	_check(waited >= 0 and waited < 10, "R starts again at once: %d frames" % waited)

	# Felled enemies hurt nobody while they fade.
	var node: Node2D = enemy.node
	scene.get("fight")._defeat(enemy)
	hero.position = node.position
	await _frames(5)
	_check(life.hp == 2, "a felled one hurts nobody")

	# A roll with a safe part goes through it.
	await _open("roll")
	_check(scene.get("fight").player_attack(), "rolls")
	await _beside(Vector2.ZERO, 10)
	_check(life.hp == 2, "safe inside the skill's safe part: %d" % life.hp)
	await _beside(Vector2.ZERO, 40)
	_check(life.hp == 1, "and not after it: %d" % life.hp)
	print("TOUCH_OK")
	quit()
