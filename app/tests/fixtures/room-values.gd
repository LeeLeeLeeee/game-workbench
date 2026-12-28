extends SceneTree
## W159: what a room's new values do in play (tests/godot/room-values.test.ts). The first argument names the part to run.

var scene: Node2D

func _initialize() -> void:
	call_deferred("_run")

func _key(code: Key, down: bool) -> void:
	var key := InputEventKey.new()
	key.physical_keycode = code
	key.pressed = down
	Input.parse_input_event(key)

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _open(room: String) -> void:
	if scene != null:
		scene.free()
	scene = load("res://%s/room.tscn" % room).instantiate()
	root.add_child(scene)
	await _frames(5)

func _run() -> void:
	root.size = Vector2i(480, 270)
	var result: Dictionary = await call("_" + OS.get_cmdline_user_args()[0])
	print("VALUES " + JSON.stringify(result))
	quit()

## Runs right from left of the door and jumps before it. Where the hero ends up.
func _jump_over() -> float:
	var hero: Node2D = scene.get("player")
	hero.position = Vector2(110, 144)
	_key(KEY_RIGHT, true)
	await _frames(4)
	_key(KEY_SPACE, true)
	await _frames(90)
	_key(KEY_SPACE, false)
	_key(KEY_RIGHT, false)
	await _frames(2)
	return hero.position.x

func _tall() -> Dictionary:
	var result := {}
	for room: String in ["low", "tall"]:
		await _open(room)
		result[room] = await _jump_over()
	scene.get("links").open_exit("gate")
	await _frames(2)
	result.opened = await _jump_over()
	await _open("roofed")
	result.cells = range(0, 9).filter(func(y: int) -> bool: return y != 5 and scene.get("room").pass_at(Vector2i(10, y)) == "block")
	return result

func _colour(index: int) -> String:
	var image: Image = scene.room.placed_prop(index).sprite.texture.get_image()
	return "red" if image.get_pixel(0, 0).r > 0.5 else "green"

func _pass(x: int) -> String:
	return scene.room.pass_at(Vector2i(x, 8))

func _use(x: int) -> void:
	var room: Node2D = scene.room
	scene.player.position = room.cell_center(Vector2i(x, 8)) + (Vector2(0, room.tile_size / 2.0) if room.view == "side" else Vector2.ZERO)
	scene.fight.player.erase("mark_at") # Put here, not dashed here: no wall in between stops it.
	await _frames(2)
	_key(KEY_Z, true)
	await _frames(2)
	_key(KEY_Z, false)
	await _frames(2)

func _drops() -> Array:
	return scene.objects._pickups.filter(func(entry: Dictionary) -> bool: return entry.has("drop"))

func _drop_cell() -> Array:
	if _drops().is_empty():
		return []
	var cell: Vector2i = scene.room.cell_at(_drops()[0].node.position - Vector2(0, 0.001))
	return [cell.x, cell.y]

func _again(name: String, run: Dictionary) -> void:
	set_meta(&"workbench_room_arrival", {"path": "res://%s/room.tscn" % name, "run": run, "mark": {}, "asset": {}})
	await _open(name)

func _lights() -> Array:
	return [scene.room.placed_prop(0).light.enabled, scene.room.placed_prop(1).light.enabled]

func _change() -> Dictionary:
	var result := {}
	for view: String in ["side", "top-down", "quarter"]:
		var name := "change-" + view
		await _open(name)
		var seen := {"before": {"lights": _lights(), "chest": _colour(0), "chestPass": _pass(5), "jar": _colour(1), "gate": _pass(19)}}
		await _use(4)
		seen.opened = {"lights": _lights(), "chest": _colour(0), "chestPass": _pass(5), "gate": _pass(19), "drop": _drop_cell(), "swung": scene.fight.player_play.state.serial > 0,
			"waiting": _drops().size()}
		await _frames(40)
		seen.gem = int(scene.links._run.get("counts", {}).get("gem", 0))
		await _use(11)
		await _frames(50)
		seen.hit = {"lights": _lights(), "jar": _colour(1), "pass": _pass(12)}
		await _use(11)
		await _frames(50)
		var layer: TileMapLayer = scene.room.get_node("Collision")
		seen.broken = {"lights": _lights(), "jar": _colour(1), "pass": _pass(12), "solid": layer.get_cell_source_id(Vector2i(12, 8)) >= 0,
			"drop": _drop_cell() if not _drops().is_empty() else null}
		scene.player.position = _drops()[0].node.position if not _drops().is_empty() else Vector2.ZERO
		await _frames(30)
		seen.keys = scene.links.hud_key_count()
		await _use(15)
		await _frames(50)
		seen.bare = {"picture": _colour(2), "pass": _pass(16)}
		var run: Dictionary = scene.links._run
		await _again(name, run)
		seen.again = {"lights": _lights(), "chest": _colour(0), "jar": _colour(1), "jarPass": _pass(12), "gate": _pass(19), "waiting": _drops().size()}
		var chests: Dictionary = run.chests.values()[0]
		for id: String in chests.keys():
			if id.ends_with("/drop"):
				chests.erase(id)
		await _again(name, run)
		seen.left = _drops().size()
		await _open(name)
		seen.fresh = _lights()
		result[view] = seen
	return result

## The passage, the closed edges and the solid cells of the open room.
func _ways() -> Dictionary:
	var room: Node2D = scene.room
	var layer: TileMapLayer = room.get_node("Collision")
	return {"pass": room._pass.duplicate(), "edges": room.closed_edge_cells(), "bodies": room.get_node("HeightEdges").get_child_count(),
		"solid": layer.get_used_cells().map(func(cell: Vector2i) -> Array: return [cell.x, cell.y])}

func _cliff() -> Dictionary:
	await _open("cliff-without")
	var without := _ways()
	await _open("cliff")
	var before := _ways()
	scene.room.change_prop(0)
	await _frames(2)
	return {"without": without, "before": before, "after": _ways(), "gate": scene.room.pass_at(Vector2i(10, 7))}

func _enemies() -> Dictionary:
	return {"here": get_node_count_in_group(&"workbench_enemy"), "left": scene.spawns.left(), "gate": _pass(19)}

func _spawn() -> Dictionary:
	var result := {}
	for view: String in ["side", "top-down"]:
		var seen := {}
		await _open("spawn-" + view)
		seen.start = _enemies().merged({"drawn": scene.room.find_child("bat*", true, false) != null})
		await _frames(50) # The first after 0.8 s, the second half a second later.
		seen.first = _enemies()
		var enemy: Dictionary = scene.fight.enemies[0]
		seen.scale = enemy.sprite.scale.x
		seen.hp = enemy.hp
		seen.role = enemy.role
		scene.fight._defeat(enemy)
		await _frames(2)
		seen.felled = _enemies()
		await _frames(35)
		seen.second = _enemies()
		scene.fight._defeat(scene.fight.enemies[0])
		await _frames(3)
		seen.clear = _enemies()
		await _again("spawn-" + view, scene.links._run)
		seen.again = scene.spawns.left()
		await _open("spawn-fire-" + view)
		await _frames(50)
		scene.fight._defeat(scene.fight.enemies[0])
		var run: Dictionary = scene.links._run
		seen.fire = run.felled.values()[0].keys().map(func(id: String) -> String: return id.substr(id.find("#")))
		await _again("spawn-fire-" + view, run)
		seen.back = scene.spawns.left()
		result[view] = seen
	return result

## The props and characters from back to front, as Godot draws them where their feet are level.
func _order() -> Dictionary:
	var result := {}
	for view: String in ["side", "top-down"]:
		await _open("order-" + view)
		await _frames(55)
		var drawn: Array = scene.room.get_children().filter(func(node: Node) -> bool: return node.has_meta("map_order"))
		var keys := {}
		for node: Node2D in drawn:
			keys[node] = node.z_index * 1000 + node.get_index()
		drawn.sort_custom(func(a: Node, b: Node) -> bool: return keys[a] < keys[b])
		result[view] = drawn.map(func(node: Node) -> String:
			for asset: String in ["hero", "bat"]:
				if String(node.name).contains(asset) or scene.fight.enemies.any(func(enemy: Dictionary) -> bool: return enemy.node == node and asset == "bat"):
					return asset
			return "bush")
	return result

func _press(code: Key) -> void:
	_key(code, true)
	await _frames(2)
	_key(code, false)
	await _frames(2)

func _talk() -> Dictionary:
	var result := {}
	for view: String in ["side", "top-down"]:
		var seen := {}
		await _open("talk-" + view)
		var talk: Node = scene.talk
		var swings := []
		for play: Node in scene.fight.player_plays:
			play.attack_frame.connect(func(_motion: String, _frame: int, _facing: Vector2) -> void: swings.append(1))
		await _press(KEY_Z)
		await _frames(10)
		seen.far = {"line": talk.line, "swung": not swings.is_empty()}
		await _frames(90) # A swing under way would hide what the next press does.
		scene.player.position.x = 140.0
		scene.fight.player.erase("mark_at")
		await _frames(2)
		await _press(KEY_Z)
		seen.first = talk.line
		swings.clear()
		seen.stopped = paused
		seen.hints = [scene.info_label.self_modulate.a]
		var places := [scene.player.position, scene.fight.enemies[0].node.position]
		_key(KEY_RIGHT, true)
		await _frames(30)
		_key(KEY_RIGHT, false)
		seen.stood = places == [scene.player.position, scene.fight.enemies[0].node.position]
		seen.face = talk._face_side() > 0.0
		# The hero stands 84 px high in a real game: the box keeps out of its whole height.
		talk._hero_top = -84.0
		await _press(KEY_UP)
		var feet: Vector2 = scene.player.get_viewport().get_canvas_transform() * scene.player.global_position
		seen.clear = not talk._box.get_rect().intersects(Rect2(feet - Vector2(20, 84), Vector2(40, 84)))
		var long: String = talk.line
		var presses := 0
		var pages := ceili(float(talk._label.get_line_count()) / talk._label.max_lines_visible)
		while talk.line == long and presses < 20:
			await _press(KEY_UP)
			presses += 1
		seen.pages = presses == pages
		seen.last = talk.line
		_key(KEY_Z, true)
		await _frames(10)
		seen.held = {"line": talk.line, "paused": paused}
		_key(KEY_Z, false)
		await _frames(10)
		seen.hints.append(scene.info_label.self_modulate.a)
		seen.after = {"paused": paused, "chest": scene.objects._changing[0].done,
			"swung": not swings.is_empty()}
		await _press(KEY_Z)
		seen.again = talk.line
		await _open("talk-" + view)
		seen.left = paused
		result[view] = seen
	return result

func _tall_talk() -> Dictionary:
	await _open("tall-speaker")
	await _press(KEY_Z)
	var speaker: Sprite2D = scene.talk._speakers[0].sprite
	var rect := speaker.get_global_transform_with_canvas() * speaker.get_rect()
	var box: Rect2 = scene.talk._box.get_rect()
	return {"line": scene.talk.line, "clear": not box.intersects(rect)}

func _left() -> Array:
	return scene.objects._pickups.filter(func(entry: Dictionary) -> bool: return entry.has("left"))

func _cell_of(entry: Dictionary) -> Array:
	var side: bool = scene.room.view == "side"
	var cell: Vector2i = scene.room.cell_at(entry.node.position - Vector2(0, 0.001 if side else 0.0))
	return [cell.x, cell.y]

## Fells one enemy here and returns what it left.
func _fell_at(at: Vector2) -> Array:
	var before := _left()
	var enemy: Dictionary = scene.fight.enemies[0]
	enemy.node.position = at
	scene.fight._defeat(enemy)
	return _left().filter(func(entry: Dictionary) -> bool: return not entry in before)

func _fell() -> Dictionary:
	var result := {}
	for view: String in ["side", "top-down"]:
		var side := view == "side"
		await _open("fell-fire-" + view)
		var places := [Vector2(136, 144), Vector2(200, 80), Vector2(226, 80), Vector2(200, 30), Vector2(165, 144), Vector2(271, 150)] if side \
			else [Vector2(136, 136), Vector2(200, 120), Vector2(273, 104)]
		var seen := {"spots": [], "heard": []}
		for at: Vector2 in places:
			var left := _fell_at(at)
			seen.spots.append(_cell_of(left[0]))
			if seen.has("each"):
				continue
			seen.each = left.size()
			seen.assets = left.map(func(entry: Dictionary) -> String: return entry.asset)
			var spots := {}
			for entry: Dictionary in left:
				spots[entry.node.position] = true
			seen.apart = spots.size()
		scene.links.item_received.connect(func(item: String, count: int) -> void: seen.heard.append([item, count]))
		var one: Dictionary = _left()[0]
		one.wait = 0.0
		for entry: Dictionary in _left():
			if not is_same(entry, one):
				entry.wait = 99.0
		scene.player.position = one.node.position
		await _frames(3)
		var run: Dictionary = scene.links._run
		seen.counts = {"coin": scene.links.item_count("coin")}
		var were := _left().map(func(entry: Dictionary) -> Vector2: return entry.node.position)
		await _again("fell-fire-" + view, run)
		seen.back = _left().size()
		seen.kept = were == _left().map(func(entry: Dictionary) -> Vector2: return entry.node.position)
		scene.links.rest_arrival()
		await _again("fell-fire-" + view, run)
		seen.revived = _left().size()
		await _open("fell-" + view)
		_fell_at(places[0])
		await _again("fell-" + view, scene.links._run)
		seen.forgotten = _left().size()
		result[view] = seen
	seed(7)
	result.chances = [0, 30, 100].map(func(chance: int) -> int:
		return range(1000).filter(func(_i: int) -> bool: return not scene.objects.rolled([{"item": "coin", "chance": chance}]).is_empty()).size())
	return result

func _safe_here() -> bool:
	var cell: Vector2i = scene.links._foot_cell(scene.player)
	return scene.room.pass_at(cell) == "walk" and not scene.room.hazard_at(cell)

func _place() -> Dictionary:
	var result := {}
	for name: String in ["side-door", "top-door", "side-edge", "cleared"]:
		if name == "cleared":
			set_meta(&"workbench_room_arrival", {"path": "res://place-cleared/room.tscn", "exit": "outer"})
		await _open("place-" + name)
		result[name] = [scene.player.position.x, scene.player.position.y]
	return result

func _fire() -> Dictionary:
	var result := {}
	for view: String in ["side", "top-down", "quarter", "raised"]:
		var name := "fire-" + view
		await _open(name)
		var seen := {"start": _safe_here()}
		set_meta(&"workbench_room_arrival", {"path": scene.scene_file_path, "exit": "gate"})
		await _open(name)
		seen.gate = _safe_here()
		var gate: Vector2 = scene.player.position
		var floor_offset := Vector2(0, 8) if view == "side" else Vector2.ZERO
		scene.player.position = scene.room.cell_center(Vector2i(1, 8)) + floor_offset
		await _frames(3)
		seen.back = _safe_here() and scene.player.position == gate
		# This test teleport crosses a wall. Do not treat it as a combat dash.
		if view == "side":
			scene.fight.player.erase("mark_at")
		scene.player.position = scene.room.cell_center(Vector2i(9, 8)) + floor_offset
		await _frames(2)
		set_meta(&"workbench_room_arrival", scene.links.rest_arrival())
		await _open(name)
		var cell: Vector2i = scene.links._foot_cell(scene.player)
		seen.cell = [cell.x, cell.y]
		seen.level = scene.room.height_at(scene.player.position)
		var original: Vector2 = scene.player.position + Vector2(2, 0)
		seen.intact = scene.room.campfire_spot(original, scene.player.position) == original
		# The next fire is boxed in. Lighting it must not replace a previous safe checkpoint.
		scene.links._run.rest = {"room": "earlier", "at": [40, 40]}
		scene.links._rest_mark.lit = false
		for y in range(7, 10):
			for x in range(7, 10):
				scene.room._block_cell(Vector2i(x, y), true)
		scene.links._pass_campfire(scene.links._rest_mark.position)
		seen.previous = scene.links._run.rest.room == "earlier"
		result[view] = seen
	return result

func _entry() -> Dictionary:
	var result := {}
	for name: String in ["drop", "immediate", "ledge", "pit", "locked", "top", "none"]:
		set_meta(&"workbench_room_arrival", {"path": "res://entry-%s/room.tscn" % name, "exit": "gate"})
		await _open("entry-" + name)
		var at: Vector2 = scene.walk_start
		result[name] = [at.x, at.y]
		if name != "none": # No floor anywhere: only the fallback start can be checked.
			await _frames(30)
			result[name].append(scene.player.position.y)
	return result
