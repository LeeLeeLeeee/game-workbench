extends SceneTree
## W170: the hands on a boss's body (tests/godot/boss-hands.test.ts).

var scene: Node2D
var fight: Node2D
var hero: Node2D
var boss: Dictionary

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		print("FAILED " + name)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _open(path: String) -> void:
	change_scene_to_file(path)
	await _frames(4)
	_look()

func _look() -> void:
	scene = current_scene
	fight = scene.get("fight")
	hero = scene.get("player")
	boss = fight.enemies[0]

func _from_body(i: int) -> Vector2:
	return boss.parts[i].node.position - boss.node.position

## Waits until a hand is in its swing, before the cut that strikes.
func _until_swing() -> Dictionary:
	for i in 300:
		await physics_frame
		for part: Dictionary in boss.parts:
			for entry: Dictionary in part.plays:
				if not entry.play.state.casts.is_empty() and not entry.play.state.casts.back().ready:
					return part
	return {}

func _swing() -> void:
	_check(fight.player_attack(), "the hero swings")
	await _frames(30)

func _run() -> void:
	root.size = Vector2i(640, 360)
	for id: String in ["first", "next"]: # Doors lead to published rooms.
		DirAccess.make_dir_recursive_absolute("res://generated/rooms/" + id)
		var file := FileAccess.open("res://generated/rooms/%s/published.tscn" % id, FileAccess.WRITE)
		file.store_string('[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://rooms/%s/room_preview.gd" id="1"]\n\n[node name="Room" type="Node2D"]\nscript = ExtResource("1")\nmap_folder = "res://rooms/%s"\nmap_json = %s\n' % [id, id, JSON.stringify(FileAccess.get_file_as_string("res://rooms/%s/map.json" % id))])
		file.close()

	await _open("res://rooms/second/room.tscn")
	_check(boss.parts.size() == 2 and _from_body(0) == Vector2(80, -48) and _from_body(1) == Vector2(-80, -48), "twice as large and turned: %s %s" % [_from_body(0), _from_body(1)])
	_check(boss.parts[0].left and not boss.parts[1].left and boss.parts[0].sprite.scale == Vector2(2, 2), "the pictures too")

	await _open("res://generated/rooms/first/published.tscn")
	_check(boss.parts.size() == 2, "the hand whose character is gone is left out: %d" % boss.parts.size())
	_check(get_node_count_in_group("workbench_enemy") == 1, "one enemy to the room")
	var from := boss.node.position as Vector2
	for i in 60:
		await process_frame
		var turned := -1.0 if boss.left else 1.0
		_check(_from_body(0) == Vector2(-40 * turned, -24) and _from_body(1) == Vector2(40 * turned, -24), "goes with the body: %s %s" % [_from_body(0), _from_body(1)])
	_check(boss.node.position != from, "the body walks")
	if scene.get("room").view != "side":
		var front: Node2D = boss.parts[0].sprite
		while not "ahead" in front:
			front = front.get_parent()
		_check(front.global_position.y > boss.node.global_position.y and is_equal_approx(boss.parts[0].sprite.global_position.y, boss.parts[0].node.global_position.y), "in front of the body, drawn in its own place")

	# One swing over the body and a hand, then over a hand alone.
	fight.set_physics_process(false) # Everyone stays where the test puts them.
	hero.position = boss.node.position - Vector2(60, 0)
	scene.set("walk_speed", 0.0)
	fight._face(fight.player, false)
	if "facing" in fight:
		fight.facing = Vector2.RIGHT
	await _swing()
	_check(boss.hp == 8, "one swing over both counts once: %d" % boss.hp)
	_check(boss.parts.all(func(part: Dictionary) -> bool: return part.hp == 8), "the hands share the health")
	boss.parts[1].away = true # Or it is put back on the body.
	boss.parts[1].node.position = Vector2(300, boss.node.position.y)
	hero.position = Vector2(250, boss.node.position.y)
	await _swing()
	_check(boss.hp == 7, "a hand alone: %d" % boss.hp)
	hero.position = boss.node.position - Vector2(60, 0)
	await _swing()
	_check(boss.hp == 6, "the body after its hand: %d" % boss.hp)
	# Two hits of one moment, each with its own copy of the health.
	for one: Dictionary in [boss, boss.parts[0]]:
		fight._on_enemy_hit(one.node, {"kind": "hit", "hpBefore": 6, "hpAfter": 5, "damage": 1}, fight.player_play)
	_check(boss.hp == 4 and fight.player_play.target_hp(boss.id) == 4 and fight.player_play.target_hp(boss.parts[1].id) == 4, "two hits both count: %d" % boss.hp)
	fight.set_physics_process(true)

	# A hand reaches for the hero over the air, strikes, and comes back once the hero is gone.
	hero.position = Vector2(boss.home.x - 130, boss.home.y)
	var life: Node = scene.get("life")
	life.hp = 5
	await _until_swing()
	await _frames(20)
	_check(life.hp == 4, "a hand strikes: %d" % life.hp)
	_check(boss.parts.any(func(part: Dictionary) -> bool: return part.away), "away from the body")
	hero.position = Vector2(40, boss.home.y)
	await _frames(240)
	_check(boss.parts.all(func(part: Dictionary) -> bool: return not part.away), "back in place")

	# While it or a hand notices the hero, the body stands and looks at it, and turns only with its hands in place.
	for side: float in [-130.0, 130.0, -130.0]:
		var turned := {"last": boss.left, "bad": 0, "walked": 0.0}
		var stood: Vector2 = boss.node.position
		hero.position = stood + Vector2(side, 0)
		for i in 240:
			life._safe_left = 1.0
			var out: bool = boss.parts.any(func(part: Dictionary) -> bool: return part.away)
			await physics_frame
			if boss.left != turned.last and out:
				turned.bad += 1
			turned.last = boss.left
			turned.walked = maxf(turned.walked, stood.distance_to(boss.node.position))
		_check(boss.left == (side < 0.0), "looks at the hero at %.0f" % side)
		_check(turned.bad == 0, "never turns with a hand out: %d" % turned.bad)
		_check(turned.walked < 1.0, "does not patrol: %.1f" % turned.walked)
		_check(boss.parts.any(func(part: Dictionary) -> bool: return part.away), "a hand is out again")
	hero.position = Vector2(40, boss.home.y)
	await _frames(240)

	# The hero leaves in the middle of a swing.
	life._safe_left = 0.0
	hero.position = Vector2(boss.home.x - 130, boss.home.y)
	var hand := await _until_swing()
	_check(not hand.is_empty(), "swings again")
	var play: Node2D = hand.plays[0].play
	var left: int = life.hp
	hero.position = Vector2(47 * 16 + 8, boss.home.y)
	hand.node.position = hero.position # The swing goes on right at the hero.
	await _frames(3)
	_check(current_scene != scene and not is_instance_valid(play), "the swing ends with the room")
	_look()
	await _frames(40)
	_check(scene.scene_file_path.contains("next") and scene.get("life").hp == left, "nothing lands after the door: %d of %d" % [scene.get("life").hp, left])

	# The body falls in the middle of a hand's swing.
	await _frames(90)
	hero.position = Vector2(boss.home.x - 130, boss.home.y)
	hand = await _until_swing()
	var nodes := [boss.node, boss.parts[0].node, boss.parts[1].node]
	left = scene.get("life").hp
	play = hand.plays[0].play
	_check(not play.state.casts.back().hit, "before it lands")
	fight._on_enemy_hit(hand.node, {"kind": "hit", "hpBefore": boss.hp, "hpAfter": 0, "damage": 9}, fight.player_play)
	fight._on_enemy_hit(nodes[0], {"kind": "hit", "hpBefore": 1, "hpAfter": 0, "damage": 1}, fight.player_play)
	_check(fight.enemies.is_empty() and get_node_count_in_group("workbench_enemy") == 0, "the room is clear")
	var left_lying: Array = scene.get("objects")._pickups.map(func(pickup: Dictionary) -> String: return pickup.asset)
	_check(left_lying == ["club"], "the body leaves its things once, the hands nothing: %s" % [left_lying]) # W171
	await _frames(20) # Past the cut that strikes; the falling picture lasts 300 ms.
	_check(scene.get("life").hp == left, "the swing lands nothing: %d of %d" % [scene.get("life").hp, left])
	_check(nodes.all(func(node: Variant) -> bool: return is_instance_valid(node)), "all still fade")
	_check(is_equal_approx(nodes[0].modulate.a, nodes[1].modulate.a) and is_equal_approx(nodes[0].modulate.a, nodes[2].modulate.a), "together")
	await _frames(30)
	_check(nodes.all(func(node: Variant) -> bool: return not is_instance_valid(node)), "and are gone")
	print("HANDS_OK")
	quit()
