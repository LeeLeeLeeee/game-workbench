extends Node
## Play-test pickups and switches. room_preview.gd makes one, calls setup() with the placed characters and, once
## the exits are set up, attach(); everything else runs here.
## Pickups: characters whose role (tag) is "item" or "treasure", and pictures placed from the room editor's 아이템 tab
## (map.json "items" with "itemAssets"), vanish when the player approaches their placement point. A line under the info lines counts them.
## An item with "pickup": false is decoration: it stays and is not counted. "still": true shows its icon without its cuts.
## Switches: an exit whose "opens" is "switch" stays closed (room_links.gd) until the player stands at its prop
## ("switch" is the prop's order, as map.gd numbers props) and presses ↑ or Z.
## Changing props: one with "change" turns into its other state for good when the hero uses or hits it, leaves its
## item and opens the exits it is the switch of.
## Weapons (weapons.gd): an empty hand takes one by touch. With a weapon in the hand ↑ swaps it for the one on the
## floor, and the old one lies there with its shots until the hero leaves the room.
## Fallen enemies leave what workbench-characters.json says ("drops").
## Whatever the hero gets is heard (map.json "pickupSound": {sound, volume}); the one that fills the goal's count sounds as
## goal.collectedSound instead. What was picked up before the room was opened again is not heard.

const ScreenFeel = preload("screen_feel.gd")
const RoomEffects = preload("room_effects.gd")
var effects: RoomEffects
const Footpath = preload("footpath.gd")
const MapLoader = preload("map.gd")
const RoomLinks = preload("room_links.gd")
const Weapons = preload("weapons.gd")
const PixelScreen = preload("pixel_screen.gd")
const DropSpots = preload("drop_spots.gd")
const SoundBox = preload("sound_box.gd")
const RoomEnd = preload("room_end.gd")
const PICKUP_STEPS := [0, 2, 4, 5, 7, 9, 11, 12]
const PICKUP_SOUND := &"workbench_pickup_sound"
## An item with "animation" in its item.json plays its cuts while it lies in the room.
const ITEM_ANIMATION_API := 1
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
var _touch_pickup := false
var footpath: Footpath
## {node, id, asset, key: whether it is one, wait: seconds until it can be taken} and where it came from: key_id of a placed
## key, drop of a chest, reward, left by an enemy, shots of a weapon the hero put down.
var _pickups: Array[Dictionary] = []
var _total := 0
## {asset: {file, anchor}} for the room's items and its doors' rewards.
var item_assets: Dictionary = {}
## The folder the characters and items of the game are registered in.
var _registry := ""
var _taken := 0
var pickup_effects := {}
var _pickup_sound: Variant
## Something was picked up in this step, and whether it filled the goal's count.
var _took := false
var _filled := false
## {id: exit id, prop: Sprite2D}
var _switches: Array[Dictionary] = []
var _unswitched: Array[String] = []
## Props that change: {index, id, prop (map.json), change, sprite, done, exits: ids of the exits it opens}
var _changing: Array[Dictionary] = []
var _timed: Array[Dictionary] = []
var _elapsed := 0.0
var _links: RoomLinks
var hide_counts := false
var _label: Label
var _info: Label
var _text_units := 1
## The physics frame in which a use press last opened a door: the same press of Z swings nothing (side_fight.gd).
var used_at := -1
var _notice := ""
var _notice_left := 0.0
var _up_was_down := true
var _z_was_down := true
var _door_was_down := true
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

## Shows a picture's cuts one after another: an item's from when it is laid out, a prop's when the goal is reached (room_end.gd).
## Without loop the last cut stays.
class ItemAnimation extends Node:
	signal cut_ended(index: int)
	var sprite: Sprite2D
	var cuts: Array[Texture2D] = []
	var durations: Array = []
	var loop := true
	var _cut := 0
	var _ms := 0.0

	func _process(delta: float) -> void:
		_ms += delta * 1000.0
		while _ms >= float(durations[_cut]):
			cut_ended.emit(_cut)
			if not loop and _cut == cuts.size() - 1:
				set_process(false)
				return
			_ms -= float(durations[_cut])
			_cut = (_cut + 1) % cuts.size()
			sprite.texture = cuts[_cut]

## placed: {node, sprite, mark} for every placed character, as room_preview.gd collects them.
func setup(host: Node2D, room: MapLoader, data: Dictionary, placed: Array, links: RoomLinks) -> void:
	_host = host
	_room = room
	_touch_pickup = room.view == "side" and data.get("touchPickup", false) == true
	_links = links
	_weapons = host.get("weapons")
	process_physics_priority = -1 # Before the fight reads the same press.
	for entry: Dictionary in placed:
		if str(entry.mark.get("tag", "")) in PICKUP_TAGS:
			_pickups.append({"node": entry.node, "id": entry.id, "asset": entry.mark.asset, "key": false, "picture": entry.sprite})
	item_assets = data.get("itemAssets", {})
	_pickup_sound = data.get("pickupSound")
	for actor: Dictionary in data.get("actorAssets", {}).values():
		_registry = str(actor.get("file", "")).get_base_dir().get_base_dir()
		break
	var seen := {}
	for item: Dictionary in data.get("items", []):
		var order := int(item.get("order", -1))
		# Order can repeat. Even identical placements get a separate occurrence.
		var id := RoomLinks.placement_id(item, seen)
		var decoration := is_same(item.get("pickup"), false)
		var key_id := id if item.get("role") == "key" else ""
		if not decoration and (_links.picked_key(key_id) if not key_id.is_empty() else _links.gone(id)):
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
		if decoration:
			continue
		_pickups.append({"node": point, "sprite": sprite, "key_id": key_id, "id": id, "asset": str(item.get("asset", "")), "key": not key_id.is_empty()})
	_taken = _links.picked_count()
	_total = _pickups.size() + _taken
	var room_effects: Array = data.get("effects", []).duplicate()
	for door: Dictionary in data.get("exits", []):
		if not door.has("markerEffect"): continue
		var at: Vector2 = room.cell_center(Vector2i(door.cell[0], door.cell[1]))
		room_effects.append({"asset": door.markerEffect, "at": [at.x, at.y], "when": "always", "repeat": true, "front": false, "order": -1})
	if not room_effects.is_empty():
		effects = RoomEffects.new()
		add_child(effects)
		effects.setup(room, room_effects, host.get("player"))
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
	elif _changing.any(func(entry: Dictionary) -> bool: return not entry.done and not entry.change.has("seconds") and not _is_hit(entry.change)):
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
	if _total > 0 or not _switches.is_empty() or not _changing.is_empty() or not _goal().is_empty():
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
		if change.has("seconds"):
			entry.done = false
			entry.cells = _room.prop_cells(prop)
			entry.body_cells = entry.cells
			if _room.view == "side":
				entry.body_cells = entry.cells + _room.cells_above(prop, _room._prop_metadata[prop.name])
			_timed.append(entry)
			continue
		if entry.done:
			_room.change_prop(index)
			if effects: effects.prop_changed(int(prop.get("order", index)), true)
		elif _is_hit(change):
			_add_thing(entry, placed)
	if not _timed.is_empty():
		_unshaded.light_mode = CanvasItemMaterial.LIGHT_MODE_UNSHADED
		var clock := FloorClock.new()
		clock.process_physics_priority = 2 # Between survival and defeat-count checks in room_links.gd.
		clock.tick = _tick_floor
		_room.add_child(clock)

class FloorClock extends Node2D:
	var tick: Callable

	func _physics_process(delta: float) -> void:
		tick.call(self, delta)

const WARNING := 1.5
var _unshaded := CanvasItemMaterial.new()
## The cells the clock has changed.
var _timed_over := {}

## Where an enemy that comes in at this point stands: beside it once the clock has closed or flooded it.
func entry_spot(at: Vector2) -> Vector2:
	return _room.safe_spot(at, at) if _timed_over.has(_room.cell_at(at - Vector2(0, 0.001))) else at

func _outline(cell: Vector2i) -> PackedVector2Array:
	var center := _room.cell_center(cell)
	center.y -= _room.height_at(center)
	var half := _room.tile_size * 0.5
	var a := Vector2(-half, -half)
	var b := Vector2(half, -half)
	if _room.view == "quarter":
		a = Vector2(-half, 0)
		b = Vector2(0, -half * 0.5)
	return PackedVector2Array([center + a, center + b, center - a, center - b, center + a])

func _warn(entry: Dictionary, left: float) -> void:
	var sprite: Sprite2D = entry.sprite
	if not entry.has("lines"):
		entry.lines = []
		entry.x = sprite.position.x
		entry.color = sprite.modulate
		for cell: Vector2i in entry.cells:
			var line := Line2D.new()
			line.points = _outline(cell)
			line.width = 1.5
			line.default_color = Color("ff9127")
			line.z_index = 8
			line.material = _unshaded # A dimmed room leaves it bright.
			_room.add_child(line)
			entry.lines.append(line)
	var pulse := 0.5 - 0.5 * cos((WARNING - left) * TAU * 2)
	sprite.modulate = Color.WHITE.lerp(Color(2, 0.58, 0.16), 0.52 + 0.48 * pulse)
	var shake := not ScreenFeel.less and left <= 0.5
	sprite.position.x = entry.x + (signf(sin(left * TAU * 8)) if shake else 0.0)

func _occupied(cells: Array[Vector2i], actor: Node2D) -> bool:
	var at := actor.position
	if _room.view != "side":
		return _room.cell_at(at) in cells
	var box := MapLoader.SIDE_BOX * _room.tile_size
	var body := Rect2(at - Vector2(box.x * 0.5, box.y), box)
	for cell in cells:
		if body.intersects(Rect2(Vector2(cell) * _room.tile_size, Vector2.ONE * _room.tile_size)):
			return true
	return false

func _busy(cells: Array[Vector2i]) -> bool:
	if is_instance_valid(_host.player) and _occupied(cells, _host.player):
		return true
	for enemy: Dictionary in _host.fight.enemies:
		if _occupied(cells, enemy.node):
			return true
	return false

func _tick_floor(clock: FloorClock, delta: float) -> void:
	if _links._changing or (_host.life != null and _host.life.down) or (_host.ending != null and (_host.ending.won or _host.ending.showing)):
		return
	_elapsed += delta
	var due: Array[int] = []
	var changed: Array[Dictionary] = []
	var dry := {}
	for entry in _timed:
		var left := float(entry.change.seconds) - _elapsed
		if left > WARNING + 0.000001:
			continue
		if left > 0.000001 or (entry.change.get("pass") == "block" and _busy(entry.body_cells)):
			_warn(entry, left)
			continue
		if entry.has("lines"):
			entry.sprite.position.x = entry.x
			entry.sprite.modulate = entry.color
			for line: Line2D in entry.lines:
				line.queue_free()
		entry.done = true
		due.append(entry.index)
		changed.append(entry)
		for cell: Vector2i in entry.body_cells:
			_timed_over[cell] = true
			if not _room.hazard_at(cell):
				dry[cell] = true
	if due.is_empty():
		return
	_timed = _timed.filter(func(e: Dictionary) -> bool: return not e.done)
	if _timed.is_empty():
		clock.queue_free()
	_room.change_props(due)
	for entry in changed:
		_after_change(entry)
	_show()
	var wet: Array[Vector2i] = []
	for cell: Vector2i in dry:
		if _room.hazard_at(cell):
			wet.append(cell)
	if wet.is_empty():
		return
	if is_instance_valid(_host.player) and (_host.life == null or not _host.life.sinking) and _occupied(wet, _host.player):
		# The same ice can also take the last enemy. Settle the quota before dropping the hero.
		_host.fall_through_floor.call_deferred()
	if _room.hazard.get("enemy") != "fall":
		return
	for enemy: Dictionary in _host.fight.enemies.duplicate():
		if enemy.hp > 0 and not enemy.get("fly", enemy.settings.get("fly", false)) and _occupied(wet, enemy.node):
			_host.fight._drown(enemy, enemy.node.position, Vector2.DOWN)

func _painted(sprite: Sprite2D) -> Rect2:
	var image := sprite.texture.get_image()
	if image.is_compressed():
		image.decompress()
	return Rect2(image.get_used_rect())

## The whole picture of a jar can be hit. A raised floor lifts the picture only, so it is measured from the ground point.
func _add_thing(entry: Dictionary, placed: Dictionary) -> void:
	var sprite: Sprite2D = placed.sprite
	if sprite.texture == null:
		return
	var painted := _painted(sprite)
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
	_after_change(entry)
	_show()

func _after_change(entry: Dictionary) -> void:
	if effects: effects.prop_changed(int(entry.prop.get("order", entry.index)), false)
	for id: String in entry.exits:
		if _links.open_exit(id):
			_notice = "%s을 열었습니다" % RoomLinks.door_name(id)
			_notice_left = NOTICE_SECONDS
	_drop(entry)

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
	_pickups.append({"node": point, "sprite": sprite, "drop": drop, "id": entry.id, "asset": str(drop.asset), "key": drop.get("role") == "key", "wait": DROP_SECONDS})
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
	_pickups.append({"node": point, "sprite": sprite, "left": left, "id": id, "asset": left.item, "key": false, "wait": DROP_SECONDS})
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
			if _room.pass_at(cell) != "walk" or _room.hazard_at(cell) or _room._prop_blocks.has(cell):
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

## The reward pictures above this room's doors, and the rewards of the doors the hero came in by (J1).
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
	for reward: Dictionary in _links.waiting_rewards():
		var given := _item_sprite(reward, reward)
		if given == null:
			continue
		given.name = "ArrivalReward"
		_room.add_actor(given, 0)
		_pickups.append({"node": given, "sprite": given, "reward": reward, "id": "", "asset": str(reward.get("asset")), "key": reward.get("role") == "key"})
		_total += 1

static func standin_texture(asset: Dictionary) -> Texture2D:
	var shape := Image.create_empty(asset.size[0], asset.size[1], false, Image.FORMAT_RGBA8)
	for rect: Array in asset.standin:
		shape.fill_rect(Rect2i(rect[0], rect[1], rect[2], rect[3]), Color(rect[4]))
	return ImageTexture.create_from_image(shape)

func _item_sprite(item: Dictionary, asset: Dictionary) -> Sprite2D:
	var path := str(asset.get("file", ""))
	var at: Variant = item.get("at")
	var anchor: Variant = asset.get("anchor")
	if (path.is_empty() and not asset.has("standin")) or not at is Array or at.size() != 2 or not anchor is Array or anchor.size() != 2:
		return null
	var folder := path.get_base_dir()
	var meta := {} if path.is_empty() else _room._read(folder.path_join("item.json"))
	var smooth: bool = meta.get("display") == "smooth"
	var texture := standin_texture(asset) if asset.has("standin") else _room._prop_texture(path, smooth)
	if texture == null:
		push_warning("Cannot read item: " + str(item.get("asset", "")))
		return null
	var sprite := Sprite2D.new()
	sprite.name = str(item.get("asset", "Item"))
	sprite.centered = false
	sprite.texture = texture
	sprite.offset = -Vector2(float(anchor[0]), float(anchor[1]))
	sprite.position = Vector2(float(at[0]), float(at[1]))
	if smooth:
		sprite.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	if not is_same(item.get("still"), true):
		_animate(sprite, folder, meta.get("animation"))
	return sprite

## item.json's "animation". The icon stays when there is none or it cannot be used.
func _animate(sprite: Sprite2D, folder: String, animation: Variant) -> void:
	if not animation is Dictionary:
		return
	var player := _cuts(sprite, animation, folder, sprite.texture.get_size())
	if player == null:
		push_warning("Cannot play item animation: " + folder)
		return
	sprite.texture = player.cuts[0]
	sprite.add_child(player)

## The motion of a placed prop (prop.json "animation"), for the goal: nothing plays until it is added to its sprite. null when the
## prop or a usable motion is missing. Props drawn in layers have none, and one that repeats is none.
func prop_animation(order: int) -> ItemAnimation:
	var sprite := _prop(order)
	if sprite == null or sprite.has_node("Raise"):
		return null
	var index := int(str(sprite.name).trim_prefix("Prop"))
	var asset := str(_room._map_data.props[index].name)
	var folder := _room.prop_file(asset).get_base_dir()
	var animation: Variant = _room._read(_room.prop_file(asset)).get("animation")
	var picture := _room._texture(folder.path_join(asset + ".png")) # Its state may show another one.
	if not animation is Dictionary or not is_same(animation.get("loop"), false) or picture == null:
		return null
	return _cuts(sprite, animation, folder, picture.get_size())

## An "animation": {sheet, frameCount, durations in ms, loop}, cuts of `size` in one row. null when it cannot be used.
func _cuts(sprite: Sprite2D, animation: Dictionary, folder: String, size: Vector2) -> ItemAnimation:
	var file: Variant = animation.get("sheet")
	var count: Variant = animation.get("frameCount")
	var durations: Variant = animation.get("durations")
	var sheet: Texture2D = null
	if file is String and file.get_file() == file and _room._layer_int(count, 2, 16384) and animation.get("loop") is bool \
			and durations is Array and durations.size() == int(count) \
			and durations.all(func(ms: Variant) -> bool: return (ms is int or ms is float) and ms >= 1 and ms == floorf(float(ms))):
		sheet = _room._texture(folder.path_join(file))
	if sheet == null or sheet.get_size() != Vector2(size.x * int(count), size.y):
		return null
	var player := ItemAnimation.new()
	player.name = "ItemAnimation"
	player.sprite = sprite
	player.durations = durations
	player.loop = animation.loop
	var smooth := sprite.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	for cut in int(count):
		player.cuts.append(_room._sprite_cut(sheet, Rect2(Vector2(cut * size.x, 0), size), smooth))
	return player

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
	var door_used := used
	if _links != null and _links.door_action != &"":
		var held := Input.is_action_pressed(_links.door_action)
		door_used = up or (held and not _door_was_down)
		_door_was_down = held
	if _notice_left > 0.0:
		_notice_left -= delta
		if _notice_left <= 0.0:
			_notice = ""
			_show()
	if not is_instance_valid(player) or (_host.get("life") != null and _host.life.get("sinking") == true):
		return
	var at := _room.to_local(player.global_position)
	for pickup: Dictionary in _pickups.duplicate():
		var node: Node2D = pickup.node
		if pickup.get("wait", 0.0) > 0.0:
			pickup.wait -= delta
			continue
		if not is_instance_valid(node):
			continue
		if _pickup_distance_squared(pickup, at) == INF:
			pickup.erase("leave_first")
			continue
		if pickup.has("leave_first"):
			continue
		if _is_weapon(pickup):
			if _weapons.held.item.is_empty():
				_weapons.hold(pickup.asset, pickup.get("shots", {}))
			elif pickup.asset != _weapons.held.item or not _weapons.add(pickup.get("shots", {})):
				continue
		_take(pickup)
	_read_swap(up, up_down, delta)
	_use(player, at, used, door_used)
	if up and used_at != Engine.get_physics_frames():
		_start_swap()
	_show_up_mark()

func _use(player: Node2D, at: Vector2, used: bool, door_used: bool) -> void:
	if _links == null:
		return
	if door_used and _links.has_key() and _links.try_key_door():
		used_at = Engine.get_physics_frames()
		return
	if used:
		_use_object(player, at)
	# Out of keys: a chest or switch beside the door goes first, as it can hold the key.
	if door_used and used_at != Engine.get_physics_frames():
		_links.try_key_door()

func _use_object(player: Node2D, at: Vector2) -> void:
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
		if entry.done or entry.change.has("seconds") or _is_hit(entry.change):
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

# Sample the current cut once, before the pickup fades or its next cut moves.
func _pickup_center(picture: Node2D) -> Vector2:
	var sprite := picture as Sprite2D
	if sprite == null or sprite.texture == null:
		return picture.global_position
	var ink := _painted(sprite)
	if not ink.has_area():
		return _rect(sprite).get_center()
	if sprite.region_enabled:
		ink.position -= sprite.region_rect.position
	var center := ink.get_center()
	if sprite.flip_h:
		center.x = sprite.get_rect().size.x - center.x
	return sprite.to_global(sprite.get_rect().position + center)

## The hero gets it: gone from the floor, remembered and counted (room_links.gd item_received). Until then it lies there.
func _take(pickup: Dictionary) -> void:
	_pickups.erase(pickup)
	var fade := create_tween()
	if not _goal().is_empty():
		fade.set_pause_mode(Tween.TWEEN_PAUSE_PROCESS) # The last one can reach the goal, which stops the game.
	fade.tween_property(pickup.node, "modulate:a", 0.0, 0.15)
	var thread := footpath != null and not pickup.has("shots") and not _is_weapon(pickup) and footpath.ends_at(_host.get("player").position)
	if thread and footpath.blocks:
		pickup.fade = fade
		fade.tween_callback(pickup.node.hide)
	else:
		fade.tween_callback(pickup.node.queue_free)
	if pickup.has("shots"): # It was the hero's already.
		return
	var effect: Variant = pickup_effects.get(pickup.asset, pickup_effects.get("@default"))
	if effect != null:
		var picture: Node2D = pickup.get("sprite", pickup.get("picture", pickup.node))
		var flash := RoomEffects.once(_room, effect, _pickup_center(picture))
		if flash and not _goal().is_empty():
			flash.set_pause_mode(Tween.TWEEN_PAUSE_PROCESS)
	_taken += 1
	var missing := _goal_missing()
	var key_id: String = pickup.get("key_id", "")
	if not key_id.is_empty():
		_links.take_key(key_id)
	elif pickup.has("reward"):
		_links.take_reward(pickup.reward)
	elif pickup.has("drop"):
		_links.take_drop(pickup.id, pickup.drop)
	elif pickup.has("left"):
		_links.take_left(pickup.id, pickup.left)
	else:
		_links.remember_picked(pickup.id, pickup.asset)
	if thread:
		if pickup.key:
			pickup.key_number = _links.keys_spent + _links.hud_key_count()
		footpath.tie(pickup)
	_filled = _filled or (missing > 0 and _goal_missing() <= 0)
	if not _took:
		_took = true
		_hear_pickup.call_deferred()
	_show()

func untie(pickup: Dictionary) -> void:
	if pickup.key and pickup.key_number <= _links.keys_spent:
		return
	_links.return_pickup(pickup)
	_taken -= 1
	pickup.fade.kill()
	pickup.node.modulate.a = 1.0
	pickup.node.show()
	pickup.leave_first = true
	_pickups.append(pickup)
	_show()

## How many of the goal's item are still to be picked up, 0 without a goal.
func _goal_missing() -> int:
	var goal := _goal()
	return 0 if goal.is_empty() or goal.item == null else int(goal.count) - _links.item_count(goal.item)

## One sound for a step, after it: with the last one the goal may have been reached, and then only its own sound is heard.
func _hear_pickup() -> void:
	var step: int = PICKUP_STEPS[clampi(_taken - 1, 0, PICKUP_STEPS.size() - 1)]
	var sounds := [_goal().get("collectedSound"), _pickup_sound] if _filled else [_pickup_sound]
	_took = false
	_filled = false
	if _host.ending != null and _host.ending.is_heard():
		return
	for entry: Variant in sounds:
		if not entry is Dictionary:
			continue
		var box := SoundBox.of(_host.get_viewport())
		if not box.is_inside_tree():
			await box.tree_entered
		var heard: Dictionary = box.next(str(entry.get("sound", "")))
		if heard.is_empty() or heard.stream == null:
			push_warning("소리 없음 · " + str(entry.get("sound", "")))
			continue
		var player := AudioStreamPlayer.new()
		player.process_mode = Node.PROCESS_MODE_ALWAYS # The last one can reach the goal, which stops the game.
		player.stream = RoomEnd.once(heard.stream)
		player.pitch_scale = heard.pitch
		if is_same(entry, _pickup_sound) and is_same(entry.get("rising"), true):
			player.pitch_scale = pow(2.0, step / 12.0)
		player.volume_linear = clampf(float(entry.get("volume", 0)) / 100.0, 0.0, 1.0)
		player.finished.connect(player.queue_free)
		player.add_to_group(PICKUP_SOUND)
		box.add_child(player)
		player.play()
		return

## Cuts off the pickups still heard, for the goal's own sound (room_end.gd).
func hush() -> void:
	get_tree().call_group(PICKUP_SOUND, "queue_free")

func _is_weapon(pickup: Dictionary) -> bool:
	return _weapons != null and not pickup.key and _weapons.is_weapon(pickup.asset)

## The nearest weapon under the hero that is not the one in the hand, or {}.
func _other_weapon() -> Dictionary:
	var player := _host.get("player") as Node2D if is_instance_valid(_host) else null
	if _weapons == null or _weapons.held.item.is_empty() or not is_instance_valid(player) or (_host.life != null and (_host.life.down or _host.life.get("sinking") == true)):
		return {}
	var at := _room.to_local(player.global_position)
	var best := {}
	var nearest := INF
	for pickup: Dictionary in _pickups:
		if not _is_weapon(pickup) or pickup.asset == _weapons.held.item or pickup.get("wait", 0.0) > 0.0 or not is_instance_valid(pickup.node):
			continue
		var distance := _pickup_distance_squared(pickup, at)
		if distance != INF and distance <= nearest:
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
	_pickups.append({"node": point, "sprite": sprite, "id": "", "asset": before.item, "key": false, "shots": before})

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

## Keep ground distance for weapon ordering. INF means the item is out of reach.
func _pickup_distance_squared(pickup: Dictionary, at: Vector2) -> float:
	var there := _room.to_local(pickup.node.global_position)
	var offset := there - at
	if _room.view == "quarter":
		# Invert the map's diamond projection on the offset (map.gd cell_center), in tile-size pixels.
		offset = Vector2(offset.x + 2.0 * offset.y, -offset.x + 2.0 * offset.y)
	var distance := offset.length_squared()
	var radius := _room.tile_size * PICKUP_RADIUS_TILES
	if distance <= radius * radius:
		return distance
	if not pickup.has("sprite") or not is_instance_valid(hero_picture):
		return INF
	var large := hero_picture.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS and -hero_top >= 2 * _room.tile_size
	if not _touch_pickup and not large and _room.view != "quarter":
		return INF
	var sprite: Sprite2D = pickup.sprite
	var shared := _rect(hero_picture).intersection(_rect(sprite))
	if not shared.has_area() or not _can_touch(at, there, large):
		return INF
	for y in range(floori(shared.position.y), ceili(shared.end.y)):
		for x in range(floori(shared.position.x), ceili(shared.end.x)):
			var pixel := Vector2(x + 0.5, y + 0.5)
			if hero_picture.is_pixel_opaque(hero_picture.to_local(pixel)) and sprite.is_pixel_opaque(sprite.to_local(pixel)):
				return distance
	return INF

func _can_touch(at: Vector2, there: Vector2, large: bool) -> bool:
	# A head over a higher platform, or over the floor far behind the hero, collects nothing there.
	var within := large and at.y - there.y <= _room.tile_size * PICKUP_RADIUS_TILES
	if _room.view == "side":
		# Feet stand on the top edge of a solid cell.
		var above := Vector2.UP * 0.01
		return (_touch_pickup or within) and _room.can_move(at + above, there + above)
	if _room.view == "quarter" and not within:
		# Preserve the neighbouring-diamond rule for pixel art.
		var cells := (_room.cell_at(at) - _room.cell_at(there)).abs()
		within = cells.x <= 1 and cells.y <= 1
	return within and _room.can_move(at, there)

func _goal() -> Dictionary:
	return _host.ending.goal if _host.ending != null else {}

func _show() -> void:
	if _label == null:
		return
	var lines: Array[String] = []
	var goal := _goal()
	if not goal.is_empty():
		lines.append_array(_host.ending.goal_lines(not hide_counts))
	# With nothing else to pick up it would be the goal's count again.
	if not hide_counts and _total > 0 and (goal.is_empty() or goal.item == null or _taken != _links.item_count(goal.item)
			or _pickups.any(func(pickup: Dictionary) -> bool: return pickup.key or pickup.asset != goal.item)):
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
