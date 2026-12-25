extends SceneTree
## W223: enemies that go as a snake or on legs in quarter and side rooms, as the room and the fight handle them
## (tests/godot/trail-views.test.ts). Arguments: what to look at, the room. Prints FAILED lines and VIEWS_OK.

var scene: Node2D
var enemy: Dictionary
var hero: Node2D
var life: Node

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _steps(count: int) -> void:
	for i in count:
		await physics_frame

func _take() -> void:
	scene = current_scene
	enemy = scene.fight.enemies[0]
	hero = scene.player
	life = scene.life

func _run() -> void:
	root.size = Vector2i(640, 360)
	var given := OS.get_cmdline_user_args()
	change_scene_to_file("res://rooms/%s/room.tscn" % given[1])
	await scene_changed
	await _steps(3)
	_take()
	_check(enemy.snake != null, "it has its parts")
	if enemy.snake != null:
		await call("_" + given[0])
	print("VIEWS_OK")
	quit()

func _side() -> bool:
	return scene.room.view == "side"

func _still() -> void:
	enemy.rest_until = INF
	for one: Dictionary in [enemy] + enemy.parts:
		one.stats.sight = 0.0

func _place_hero(at: Vector2) -> void:
	hero.position = at
	if _side():
		scene.side_body.velocity = Vector2.ZERO

func _target(id: String) -> Dictionary:
	return scene.fight.player_play.state.targets.filter(func(one: Dictionary) -> bool: return one.id == id)[0]

## Where the skills can hit it now, in the room.
func _hit_area(id: String) -> Rect2:
	var corners: Array = scene.fight.player_play._core.hurt_shapes(_target(id))[0].shape.corners
	var area := Rect2(corners[0].x, corners[0].y, 0, 0)
	for corner: Dictionary in corners:
		area = area.expand(Vector2(corner.x, corner.y))
	return area

func _strike(left: bool) -> void:
	scene.fight._face(scene.fight.player, left)
	if _side():
		scene.side_body.facing = -1 if left else 1
	else:
		scene.fight.facing = Vector2.LEFT if left else Vector2.RIGHT
	for i in 60:
		if scene.fight.player_attack():
			break
		await physics_frame
	await _steps(30)

## The shadow and the status go below the place it stands on when its part is painted lower than that.
func _under() -> Vector2:
	var picture: Image = enemy.snake.front.texture.get_image()
	var painted := picture.get_used_rect().end.y - picture.get_height() / 2.0
	return Vector2(0, maxf(0.0, painted * enemy.sprite.scale.y - enemy.snake.rise))

## The room sees one picture of it, under the node the game moves.
func _looks() -> void:
	_still()
	await _steps(5)
	var snake: Node2D = enemy.snake
	_check(enemy.sprite.self_modulate.a == 0.0, "its own sheet is not seen")
	_check(snake.stand.global_position.distance_to(enemy.sprite.global_position + _under()) < 0.01, "it stands on its place: %s %s" % [snake.stand.global_position, enemy.sprite.global_position])
	var shown: Node2D = enemy.node
	if scene.room._ghosts.has(shown):
		_check(scene.room._ghost_source(shown) == snake.front, "what shows through a wall is the part it is drawn by")
	_check(scene.room.get_children().filter(func(one: Node) -> bool: return String(one.name).begins_with("Silhouette")).size() == scene.room._ghosts.size(), "one silhouette for each")
	var top: float = snake.front.global_position.y - enemy.sprite.global_position.y
	_check(enemy.body_height == snake.reach and -top <= snake.reach + 0.01, "the health bar is over it: %s %s" % [top, snake.reach])

## The part that can be hit is hit from both sides, the rest is not; mirrored with the way it looks from the side.
func _hits() -> void:
	_still()
	await _steps(5)
	var box: Rect2 = enemy.snake.box
	var at: Vector2 = enemy.node.position
	var want := box
	if _side() and enemy.left:
		want.position.x = -box.end.x
	var area := _hit_area(enemy.id)
	_check(area.position.distance_to(at + want.position) < 0.01 and area.size.distance_to(want.size) < 0.01, "hit where it is drawn: %s, not %s" % [area, Rect2(at + want.position, want.size)])
	if _side():
		_check(absf(enemy.snake.front.global_position.y - at.y + enemy.snake.rise) < 0.01, "at the height it is drawn: %s %s" % [enemy.snake.rise, enemy.snake.front.global_position - at])
	print("AREA %s" % JSON.stringify([area.position.x - at.x, area.position.y - at.y, area.size.x, area.size.y]))
	if _side(): # Looking the other way it is hit there.
		scene.fight._face(enemy, not enemy.left)
		await _steps(2)
		var turned := _hit_area(enemy.id)
		_check(absf(turned.position.x - at.x + area.end.x - at.x) < 0.01 and turned.size == area.size, "mirrored when it turns: %s, before %s" % [turned, area])
	for left: bool in [false, true]:
		var before: int = enemy.hp
		_place_hero(enemy.node.position + Vector2(38 if left else -38, 0))
		await _strike(left)
		_check(enemy.hp == before - 1, "hit from the %s: %d of %d" % ["right" if left else "left", enemy.hp, before])
	var hp: int = enemy.hp
	_place_hero(enemy.node.position + Vector2(-150, 0))
	await _strike(false)
	_check(enemy.hp == hp, "nothing from afar")

## By itself: it comes at the hero, strikes it until it is down, and the room begins again.
func _chase() -> void:
	var from: float = enemy.node.position.distance_to(hero.position)
	var hp: int = life.max_hp
	life.hp = 2
	var nearest := from
	for i in 3600:
		await physics_frame
		if current_scene == null or current_scene != scene or life.down:
			break
		nearest = minf(nearest, enemy.node.position.distance_to(hero.position))
		_check(enemy.snake.moved().length() < 6.0, "it never falls behind: %s" % enemy.snake.moved())
	_check(from - nearest > 20.0, "it comes: %.1f to %.1f" % [from, nearest])
	_check(life == null or not is_instance_valid(life) or life.hp <= 0, "it brings the hero down: %d of %d" % [life.hp if is_instance_valid(life) else 0, 2])
	print("CHASE %.1f %.1f %d" % [from, nearest, scene.fight.enemy_casts if is_instance_valid(scene) else -1])
	for i in 600:
		if current_scene != null and current_scene != scene and current_scene.get("fight") != null:
			break
		if i == 60:
			life.restart()
		await physics_frame
	_check(current_scene != scene, "the room begins again")
	await _steps(5)
	_take()
	_check(enemy.snake != null and life.hp == hp, "as it was: %d" % life.hp)

## A blow pushes it, it falls whole, and nothing is left of it.
func _fells() -> void:
	_still()
	var node: Node2D = enemy.node
	var from: Vector2 = node.position
	_place_hero(from + Vector2(-38, 0))
	await _strike(false)
	_check(node.position.x > from.x + 10.0, "pushed: %s" % (node.position - from))
	_check(enemy.snake.moved().length() < 0.01, "all of it goes along")
	for i in 5:
		if not scene.fight.enemies.is_empty():
			_place_hero(node.position + Vector2(-38, 0))
			await _strike(false)
	_check(scene.fight.enemies.is_empty(), "felled")
	await _steps(90)
	_check(not is_instance_valid(node), "and gone")

## The hands and the weapon keep their place on it, on whatever floor it stands and whichever way it looks.
func _holds() -> void:
	_still()
	_place_hero(enemy.node.position + Vector2(-90, 0))
	var to: Vector2 = enemy.node.position
	for way: Vector2 in ([Vector2(60, 0), Vector2(-60, 0)] if _side() else [Vector2(40, 0), Vector2(40, 30), Vector2(-20, 20), Vector2(0, -10)]):
		while enemy.node.position.distance_to(to + way) > 0.01 and scene.fight.enemies.size() > 0:
			await physics_frame
			enemy.node.position = enemy.node.position.move_toward(to + way, 0.8)
			if _side():
				scene.fight._face(enemy, way.x < 0.0)
			enemy.snake.follow(true)
		await _steps(2)
		await process_frame
		var front: Sprite2D = enemy.snake.front
		_check(front.get_node("Weapon").visible, "the weapon is in its mouth")
		for part: Dictionary in enemy.parts:
			var place := front.to_global(Vector2(part.part.at[0], part.part.at[1]))
			_check(part.sprite.global_position.distance_to(place) < 0.6, "a hand stays on it going %s: %s, not %s" % [way, part.sprite.global_position, place])
			var area := _hit_area(part.id)
			_check(area.size.x > 4.0 and area.size.y > 4.0, "a hand can be hit: %s" % area)

func _touch() -> void:
	_still()
	life._safe_left = 0.0
	var hp: int = life.hp
	_place_hero(enemy.node.position + Vector2(-100, 0))
	await _steps(20)
	_check(life.hp == hp, "nothing from afar: %d" % life.hp)
	for i in 20:
		_place_hero(enemy.node.position)
		await physics_frame
	_check(life.hp == hp - 1, "its body hurts: %d of %d" % [life.hp, hp])

## It falls onto the platform and is told so.
func _drop() -> void:
	_still()
	var top := 5.0 * 32.0
	_check(enemy.node.position.y < top, "it begins in the air: %s" % enemy.node.position)
	await _steps(120)
	_check(enemy.node.position.y == top and enemy.body.on_floor, "it stands on the platform: %s" % enemy.node.position)
	_check(enemy.snake.moved() == Vector2.ZERO, "with its parts")
	_check(enemy.snake.stand.global_position.distance_to(enemy.node.global_position + _under()) < 0.01, "where it is drawn: %s" % enemy.snake.stand.global_position)
	# Off the platform's end.
	enemy.node.position.x += 200.0
	await _steps(120)
	_check(enemy.node.position.y == 8.0 * 32.0, "and then on the floor: %s" % enemy.node.position)

## Up the stair to the hero, its picture on whatever floor it is on.
func _climbs() -> void:
	var low: Vector2 = enemy.node.position
	_check(scene.room.height_at(low) == 0.0, "it begins below")
	var worst := 0.0
	var top := 0.0
	life.max_hp = 9999
	life.hp = 9999
	for i in 1500:
		await physics_frame
		await process_frame
		var height: float = scene.room.height_at(enemy.node.position)
		top = maxf(top, height)
		worst = maxf(worst, enemy.snake.stand.global_position.distance_to(enemy.node.global_position + _under() - Vector2(0, height)))
	_check(top == 16.0, "it comes up: %s" % top)
	_check(worst < 2.0, "it is drawn on its floor: %.2f" % worst)
	_check(scene.fight.enemy_casts > 0, "and strikes there")

## Through the air at the hero, up and down as well; felled there it comes down whole.
func _flies() -> void:
	var from: Vector2 = enemy.node.position
	life.max_hp = 9999
	life.hp = 9999
	for i in 60:
		await physics_frame
		_check(enemy.snake.moved().length() < 0.01, "its parts keep up: %s" % enemy.snake.moved())
	_check(enemy.node.position.y > from.y + 5.0 and not enemy.body.on_floor, "it flies down at the hero: %s to %s" % [from, enemy.node.position])
	enemy.rest_until = INF
	enemy.node.position = Vector2(12.5 * 32.0, 3.0 * 32.0)
	await _steps(3)
	_check(enemy.node.position.y == 96.0, "it stays in the air: %s" % enemy.node.position)
	var node: Node2D = enemy.node
	var snake: Node2D = enemy.snake
	scene.fight._on_enemy_hit(node, {"kind": "hit", "hpBefore": 1, "hpAfter": 0, "damage": 1}, scene.fight.player_play)
	await _steps(12)
	_check(is_instance_valid(node) and node.position.y > 100.0 and snake.moved() == Vector2.ZERO, "felled it falls with its parts: %s" % (node.position if is_instance_valid(node) else null))

## Its own dash stops at the wall, and its parts with it.
func _dashes() -> void:
	var wall := 11.0 * 32.0
	_still()
	var play: Node2D = enemy.plays[0].play
	var from: Vector2 = enemy.node.position
	_check(play.cast(hero.global_position), "it dashes")
	for i in 60:
		await physics_frame
		await process_frame
		_check(enemy.snake.moved().length() < 0.01 or enemy.has("mark_at"), "its parts keep up: %s" % enemy.snake.moved())
	_check(enemy.node.position.x > from.x + 20.0 and enemy.node.position.x < wall, "up to the wall: %s to %s" % [from, enemy.node.position])
	_check(enemy.snake.moved() == Vector2.ZERO and enemy.snake.stand.global_position.distance_to(enemy.node.global_position + _under()) < 0.01, "whole there")
	# Knees and a wide body reach over a wall as any wide picture does; feet and the pieces of a snake keep out of it.
	var spots: Array = Array(enemy.snake._gait.feet) if "_gait" in enemy.snake else enemy.sprite.get_meta(&"workbench_parts").slice(1).filter(
		func(piece: Node2D) -> bool: return piece.visible).map(func(piece: Node2D) -> Vector2: return piece.global_position)
	for spot: Vector2 in spots:
		_check(scene.room.pass_at(scene.room.cell_at(spot - Vector2(0, 0.01))) == "walk", "none of it in the wall: %s" % spot)
