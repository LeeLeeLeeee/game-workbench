extends Node
## Exits use the installed scene even if the current room is a preview.

## One more of an item was picked up, wherever it lay, and how many that makes in this run. Keys are counted apart.
signal item_received(item: String, count: int)

const MapLoader = preload("map.gd")
const PixelScreen = preload("pixel_screen.gd")
const ARRIVAL := &"workbench_room_arrival"
const KEY_RUN := "key_run"
## What else one run carries between rooms: hp, the health left (player_life.gd); hasRest, whether a room of the
## game has a campfire; start, the scene the run began in; rest, the last campfire passed {room, at, path}; routes,
## which way a door with several went {room: {door: {room, exit}}}; rewards, doors whose reward was taken
## {room: {door: true}}; waiting, rewards left lying in a room {room: {door: reward and at}}; chests, props that changed and drops taken from them {room: {placement: true}}; counts {asset: n}.
## Only with a campfire in the game: felled and picked {room: {placement: true}}; dropped, what fallen enemies left lying
## {room: {placement: [{item, at}]}}. weapon is what the hero holds: {item, loaded, reserve, reloading} (weapons.gd).
const RUN := "run"
const REST_RADIUS_TILES := 1.0
const REST_NOTICE := "쓰러지면 여기서 다시 시작합니다"
const KEY_NOTICE_OUTLINE := 4
const ENEMY := &"workbench_enemy"
const DOOR_NOTICE_RADIUS_TILES := 0.5
const OPEN_NOTICE_SECONDS := 2.0
const PUBLISHED_ROOMS := "res://generated/rooms"

var _host: Node2D
var _room: MapLoader
var _label: Label
var _exits: Dictionary = {}
## Closed exit id → what opens it ("enemy-clear", "switch", "task", or "key").
var _closed: Dictionary = {}
var keys_spent := 0
var _key_run := {"count": 0, "picked": {}, "opened": {}}
var _run := {}
var _room_id := ""
var _rest: Variant
var _rest_mark: Campfire
## The reward of the door the hero came through (waiting_rewards keeps it in the room until it is picked up): {asset, role, file, anchor, room, exit}.
var arrival_reward := {}
## Where to put it: in front of the door the hero came in by.
var reward_spot := Vector2.ZERO
var _picked_keys: Dictionary
var _opened_key_doors: Dictionary
var door_action := &""
var _door_key := "Z"
var _key_notice: Label
var _key_notice_exit := ""
var _key_notice_width := 0.0
var _fallback_player: Node2D
var _mark: Dictionary
var _asset: Dictionary
var _last_exit := ""
var _arrival_door := ""
var _arrival_exits: Array = []
var _arrival_cell: Vector2i
var _notice := ""
var _had_enemies := false
var _open_notice_left := 0.0
var _rest_notice_left := 0.0
var _changing := false
var task: Dictionary = {}
var task_left := 0.0
var task_felled := {}
var task_done := false

func add_arriving_player(data: Dictionary, tree: SceneTree, path: String) -> void:
	if InputMap.has_action(&"interact") and not InputMap.action_get_events(&"interact").is_empty():
		door_action = &"interact"
		var bindings := InputMap.action_get_events(door_action)
		var keys := bindings.filter(func(event: InputEvent) -> bool: return event is InputEventKey)
		var binding: InputEvent = bindings[0] if keys.is_empty() else keys[0]
		# A pad button's text goes on with every maker's name for it.
		_door_key = binding.as_text_physical_keycode() if binding is InputEventKey and binding.physical_keycode else binding.as_text().get_slice(" (", 0)
	var arrival: Dictionary = tree.get_meta(ARRIVAL, {})
	if arrival.get("path") == path:
		_key_run = arrival.get(KEY_RUN, _key_run)
		_run = arrival.get(RUN, _run)
	var generated_id := _generated_room_id(path)
	var room_id := str(data.get("roomId", generated_id if not generated_id.is_empty() else path))
	_room_id = room_id
	task = data.get("task", {})
	task_done = not task.is_empty() and _run.get("clearedTasks", {}).has(_room_id)
	if task_active():
		task_left = float(task.get("seconds", 0))
		_memory("felled").clear()
		_memory("dropped").clear()
	_rest = data.get("rest")
	if not _run.has("hasRest"):
		_run.hasRest = _rest is Array or _game_has_rest()
		_run.start = path
	_picked_keys = _merge_room_memory(_key_run.picked, room_id)
	_opened_key_doors = _merge_room_memory(_key_run.opened, room_id)
	if arrival.get("path") == path:
		_come_in(data, arrival)
	if arrival.get("path") != path or arrival.get("mark", {}).is_empty():
		return
	for mark: Dictionary in data.get("actors", []):
		if mark.tag == "player" and not data.get("actorAssets", {}).get(mark.asset, {}).is_empty():
			return
	var mark: Dictionary = arrival.mark
	var actors: Array = data.get("actors", [])
	actors.append(mark)
	data["actors"] = actors
	var assets: Dictionary = data.get("actorAssets", {})
	assets[mark.asset] = arrival.asset
	data["actorAssets"] = assets

func _come_in(data: Dictionary, arrival: Dictionary) -> void:
	# The way back through the door just used, when that door has several.
	var from: Dictionary = arrival.get("from", {})
	for exit: Dictionary in data.get("exits", []):
		if exit.id == arrival.get("exit") and _ways(exit).any(func(way: Dictionary) -> bool: return way.room == from.get("room") and way.exit == from.get("exit")):
			_memory("routes")[exit.id] = from
	var reward: Dictionary = arrival.get("reward", {})
	if not reward.is_empty() and not _run.get("rewards", {}).get(reward.room, {}).has(reward.exit):
		arrival_reward = reward

## This room's part of one of the run's records.
func _memory(name: String) -> Dictionary:
	return _run.get_or_add(name, {}).get_or_add(_room_id, {})

func learned_controls() -> Dictionary:
	return _run.get_or_add("controls", {})

## The travelling hero keeps one choice per character. Identical speakers in different rooms are independent.
func talk_memory() -> Dictionary:
	var talks: Dictionary = _run.get_or_add("talks", {})
	return {"heroes": talks.get_or_add("heroes", {}), "speakers": talks.get_or_add("rooms", {}).get_or_add(_room_id, {})}

## The same name for one placed thing every time its room opens. seen counts identical placements.
static func placement_id(mark: Dictionary, seen: Dictionary) -> String:
	var placement := JSON.stringify([int(mark.get("order", -1)), mark.get("asset"), mark.get("at")])
	var occurrence: int = seen.get(placement, 0)
	seen[placement] = occurrence + 1
	return "%s:%d" % [placement, occurrence]

func has_rest() -> bool:
	return _run.get("hasRest", false)

## An enemy that fell, or a thing picked up, before in this run. Without a campfire in the game nothing is remembered.
func gone(id: String) -> bool:
	return has_rest() and (_memory("felled").has(id) or _memory("picked").has(id))

func hud_room_id() -> String:
	return _room_id

func hud_visit() -> void:
	_run.get_or_add("visitedRooms", {})[_room_id] = true

func hud_visited() -> Dictionary:
	return _run.get("visitedRooms", {})

func hud_routes() -> Dictionary:
	return _run.get("routes", {})

func hud_coin_count() -> int:
	return int(_run.get("counts", {}).get("coin", 0))

func hud_key_count() -> int:
	return _key_run.count

func picked_count() -> int:
	return _memory("picked").size() if has_rest() else 0

func task_active() -> bool:
	return not task.is_empty() and not task_done

func remember_felled(id: String) -> void:
	if task_active():
		task_felled[id] = true
	if has_rest():
		_memory("felled")[id] = true

func remember_picked(id: String, asset: String) -> void:
	if has_rest():
		_memory("picked")[id] = true
	_receive({"asset": asset})

## A prop that changed for good (a chest opened, a jar broken) stays so for the run, with a campfire in the game or not.
func changed(id: String) -> bool:
	return _memory("chests").has(id)

func remember_changed(id: String) -> void:
	_memory("chests")[id] = true

func drop_taken(id: String) -> bool:
	return changed(id + "/drop")

func take_drop(id: String, drop: Dictionary) -> void:
	remember_changed(id + "/drop")
	_receive(drop)

## What fallen enemies of this room left and nobody took. Without a campfire they come back and drop it again.
func left_behind() -> Dictionary:
	return _memory("dropped") if has_rest() else {}

func leave_behind(id: String, items: Array) -> void:
	if has_rest():
		_memory("dropped")[id] = items

func take_left(id: String, left: Dictionary) -> void:
	left_behind().get(id, []).erase(left)
	_receive({"asset": left.item})

## The rewards lying in this room, each {"at": [x, y]} more than arrival_reward: the one the hero comes for now and those
## it left before, whichever door it comes back through.
func waiting_rewards() -> Array:
	if not arrival_reward.is_empty():
		var waiting := _memory("waiting")
		var id := _reward_id(arrival_reward)
		if not waiting.has(id):
			waiting[id] = arrival_reward.merged({"at": [reward_spot.x, reward_spot.y]})
	return _run.get("waiting", {}).get(_room_id, {}).values()

func take_reward(reward: Dictionary) -> void:
	_run.get_or_add("rewards", {}).get_or_add(reward.room, {})[reward.exit] = true
	_memory("waiting").erase(_reward_id(reward))
	_receive(reward)

static func _reward_id(reward: Dictionary) -> String:
	return "%s/%s" % [reward.room, reward.exit]

func _receive(item: Dictionary) -> void:
	if item.get("role") == "key":
		_gain_key()
		return
	var counts: Dictionary = _run.get_or_add("counts", {})
	counts[item.asset] = item_count(item.asset) + 1
	item_received.emit(item.asset, counts[item.asset])

## Undo the same source as the pickup. Doors and the props that produced drops stay open.
func return_pickup(pickup: Dictionary) -> void:
	if pickup.key:
		_key_run.count -= 1
		_picked_keys.erase(pickup.get("key_id", ""))
	else:
		_run.counts[pickup.asset] -= 1
	if pickup.has("reward"):
		var reward: Dictionary = pickup.reward
		_run.rewards[reward.room].erase(reward.exit)
		_memory("waiting")[_reward_id(reward)] = reward
	elif pickup.has("drop"):
		_memory("chests").erase(pickup.id + "/drop")
	elif pickup.has("left") and has_rest():
		_memory("dropped").get_or_add(pickup.id, []).append(pickup.left)
	elif has_rest():
		_memory("picked").erase(pickup.id)

## How many of an item were picked up in this run.
func item_count(item: String) -> int:
	return int(_run.get("counts", {}).get(item, 0))

func reward_taken(exit_id: String) -> bool:
	return _run.get("rewards", {}).get(_room_id, {}).has(exit_id)

## Where a fallen hero starts again in a game with a campfire: the last one passed, else where the run began. The
## enemies are back; keys, pickups, opened doors and chosen ways stay. Empty without a campfire: the room starts again.
func rest_arrival(entry := {}) -> Dictionary:
	if not has_rest():
		return {}
	if task_active():
		_run.erase("hp")
		_refill_weapon()
		return entry.merged({"path": _host.scene_file_path, RUN: _run, KEY_RUN: _key_run}, true)
	var rest: Dictionary = _run.get("rest", {})
	_run.erase("hp")
	_run.erase("felled")
	_run.erase("clearedTasks")
	_run.erase("dropped") # The enemies are back and drop it again.
	_refill_weapon()
	var arrival := {"path": rest.get("path", _run.get("start", "")), "mark": _mark, "asset": _asset, KEY_RUN: _key_run, RUN: _run}
	if rest.has("at"):
		arrival.at = rest.at
	return arrival

## Kept, and full again (weapons.gd).
func _refill_weapon() -> void:
	if _run.has("weapon"):
		_run.weapon = {"item": _run.weapon.item}

## What the hero holds in this run and the shots left in it, for weapons.gd to keep. start: what a new run begins with.
func weapon(start: String) -> Dictionary:
	return _run.get_or_add("weapon", {"item": start})

## The scene this run began in.
func run_start() -> String:
	return _run.get("start", "")

func rest_passed() -> bool:
	return _run.has("rest")

func _game_has_rest() -> bool:
	for room_id in DirAccess.get_directories_at(PUBLISHED_ROOMS) if DirAccess.dir_exists_absolute(PUBLISHED_ROOMS) else PackedStringArray():
		var path := PUBLISHED_ROOMS.path_join(room_id).path_join("published.tscn")
		if ResourceLoader.exists(path, "PackedScene") and _scene_map(path).get("rest") is Array:
			return true
	return false

## The map data a published room scene keeps, read without starting the room.
static func _scene_map(path: String) -> Dictionary:
	var packed := load(path) as PackedScene
	if packed == null:
		return {}
	var state := packed.get_state()
	for index in state.get_node_property_count(0) if state.get_node_count() > 0 else 0:
		if state.get_node_property_name(0, index) != &"map_json":
			continue
		var text := str(state.get_node_property_value(0, index))
		var data: Variant = JSON.parse_string(text) if text.contains('"rest"') else null
		return data if data is Dictionary else {}
	return {}

# The generated preview and published scene are versions of the same room.
func _generated_room_id(path: String) -> String:
	var prefix := PUBLISHED_ROOMS + "/"
	if not path.begins_with(prefix):
		return ""
	var parts := path.trim_prefix(prefix).split("/")
	if not parts[0].is_valid_identifier():
		return ""
	if parts.size() == 2 and parts[1] == "published.tscn":
		return parts[0]
	if parts.size() == 3 and parts[1].is_valid_int() and parts[1].to_int() > 0 and parts[2] == "room.tscn":
		return parts[0]
	return ""

func _merge_room_memory(records: Dictionary, room_id: String) -> Dictionary:
	var memory: Dictionary = records.get_or_add(room_id, {})
	for path: String in records.keys():
		if path == room_id or _generated_room_id(path) != room_id:
			continue
		# These sets only record picked keys and opened doors. A missing entry cannot undo one.
		memory.merge(records[path])
		records.erase(path)
	return memory

func offer_player(actor: Node2D, mark: Dictionary, asset: Dictionary) -> void:
	if mark.tag == "player" and (_fallback_player == null or int(mark.order) < int(_mark.order)):
		_fallback_player = actor
		_mark = mark
		_asset = asset

func setup(host: Node2D, room: MapLoader, exits: Array, label: Label) -> void:
	_host = host
	_room = room
	_label = label
	# Read enemies after the room's setup and put the exit notice on its own HUD line.
	process_priority = 1
	# Resolve survival before the floor changes (priority 2). A quota also counts enemies lost to that floor.
	process_physics_priority = 3 if task.has("fell") else 1
	set_physics_process(task_active())
	for exit: Dictionary in exits:
		_exits[exit.id] = exit
		var opens: String = str(exit.get("opens", ""))
		if opens == "enemy-clear" or (opens == "task" and not task_done) or opens == "switch" or (opens == "key" and not _opened_key_doors.has(exit.id)):
			_closed[exit.id] = opens
			room.set_exit_blocked(exit.id, true)
		else:
			room.set_exit_open(exit.id, true)
	if _rest is Array:
		_rest_mark = Campfire.new()
		_rest_mark.times = maxi(1, roundi(room.tile_size / 16.0))
		_rest_mark.position = Vector2(float(_rest[0]), float(_rest[1]))
		_rest_mark.lit = _run.get("rest", {}).get("room") == _room_id
		room.add_actor(_rest_mark, 0)
	var tree := get_tree()
	var arrival: Dictionary = tree.get_meta(ARRIVAL, {})
	if arrival.get("path") != host.scene_file_path:
		return
	tree.remove_meta(ARRIVAL)
	var mover := _player()
	if mover == null:
		return
	if arrival.has("at"):
		mover.position = Vector2(float(arrival.at[0]), float(arrival.at[1]))
	elif _exits.has(arrival.get("exit", "")):
		_arrival_door = arrival.exit
		mover.position = _inside(arrival.exit)
		reward_spot = _before(arrival.exit, mover.position)
	else:
		return
	# _inside normally puts the feet one cell off the door. Keep that door guarded
	# while a held direction carries the hero from the landing cell onto it.
	# In a door several cells wide the landing cell is a door too.
	_arrival_exits = [arrival.get("exit", ""), _exit_at(mover)].filter(func(id: String) -> bool: return not id.is_empty())
	_arrival_cell = _foot_cell(mover)

## Switches and cleared rooms can open doors during setup. Judge the landing only afterwards.
func settle_arrival(mover: Node2D) -> void:
	open_cleared()
	if _arrival_door.is_empty():
		return
	mover.position = _room.entry_spot(_room.exit_spot(_arrival_door), mover.position)
	_arrival_cell = _foot_cell(mover)
	var id := _exit_at(mover)
	if not id.is_empty() and id not in _arrival_exits:
		_arrival_exits.append(id)

## Opens a closed exit now. Returns false when it was not closed.
func open_exit(id: String) -> bool:
	if not _closed.has(id):
		return false
	_closed.erase(id)
	_room.set_exit_open(id, true)
	_room.set_exit_blocked(id, false)
	return true

func exits() -> Array:
	return _exits.values()

func closed_count() -> int:
	return _closed.size()

func picked_key(key_id: String) -> bool:
	return _picked_keys.has(key_id)

func take_key(key_id: String) -> void:
	_picked_keys[key_id] = true
	_gain_key()

func _gain_key() -> void:
	_key_run.count += 1
	if is_instance_valid(_key_notice):
		_key_notice.hide()
		_key_notice.queue_free()

## Arrival has one preferred side. Unlocking accepts any neighbouring cell on the same floor.
func _nearby_key_door(at: Vector2) -> String:
	var nearest := ""
	var best := INF
	for id: String in _closed:
		if _closed[id] != "key":
			continue
		var distance := _room.door_distance_squared(at, id, true)
		if distance < best:
			best = distance
			nearest = id
	return nearest

func has_key() -> bool:
	return _key_run.count > 0

## Opens a nearby key door, or says it needs a key when the player is out of them.
func try_key_door() -> bool:
	var mover := _player()
	if _hero_down() or not is_instance_valid(mover):
		return false
	var id := _nearby_key_door(_room.to_local(mover.global_position))
	if id.is_empty():
		return false
	if _key_run.count == 0:
		_show_key_notice(id)
		return true
	_key_run.count -= 1
	keys_spent += 1
	_opened_key_doors[id] = true
	open_exit(id)
	return true

func _show_key_notice(id: String) -> void:
	if is_instance_valid(_key_notice):
		_key_notice.hide()
		_key_notice.queue_free()
	var notice := Label.new()
	notice.text = "열쇠 필요"
	notice.z_index = 100
	notice.add_theme_constant_override("outline_size", KEY_NOTICE_OUTLINE)
	var screen: Node = _host.get("pixel_screen") if "pixel_screen" in _host else null
	var rows := _label.get_parent()
	if screen != null and rows is VBoxContainer:
		screen.style(notice)
		rows.add_child(notice)
		rows.move_child(notice, _label.get_index() + 1)
	else:
		_host.add_child(notice)
		PixelScreen.size_text(notice, PixelScreen.hud_units(_host.get_viewport()), _host.get_global_transform_with_canvas().x.length())
		_key_notice_width = notice.get_combined_minimum_size().x
		_key_notice_exit = id
		notice.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		notice.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_key_notice = notice
	_fit_key_notice()
	var expiry := notice.create_tween()
	expiry.tween_interval(2.0)
	expiry.tween_callback(notice.queue_free)

func _fit_key_notice() -> void:
	if not is_instance_valid(_key_notice) or _key_notice.get_parent() is VBoxContainer:
		return
	var to_view := _host.get_global_transform_with_canvas()
	var viewport := _host.get_viewport_rect()
	var spot := _room.exit_spot(_key_notice_exit)
	var picture := _room.exit_picture_bounds_on_screen(_key_notice_exit)
	_key_notice.visible = viewport.intersects(picture) if picture.has_area() else viewport.has_point(to_view * spot)
	if not _key_notice.visible:
		return

	# Wrap first, then reduce the notice only if the text and outline still exceed the screen.
	var frame := viewport.grow(-1.0)
	var available := frame.size / Vector2(to_view.x.length(), to_view.y.length())
	var width := clampf(floorf(available.x - KEY_NOTICE_OUTLINE * 2), ceilf(_key_notice_width / 2.0), _key_notice_width)
	_key_notice.size = Vector2(width, 0.0)
	var padded := Rect2(Vector2.ZERO, _key_notice.size).grow(KEY_NOTICE_OUTLINE)
	var fit := minf(1.0, minf(available.x / padded.size.x, available.y / padded.size.y))
	_key_notice.scale = Vector2.ONE * fit

	var anchor := spot - Vector2(_key_notice.size.x * fit / 2.0, _room.tile_size + _key_notice.size.y * fit)
	var bounds := to_view * Rect2(anchor + padded.position * fit, padded.size * fit)
	var limit := (frame.end - bounds.size).max(frame.position)
	var shift := bounds.position.clamp(frame.position, limit) - bounds.position
	_key_notice.position = anchor + to_view.affine_inverse().basis_xform(shift)

func _player() -> Node2D:
	var primary: Node2D = _host.get("player")
	return primary if is_instance_valid(primary) else _fallback_player

## A fallen hero leaves by no exit: player_life.gd starts this room again instead.
func _hero_down() -> bool:
	var life: Variant = _host.get("life") if is_instance_valid(_host) else null
	return life is Object and is_instance_valid(life) and (life.get("down") == true or life.get("sinking") == true)

## The game is over: no door leads out (room_end.gd).
func _won() -> bool:
	var ending: Variant = _host.get("ending") if is_instance_valid(_host) else null
	return ending is Object and is_instance_valid(ending) and ending.won

func _foot_cell(mover: Node2D) -> Vector2i:
	return _room.cell_at(mover.position - Vector2(0, 0.001))

func _exit_at(mover: Node2D) -> String:
	# The origin is the feet, which can sit exactly on the next row's top edge.
	return _room.exit_at(mover.position - Vector2(0, 0.001))

func _inside(id: String) -> Vector2:
	# The editor checks this arrival order in heightGeometry.ts (roomExitHeightBlocks).
	var spot := _room.exit_spot(id)
	var cell := _room.cell_at(spot - Vector2(0, 0.001))
	var inward := 1 if cell.x < _room.size.x / 2.0 else -1
	var steps := [Vector2i(inward, 0), Vector2i(-inward, 0)]
	if _room.view != "side":
		# Rooms seen from above have exits in their top and bottom walls too: step in from the nearer edge first.
		var down := 1 if cell.y < _room.size.y / 2.0 else -1
		var vertical := [Vector2i(0, down), Vector2i(0, -down)]
		var nearer_y := mini(cell.y, _room.size.y - 1 - cell.y) < mini(cell.x, _room.size.x - 1 - cell.x)
		steps = vertical + steps if nearer_y else steps + vertical
	for step: Vector2i in steps:
		if _room.pass_at(cell + step) == "walk" and not _room.hazard_at(cell + step):
			return spot + Vector2(step.x * _room.tile_size, 0) if _room.view == "side" else _room.cell_center(cell + step)
	return spot

## Up to two cells further in than where the hero comes in, on the floor: the hero has to walk there.
func _before(id: String, inside: Vector2) -> Vector2:
	var up := Vector2(0, 0.001)
	var from := _room.cell_at(_room.exit_spot(id) - up)
	var first := _room.cell_at(inside - up)
	var spot := inside
	for step in range(1, 3):
		var cell := first + (first - from) * step
		if first == from or _room.pass_at(cell) != "walk" or (_room.view == "side" and _room.pass_at(cell + Vector2i(0, 1)) == "walk"):
			break
		spot = _room.cell_center(cell) + (Vector2(0, _room.tile_size / 2.0) if _room.view == "side" else Vector2.ZERO)
	return spot

func _pass_campfire(at: Vector2) -> void:
	if _rest_mark == null or _rest_mark.lit:
		return
	var up := Vector2(0, 0.001 if _room.view == "side" else 0.0)
	if _room.cell_distance_squared(at - up, _room.cell_at(_rest_mark.position - up)) > REST_RADIUS_TILES * REST_RADIUS_TILES:
		return
	var feet := _room.campfire_spot(_rest_mark.position, at)
	if not feet.is_finite():
		return
	_run.rest = {"room": _room_id, "at": [feet.x, feet.y], "path": _host.scene_file_path}
	_rest_mark.lit = true
	_rest_mark.queue_redraw()
	if not task_active(): # A challenge starts again at the door, not here.
		_rest_notice_left = OPEN_NOTICE_SECONDS

func _show_exit_text(text: String) -> void:
	_label.text = text
	if _label.get_parent() is VBoxContainer:
		_label.visible = not text.is_empty()

## Opens the doors that wait for the enemies once none is left. Returns how many are left.
func open_cleared() -> int:
	var enemies := get_tree().get_node_count_in_group(ENEMY)
	if "spawns" in _host:
		enemies += _host.spawns.left()
	if enemies > 0:
		_had_enemies = true
	else:
		for id: String in _closed.keys():
			if _closed[id] == "enemy-clear" and open_exit(id) and _had_enemies:
				_open_notice_left = OPEN_NOTICE_SECONDS
		_had_enemies = false
	return enemies

func _physics_process(delta: float) -> void:
	if not task_active() or _changing or _won() or _host.ending == null or _host.ending.showing:
		return
	var down: bool = _host.life != null and _host.life.down
	var hold: bool = task.has("seconds") and task.end == "win"
	# Like a boss, the last enemy can trade blows with the hero. Holding out requires staying alive.
	if down and (_host.life.fell_step != Engine.get_physics_frames() or hold):
		return
	task_left = maxf(0.0, task_left - delta)
	if task_left < 0.000001:
		task_left = 0.0
	if hold and _host.life != null and _host.life.get("fatal_sink") == true:
		return # Let the fall finish. The push before the splash still counts as time alive.
	if down or (task.has("seconds") and task_left == 0.0):
		_host.fight.land_killed(true) # Count the last blow even if the enemy is still in the air.
		if _won():
			return
	var enough := task_felled.size() >= int(task.get("fell", 0))
	if not enough and task.has("seconds") and task_left == 0.0 and not down:
		_host.life.time_up()
		return
	if not enough or (hold and task_left > 0.0):
		return
	task_done = true
	if has_rest():
		_run.get_or_add("clearedTasks", {})[_room_id] = true
	var opened := false
	for id: String in _closed.keys():
		if _closed[id] == "task" and open_exit(id):
			opened = true
			_open_notice_left = OPEN_NOTICE_SECONDS
	if not opened:
		_host.ending.win(0.6)

func _process(delta: float) -> void:
	if _hero_down():
		_show_exit_text("")
		_open_notice_left = 0.0
		if is_instance_valid(_key_notice):
			_key_notice.hide()
			_key_notice.queue_free()
		return
	if _changing or _won():
		return
	_fit_key_notice()
	_open_notice_left = maxf(0.0, _open_notice_left - delta)
	var enemies := open_cleared()
	var mover := _player()
	if not is_instance_valid(mover):
		return
	_rest_notice_left = maxf(0.0, _rest_notice_left - delta)
	_pass_campfire(_room.to_local(mover.global_position))
	var id := _exit_at(mover)
	# With every key let go the hero turns back on purpose.
	if id not in _arrival_exits and (_last_exit in _arrival_exits or _foot_cell(mover) != _arrival_cell or not Input.is_anything_pressed()):
		_arrival_exits = []
	if id != _last_exit:
		_last_exit = id
		_notice = ""
	if _notice.is_empty() and not id.is_empty() and id not in _arrival_exits and not _closed.has(id):
		_leave(id)
	var lines: Array[String] = []
	if _rest_notice_left > 0.0:
		lines.append(REST_NOTICE)
	if _open_notice_left > 0.0:
		lines.append("문이 열렸습니다")
	var nearby := _nearby_closed_exit(_room.to_local(mover.global_position))
	if not nearby.is_empty():
		lines.append(_locked_notice(nearby, enemies))
	if not _notice.is_empty():
		lines.append(_notice)
	if lines.is_empty() and not id.is_empty():
		lines.append(door_name(id))
	_show_exit_text("\n".join(lines))

func _nearby_closed_exit(at: Vector2) -> String:
	if _key_run.count > 0:
		var ready := _nearby_key_door(at)
		if not ready.is_empty():
			return ready
	# Like pickups, measure from the player's foot in cell units in all three views.
	var nearest := ""
	var limit := DOOR_NOTICE_RADIUS_TILES * DOOR_NOTICE_RADIUS_TILES
	for id: String in _closed:
		if _closed[id] == "key" and _key_run.count > 0:
			continue
		var distance := _room.door_distance_squared(at, id)
		if distance > limit or (distance == limit and not nearest.is_empty()):
			continue
		nearest = id
		limit = distance
	return nearest

func _locked_notice(id: String, enemies: int) -> String:
	match _closed[id]:
		"task":
			return "방 목표를 이루면 열림 · %s" % door_name(id)
		"enemy-clear":
			return "남은 적 %d · %s" % [enemies, door_name(id)]
		"key":
			if _key_run.count > 0:
				return "%s로 열기 · %s" % [_door_key, door_name(id)]
			return "열쇠 필요 · %s" % door_name(id)
		"switch":
			return "스위치 필요 · %s" % door_name(id)
	return door_name(id)

## How play text names an exit's door: 「「west」 문」 for a 「출구 이름」 typed in the editor, plain 「문」
## for a name the editor gave (exit_1), which players never see.
static func door_name(id: String) -> String:
	if id.is_empty() or RegEx.create_from_string("^exit_[0-9]+$").search(id) != null:
		return "문"
	return "「%s」 문" % id

## Every way out of a door: its link first, then moreLinks (J1).
static func _ways(exit: Dictionary) -> Array[Dictionary]:
	var ways: Array[Dictionary] = []
	for way: Variant in [exit.get("link")] + (exit.get("moreLinks") if exit.get("moreLinks") is Array else []):
		if way is Dictionary:
			ways.append(way)
	return ways

## A door with several ways picks one that can be entered, once in a run.
func _leave(id: String) -> void:
	var ways := _ways(_exits[id])
	if ways.is_empty():
		# A door with both a link and an end follows its link, as the app reads it.
		if is_same(_exits[id].get("end"), true) and _host.get("ending") != null:
			if _exits[id].has("arrival"):
				_host.ending.leave(_exits[id])
			else:
				_host.ending.win()
		return
	if ways.size() == 1:
		_follow(id, ways[0])
		return
	var chosen: Dictionary = _run.get("routes", {}).get(_room_id, {}).get(id, {})
	var open := ways.filter(func(way: Dictionary) -> bool: return not _destination(way).is_empty())
	var kept := open.filter(func(way: Dictionary) -> bool: return way.room == chosen.get("room") and way.exit == chosen.get("exit"))
	if open.is_empty():
		return # _destination left the notice of the last one.
	_notice = ""
	var way: Dictionary = kept[0] if not kept.is_empty() else open.pick_random()
	_memory("routes")[id] = {"room": way.room, "exit": way.exit}
	_follow(id, way)

## The scene a link leads to: {path, packed, exit, title}, or empty with the reason in _notice.
func _destination(link: Dictionary) -> Dictionary:
	var room_id: String = link.get("room", "")
	var title: String = link.get("roomTitle", room_id)
	if str(link.get("exit", "")).is_empty():
		# The editor saves a chosen room before its arrival exit exists.
		_notice = "「%s」에 도착할 출구를 아직 고르지 않았습니다" % title
		return {}
	var path := PUBLISHED_ROOMS.path_join(room_id).path_join("published.tscn")
	if not room_id.is_valid_identifier() or not ResourceLoader.exists(path, "PackedScene"):
		_notice = "「%s」가 아직 게임에 없습니다" % title
		return {}
	var packed := load(path) as PackedScene
	if packed == null:
		_notice = "「%s」가 아직 게임에 없습니다" % title
		return {}
	var target := packed.instantiate()
	if target == null:
		_notice = "「%s」를 열 수 없습니다" % title
		return {}
	var data: Variant = JSON.parse_string(str(target.get("map_json")))
	var folder := str(target.get("map_folder"))
	target.free()
	if not data is Dictionary:
		_notice = "「%s」를 열 수 없습니다" % title
		return {}
	var ground := folder.path_join(str(data.get("ground", {}).get("file", "map-ground.png")))
	if not ResourceLoader.exists(ground, "Texture2D") and not FileAccess.file_exists(ground):
		_notice = "「%s」가 아직 게임에 없습니다" % title
		return {}
	var exit: String = link.get("exit", "")
	if not data.get("exits", []).any(func(entry: Dictionary) -> bool: return entry.id == exit):
		_notice = "「%s」에 도착할 %s이 없습니다" % [title, door_name(exit)]
		return {}
	return {"path": path, "packed": packed, "exit": exit, "title": title}

func _follow(id: String, link: Dictionary) -> void:
	var target := _destination(link)
	if target.is_empty():
		return
	if _exits[id].has("arrival") and _host.get("ending") != null:
		_host.ending.leave(_exits[id], _travel.bind(id, target))
		return
	_travel(id, target)

func _travel(id: String, target: Dictionary) -> void:
	var tree := get_tree()
	var fight: Variant = _host.get("fight")
	if fight is Object and is_instance_valid(fight) and fight.has_method("land_killed"):
		fight.land_killed()
	var life: Variant = _host.get("life")
	if life is Object and is_instance_valid(life):
		_run.hp = life.get("hp")
	var arrival := {"path": target.path, "exit": target.exit, "mark": _mark, "asset": _asset, KEY_RUN: _key_run, RUN: _run,
		"from": {"room": _room_id, "exit": id}}
	var reward: Variant = _exits[id].get("reward")
	if reward is Dictionary and not reward_taken(id):
		arrival.reward = reward.merged(_host.objects.item_assets.get(reward.get("asset", ""), {})).merged({"room": _room_id, "exit": id})
	tree.set_meta(ARRIVAL, arrival)
	_changing = tree.change_scene_to_packed(target.packed) == OK
	if not _changing:
		tree.remove_meta(ARRIVAL)
		_notice = "「%s」를 열 수 없습니다" % target.title

## A place to come back to, drawn small with its point between the logs. It burns once the hero passed it.
class Campfire extends Node2D:
	var lit := false
	## Drawn for cells of 16 px; larger cells show it this many times as large.
	var times := 1

	func _draw() -> void:
		draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE * times)
		draw_rect(Rect2(-7, -5, 14, 5), Color("1f1510"))
		draw_rect(Rect2(-6, -2, 12, 2), Color("9a6238"))
		draw_rect(Rect2(-4, -4, 8, 2), Color("c98a52"))
		for x: float in [-8.0, 6.0]:
			draw_rect(Rect2(x, -3, 2, 3), Color("a9adb8"))
		if not lit:
			return
		draw_rect(Rect2(-3, -8, 6, 4), Color("e8653a"))
		draw_rect(Rect2(-2, -11, 4, 3), Color("f2a33c"))
		draw_rect(Rect2(-1, -7, 2, 3), Color("ffe08a"))
