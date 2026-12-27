extends SceneTree
## tests/godot/room-sound.test.ts: a room's ambience beside its music, and what is heard for what the hero picks up.
## Every sound has a length of its own, which tells it in the results.

const ROOM := "res://generated/rooms/%s/published.tscn"
const SOUND_BOX := &"workbench_sound_box"
const PICKUPS := &"workbench_pickup_sound"
var _spots: Dictionary
var _names: Dictionary
var _heard := []

func _initialize() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _name(stream: AudioStream) -> String:
	return _names.get("%.1f" % stream.get_length(), "?")

## Opens a room and starts a new list of what is heard there.
func _open(id: String) -> Node:
	var old := current_scene
	paused = false
	call_group(PICKUPS, "queue_free")
	_heard = []
	change_scene_to_file(ROOM % id)
	for i in 600:
		await process_frame
		if current_scene != old and current_scene != null and current_scene.get("player") != null:
			await _frames(3)
			return current_scene
	return null

func _added(node: Node) -> void:
	if node.is_in_group(PICKUPS):
		_heard.append([_name(node.stream), snappedf(node.volume_linear, 0.01), node.pitch_scale])

func _to(scene: Node, spots: Array) -> void:
	for spot: String in spots:
		scene.player.position = Vector2(_spots[spot][0], _spots[spot][1])
		await _frames(4)

func _box(meta: StringName) -> Array:
	var box: Variant = root.get_meta(meta) if root.has_meta(meta) else null
	if not is_instance_valid(box) or box.player == null:
		return []
	return [_name(box.player.stream), box.player.playing, box.player.stream.loop_mode == AudioStreamWAV.LOOP_FORWARD, snappedf(box.player.volume_linear, 0.01)]

func _loops() -> Array:
	return [_box(&"workbench_room_music"), _box(&"workbench_room_ambience")]

func _playing() -> Array:
	return get_nodes_in_group(PICKUPS).filter(func(player: Node) -> bool: return player.playing and not player.is_queued_for_deletion()).map(
		func(player: Node) -> String: return _name(player.stream))

func _run() -> void:
	_spots = JSON.parse_string(FileAccess.get_file_as_string("res://spots.json"))
	_names = JSON.parse_string(FileAccess.get_file_as_string("res://names.json"))
	node_added.connect(_added)
	var result := {}

	# A room without any of it leaves the game as it is.
	var plain := await _open("plain")
	await _to(plain, ["gear1", "gear2", "gear3"])
	result.plain = [_heard, _loops(), root.has_meta(SOUND_BOX), plain.objects._taken]

	# Both repeat, each at its volume. Another music does not touch the ambience, and the other way round.
	await _open("rain_song")
	result.both = _loops()
	var rain: Node = root.get_meta(&"workbench_room_ambience").player
	await _open("rain_other")
	await create_timer(0.7).timeout
	result.other_music = _loops() + [root.get_meta(&"workbench_room_ambience").player == rain]
	paused = true
	await create_timer(0.1).timeout
	result.while_paused = rain.playing and rain.can_process()
	await _open("song_only")
	await create_timer(0.7).timeout
	result.ambience_gone = _loops()
	var lost := await _open("rain_missing")
	await _to(lost, ["gear1"])
	result.rain_missing = [_loops(), lost.objects._taken]

	# Decorations are silent. The second gear fills the count, away from the place, and the third is one more.
	var a := await _open("a")
	await _to(a, ["decor"])
	result.start = _heard.duplicate()
	await _to(a, ["gear1", "key", "gear2", "gear3", "twins"])
	result.gathered = [_heard.duplicate(), a.objects._taken]
	await create_timer(1.2).timeout
	result.once = _playing() # 「pick」 was imported to repeat.
	# Taken just before the place: the goal's own sound cuts it off.
	await _to(a, ["coin"])
	var before := _playing()
	await _to(a, ["clock"])
	result.reached = [before, _playing(), a.ending.won, a.ending._sound.playing]
	_heard = []
	var again := await _open("a")
	result.again = [_heard.duplicate(), again.objects._taken]

	# The one that fills the count lies in the place itself.
	for id: String in ["inside", "inside_quiet", "inside_lost"]:
		var scene := await _open(id)
		await _to(scene, ["gear1"])
		_heard = []
		await _to(scene, ["inside"])
		result[id] = [_heard.duplicate(), _playing(), scene.ending.won, paused, scene.ending._sound != null]

	# Without a sound of its own, or one that cannot be read, the pickup's is heard; without either nothing is.
	for id: String in ["no_collected", "lost_collected", "only_collected", "all_lost"]:
		var scene := await _open(id)
		await _to(scene, ["gear1", "gear2"])
		result[id] = [_heard.duplicate(), scene.objects._taken]
		await _to(scene, ["clock"])
		result[id].append(scene.ending.won)
	await _open("plain") # Quiet before the end.
	await create_timer(1.2).timeout
	print("ROOM_SOUND " + JSON.stringify(result))
	quit()
