extends Node
## Play-test pickups and switches (W60f). room_preview.gd makes one, calls setup() with the placed characters and, once
## the exits are set up, attach(); everything else runs here.
## Pickups: characters whose role (tag) is "item" or "treasure", and pictures placed from the room editor's 아이템 tab
## (map.json "items" with "itemAssets"), vanish when the player approaches their placement point. A line under the info lines counts them.
## Switches: an exit whose "opens" is "switch" stays closed (room_links.gd) until the player stands at its prop
## ("switch" is the prop's order, as map.gd numbers props) and presses ↑ or Z.
## Changing props (W159): one with "change" turns into its other state for good when the hero uses or hits it, leaves its
## item and opens the exits it is the switch of.
## Weapons (W168, weapons.gd): an empty hand takes one by touch. With a weapon in the hand ↑ swaps it for the one on the
## floor, and the old one lies there with its shots until the hero leaves the room.
## Fallen enemies (W171) leave what workbench-characters.json says ("drops").

const MapLoader = preload("map.gd")
const RoomLinks = preload("room_links.gd")
const Weapons = preload("weapons.gd")
const PixelScreen = preload("pixel_screen.gd")
const DropSpots = preload("drop_spots.gd")
const PICKUP_TAGS := ["item", "treasure"]
const PICKUP_RADIUS_TILES := 0.5
const NOTICE_SECONDS := 2.0
## What comes out of a chest can be seen this long before the hero picks it up.
const DROP_SECONDS := 0.4
## How near one of its cells the hero uses a thing in rooms seen from above.
const USE_CELLS := 0.75
## In rooms seen from above ↑ also walks: let go within this long it swaps the weapon.
const TAP_SECONDS := 0.25

## Keys line addition, empty when the room has no switch.
var hint := ""
## Why a switch exit was left open, empty when nothing went wrong.
var problem := ""

var _host: Node2D
var _room: MapLoader
## {node, id, asset, key: whether it is one, wait: seconds until it can be taken} and where it came from: key_id of a placed
## key, drop of a chest, reward, left by an enemy, shots of a weapon the hero put down.
var _pickups: Array[Dictionary] = []
var _total := 0
## {asset: {file, anchor}} for the room's items and its doors' rewards.
var item_assets: Dictionary = {}
## The folder the characters and items of the game are registered in.
var _registry := ""
var _taken := 0
## {id: exit id, prop: Sprite2D}
var _switches: Array[Dictionary] = []
var _unswitched: Array[String] = []
## Props that change: {index, id, prop (map.json), change, sprite, done, exits: ids of the exits it opens}
var _changing: Array[Dictionary] = []
var _links: RoomLinks
var _label: Label
var _info: Label
var _text_units := 1
## The physics frame in which a use press last opened a door: the same press of Z swings nothing (side_fight.gd).
var used_at := -1
var _notice := ""
var _notice_left := 0.0
var _up_was_down := true
var _z_was_down := true
var _weapons: Weapons
var _up_mark: UpMark
## The weapon under the hero when ↑ was pressed, to swap when it is let go, and how long ago that was.
var _tapped := {}
var _tap_seconds := 0.0
## The press of ↑ that is still down swapped a weapon.
var _swapped := false

## The hero's picture and how far above its feet the painted body starts, to put the ↑ over (room_preview.gd).
var hero_picture: Sprite2D
var hero_top := 0.0

## The ↑ over the hero's head while a weapon at its feet can be swapped for the one in the hand. The body hides the weapon.
class UpMark extends Node2D:
	const ROWS := ["....#....", "...###...", "..#####..", ".#######.", "...###...", "...###...", "...###..."]

	func _draw() -> void:
		for grown: int in [1, 0]:
			for y in ROWS.size():
				for x in ROWS[y].length():
					if ROWS[y][x] == "#":
						draw_rect(Rect2(x - 4, y - ROWS.size(), 1, 1).grow(grown), Color("#1a1420") if grown else Color("#fff3d0"))

## placed: {node, sprite, mark} for every placed character, as room_preview.gd collects them.
func setup(host: Node2D, room: MapLoader, data: Dictionary, placed: Array, links: RoomLinks) -> void:
	_host = host
	_room = room
	_links = links
	_weapons = host.get("weapons")
	process_physics_priority = -1 # Before the fight reads the same press.
	for entry: Dictionary in placed:
		if str(entry.mark.get("tag", "")) in PICKUP_TAGS:
			_pickups.append({"node": entry.node, "id": entry.id, "asset": entry.mark.asset, "key": false})
	item_assets = data.get("itemAssets", {})
	for actor: Dictionary in data.get("actorAssets", {}).values():
		_registry = str(actor.get("file", "")).get_base_dir().get_base_dir()
		break
	var seen := {}
	for item: Dictionary in data.get("items", []):
		var order := int(item.get("order", -1))
		# Order can repeat. Even identical placements get a separate occurrence.
		var id := RoomLinks.placement_id(item, seen)
		var key_id := id if item.get("role") == "key" else ""
		if _links.picked_key(key_id) if not key_id.is_empty() else _links.gone(id):
			continue
		var sprite := _item_sprite(item, item_assets.get(item.get("asset", ""), {}))
		if sprite == null:
			continue
		var point: Node2D = sprite
		if int(data.get("version", 0)) >= 3:
			# Measure pickup distance on the ground. Only the picture follows the floor height.
			point = Node2D.new()
			point.name = sprite.name
			point.position = sprite.position
			sprite.position = Vector2.ZERO
			point.add_child(sprite)
			room.add_actor(point, order, sprite)
		else:
			room.add_actor(sprite, order)
		_pickups.append({"node": point, "key_id": key_id, "id": id, "asset": str(item.get("asset", "")), "key": not key_id.is_empty()})
	_taken = _links.picked_count()
	_total = _pickups.size() + _taken
	_read_changing(data.get("props", []))
	var missing: Array[String] = []
	for exit: Dictionary in data.get("exits", []):
		if exit.get("opens") != "switch":
			continue
		var prop := _prop(int(exit.get("switch", -1)))
		if prop == null:
			_unswitched.append(exit.id)
			if RoomLinks.door_name(exit.id) != "문":
				missing.append("「%s」" % exit.id)
			continue
		var changing := _changing.filter(func(entry: Dictionary) -> bool: return entry.sprite == prop)
		if changing.is_empty():
			_switches.append({"id": exit.id, "prop": prop})
		else:
			changing[0].exits.append(exit.id)
	if not _switches.is_empty():
		hint = "스위치 앞에서 ↑ 또는 Z"
	elif _changing.any(func(entry: Dictionary) -> bool: return not entry.done and not _is_hit(entry.change)):
		hint = "물건 앞에서 ↑ 또는 Z"
	if not _unswitched.is_empty():
		problem = "스위치가 방에 없어 %s을 열어 둡니다" % ("문" if missing.is_empty() else ", ".join(missing) + " 문")

## After room_links.gd closed the gated exits: opens the ones without a switch and puts the count line under info.
func attach(info: Label) -> void:
	_info = info
	if _links != null:
		for id in _unswitched:
			_links.open_exit(id)
		_show_rewards()
		for entry in _changing:
			if entry.done:
				for id: String in entry.exits:
					_links.open_exit(id)
				_drop(entry)
		var left := _links.left_behind()
		for id: String in left:
			for one: Dictionary in left[id]:
				_lay(id, one)
	if _total > 0 or not _switches.is_empty() or not _changing.is_empty():
		_add_label()
		_show()

func _add_label() -> void:
	_label = Label.new()
	_label.name = "PickupLine"
	_info.get_parent().add_child(_label)
	var screen: Node = _host.get("pixel_screen") if "pixel_screen" in _host else null
	if screen != null:
		screen.style(_label)
		_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART

static func _is_hit(change: Dictionary) -> bool:
	return change.get("by", "hit" if change.to == "broken" else "use") == "hit"

func _read_changing(props: Array) -> void:
	var seen := {}
	for index in props.size():
		var prop: Dictionary = props[index]
		var id := RoomLinks.placement_id({"order": prop.get("order", index), "asset": prop.name, "at": [prop.x, prop.y]}, seen)
		var change: Variant = prop.get("change")
		if not change is Dictionary:
			continue
		var placed := _room.placed_prop(index)
		var entry := {"index": index, "id": id, "prop": prop, "change": change, "sprite": placed.sprite, "done": _links.changed(id), "exits": []}
		_changing.append(entry)
		if entry.done:
			_room.change_prop(index)
		elif _is_hit(change):
			_add_thing(entry, placed)

## The whole picture of a jar can be hit. A raised floor lifts the picture only, so it is measured from the ground point.
func _add_thing(entry: Dictionary, placed: Dictionary) -> void:
	var sprite: Sprite2D = placed.sprite
	if sprite.texture == null:
		return
	var image := sprite.texture.get_image()
	if image.is_compressed():
		image.decompress()
	var painted := Rect2(image.get_used_rect())
	var node := Node2D.new()
	node.position = placed.spot
	_room.add_child(node)
	var box := Transform2D(0.0, sprite.scale, 0.0, Vector2.ZERO) * Rect2(painted.position + placed.offset, painted.size)
	_host.fight.add_thing("thing-%d" % entry.index, node, _room.prop_file(entry.prop.name), box, int(entry.change.get("hp", 1)),
		func(left: int) -> void:
			if left <= 0:
				_change(entry)
			else:
				_light_up(sprite))

func _light_up(sprite: Sprite2D) -> void:
	sprite.modulate = Color(1.6, 1.6, 1.6)
	create_tween().tween_property(sprite, "modulate", Color.WHITE, 0.3)

func _change(entry: Dictionary) -> void:
	entry.done = true
	_links.remember_changed(entry.id)
	_room.change_prop(entry.index)
	_light_up(entry.sprite)
	for id: String in entry.exits:
		if _links.open_exit(id):
			_notice = "%s을 열었습니다" % RoomLinks.door_name(id)
			_notice_left = NOTICE_SECONDS
	_drop(entry)
	_show()

## Lays out what comes out of a changed prop, until the hero takes it.
func _drop(entry: Dictionary) -> void:
	var drop: Variant = entry.change.get("drop")
	if not drop is Dictionary or _links.drop_taken(entry.id):
		return
	var spot := _drop_spot(entry)
	var sprite := _item_sprite({"asset": drop.asset, "at": [0, 0]}, item_assets.get(drop.asset, {}))
	if sprite == null:
		return
	var point := Node2D.new()
	point.name = "Drop"
	point.position = spot
	point.add_child(sprite)
	_room.add_actor(point, int(entry.sprite.get_meta("map_order", 0)), sprite)
	_pickups.append({"node": point, "drop": drop, "id": entry.id, "asset": str(drop.asset), "key": drop.get("role") == "key", "wait": DROP_SECONDS})
	_total += 1

## Called once for each enemy that falls (side_fight.gd). What it leaves falls out of it onto the floor.
func enemy_fell(enemy: Dictionary) -> void:
	var items := rolled(enemy.settings.get("drops", [])).filter(func(item: String) -> bool: return not registered_item(item).is_empty())
	if items.is_empty() or _links == null:
		return
	var from: Vector2 = enemy.node.position
	var player := _host.get("player") as Node2D
	var hero := _room.to_local(player.global_position) if player != null else from
	var spots := DropSpots.spots(_room, from, items.size(), hero, _host.get("side_body"))
	var left := []
	for i in items.size():
		left.append({"item": items[i], "at": [spots[i].x, spots[i].y]})
	_links.leave_behind(enemy.placement, left)
	for one: Dictionary in left:
		var picture := _lay(enemy.placement, one)
		if picture != null:
			var rest := picture.position
			picture.position += from - Vector2(one.at[0], one.at[1]) - Vector2(0, enemy.height / 2.0)
			create_tween().tween_property(picture, "position", rest, DROP_SECONDS).set_trans(Tween.TRANS_BOUNCE).set_ease(Tween.EASE_OUT)
	if _label == null:
		_add_label()
	_show()

## The items that come out this time, each by its own chance.
static func rolled(drops: Array) -> Array:
	return drops.filter(func(drop: Dictionary) -> bool: return randi_range(1, 100) <= drop.get("chance", 100)).map(func(drop: Dictionary) -> String: return drop.item)

## Puts one thing an enemy left on the floor and returns its picture.
func _lay(id: String, left: Dictionary) -> Sprite2D:
	var sprite := _item_sprite({"asset": left.item, "at": [0, 0]}, registered_item(left.item))
	if sprite == null:
		return null
	var point := Node2D.new()
	point.name = "Left"
	point.position = Vector2(left.at[0], left.at[1])
	point.add_child(sprite)
	_room.add_actor(point, 0, sprite)
	_pickups.append({"node": point, "left": left, "id": id, "asset": left.item, "key": false, "wait": DROP_SECONDS})
	_total += 1
	return sprite

## The picture of any item of the game, as item_assets has the room's own; {} when the game has no such item.
func registered_item(item: String) -> Dictionary:
	if item_assets.has(item):
		return item_assets[item]
	var folder := _registry.path_join(item)
	var file := folder.path_join(item + ".png")
	if _registry.is_empty() or not FileAccess.file_exists(folder.path_join("item.json")) or not (ResourceLoader.exists(file, "Texture2D") or FileAccess.file_exists(file)):
		return {}
	var picture := _picture(file)
	return {} if picture == null else {"file": file, "anchor": [picture.get_width() / 2, picture.get_height()]}

## Where the hero can reach it: on the prop's own cells when they can be walked on, else beside it, nearest to the hero.
func _drop_spot(entry: Dictionary) -> Vector2:
	var own := _room.prop_cells(entry.prop)
	var around: Array[Vector2i] = []
	for cell in own:
		for step: Vector2i in [Vector2i.DOWN, Vector2i.LEFT, Vector2i.RIGHT, Vector2i.UP]:
			if not cell + step in own and (_room.view != "side" or step.y == 0):
				around.append(cell + step)
	var player := _host.get("player") as Node2D
	var hero := _room.to_local(player.global_position) if player != null else Vector2.ZERO
	for cells: Array[Vector2i] in [own, around]:
		var best := Vector2.INF
		for cell in cells:
			if _room.pass_at(cell) != "walk" or _room.hazard_at(cell):
				continue
			var spot := _room.cell_center(cell)
			if _room.view == "side":
				while cell.y + 1 < _room.size.y and _room.pass_at(cell + Vector2i.DOWN) == "walk":
					cell.y += 1
				spot = _room.cell_center(cell) + Vector2(0, _room.tile_size / 2.0)
			elif cells == own:
				spot.y = _room.placed_prop(entry.index).spot.y # In front of what is left of it.
			if best == Vector2.INF or spot.distance_squared_to(hero) < best.distance_squared_to(hero):
				best = spot
		if best != Vector2.INF:
			return best
	return hero

## The reward pictures above this room's doors, and the reward the hero came through a door for (J1).
func _show_rewards() -> void:
	for exit: Dictionary in _links.exits():
		var reward: Variant = exit.get("reward")
		if not reward is Dictionary or _links.reward_taken(exit.id):
			continue
		var asset: Dictionary = item_assets.get(reward.get("asset", ""), {})
		var picture := _item_sprite({"asset": reward.get("asset"), "at": [0, 0]}, asset)
		if picture == null:
			continue
		var frame := _room.exit_picture_top(exit.id)
		picture.name = "Reward_" + str(exit.id)
		picture.position = Vector2(_room.exit_spot(exit.id).x, minf(frame, _room.exit_spot(exit.id).y - _room.tile_size * 2.0) - 4.0)
		picture.offset = Vector2(-picture.texture.get_width() / 2.0, -picture.texture.get_height())
		picture.z_index = 50
		_room.add_child(picture)
	if _links.arrival_reward.is_empty():
		return
	var spot := _links.reward_spot
	var given := _item_sprite({"asset": _links.arrival_reward.get("asset"), "at": [spot.x, spot.y]}, _links.arrival_reward)
	if given == null:
		return
	given.name = "ArrivalReward"
	_room.add_actor(given, 0)
	_pickups.append({"node": given, "reward": true, "id": "", "asset": str(_links.arrival_reward.get("asset")), "key": _links.arrival_reward.get("role") == "key"})
	_total += 1

func _item_sprite(item: Dictionary, asset: Dictionary) -> Sprite2D:
	var path := str(asset.get("file", ""))
	var at: Variant = item.get("at")
	var anchor: Variant = asset.get("anchor")
	if path.is_empty() or not at is Array or at.size() != 2 or not anchor is Array or anchor.size() != 2:
		return null
	var texture := _picture(path)
	if texture == null:
		push_warning("Cannot read item: " + str(item.get("asset", "")))
		return null
	var sprite := Sprite2D.new()
	sprite.name = str(item.get("asset", "Item"))
	sprite.centered = false
	sprite.texture = texture
	sprite.offset = -Vector2(float(anchor[0]), float(anchor[1]))
	sprite.position = Vector2(float(at[0]), float(at[1]))
	return sprite

static func _picture(path: String) -> Texture2D:
	if ResourceLoader.exists(path, "Texture2D"):
		return load(path) as Texture2D
	var image := Image.load_from_file(path)
	return null if image.is_empty() else ImageTexture.create_from_image(image)

## The placed prop map.gd drew with this order (props are its children named Prop<index>).
func _prop(order: int) -> Sprite2D:
	if order < 0:
		return null
	for child in _room.get_children():
		if child is Sprite2D and str(child.name).begins_with("Prop") and int(child.get_meta("map_order", -1)) == order:
			return child
	return null

func _player_rect(player: Node2D) -> Rect2:
	# Heights rooms wrap the picture in a Node2D that keeps the ground point.
	if player is Sprite2D:
		return _rect(player)
	for child in player.get_children():
		if child is Sprite2D:
			return _rect(child)
	return _rect(player)

func _rect(node: Node2D) -> Rect2:
	if node is Sprite2D:
		return node.get_global_transform() * (node as Sprite2D).get_rect()
	return Rect2(node.global_position, Vector2.ZERO)

func _physics_process(delta: float) -> void:
	var player := _host.get("player") as Node2D if is_instance_valid(_host) else null
	var up_down := Input.is_physical_key_pressed(KEY_UP)
	var z_down := Input.is_physical_key_pressed(KEY_Z)
	var up := up_down and not _up_was_down
	var used := up or (z_down and not _z_was_down)
	_up_was_down = up_down
	_z_was_down = z_down
	if _notice_left > 0.0:
		_notice_left -= delta
		if _notice_left <= 0.0:
			_notice = ""
			_show()
	if not is_instance_valid(player):
		return
	var at := _room.to_local(player.global_position)
	var radius := _room.tile_size * PICKUP_RADIUS_TILES
	for pickup: Dictionary in _pickups.duplicate():
		var node: Node2D = pickup.node
		if pickup.get("wait", 0.0) > 0.0:
			pickup.wait -= delta
			continue
		if not is_instance_valid(node) or _pickup_distance_squared(_room.to_local(node.global_position) - at) > radius * radius:
			continue
		if _is_weapon(pickup):
			if _weapons.held.item.is_empty():
				_weapons.hold(pickup.asset, pickup.get("shots", {}))
			elif pickup.asset != _weapons.held.item or not _weapons.add(pickup.get("shots", {})):
				continue
		_take(pickup)
	_read_swap(up, up_down, delta)
	_use(player, at, used)
	if up and used_at != Engine.get_physics_frames():
		_start_swap()
	_show_up_mark()

func _use(player: Node2D, at: Vector2, used: bool) -> void:
	if not used or _links == null:
		return
	var closed := _links.closed_count()
	if _links.try_key_door():
		if _links.closed_count() < closed:
			used_at = Engine.get_physics_frames()
		return
	var rect := _player_rect(player)
	var reach := float(_room.tile_size) / 2.0
	for entry: Dictionary in _switches.duplicate():
		var prop: Sprite2D = entry.prop
		if not is_instance_valid(prop) or not rect.intersects(_rect(prop).grow_individual(reach, 0, reach, 0)):
			continue
		_switches.erase(entry)
		used_at = Engine.get_physics_frames()
		if _links.open_exit(entry.id):
			_light_up(prop)
			_notice = "스위치로 %s을 열었습니다" % RoomLinks.door_name(entry.id)
			_notice_left = NOTICE_SECONDS
			_show()
	if used_at == Engine.get_physics_frames():
		return
	var near := _changing.filter(func(entry: Dictionary) -> bool:
		if entry.done or _is_hit(entry.change):
			return false
		if rect.intersects(_rect(entry.sprite).grow_individual(reach, 0, reach, 0)):
			return true
		# From above also by the floor: the hero behind a low chest does not overlap its picture.
		return _room.view != "side" and _room.prop_cells(entry.prop).any(func(cell: Vector2i) -> bool: return _room.cell_distance_squared(at, cell) <= USE_CELLS * USE_CELLS))
	if near.is_empty():
		return
	near.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return a.sprite.global_position.distance_squared_to(player.global_position) < b.sprite.global_position.distance_squared_to(player.global_position))
	used_at = Engine.get_physics_frames()
	_change(near[0])

## The hero gets it: gone from the floor, remembered and counted (room_links.gd item_received). Until then it lies there.
func _take(pickup: Dictionary) -> void:
	_pickups.erase(pickup)
	var fade := create_tween()
	fade.tween_property(pickup.node, "modulate:a", 0.0, 0.15)
	fade.tween_callback(pickup.node.queue_free)
	if pickup.has("shots"): # It was the hero's already.
		return
	_taken += 1
	var key_id: String = pickup.get("key_id", "")
	if not key_id.is_empty():
		_links.take_key(key_id)
	elif pickup.get("reward", false):
		_links.take_reward()
	elif pickup.has("drop"):
		_links.take_drop(pickup.id, pickup.drop)
	elif pickup.has("left"):
		_links.take_left(pickup.id, pickup.left)
	else:
		_links.remember_picked(pickup.id, pickup.asset)
	_show()

func _is_weapon(pickup: Dictionary) -> bool:
	return _weapons != null and not pickup.key and _weapons.is_weapon(pickup.asset)

## The nearest weapon under the hero that is not the one in the hand, or {}.
func _other_weapon() -> Dictionary:
	var player := _host.get("player") as Node2D if is_instance_valid(_host) else null
	if _weapons == null or _weapons.held.item.is_empty() or not is_instance_valid(player) or (_host.life != null and _host.life.down):
		return {}
	var at := _room.to_local(player.global_position)
	var best := {}
	var nearest := pow(_room.tile_size * PICKUP_RADIUS_TILES, 2.0)
	for pickup: Dictionary in _pickups:
		if not _is_weapon(pickup) or pickup.asset == _weapons.held.item or pickup.get("wait", 0.0) > 0.0 or not is_instance_valid(pickup.node):
			continue
		var distance := _pickup_distance_squared(_room.to_local(pickup.node.global_position) - at)
		if distance <= nearest:
			nearest = distance
			best = pickup
	return best

## Whether ↑ is for the weapon under the hero and nothing else: it neither jumps (side_body.gd) nor talks (room_talk.gd).
func takes_up() -> bool:
	return _swapped or (_stands() and not _other_weapon().is_empty())

func _stands() -> bool:
	return not [KEY_LEFT, KEY_RIGHT, KEY_DOWN].any(func(code: Key) -> bool: return Input.is_physical_key_pressed(code)) \
		and (_host.side_body == null or _host.side_body.on_floor)

func _start_swap() -> void:
	var found := _other_weapon() if _stands() else {}
	if found.is_empty():
		return
	if _room.view == "side":
		_swap(found)
	else:
		_tapped = found
		_tap_seconds = 0.0

func _read_swap(up: bool, up_down: bool, delta: float) -> void:
	if up or not up_down:
		_swapped = false
	if _tapped.is_empty():
		return
	_tap_seconds += delta
	if up_down and _tap_seconds <= TAP_SECONDS:
		return
	var found := _tapped
	_tapped = {}
	if not up_down and found in _pickups:
		_swap(found)

func _swap(found: Dictionary) -> void:
	_swapped = true
	var spot: Vector2 = found.node.position
	var before := _weapons.hold(found.asset, found.get("shots", {}))
	_take(found)
	var sprite := _item_sprite({"asset": before.item, "at": [0, 0]}, registered_item(before.item))
	if sprite == null:
		return
	var point := Node2D.new()
	point.name = "PutDown"
	point.position = spot
	point.add_child(sprite)
	_room.add_actor(point, 0, sprite)
	_pickups.append({"node": point, "id": "", "asset": before.item, "key": false, "shots": before})

func _show_up_mark() -> void:
	if _other_weapon().is_empty() or not is_instance_valid(hero_picture):
		if _up_mark != null:
			_up_mark.hide()
		return
	if _up_mark == null:
		_up_mark = UpMark.new()
		_up_mark.z_index = 60
		_room.add_child(_up_mark)
	_up_mark.global_position = (hero_picture.global_position + Vector2(0, hero_top - 5.0)).round()
	_up_mark.show()

func _pickup_distance_squared(offset: Vector2) -> float:
	if _room.view == "quarter":
		# Invert the map's diamond projection on the offset (map.gd cell_center), in tile-size pixels.
		offset = Vector2(offset.x + 2.0 * offset.y, -offset.x + 2.0 * offset.y)
	return offset.length_squared()

func _show() -> void:
	if _label == null:
		return
	var lines: Array[String] = []
	if _total > 0:
		lines.append("주운 것 %d/%d" % [_taken, _total])
	if not _notice.is_empty():
		lines.append(_notice)
	_label.text = "\n".join(lines)

func _process(_delta: float) -> void:
	# The info label above changes height (wrapping, heights rooms rewrite it every frame): stay right under it.
	if _label != null and is_instance_valid(_info) and not _label.get_parent() is VBoxContainer:
		var units := PixelScreen.hud_units(_host.get_viewport())
		if units != _text_units:
			_text_units = units
			PixelScreen.size_text(_label, units)
		var shown := _info.text.strip_edges()
		_label.position = _info.position + Vector2(0, _info.get_combined_minimum_size().y if not shown.is_empty() else 0.0)
