extends SceneTree
## W190: where an enemy's health bar and its damage numbers are, and how it stands after its attack (tests/godot/enemy-feel.test.ts).

const GAP := 5 # px between the body and the bar over it.
const MOTION_MS := 300
const COOLDOWN_MS := 1200

var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		failures.append(name)

func _open(room: String) -> Node2D:
	var scene := load("res://rooms/%s/room.tscn" % room).instantiate() as Node2D
	root.add_child(scene)
	for i in 2:
		await physics_frame
	return scene

func _bar(room: String, over_feet: int) -> void:
	var scene := await _open(room)
	var fight = scene.get("fight")
	var enemy: Dictionary = fight.enemies[0]
	var up: float = enemy.height + GAP # As it was: over the canvas.
	if fight.has_method("_bar_height"):
		up = fight._bar_height(enemy)
	_check(is_equal_approx(up, over_feet + GAP), "%s: the bar is %.1f over the feet, not %d" % [room, up, over_feet + GAP])
	var numbers: Array = []
	for i in 300:
		scene.get("life").hp = 5
		if "facing" in fight:
			fight.facing = (enemy.node.position - fight.player.node.position).normalized()
		fight.player_attack()
		await physics_frame
		# The enemy strikes back, and what the hero loses has its own number.
		numbers = scene.get("screen_hud")._damage.filter(func(entry: Dictionary) -> bool:
			return absf(entry.point.x - enemy.sprite.global_position.x) < 1.0)
		if enemy.hp < enemy.max_hp:
			break
	_check(numbers.size() == 1, "%s: one hit shows one number over the enemy, not %d" % [room, numbers.size()])
	if numbers.size() == 1:
		var over: Vector2 = enemy.sprite.global_position - numbers[0].point
		_check(is_equal_approx(over.y, over_feet + GAP),
			"%s: the number starts %.1f over the feet, not %d" % [room, over.y, over_feet + GAP])
	scene.free()

## The attack's picture while it is played, the standing one after it, and the next attack no sooner than before.
func _rest(room: String, has_idle: bool) -> void:
	var scene := await _open(room)
	var fight = scene.get("fight")
	var enemy: Dictionary = fight.enemies[0]
	var sprite: Sprite2D = enemy.sprite
	var placed: Texture2D = enemy.base.texture
	var play: Node2D = enemy.plays[0].play
	var starts: Array[int] = []
	var attacked := 0
	var stood := 0
	var held := 0
	for i in 400:
		scene.get("life").hp = 5
		await physics_frame
		await process_frame
		if play.state.casts.is_empty():
			continue
		var cast: Dictionary = play.state.casts.back()
		if starts.is_empty() or starts.back() != cast.time:
			starts.append(cast.time)
			if starts.size() == 3:
				break
		var motion := str(sprite.get_meta(&"workbench_motion", ""))
		if cast.clock < MOTION_MS:
			_check(motion == "공격", "%s shows its attack at %d ms: %s" % [room, cast.clock, motion])
			attacked += 1
		elif cast.clock > MOTION_MS + 40 and not cast.ready: # A frame or two later at most.
			if motion == "대기" if has_idle else sprite.texture == placed and sprite.hframes == 1:
				stood += 1
			else:
				held += 1
	_check(attacked > 10 and stood > 10 and held == 0, "%s stands after its attack: attack %d, standing %d, held %d" % [room, attacked, stood, held])
	_check(starts.size() == 3, room + " strikes again")
	for i in range(1, starts.size()):
		var wait := starts[i] - starts[i - 1]
		print("WAIT %s %d" % [room, wait])
		_check(wait >= COOLDOWN_MS and wait <= COOLDOWN_MS + 50, "%s rests as long as before: %d ms" % [room, wait])
	scene.free()

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top", "quarter"]:
		var side := view == "side"
		await _bar(view + "_plain", 28)
		await _bar(view + "_smooth", 40)
		# A raised spear is not the body. From above the boxes lie on the floor, so there the picture tells.
		await _bar(view + "_spear", 28 if side else 40)
		await _bar(view + "_spear_big", 56 if side else 80)
		await _bar(view + "_tight", 48) # The bar was over this picture already.
		if not side:
			await _bar(view + "_floor", 28)
		await _rest(view + "_acting", true)
		await _rest(view + "_plain", false)
	for failure in failures:
		print("FAILED " + failure)
	if failures.is_empty():
		print("ENEMY_FEEL_OK")
	quit()
