extends SceneTree
## tests/godot/room-goal.test.ts: things to gather and a place to stand, the clock and its sound, the end and starting over.
## It plays in real time, because sounds do.

const ROOM := "res://generated/rooms/%s/published.tscn"
var _spots: Dictionary

func _initialize() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _press(key: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = key
	event.pressed = pressed
	Input.parse_input_event(event)

func _next(old: Node) -> Node:
	for i in 600:
		await process_frame
		if current_scene != old and current_scene != null and current_scene.get("player") != null:
			await _frames(3)
			return current_scene
	return null

func _open(id: String) -> Node:
	var old := current_scene
	paused = false
	change_scene_to_file(ROOM % id)
	return await _next(old)

func _to(scene: Node, spot: String) -> void:
	scene.player.position = Vector2(_spots[spot][0], _spots[spot][1])
	if scene.side_body != null:
		scene.side_body.velocity = Vector2.ZERO
	await _frames(4)

func _gather(scene: Node, spots: Array) -> void:
	for spot: String in spots:
		await _to(scene, spot)

func _line(scene: Node) -> String:
	return scene.objects._label.text

func _clock(scene: Node) -> Sprite2D:
	return scene.objects._prop(7)

## The cut the clock shows, -1 for its still picture.
func _cut(scene: Node) -> int:
	var texture := _clock(scene).texture
	return int(texture.region.position.x / texture.region.size.x) if texture is AtlasTexture else -1

func _lying(scene: Node) -> Array:
	return scene.room.get_children().filter(func(node: Node) -> bool: return node.has_meta("item_test") and not node.is_queued_for_deletion()).map(
		func(node: Node) -> int: return node.get_meta("item_test"))

func _name_items(scene: Node) -> void:
	for node in scene.room.get_children():
		if int(node.get_meta("map_order", -1)) in range(100, 200): # The hero has a far higher one.
			node.set_meta("item_test", int(node.get_meta("map_order")))

## Watches the show until the end screen: how long it and its parts took, in ms, and which cuts were seen.
func _watch(scene: Node) -> Dictionary:
	var from := Time.get_ticks_msec()
	var seen := []
	var sound_ms := 0
	var moved := false
	var at: Vector2 = scene.player.position
	_press(KEY_RIGHT, true)
	while not scene.ending.shown and Time.get_ticks_msec() - from < 5000:
		if seen.is_empty() or seen.back() != _cut(scene):
			seen.append(_cut(scene))
		if scene.ending._sound != null and scene.ending._sound.playing:
			sound_ms = Time.get_ticks_msec() - from
		moved = moved or scene.player.position != at
		await process_frame
	_press(KEY_RIGHT, false)
	return {"ms": Time.get_ticks_msec() - from, "sound_ms": sound_ms, "cuts": seen, "moved": moved, "shown": scene.ending.shown, "paused": paused}

func _run() -> void:
	_spots = JSON.parse_string(FileAccess.get_file_as_string("res://spots.json"))
	var result := {}
	var a := await _open("a")
	_name_items(a)
	result.start = [_line(a), _cut(a), a.ending.problems, a.info_label.text.contains("성공 연출")]
	# Decorations: one still, one that keeps moving, neither picked up.
	var gear: Sprite2D = a.room.get_children().filter(func(node: Node) -> bool: return node.get_meta("map_order", -1) == 105)[0]
	var flame: Sprite2D = a.room.get_children().filter(func(node: Node) -> bool: return node.get_meta("map_order", -1) == 106)[0]
	var real: Sprite2D = a.room.get_children().filter(func(node: Node) -> bool: return node.get_meta("map_order", -1) == 100)[0]
	result.moves = [gear.has_node("ItemAnimation"), flame.has_node("ItemAnimation"), real.has_node("ItemAnimation")]
	result.same_place = [gear.offset == real.offset, gear.get_rect().size == real.get_rect().size]
	await _gather(a, ["decor", "flame"])
	await _frames(20)
	result.decorations = [_line(a), _lying(a)]
	# None, then two gears, a key drawn as a gear and a coin are not three gears.
	await _to(a, "clock")
	result.none = [a.ending.won, _line(a)]
	await _gather(a, ["gear1", "gear2", "key", "coin", "clock"])
	result.two = [a.ending.won, _line(a)]
	await _to(a, "away")
	result.left = _line(a)
	# All three, but not there.
	await _gather(a, ["gear3", "away"])
	await _frames(30)
	result.away = [a.ending.won, _line(a), _cut(a)]
	a.life.hit(1)
	a.life._picture.self_modulate.a = 0.3
	a.life._safe_left = 5.0
	if a.side_body != null:
		a.player.position = Vector2(_spots.clock[0], _spots.clock[1] - 8)
		a.side_body.velocity = Vector2.ZERO
		a.side_body.on_floor = false
		await _frames(2)
		result.in_air = a.ending.won
		for i in 20:
			if a.ending.won:
				break
			await physics_frame
		result.landed = a.player.position.y
	else:
		await _to(a, "clock")
	a.life._safe_left = 0.0
	result.reached = [a.ending.won, a.ending.showing, a.ending.shown, paused, a.life.hit(1), a.life._picture.self_modulate.a]
	result.show = await _watch(a)
	result.lying = _lying(a)
	await _frames(20)
	result.once = [_cut(a), a.ending._sound.playing]
	# Starting over: nothing gathered, the clock stands still and the decorations are there.
	await create_timer(0.8).timeout
	_press(KEY_ENTER, true)
	await _frames(5)
	_press(KEY_ENTER, false)
	var again := await _next(a)
	_name_items(again)
	result.again = [_line(again), _cut(again), paused, again.ending.won, _lying(again)]
	# The last one lies in the place itself; a fall before that starts the count again.
	var b := await _open("b")
	await _gather(b, ["gear1", "gear2"])
	b.life._safe_left = 0.0
	b.life.hit(99)
	b.life.restart()
	b = await _next(b)
	result.fell = _line(b)
	await _gather(b, ["gear1", "gear2", "clock"])
	result.inside = [b.ending.won]
	_name_items(b)
	await _to(b, "inside")
	result.inside.append(b.ending.won)
	result.long_sound = await _watch(b)
	result.gone = _lying(b)
	# Only one of the two, none, and ones that cannot be read. Without a "prop" order the index counts.
	for id: String in ["motion", "sound", "neither", "missing", "repeats", "layers"]:
		var scene := await _open(id)
		await _to(scene, "gear1")
		await _to(scene, "clock")
		result[id] = await _watch(scene)
		result[id].problems = scene.ending.problems
		result[id].told = scene.ending.problems.all(func(problem: String) -> bool: return scene.info_label.text.contains(problem))
	# A room without a goal: the line as before, and standing there does nothing.
	var plain := await _open("plain")
	result.plain = [_line(plain)]
	_name_items(plain)
	if plain.room.view == "quarter":
		plain.room._block_cell(Vector2i(7, 3), true)
		await _to(plain, "near")
		result.closed = _line(plain)
		var first: Sprite2D = plain.objects._pickups[0].sprite
		var icon := first.texture
		var empty := Image.create(12, 12, false, Image.FORMAT_RGBA8)
		empty.set_pixel(11, 11, Color.WHITE)
		first.texture = ImageTexture.create_from_image(empty)
		plain.room._block_cell(Vector2i(7, 3), false)
		await _frames(4)
		result.margin = _line(plain)
		first.texture = icon
	await _to(plain, "near")
	result.near = _line(plain)
	await _to(plain, "gear1")
	paused = true
	await create_timer(0.25).timeout
	result.paused_items = _lying(plain)
	paused = false
	await _gather(plain, ["gear2", "gear3", "clock"])
	result.plain.append_array([_line(plain), plain.ending.won])
	var splash := await _open("splash")
	var home: Vector2 = splash.player.position
	var hp: int = splash.life.hp
	var before_fall: Array = splash.room.get_children()
	await _to(splash, "near")
	result.sink = [splash.life.sinking, splash.life.hit(1)]
	splash.life.drain(1)
	_press(KEY_LEFT, true)
	await create_timer(0.15).timeout
	var water: Vector2 = splash.player.global_position
	result.sink.append_array([splash.life.hp == hp, not splash.life.down, splash.player.scale.x < 1.0])
	_press(KEY_LEFT, false)
	var played: Array = splash.room.get_children().filter(func(child: Node) -> bool: return not before_fall.has(child))
	result.splash = [played.size(), played[0].global_position == water, played[1].global_position == water,
		played[1] is AudioStreamPlayer2D and played[1].stream.loop_mode == AudioStreamWAV.LOOP_DISABLED]
	await create_timer(1.0).timeout
	result.sink.append_array([splash.player.position == home and splash.player.scale == Vector2.ONE, splash.life.hp == hp - 1 and not splash.life.open()])
	result.splash.append(played.all(func(node) -> bool: return not is_instance_valid(node)))
	var timed := await _open("timed")
	await _to(timed, "inside")
	result.timing = []
	while timed.ending.showing:
		var frame := [_cut(timed), timed.player.visible]
		if result.timing.is_empty() or result.timing.back() != frame:
			result.timing.append(frame)
		await process_frame
	var long_hide := await _open("long_hide")
	await _to(long_hide, "inside")
	await create_timer(0.46).timeout
	result.long_hide = [long_hide.player.visible and long_hide.ending.showing]
	await create_timer(0.22).timeout
	result.long_hide.append(long_hide.player.visible)
	var arrive := await _open("arrive")
	var before := _clock(arrive).texture
	await _to(arrive, "inside")
	result.arrival = [arrive.ending.goal_lines(), paused, _clock(arrive).texture != before, arrive.ending._sound.playing, arrive.ending._effect != null]
	await create_timer(0.48).timeout
	result.arrival.append_array([arrive.player.visible, arrive.ending.showing, arrive.ending.shown])
	await create_timer(0.45).timeout
	result.arrival.append(arrive.ending.shown)
	var depart := await _open("depart")
	var marker: Dictionary = depart.objects.effects._entries[0]
	await create_timer(0.88).timeout
	result.marker = [marker.point.visible, marker.point.position == depart.room.cell_center(Vector2i(20, 3)), marker.ms < marker.cycle]
	depart.links._leave("out")
	result.depart = [paused, depart.ending.showing]
	await create_timer(0.48).timeout
	result.depart.append(current_scene == depart)
	var next := await _next(depart)
	result.depart.append_array([paused, next != null and next.player.visible])
	result.thread = await _thread()
	result.path = _steps()
	result.tones = await _tones()
	print("ROOM_GOAL " + JSON.stringify(result))
	quit()

func _thread() -> Array:
	var file := FileAccess.open("res://workbench-characters.json", FileAccess.WRITE)
	var path := {"enabled": true, "color": "#ffe184", "width": 3, "blocks": true, "knots": true, "effect": "burst"}
	path.blockSound = "tick"
	path.rewindSound = "reel"
	path.stitch = {"enabled": true, "color": "#8192b7", "width": 2}
	file.store_string(JSON.stringify({"version": 1, "characters": {"hero": {"footpath": path}}}))
	file.close()
	var scene := await _open("thread")
	var guide = scene.room.get_children().filter(func(node): return node.has_method("runs")).front()
	var counts := [guide.runs(Vector2i.RIGHT).size()] # Two runs until the key opens the door.
	for action: String in ["gear1", "return", "spend"]:
		var spot := "gear1" if action == "gear1" else "key"
		var at := Vector2(_spots[spot][0], _spots[spot][1])
		var before := at - Vector2.RIGHT
		scene.footpath.walk(before, at)
		await _to(scene, spot)
		counts.append(scene.links.hud_key_count() if spot == "key" else scene.links.item_count("gear"))
		if action == "spend":
			scene.links.try_key_door()
		scene.footpath.walk(at, before, true)
		await _frames(4)
		counts.append(scene.links.hud_key_count() if spot == "key" else scene.links.item_count("gear"))
		await _to(scene, "away")
		if spot == "gear1":
			await _to(scene, spot)
			counts.append(scene.links.item_count("gear"))
			await _to(scene, "away")
	counts.append(not scene.links._picked_keys.is_empty() and scene.links.closed_count() == 0)
	await _to(scene, "inside")
	counts.append(scene.ending.shown)
	await create_timer(0.6).timeout
	counts.append(scene.ending.shown)
	counts.append(guide.runs(Vector2i.RIGHT).size())
	return counts

func _tones() -> Dictionary:
	var scene := await _open("tones")
	var path: Node = scene.footpath
	var steps := []
	var hits := []
	var loops := []
	node_added.connect(func(node: Node):
		if node.is_in_group(&"workbench_pickup_sound"):
			steps.append(roundi(log(node.pitch_scale) / log(2.0) * 12.0))
	)
	path.child_entered_tree.connect(func(node: Node):
		if not node is AudioStreamPlayer:
			return
		if node.stream.loop_mode == AudioStreamWAV.LOOP_DISABLED:
			hits.append(node.get_instance_id())
		else:
			loops.append(Engine.get_process_frames())
	)
	# Two knots, then wind all the way to the start. The same short clip must span the whole rewind.
	var origin: Vector2 = scene.player.position
	var at := origin
	for i in [0, 1]:
		var spot: Vector2 = scene.room.cell_center(Vector2i(4 + 2 * i, 3))
		spot.y += 8 if scene.side_body != null else 0
		at = path.walk(at, spot)
		scene.player.position = at
		await _frames(3)
	var began := Engine.get_process_frames()
	var one: AudioStreamPlayer
	while path.has_line():
		at = path.walk(at, path.back(at, 1.0), true)
		scene.player.position = at
		await process_frame
		if one == null:
			one = path._reel
	var reel := [one != null and one == path._reel and one.playing, one != null and one.stream.loop_mode == AudioStreamWAV.LOOP_FORWARD]
	reel.append(loops == [began])
	await process_frame
	reel.append(path._reel == null)
	for i in 9:
		var spot: Vector2 = scene.room.cell_center(Vector2i(4 + 2 * i, 3))
		spot.y += 8 if scene.side_body != null else 0
		scene.player.position = spot
		await _frames(3)
	# Press against the same segment repeatedly, move away and meet it again.
	at = Vector2.ZERO
	for way: Vector2 in [Vector2.RIGHT, Vector2.UP, Vector2.LEFT]:
		for i in 48:
			at = path.walk(at, at + way)
	for i in 60:
		at = path.walk(at, at + Vector2.DOWN)
		await process_frame
	var counts := [hits.size()]
	at = path.walk(at, at + Vector2.UP, true)
	for i in 4:
		at = path.walk(at, at + Vector2.DOWN)
	counts.append(hits.size())
	# Shorter steps, as of a hero that speeds up, creep closer: still the same hit.
	for length: float in [0.4, 0.7, 0.2, 1.0, 0.1, 0.6]:
		at = path.walk(at, at + Vector2.DOWN * length)
	counts.append(hits.size())
	await _frames(24) # Let the two one-shot players finish before exiting.
	return {"hits": counts, "reel": reel, "steps": steps}

func _steps() -> Dictionary:
	var path = current_scene.footpath.get_script().new()
	path.setup({"blocks": true}, 12.0, 16)
	var at := Vector2.ZERO
	for way: Vector2 in [Vector2.RIGHT, Vector2.UP, Vector2.LEFT, Vector2.DOWN]:
		for i in 48:
			at = path.walk(at, at + way)
	var result := {"stamp": current_scene.footpath._stamp != null, "stopped": at.y < -7 and path._flash > 0, "points": path.points.size()}
	result.rewind = path.winding(at, Vector2.UP)
	for i in 50:
		at = path.walk(at, path.back(at, 1.0), true)
	result.turn = at.x > 0 and path.winding(at, Vector2.UP)
	path.free()
	path = current_scene.footpath.get_script().new()
	path.setup({"blocks": true}, 12.0, 16)
	at = Vector2.ZERO
	for i in 48:
		at = path.walk(at, at + Vector2.RIGHT)
	for i in 32:
		at = path.walk(at, at + Vector2(-1, -1).normalized())
	result.bend = at.y < -22
	path.free()
	# Put back on the start by a hazard, the hero can walk along the cut-off stroke and around its bend, not into it from outside.
	path = current_scene.footpath.get_script().new()
	path.setup({"blocks": true}, 12.0, 16)
	at = Vector2.ZERO
	for way: Vector2 in [Vector2.RIGHT, Vector2.DOWN]:
		for i in 40:
			at = path.walk(at, at + way)
	at = Vector2.ZERO
	for way: Vector2 in [Vector2.RIGHT, Vector2.DOWN]:
		for i in 40:
			at = path.walk(at, at + way)
	result.again = at == Vector2(40, 40)
	at = Vector2(20, -30)
	for i in 40:
		at = path.walk(at, at + Vector2.DOWN)
	result.outside = at.y > -9 and at.y < -7
	path.free()
	path = current_scene.footpath.get_script().new()
	path.setup({"short": true}, 12.0, 16)
	path.walk(Vector2.ZERO, Vector2.RIGHT)
	path._process(1.0)
	path.walk(Vector2(50, 0), Vector2(51, 0))
	result.jump = path.distance == 2.0 and not path.points[2].is_finite()
	path._process(1.1)
	result.short = path.distance == 1.0
	path._process(1.0)
	result.gone = path.points.is_empty()
	path.free()
	return result
