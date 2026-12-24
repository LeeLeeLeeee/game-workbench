extends SceneTree
## W202: the hero's own jump in a room, played with real keys (tests/godot/jump.test.ts).

const FLOOR := 176.0
const STATUS := {"kind": "ice", "ms": 100000, "damagePerSecond": 0, "move": "stop", "cover": 0, "layers": {"ground": {"on": false, "strength": 0},
	"body": {"on": false}, "attach": {"on": false, "strength": 0}, "scatter": {"on": false, "strength": 0}}}
var scene: Node2D
var body: Node
var hero: Node2D

func _initialize() -> void:
	call_deferred("_run")

func check(ok: bool, what: String) -> void:
	if not ok:
		print("FAILED ", what)

func steps(count: int) -> void:
	for i in count:
		await process_frame

func key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func open(name: String) -> void:
	scene = load("res://rooms/%s/room.tscn" % name).instantiate()
	root.add_child(scene)
	await steps(4)
	body = scene.side_body
	hero = scene.player

func stand(x: float) -> void:
	for code: Key in [KEY_SPACE, KEY_UP, KEY_LEFT, KEY_RIGHT]:
		key(code, false)
	await steps(12)
	hero.position = Vector2(x, FLOOR)
	body.velocity = Vector2.ZERO
	await steps(4)

## A whole jump, until its feet are about five frames above the floor.
func leap(x: float) -> void:
	await stand(x)
	key(KEY_SPACE, true)
	await steps(20)
	key(KEY_SPACE, false)
	while body.velocity.y < 0.0 or hero.position.y < FLOOR - 22.0:
		await steps(1)

## Whether it leaves the floor again in the next frames.
func jumps_again(count := 20) -> bool:
	var up := false
	for i in count:
		await steps(1)
		up = up or body.velocity.y < 0.0
	return up

## Stopped, also soon after the last time (status.gd would only slow it then).
func freeze(status: Dictionary) -> void:
	status.erase("status")
	if status.has("stopLimit"):
		status.stopLimit = {"until": 0, "restUntil": 0}
	scene.fight.Status.put(status, STATUS, status.clock)

func highest(count: int) -> float:
	var top := FLOOR
	for i in count:
		await steps(1)
		top = minf(top, hero.position.y)
	return (FLOOR - top) / 16.0

func _run() -> void:
	root.size = Vector2i(640, 360)
	await open("easy")
	var status: Dictionary = scene.fight.player.status
	check(body.jump_cells == 3.25 and body.rise_seconds == 0.4, "the easy jump keeps the usual height")
	check(scene.fight.enemies[0].body._jump.low_cells == 0.0, "an enemy has no jump of the hero's")

	# Pressed just before landing: it jumps again and its picture starts over, though no step stood on the floor.
	await leap(300)
	key(KEY_SPACE, true)
	var before: float = scene.character_motion._ms
	while body.velocity.y >= 0.0 and before < 5000.0:
		before = scene.character_motion._ms
		await steps(1)
	check(before > 300.0 or before < 40.0, "the first jump's picture went on: %s" % before)
	check(scene.character_motion.motion == "점프" and scene.character_motion._ms < 40.0, "the picture starts over: %s %s" % [scene.character_motion.motion, scene.character_motion._ms])
	check(not await jumps_again(6) or body.jumped, "it is in its second jump")

	# A tap is a low jump.
	await stand(300)
	key(KEY_SPACE, true)
	await steps(2)
	key(KEY_SPACE, false)
	var low := await highest(40)
	check(low > 1.3 and low < 1.6, "a tap goes %s cells" % low)

	# ↑ in the air over a weapon is for the weapon; Space jumps.
	await stand(48)
	check(scene.weapons.held.item == "sword", "takes the first weapon")
	await leap(112)
	key(KEY_UP, true)
	check(not await jumps_again(), "↑ before landing on a weapon does not jump")
	check(scene.weapons.held.item == "sword", "nor does it swap by itself")
	key(KEY_UP, false)
	await steps(3)
	key(KEY_UP, true)
	await steps(4)
	check(scene.weapons.held.item == "pistol" and body.on_floor, "the next ↑ swaps: %s" % scene.weapons.held)
	await leap(112)
	key(KEY_SPACE, true)
	check(await jumps_again(), "Space before landing on a weapon jumps")
	await leap(300)
	key(KEY_UP, true)
	check(await jumps_again(), "↑ before landing elsewhere jumps")

	# Frozen: a press before it or in it is dropped, and letting go of the key does not cut the jump.
	await leap(300)
	key(KEY_SPACE, true)
	await steps(2) # The body sees the press first.
	freeze(status)
	check(not await jumps_again(), "frozen after the press")
	scene.fight.Status.end(status, status.clock)
	status.erase("status")
	check(not await jumps_again(), "nor once it is free")
	await stand(300)
	freeze(status)
	key(KEY_SPACE, true)
	check(not await jumps_again(4), "frozen, it does not jump")
	key(KEY_SPACE, false)
	await steps(1)
	status.erase("status")
	check(not await jumps_again(), "a press while frozen is forgotten")
	await stand(300)
	key(KEY_SPACE, true)
	await steps(3)
	freeze(status)
	await steps(1)
	key(KEY_SPACE, false)
	var whole := await highest(40)
	check(whole > 3.0, "let go while frozen it still goes %s cells" % whole)
	status.erase("status")

	# A talk that opens after the press takes the key.
	await leap(300)
	key(KEY_SPACE, true)
	await steps(2)
	paused = true
	await steps(3)
	key(KEY_SPACE, false)
	await steps(1)
	paused = false
	check(not await jumps_again(), "a pause forgets the press")
	scene.free()

	# A height of its own: the body, and through it drop_spots.gd, has it, and it is reached.
	await open("high")
	check(body.jump_cells == 5.0 and is_equal_approx(body.rise_seconds, 0.5), "its own height and time")
	await stand(300)
	key(KEY_SPACE, true)
	var high := await highest(60)
	check(absf(high - 5.0) < 0.05, "it goes %s cells" % high)
	scene.free()
	print("JUMP ROOM OK")
	quit()
