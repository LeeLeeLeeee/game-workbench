extends SceneTree
## W222: what a snake's head or a walker's body carries turns with it, and shows through a high wall
## (tests/godot/trail-carries.test.ts). Prints FAILED lines and CARRIES_OK.

## Tells when everything else of a frame is in its place.
class Late extends Node:
	signal done
	func _init() -> void:
		process_priority = 4096
	func _process(_delta: float) -> void:
		done.emit()

func _drawn() -> void:
	var late := Late.new()
	root.add_child(late)
	await late.done
	late.queue_free()

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	root.size = Vector2i(640, 360)
	await call("_" + OS.get_cmdline_user_args()[0])
	print("CARRIES_OK")
	quit()

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _open(room: String) -> Node2D:
	if current_scene != null:
		current_scene.free()
	var scene: Node2D = load("res://rooms/%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	current_scene = scene
	for i in 3:
		await process_frame
	return scene

## It and its hands notice nobody, so only the check moves it.
func _still(scene: Node2D) -> Dictionary:
	var enemy: Dictionary = scene.fight.enemies[0]
	enemy.rest_until = INF
	for one: Dictionary in [enemy] + enemy.parts:
		one.stats.sight = 0.0
	return enemy

func _walk(enemy: Dictionary, to: Vector2) -> void:
	while enemy.node.position != to:
		await physics_frame
		enemy.node.position = enemy.node.position.move_toward(to, 0.8)
		enemy.snake.follow(true)

func _turn() -> void:
	var scene := await _open("open")
	var enemy := _still(scene)
	scene.fight.player.node.position = Vector2.ZERO
	var front: Sprite2D = enemy.snake.front
	var weapon: Sprite2D = front.get_node_or_null("Weapon")
	_check(weapon != null and weapon.visible and weapon.texture != null and weapon.self_modulate.a == 1.0, "a weapon is seen")
	_check(enemy.parts.size() == 2, "two hands")
	if weapon == null or enemy.parts.size() != 2:
		return
	var painted := Rect2(front.texture.get_image().get_used_rect())
	painted.position -= front.texture.get_size() / 2.0
	var from: Vector2 = enemy.node.position
	var sides := {}
	for to: Vector2 in [Vector2(40, 0), Vector2(40, 60), Vector2(-20, 60), Vector2(-20, 10), Vector2(25, 45)]:
		await _walk(enemy, from + to) # A walker that stands turns back to the side it faces, so it is looked at right away.
		await physics_frame
		await _drawn()
		var now := front.global_transform
		sides[roundi(rad_to_deg(now.get_rotation()))] = true
		var grip := now.affine_inverse() * weapon.to_global(Vector2(3.5, 12.5) + weapon.offset)
		var tip := now.affine_inverse() * weapon.to_global(Vector2(13.5, 2.5) + weapon.offset)
		_check((tip - grip).normalized().distance_to(Vector2.RIGHT) < 0.01, "the weapon points ahead: %s" % (tip - grip))
		_check(absf(grip.x - painted.end.x) < 3.0 and absf(grip.y - painted.get_center().y) < 1.0, "in its mouth: %s" % grip)
		for i in 2:
			var hand: Dictionary = enemy.parts[i]
			var side := 1.0 if i == 0 else -1.0 # The second one was put on looking left.
			var sprite: Sprite2D = hand.sprite
			_check(now.affine_inverse().basis_xform(sprite.global_transform.x * (-1.0 if sprite.flip_h else 1.0)).distance_to(Vector2(side, 0)) < 0.01, "hand %d turns with it: %s" % [i, sprite.global_rotation])
			_check(now.affine_inverse().basis_xform(sprite.global_transform.y).distance_to(Vector2(0, 1)) < 0.01, "hand %d is not upside down on it" % i)
			_check((now.affine_inverse() * hand.node.global_position).distance_to(Vector2(6, -20 * side)) < 0.01, "hand %d keeps its place on it" % i)
			var target: Dictionary = scene.fight.player_play.state.targets.filter(func(one: Dictionary) -> bool: return one.id == hand.id)[0]
			_check(target.facing.distance_to(now.x.normalized() * side) < 0.01, "hand %d is hit where it is drawn: %s" % [i, target.facing])
			var before: Node2D = sprite
			while not "ahead" in before:
				before = before.get_parent()
			var over: float = enemy.node.get_meta(&"workbench_over", enemy.node).global_position.y
			_check(before.global_position.y > over, "hand %d is drawn over it: %s %s" % [i, before.global_position.y, over])
	_check(sides.size() == 5, "it looked five ways: %s" % [sides.keys()])
	# In a swing the weapon is the picture its hand has in that cut; the place of that hand does not count.
	var held: Node = enemy.sprite.get_node("Held")
	held._character.motions["공격"].hand = {"version": 1, "frames": [null, {"at": [1, 1], "pose": "swing_a", "layer": "front"}, null]}
	var place := weapon.position
	enemy.sprite.set_meta(&"workbench_motion", "공격")
	enemy.sprite.set_meta(&"workbench_cut", 1)
	held._process(0.0)
	_check(weapon.visible and weapon.region_rect.position.x == 32.0 and weapon.position == place, "it swings in the mouth: %s" % weapon.region_rect)
	# Off to strike a hand is upright, as its own pictures are drawn.
	var hand: Dictionary = enemy.parts[0]
	hand.away = true
	hand.rest_until = INF
	hand.stats.speed = 0.0
	for i in 30:
		hand.away = true
		hand.node.position = Vector2(40, 40)
		await physics_frame
	_check(absf(hand.sprite.global_rotation) < 0.01, "a hand that is off stands upright: %s" % hand.sprite.global_rotation)

## By itself: it goes off when the hero is near, upright, strikes, and is back on it, turned, once the hero is gone.
func _strike() -> void:
	var scene := await _open("open")
	var enemy: Dictionary = scene.fight.enemies[0]
	enemy.rest_until = INF
	var hand: Dictionary = enemy.parts[0]
	var hero: Node2D = scene.fight.player.node
	await _walk(enemy, enemy.node.position + Vector2(0, 40)) # It looks down.
	hero.position = enemy.node.position + Vector2(90, 20)
	var seen := {"off": false, "struck": false, "upright": false}
	for i in 240:
		await physics_frame
		seen.off = seen.off or hand.away
		seen.struck = seen.struck or not hand.plays[0].play.state.casts.is_empty()
		seen.upright = seen.upright or hand.away and absf(hand.sprite.rotation) < 0.01
	_check(seen.off and seen.struck and seen.upright, "it goes off upright and strikes: %s" % seen)
	hero.position = Vector2(20, 300)
	for i in 240:
		await physics_frame
	await _drawn()
	var front: Sprite2D = enemy.snake.front
	_check(not hand.away and front.to_local(hand.node.global_position).distance_to(Vector2(6, -20)) < 0.01, "it is back in its place: %s" % front.to_local(hand.node.global_position))
	_check(front.global_transform.basis_xform_inv(hand.sprite.global_transform.y).distance_to(Vector2(0, 1)) < 0.01, "and turned again")

func _picture() -> Image:
	for i in 2:
		await process_frame
	await RenderingServer.frame_post_draw
	return root.get_texture().get_image()

## Behind a wall two cells high all of it is covered but for what reaches past the wall.
func _hidden() -> void:
	var scene := await _open("tight")
	var enemy := _still(scene)
	scene.fight.player.node.position = Vector2(48, 112)
	await _walk(enemy, enemy.node.position + Vector2(60, 0))
	for i in 30:
		await physics_frame
	scene.process_mode = Node.PROCESS_MODE_DISABLED
	scene.room.process_mode = Node.PROCESS_MODE_ALWAYS
	var shown := await _picture()
	enemy.node.set_meta(&"workbench_silhouette", false)
	var plain := await _picture()
	var front: Sprite2D = enemy.snake.front
	var painted := front.texture.get_image()
	var to_screen := root.get_screen_transform() * front.get_global_transform_with_canvas()
	var changed := 0
	for y in shown.get_height():
		for x in shown.get_width():
			if shown.get_pixel(x, y).is_equal_approx(plain.get_pixel(x, y)):
				continue
			changed += 1
			var at := to_screen.affine_inverse() * Vector2(x + 0.5, y + 0.5) + Vector2(painted.get_size()) / 2.0
			_check(Rect2(-1, -1, painted.get_width() + 2, painted.get_height() + 2).has_point(at), "only over it: %s" % at)
	var area := 0
	for y in painted.get_height():
		for x in painted.get_width():
			area += int(painted.get_pixel(x, y).a > 0.5)
	var part := changed / (area * absf(to_screen.determinant()))
	_check(part > 0.8 and part < 1.1, "its shape shows through: %s" % part)
	scene = await _open("open")
	_check(scene.room._ghosts.size() == 1 and not scene.room._ghosts.values()[0].visible, "nothing where no wall is")

func _plain() -> void:
	var scene := await _open("tight")
	_check(scene.room._ghosts.is_empty(), "no silhouette")
	_check(scene.fight.enemies[0].node.get_node_or_null("Held") == null, "no weapon")
