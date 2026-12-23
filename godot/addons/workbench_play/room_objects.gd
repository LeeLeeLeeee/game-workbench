extends Node
## Play-test pickups and switches (W60f). room_preview.gd makes one, calls setup() with the placed characters and, once
## the exits are set up, attach(); everything else runs here.
## Pickups: characters whose role (tag) is "item" or "treasure", and pictures placed from the room editor's 아이템 tab
## (map.json "items" with "itemAssets"), vanish when the player approaches their placement point. A line under the info lines counts them.
## Switches: an exit whose "opens" is "switch" stays closed (room_links.gd) until the player stands at its prop
## ("switch" is the prop's order, as map.gd numbers props) and presses ↑ or Z.

const MapLoader = preload("map.gd")
const RoomLinks = preload("room_links.gd")
const PixelScreen = preload("pixel_screen.gd")
const PICKUP_TAGS := ["item", "treasure"]
const PICKUP_RADIUS_TILES := 0.5
const NOTICE_SECONDS := 2.0

## Keys line addition, empty when the room has no switch.
var hint := ""
## Why a switch exit was left open, empty when nothing went wrong.
var problem := ""

var _host: Node2D
var _room: MapLoader
var _pickups: Array[Dictionary] = []
var _total := 0
## {asset: {file, anchor}} for the room's items and its doors' rewards.
var item_assets: Dictionary = {}
var _taken := 0
## {id: exit id, prop: Sprite2D}
var _switches: Array[Dictionary] = []
var _unswitched: Array[String] = []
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

## placed: {node, sprite, mark} for every placed character, as room_preview.gd collects them.
func setup(host: Node2D, room: MapLoader, data: Dictionary, placed: Array, links: RoomLinks) -> void:
	_host = host
	_room = room
	_links = links
	process_physics_priority = -1 # Before the fight reads the same press.
	for entry: Dictionary in placed:
		if str(entry.mark.get("tag", "")) in PICKUP_TAGS:
			_pickups.append({"node": entry.node, "id": entry.id, "asset": entry.mark.asset})
	item_assets = data.get("itemAssets", {})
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
		_pickups.append({"node": point, "key_id": key_id, "id": id, "asset": str(item.get("asset", ""))})
	_taken = _links.picked_count()
	_total = _pickups.size() + _taken
	var missing: Array[String] = []
	for exit: Dictionary in data.get("exits", []):
		if exit.get("opens") != "switch":
			continue
		var prop := _prop(int(exit.get("switch", -1)))
		if prop == null:
			_unswitched.append(exit.id)
			if RoomLinks.door_name(exit.id) != "문":
				missing.append("「%s」" % exit.id)
		else:
			_switches.append({"id": exit.id, "prop": prop})
	if not _switches.is_empty():
		hint = "스위치 앞에서 ↑ 또는 Z"
	if not _unswitched.is_empty():
		problem = "스위치가 방에 없어 %s을 열어 둡니다" % ("문" if missing.is_empty() else ", ".join(missing) + " 문")

## After room_links.gd closed the gated exits: opens the ones without a switch and puts the count line under info.
func attach(info: Label) -> void:
	_info = info
	if _links != null:
		for id in _unswitched:
			_links.open_exit(id)
		_show_rewards()
	if _total == 0 and _switches.is_empty():
		return
	_label = Label.new()
	_label.name = "PickupLine"
	info.get_parent().add_child(_label)
	var screen: Node = _host.get("pixel_screen") if "pixel_screen" in _host else null
	if screen != null:
		screen.style(_label)
		_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_show()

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
	_pickups.append({"node": given, "reward": true})
	_total += 1

func _item_sprite(item: Dictionary, asset: Dictionary) -> Sprite2D:
	var path := str(asset.get("file", ""))
	var at: Variant = item.get("at")
	var anchor: Variant = asset.get("anchor")
	if path.is_empty() or not at is Array or at.size() != 2 or not anchor is Array or anchor.size() != 2:
		return null
	var texture: Texture2D
	if ResourceLoader.exists(path, "Texture2D"):
		texture = load(path) as Texture2D
	else:
		var image := Image.load_from_file(path)
		if not image.is_empty():
			texture = ImageTexture.create_from_image(image)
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
	var used := (up_down and not _up_was_down) or (z_down and not _z_was_down)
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
		if not is_instance_valid(node) or _pickup_distance_squared(_room.to_local(node.global_position) - at) > radius * radius:
			continue
		_pickups.erase(pickup)
		_taken += 1
		var key_id: String = pickup.get("key_id", "")
		if not key_id.is_empty():
			_links.take_key(key_id)
		elif pickup.get("reward", false):
			_links.take_reward()
		else:
			_links.remember_picked(pickup.id, pickup.asset)
		var fade := create_tween()
		fade.tween_property(node, "modulate:a", 0.0, 0.15)
		fade.tween_callback(node.queue_free)
		_show()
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
			prop.modulate = Color(1.6, 1.6, 1.6)
			create_tween().tween_property(prop, "modulate", Color.WHITE, 0.3)
			_notice = "스위치로 %s을 열었습니다" % RoomLinks.door_name(entry.id)
			_notice_left = NOTICE_SECONDS
			_show()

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
