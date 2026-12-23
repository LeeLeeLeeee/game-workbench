extends SceneTree
## W155: rolling (tests/godot/roll.test.ts).

## The farthest right a node was drawn: read after every other node of the frame.
class Farthest extends Node:
	var node: Node2D
	var x := 0.0

	func _init(watched: Node2D) -> void:
		node = watched
		process_priority = 100

	func _process(_delta: float) -> void:
		x = maxf(x, node.position.x)

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

var scene: Node2D
var events: Array[String] = []

## Rolls while the foe strikes, both starting together; the health lost.
func _rolled(key: Key) -> int:
	await _frames(60)
	var hero: Node2D = scene.get("player")
	var enemy: Dictionary = scene.get("fight").enemies[0]
	var life: Node = scene.get("life")
	hero.position.x = 100
	enemy.node.position.x = 180
	life.hp = 5
	life._safe_left = 0.0
	await _frames(1)
	enemy.plays[0].play.cast(hero.position)
	if key != KEY_NONE:
		_key(key, true)
	await _frames(20)
	_key(key, false)
	return 5 - life.hp

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top-down"]:
		scene = load("res://rooms/%s/room.tscn" % view).instantiate()
		root.add_child(scene)
		await _frames(3)
		var fight: Node = scene.get("fight")
		var hero: Node2D = scene.get("player")
		events = []
		for play in fight.player_plays:
			play.combat_event.connect(func(event: Dictionary) -> void: events.append(event.kind))
		_check(await _rolled(KEY_NONE) == 1, view + " the strike lands on a hero that stands")
		_check(await _rolled(KEY_SHIFT) == 0, view + " not in the roll's safe time")
		_check(absf(hero.position.x - 148) < 1.5, "%s and no push either: %.1f" % [view, hero.position.x])
		_check(await _rolled(KEY_Q) == 1, view + " but after it")
		_check(await _rolled(KEY_W) == 1, view + " and a roll without one is hit")
		_check(await _rolled(KEY_NONE) == 1, view + " the safe time does not stay")
		_check(not "miss" in events, "%s a roll misses nobody: %s" % [view, events])

		# A wall at x 320 to 336: the roll ends in front of it, and the hero can walk away and through nothing.
		for key: Key in [KEY_SHIFT, KEY_E]:
			await _frames(60)
			hero.position.x = 300
			await _frames(2)
			var watch := Farthest.new(hero)
			root.add_child(watch)
			_key(key, true)
			await _frames(60)
			_key(key, false)
			_check(watch.x <= 317.0 and watch.x > 308.0, "%s stops at the wall: %.1f" % [view, watch.x])
			watch.free()
			_key(KEY_LEFT, true)
			await _frames(30)
			_key(KEY_LEFT, false)
			_check(hero.position.x < 290, "%s walks away from it: %.1f" % [view, hero.position.x])
			_key(KEY_RIGHT, true)
			await _frames(3)
			_key(KEY_RIGHT, false)
			await _frames(2)
		scene.free()
	print("ROLL_OK")
	quit()
