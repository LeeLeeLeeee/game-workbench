extends Node2D
## Runs the numbered room snapshot in the current project without changing its main scene.


const Footpath = preload("footpath.gd")
const MapLoader = preload("map.gd")
const SideBody = preload("side_body.gd")
const SideFight = preload("side_fight.gd")
const TopFight = preload("top_fight.gd")
const RoomLinks = preload("room_links.gd")
const RoomObjects = preload("room_objects.gd")
const RoomSpawns = preload("room_spawns.gd")
const RoomTalk = preload("room_talk.gd")
const RoomEffects = preload("room_effects.gd")
const SoundBox = preload("sound_box.gd")
const RoomEnd = preload("room_end.gd")
const RoomMusic = preload("room_music.gd")
const HERO_ORDER := 9007199254740991 # As HERO_ORDER in room.ts.
const PlayerLife = preload("player_life.gd")
const CharacterMotion = preload("character_motion.gd")
const Stride = preload("stride.gd")
const CharacterSettings = preload("character_settings.gd")
const CharacterShadow = preload("character_shadow.gd")
const SnakeTrail = preload("snake_trail.gd")
const WalkTrail = preload("walk_trail.gd")
const SideTrail = preload("side_trail.gd")
const Held = preload("held.gd")
const Directions = preload("directions.gd")
const PixelScreen = preload("pixel_screen.gd")
@export var walk_speed := 80.0
@export var silhouettes := true
enum CameraMode { FIXED, FOLLOW_1X, FOLLOW_2X, AUTO }
@export_enum("Fixed", "Follow 1×", "Follow 2×", "Auto") var camera_mode: int = CameraMode.AUTO
## Optional scene for world nodes, instantiated inside the room's game viewport.
@export var game_content: PackedScene
## The old outside floor (darker copies of the whole room), for a game whose installed map.gd has no OUTSIDE_API.
@export var outside_floor_copies := false

## Published scenes keep their map data in the scene and use registered textures.
@export var map_folder := ""
@export_multiline var map_json := ""

var room: MapLoader
var player: Node2D
var character_motion: CharacterMotion
var _quarter_walk: bool = ProjectSettings.get_setting("workbench_movement/quarter_walk", false)
var _walk_velocity := Vector2.ZERO # Seen from above.
var _ice_velocity := Vector2.ZERO
var _slide_cast := {}
var _ice_dashes: Array[Node2D] = []
## What a person set for each character of the game (character_settings.gd).
var character_settings: Dictionary = {}
var exit_label: Label
## In a room with heights: the cell the player stands on, why the last move stopped, and what the loader could not use,
## in Korean (the output window has the same in English).
var info_label: Label
var _hud_rows: VBoxContainer
var _info_spacer: Control
var _guide: Label
var _auto_guide := bool(ProjectSettings.get_setting("workbench_pixel_screen/hide_controls", false))
var _guide_time := 0.0
var _walked := false
var _recalled := false
var pixel_screen: PixelScreen
var heights := false
## Side rooms: the player's walk and jump, the camera that follows it and the keys line shown first in info_label.
var side_body: SideBody
var side_camera: Camera2D
var side_camera_bounds: Rect2
var controls := ""
## Z attack and enemies: side_fight.gd in side rooms, top_fight.gd in the other views.
var fight: SideFight
## The hero's health, falling and starting the room again, in every view (player_life.gd).
const ScreenLayout = preload("screen_layout.gd")
const ScreenMenu = preload("screen_menu.gd")
const ScreenHud = preload("screen_hud.gd")
const UiLook = preload("ui_look.gd")
const Weapons = preload("weapons.gd")
const LiveGame = preload("live_game.gd")

var life: PlayerLife
var screen_hud: ScreenHud
## Pickups and switches (room_objects.gd).
var objects: RoomObjects
## Enemies that come in one after another (room_spawns.gd).
var spawns: RoomSpawns
## The hero's weapon and its shots (weapons.gd).
var weapons: Weapons
## Talking to the characters of the room (room_talk.gd).
var talk: RoomTalk
## The end of the game (room_end.gd).
var ending: RoomEnd
## Exits that lead to other rooms, in every view (room_links.gd).
var links: RoomLinks
var footpath: Footpath
## Rooms seen from above: where touching a hazard cell puts the player back (side rooms keep side_body.start).
var walk_start := Vector2.ZERO
const BLOCKED := {"blocked": "막힌 칸", "cliff": "절벽", "stair_side": "계단 옆면"}

var _last_dry := Vector2.ZERO

func fall_through_floor() -> void:
	if (ending != null and ending.won and links.task_done) or (life != null and (life.down or life.sinking)):
		return
	_stop_slide()
	_hero_fell()
	if side_body != null: # The jump it fell from does not go on once it is back.
		side_body.velocity = Vector2.ZERO
		side_body._jump.forget()
	if life != null and life.sinking:
		_walk_velocity = Vector2.ZERO
		return
	var start: Vector2 = side_body.start if side_body != null else walk_start
	player.position = room.safe_spot(start, room.spot("player"))
	_last_dry = player.position

func _hero_fell() -> void:
	if life != null and room.hazard.get("enemy") == "fall":
		var direction := side_body.velocity.normalized() if side_body != null else _last_dry.direction_to(player.position)
		life.sink(direction if direction != Vector2.ZERO else Vector2.DOWN)
		return
	fall_at(player.global_position)
	if life != null:
		life.drain(int(room.hazard.get("hero", 0)))

func fall_at(at: Vector2) -> void:
	if room.hazard.has("effect"):
		RoomEffects.once(room, room.hazard.effect, at)
	if not room.hazard.has("sound"):
		return
	var heard: Dictionary = SoundBox.of(get_viewport()).next(room.hazard.sound)
	if heard.is_empty():
		return
	var splash := AudioStreamPlayer2D.new()
	room.add_child(splash)
	splash.global_position = at
	splash.stream = RoomEnd.once(heard.stream)
	splash.pitch_scale = heard.pitch
	splash.finished.connect(splash.queue_free)
	splash.play()

## Long info lines wrap inside the screen, with the label's 8px margin on both sides.
func _fit_info() -> void:
	if pixel_screen != null:
		var unit := pixel_screen.ui_units()
		var margin := PixelScreen.MARGIN * unit
		var width := pixel_screen.text.size.x - 2.0 * margin
		# Keep the native text rows below the hearts drawn in the game viewport.
		_hud_rows.position = Vector2(margin, 26.0 * unit)
		_hud_rows.size.x = width
		_hud_rows.add_theme_constant_override("separation", int(4.0 * unit))
		for child in _hud_rows.get_children():
			if child is Label:
				pixel_screen.style(child)
		return
	var units := PixelScreen.hud_units(get_viewport())
	var width := maxf(get_viewport().get_visible_rect().size.x - 16.0 * units, 1.0)
	PixelScreen.size_text(info_label, units)
	info_label.position = Vector2(8, 24) * units
	info_label.size = Vector2(width, 0.0)
	if exit_label != null:
		PixelScreen.size_text(exit_label, units)
		exit_label.position = Vector2(8, 6) * units
		exit_label.size = Vector2(width, 0.0)
		_place_info_below_exit()

## The spacer keeps the exit row in place and moves the controls and following rows together.
func _avoid_hud() -> void:
	if controls.is_empty():
		return
	var units := pixel_screen.ui_units() if pixel_screen != null else float(PixelScreen.hud_units(get_viewport()))
	var screen := (pixel_screen.text.size if pixel_screen != null else get_viewport().get_visible_rect().size) / units
	var base_top := 26.0 if pixel_screen != null else 24.0
	var below_task := screen_hud.task_box().end.y + 3.0 if screen_hud != null and screen_hud.showing_task() else 0.0
	if below_task > 0:
		base_top = maxf(base_top, below_task)
		if _hud_rows != null:
			_hud_rows.position.y = base_top * units
		else:
			exit_label.position.y = base_top * units
	if _guide != null:
		var beside := _guide.visible and not exit_label.visible
		base_top = maxf(below_task, 8.0 if beside else 26.0)
		var right := screen.x
		if beside and life != null and life._hearts.visible:
			right = life._hearts.position.x / PixelScreen.world_ui_units(pixel_screen.base.y)
		_hud_rows.position.y = base_top * units
		_hud_rows.size.x = maxf(1.0, right - 16.0) * units
		if not _guide.visible:
			_info_spacer.hide()
			return
	if pixel_screen != null:
		if exit_label.visible:
			base_top += exit_label.size.y / units + 4.0
	else:
		base_top = maxf(base_top, exit_label.position.y / units + exit_label.size.y / units + 2.0)
	var label := _guide if _guide != null else info_label
	var font := label.get_theme_font("font")
	var font_size := label.get_theme_font_size("font_size")
	var words := _guide.text if _guide != null else controls
	var width := minf(screen.x - 16.0, ceilf(font.get_string_size(words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x / units))
	var height := ceilf(label.get_combined_minimum_size().y / units)
	var boxes: Array[Rect2] = []
	if screen_hud != null and screen_hud.has_placed_pieces():
		boxes = screen_hud.placed_boxes()
	var picture := objects.hero_picture
	if is_instance_valid(picture) and picture.is_visible_in_tree():
		var hero := picture.get_global_transform_with_canvas() * picture.get_rect()
		var hud := float(PixelScreen.world_ui_units(pixel_screen.base.y)) if pixel_screen != null else units
		boxes.append(Rect2(hero.position / hud, hero.size / hud))
	var top := ScreenLayout.info_top(Rect2(8.0, base_top, width, height), screen.y, boxes)
	if _info_spacer != null:
		var gap := (top - base_top) * units
		_info_spacer.custom_minimum_size.y = maxf(0.0, gap - _hud_rows.get_theme_constant("separation"))
		_info_spacer.visible = gap > 0.0
	else:
		info_label.position.y = top * units

func _place_info_below_exit() -> void:
	var units := PixelScreen.hud_units(get_viewport())
	info_label.position.y = maxf(24.0 * units, exit_label.position.y + exit_label.size.y + 2.0 * units)

func _fit_quarter_camera(camera: Camera2D, bounds: Rect2) -> void:
	var available := get_viewport().get_visible_rect().size
	camera.position = bounds.get_center()
	camera.zoom = Vector2.ONE * minf(1.0, minf(available.x / bounds.size.x, available.y / bounds.size.y))
	camera.force_update_scroll()

## What the camera moves over in a side room. An axis less than one tile longer than the view stands still: on the floor
## side up and down, in the middle left and right.
func _side_bounds(bounds: Rect2, view: Vector2) -> Rect2:
	var over := bounds.size - view
	if over.y > 0.0 and over.y < room.tile_size:
		bounds = Rect2(bounds.position + Vector2(0, over.y), Vector2(bounds.size.x, view.y))
	if over.x > 0.0 and over.x < room.tile_size:
		bounds = Rect2(bounds.position + Vector2(floorf(over.x / 2.0), 0), Vector2(view.x, bounds.size.y))
	return bounds

func _fit_side_camera(camera: Camera2D, bounds: Rect2) -> void:
	if pixel_screen != null:
		camera.zoom = Vector2.ONE * pixel_screen.camera_zoom(bounds)
		side_camera_bounds = _side_bounds(bounds, Vector2(pixel_screen.base) / camera.zoom)
		camera.force_update_scroll()
		return
	var available := get_viewport().get_visible_rect().size
	var fit := minf(available.x / bounds.size.x, available.y / bounds.size.y)
	if side_body == null:
		# No player to follow yet: the whole room, at most 1×.
		camera.zoom = Vector2.ONE * minf(fit, 1.0)
		camera.force_update_scroll()
		return
	# A whole-number zoom that fills the window, so the camera never shows outside the room; it follows the player.
	var fill := maxf(available.x / bounds.size.x, available.y / bounds.size.y)
	camera.zoom = Vector2.ONE * maxf(ceilf(fill - 0.0001), 1.0)
	bounds = _side_bounds(bounds, available / camera.zoom)
	camera.limit_left = floori(bounds.position.x)
	camera.limit_top = floori(bounds.position.y)
	camera.limit_right = ceili(bounds.end.x)
	camera.limit_bottom = ceili(bounds.end.y)
	camera.force_update_scroll()

## Lifts the camera of a room seen from above past the room's top edge, by as much as the hero's head would be cut off.
## A camera the game turned away from the hero is left alone.
class HeadRoom extends Node:
	var camera: Camera2D
	var picture: Sprite2D
	## The top of the painted body from the feet.
	var top: float

	func _init() -> void:
		process_priority = 100 # After the hero walked and the camera followed.

	func _process(_delta: float) -> void:
		if not is_instance_valid(picture) or not is_instance_valid(camera):
			return
		var size := camera.get_viewport_rect().size / camera.zoom
		var seen := Rect2(camera.global_position - size / 2.0, size)
		var feet := picture.global_position
		var lift := minf(0.0, floorf(feet.y + top - 1.0 - seen.position.y)) if seen.has_point(feet) else 0.0
		if camera.offset.y != lift:
			camera.offset.y = lift
			camera.force_update_scroll()

## Holds the picture of a hand on a body in a room sorted by y: drawn where it is, sorted just in front of the body.
class InFront extends Node2D:
	var room: Node2D
	var body: Node2D
	var ahead: float
	var holder := Node2D.new()

	func _init() -> void:
		add_child(holder)

	func _ready() -> void:
		process_priority = room.process_priority + 1 # Read this frame's foot depths after the room sorts both actors.

	func _process(_delta: float) -> void:
		var hand: Node2D = get_parent()
		var sort: float = room._actor_sort(hand)
		if is_instance_valid(body):
			sort = maxf(sort, room._actor_sort(body) + ahead)
			if body.has_meta(&"workbench_over"): # Where a snake's head is drawn, over its own body.
				sort = maxf(sort, room.to_local(body.get_meta(&"workbench_over").global_position).y + ahead)
		position.y = sort - hand.position.y
		holder.position.y = -position.y

## Translate a root-window point to world coordinates, including letterboxing and the game camera.
func screen_to_game(window_position: Vector2) -> Vector2:
	if pixel_screen == null:
		return get_viewport().get_canvas_transform().affine_inverse() * window_position
	var viewport_position := (window_position - pixel_screen.text.position) / pixel_screen.units()
	return pixel_screen.world.get_canvas_transform().affine_inverse() * viewport_position

## Draws one character of the room at its mark. Empty when its picture cannot be read.
## body: the actor this one is a hand of (character_settings.gd parts), the ahead-th in front of it.
func _place_actor(mark: Dictionary, id: String, data: Dictionary, body: Node2D = null, ahead := 0) -> Dictionary:
	var asset: Dictionary = data.get("actorAssets", {}).get(mark.asset, {})
	if asset.is_empty():
		return {}
	var texture_path: String = asset.file
	var texture: Texture2D
	if asset.has("standin"):
		texture = RoomObjects.standin_texture(asset)
	elif ResourceLoader.exists(texture_path, "Texture2D"):
		texture = load(texture_path) as Texture2D
	else:
		var image := Image.load_from_file(texture_path)
		if not image.is_empty():
			texture = ImageTexture.create_from_image(image)
	if texture == null:
		push_warning("Cannot read character: " + mark.asset)
		return {}
	var feet: Dictionary = data.get("feet", {})
	var room_feet := feet.has(mark.asset)
	var saved: Array = feet.get(mark.asset, asset.anchor)
	var anchor := Vector2(saved[0], saved[1])
	var registration := CharacterMotion._read(texture_path.get_base_dir().path_join("asset.json"))
	var motions: Variant = registration.get("motions")
	var entry: Variant = motions.get(texture_path.get_file().get_basename()) if motions is Dictionary else null
	var box_anchor_y := anchor.y
	if not room_feet and entry is Dictionary:
		var base: Variant = motions.get("기준그림")
		if not base is Dictionary:
			base = entry
		anchor = Directions.picture_anchor(entry, base, anchor)
		# Boxes without groundY were drawn against the original registration, before idle was selected.
		var registered: Variant = Directions.registered_anchor(base)
		if registered != null:
			box_anchor_y = registered.y
		elif base != entry or Directions.ground_y(base) != null:
			box_anchor_y = float(base.get("frameHeight", asset.size[1]))
	var sprite := Sprite2D.new()
	sprite.name = mark.asset
	sprite.centered = false
	sprite.texture = texture
	sprite.region_enabled = true
	sprite.region_rect = Rect2(0, 0, asset.size[0], asset.size[1])
	var display := asset if registration.is_empty() else registration
	if display.get("display") == "smooth":
		var cuts := CharacterMotion.Assets.smooth_sheet(texture_path, Vector2i(sprite.region_rect.size), 1)
		if not cuts.is_empty():
			sprite.texture = cuts[0]
			sprite.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	sprite.offset = -anchor
	if mark.get("facing", "right") == "left":
		# The room editor's 「보는 쪽: 왼쪽」: the same picture mirrored about its foot point.
		sprite.flip_h = true
		sprite.offset.x = anchor.x - float(asset.size[0])
	sprite.scale = Vector2.ONE * float(mark.scale)
	# In a side room the hero is drawn over the enemies, or a big one would hide them. What stands in front stays there.
	var order := HERO_ORDER if room.view == "side" and mark.tag == "player" else int(mark.order)
	var actor: Node2D = sprite
	var sorted: bool = body != null and room.view != "side"
	if heights or sorted:
		# A room with heights: the root keeps the ground point, the picture is lifted (design.md 7-7).
		actor = Node2D.new()
		actor.name = mark.asset
		if sorted:
			var front := InFront.new()
			front.room = room
			front.body = body
			front.ahead = 0.01 * ahead
			front.holder.add_child(sprite)
			actor.add_child(front)
		else:
			actor.add_child(sprite)
		actor.position = Vector2(mark.at[0], mark.at[1])
		room.add_actor(actor, order, sprite)
	else:
		sprite.position = Vector2(mark.at[0], mark.at[1])
		room.add_actor(sprite, order)
	var snake: Node2D = null # Or legs (walk_trail.gd), which the fight handles the same way.
	if body == null and mark.tag in SideFight.ENEMY_TAGS:
		var trail: Variant = registration.get("trail")
		var kind: GDScript = SideTrail if room.view == "side" else WalkTrail if trail is Dictionary and trail.get("kind") is String and trail.kind == "walk" else SnakeTrail
		snake = kind.of(room, sprite, registration, texture_path.get_base_dir(), character_settings.get(mark.asset, {}), sprite.flip_h, actor)
	var settings: Dictionary = character_settings.get(mark.asset, {})
	var shadow: bool = settings.get("shadow", false)
	if data.has("footShadows"):
		shadow = body == null and data.footShadows and not settings.get("fly", false) and not registration.get("bakedShadow", false)
	var stand: Sprite2D = sprite if snake == null else snake.stand
	var shade: CharacterShadow
	if shadow and not mark.get("noFootShadow", false):
		shade = CharacterShadow.new()
		shade.setup(room, stand, data.has("footShadows"), display.get("display") == "smooth", data.get("shadowLift", false), data.get("flatShadows", false))
		if room.view != "side" and data.get("shadowLift", false) and asset.has("shadowShapes") and motions is Dictionary and snake == null:
			shade.set_footprints(asset.shadowShapes, motions)
	if not room._prop_blocks.is_empty() and body == null and (mark.tag == "player" or mark.tag in SideFight.ENEMY_TAGS):
		var radius := Vector2.ZERO
		if room.view != "side":
			radius = (shade.collision_radius if shade != null else CharacterShadow.foot_radius(stand)) * stand.scale.abs()
			actor.set_meta("foot_radius", radius)
		if mark.tag != "player" and room.prop_stops_body(actor, actor.global_position, actor.global_position):
			actor.position = room._nearest_standing(actor.position, actor.position, false, radius)
	var weapon: String = character_settings.get(mark.asset, {}).get("weapon", "")
	if not weapon.is_empty():
		_put_in_hand(sprite, texture_path, texture_path.get_base_dir().get_base_dir().path_join(weapon).path_join("item.json"), null if snake == null else snake.front)
	if snake != null:
		if room.view == "top-down":
			room.show_behind_walls(actor, snake.front)
		else: # Everyone shows through walls there already.
			actor.set_meta(MapLoader.LIES, snake.front)
	links.offer_player(actor, mark, asset)
	return {"id": id, "node": actor, "sprite": sprite, "mark": mark, "registration": registration,
		"anchor": anchor, "box_anchor_y": box_anchor_y, "room_feet": room_feet, "snake": snake,
		"parts": _place_parts(mark, id, data, actor) if body == null and mark.tag in SideFight.ENEMY_TAGS else []}

## The hands a person put on this enemy or boss. The room keeps only the body: their pictures come from their own
## folders beside the body's. An older fight add-on would count one hit twice, so there only the body stands.
func _place_parts(mark: Dictionary, id: String, data: Dictionary, body: Node2D) -> Array:
	var placed := []
	var parts: Array = character_settings.get(mark.asset, {}).get("parts", [])
	if parts.is_empty() or not ResourceLoader.exists(SideFight.PLAY) or not load(SideFight.PLAY).get_script_constant_map().has("TARGET_BODY_API"):
		return placed
	var left: bool = mark.get("facing", "right") == "left"
	for part: Dictionary in parts:
		if part.character == mark.asset:
			continue
		if not data.actorAssets.has(part.character):
			var asset := _registered_picture(data.actorAssets[mark.asset].file.get_base_dir().get_base_dir().path_join(part.character))
			if asset.is_empty():
				push_warning("Cannot read the hand of %s: %s" % [mark.asset, part.character])
				continue
			data.actorAssets[part.character] = asset
		var from := Vector2(-part.at[0] if left else part.at[0], part.at[1]) * float(mark.scale)
		var hand := _place_actor({"asset": part.character, "at": [mark.at[0] + from.x, mark.at[1] + from.y], "tag": mark.tag, "scale": mark.scale,
			"order": mark.order, "facing": "left" if left != part.has("facing") else "right"}, "%s/%d" % [id, placed.size()], data, body, placed.size() + 1)
		if not hand.is_empty():
			hand.part = part
			placed.append(hand)
	return placed

## The picture a character stands in and its size, as the app writes them into a room (roomResources.ts actorAssets).
static func _registered_picture(folder: String) -> Dictionary:
	var motions := Directions.available_motions(CharacterMotion._read(folder.path_join("asset.json")).get("motions"), folder)
	var name := Directions.idle_name(motions)
	if name.is_empty() and not motions.is_empty():
		name = "기준그림" if motions.has("기준그림") else motions.keys()[0]
	var entry: Dictionary = motions.get(name, {})
	var width := CharacterMotion._positive_int(entry.get("frameWidth"))
	var height := CharacterMotion._positive_int(entry.get("frameHeight"))
	return {"file": folder.path_join(name + ".png"), "size": [width, height], "anchor": [width / 2, height]} if width > 0 and height > 0 else {}

## picture_file: a picture next to the character's asset.json.
## mouth: the head of a snake or the body of a walker, which has no hand.
func _put_in_hand(sprite: Sprite2D, picture_file: String, item_path: String, mouth: Sprite2D = null) -> void:
	var held := sprite.get_node_or_null("Held") as Held
	if held != null:
		held.set_item(item_path)
		return
	if item_path.is_empty():
		return
	held = Held.new()
	held.name = "Held"
	held.base_motion = picture_file.get_file().get_basename()
	sprite.add_child(held)
	held.setup(sprite, picture_file.get_base_dir().path_join("asset.json"), item_path, mouth)

## The hero took another weapon: its picture, and what Z does now in the keys line.
func _show_weapon(sprite: Sprite2D, picture_file: String) -> void:
	_put_in_hand(sprite, picture_file, weapons.item_path())
	_show_keys()

func _show_keys() -> void:
	var before := controls
	controls = UiLook.shown(_keys_line())
	if _guide != null:
		if before != controls:
			_refresh_guide()
		return
	if not before.is_empty() and info_label.text.begins_with(before):
		info_label.text = (controls + info_label.text.trim_prefix(before)).trim_prefix("\n")

func _refresh_guide() -> void:
	_guide.text = controls + (" · F1 도움" if _auto_guide else "")
	_guide_time = 0.0
	_guide.modulate.a = 1.0
	var known := links.learned_controls()
	_guide.visible = not _auto_guide or _recalled or Array(controls.split(" · ")).any(
		func(part: String) -> bool: return not known.has(part))

func _unhandled_key_input(event: InputEvent) -> void:
	if _guide == null or not _auto_guide or not event is InputEventKey:
		return
	if event.keycode == KEY_F1 and event.pressed and not event.echo:
		if life != null and life.down:
			return
		_recalled = _recalled or not _guide.visible
		_refresh_guide()

func _tick_guide(delta: float) -> void:
	if _guide == null or not _guide.is_visible_in_tree() or not _auto_guide:
		return
	var moved := _walked or (side_body != null and side_body.walked)
	var attacked := fight.player_keys.is_empty() or fight.player_attacked
	if not _recalled and not (moved and attacked):
		return
	_guide_time += delta
	_guide.modulate.a = clampf((3.5 - _guide_time) * 2.0, 0.0, 1.0)
	if _guide_time < 3.5:
		return
	_guide.hide()
	_recalled = false
	for part in controls.split(" · "):
		links.learned_controls()[part] = true

func _keys_line() -> String:
	var walk := "← → 이동 · Space 점프" if side_body != null else "↑ ↓ ← → 이동"
	return " · ".join([walk if player != null else "", fight.hint, objects.hint, talk.hint, fight.screen_hint()].filter(
		func(hint: String) -> bool: return not hint.is_empty()))

## An enemy that comes in while the room is played (room_spawns.gd).
func add_enemy(mark: Dictionary, id: String, data: Dictionary) -> void:
	var spot := objects.entry_spot(Vector2(mark.at[0], mark.at[1]))
	var actor := _place_actor(mark.merged({"at": [spot.x, spot.y]}, true), id, data)
	if not actor.is_empty():
		fight.add_enemy(actor, data)

func _ready() -> void:
	LiveGame.enter(self)
	var folder := scene_file_path.get_base_dir() if map_folder.is_empty() else map_folder
	var data = JSON.parse_string(FileAccess.get_file_as_string(folder.path_join("map.json")) if map_json.is_empty() else map_json)
	if not data is Dictionary:
		push_error("Cannot read the room snapshot: " + folder)
		return
	# Older previews ignore timedChange. In memory it uses the same pictures, light and drops.
	for prop: Dictionary in data.get("props", []):
		if prop.has("timedChange") and not prop.has("change"):
			prop.change = prop.timedChange
	var screen_layout := ScreenLayout.read()
	UiLook.setup(screen_layout)
	var game_canvas: Node = self
	if ProjectSettings.get_setting("workbench_pixel_screen/enabled", false):
		pixel_screen = PixelScreen.new()
		add_child(pixel_screen)
		game_canvas = pixel_screen.world
	room = MapLoader.new()
	room.name = "Room"
	game_canvas.add_child(room)
	var hud := CanvasLayer.new()
	game_canvas.add_child(hud)
	var text_canvas: Node = pixel_screen.text if pixel_screen != null else hud
	if pixel_screen != null:
		_hud_rows = VBoxContainer.new()
		_hud_rows.mouse_filter = Control.MOUSE_FILTER_IGNORE
		text_canvas.add_child(_hud_rows)
		text_canvas = _hud_rows
	info_label = Label.new()
	info_label.position = Vector2(8, 24)
	info_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	text_canvas.add_child(info_label)
	_fit_info()
	get_viewport().size_changed.connect(_fit_info)
	if not room.open_data(folder, data, {"asset_root": data.get("assetRoot", "res://assets/characters"), "silhouettes": silhouettes,
			"outside_floor_copies": outside_floor_copies}):
		info_label.text = "\n".join(room.problems)
		return
	var starting := ScreenMenu.opens_start(self, screen_layout)
	if starting:
		RoomMusic.stop(self)
	else:
		_enter_music(data)
	spawns = RoomSpawns.new()
	spawns.name = "RoomSpawns"
	add_child(spawns)
	var room_links := RoomLinks.new()
	links = room_links
	room_links.add_arriving_player(data, get_tree(), scene_file_path)
	var settings_file := CharacterSettings.read_settings()
	character_settings = CharacterSettings.read_file(settings_file)
	var player_order := 9223372036854775807
	var player_settings := {}
	var player_file := ""
	var player_picture: Sprite2D
	var player_top := 0.0
	var player_room_feet := false
	var placed: Array[Dictionary] = []
	heights = int(data.get("version", 0)) == 3
	var seen := {}
	var idles := 0
	for mark: Dictionary in data.get("actors", []):
		if mark.has("idleMotion"): # Counted before anything is left out, so a taken treasure moves nobody's start.
			mark.idleOrder = idles
			idles += 1
		var id := RoomLinks.placement_id(mark, seen)
		if mark.tag != "player" and room_links.gone(id):
			continue
		if mark.get("spawn") is Dictionary:
			spawns.add(mark, id, data, room_links)
			continue
		var actor := _place_actor(mark, id, data)
		if actor.is_empty():
			continue
		placed.append(actor)
		var order := int(mark.order)
		if mark.tag == "player" and (player == null or order < player_order):
			player = actor.node
			room.hero_radius = player.get_meta("foot_radius", Vector2.ZERO)
			player_order = order
			player_file = data.actorAssets[mark.asset].file
			player_picture = actor.sprite
			player_top = (CharacterShadow.image_of(player_picture).get_used_rect().position.y + player_picture.offset.y) * player_picture.scale.y
			player_room_feet = actor.room_feet
			player_settings = character_settings.get(mark.asset, {})
	if data.has("waveWaitMs"):
		spawns.group_waves(data.waveWaitMs)
	var stitch: Dictionary = player_settings.get("footpath", {}).get("stitch", {})
	if stitch.get("enabled", false):
		var guide := preload("stitch.gd").new()
		room.add_child(guide)
		guide.setup(room, stitch)
	if player_settings.get("footpath", {}).get("enabled", false):
		footpath = Footpath.new()
		room.add_child(footpath)
		if heights:
			footpath.ground = room
		footpath.setup(player_settings.footpath, CharacterShadow.image_of(player_picture).get_used_rect().size.x * player_picture.scale.x, room.tile_size)
	var player_stats := CharacterSettings.stats("player", player_settings)
	if player_settings.has("speed"):
		walk_speed = player_stats.speed
	if player != null:
		character_motion = CharacterMotion.new()
		add_child(character_motion)
		character_motion.setup(player_picture, player_file.get_base_dir().path_join("asset.json"),
			{"side": room.view == "side", "baseMotion": player_file.get_file().get_basename(),
				"roomFeet": player_room_feet, "legacyFall": true, "motions": player_settings.get("motions", {})})
	if room.view == "side" and player != null:
		side_body = SideBody.new()
		side_body.speed = walk_speed
		side_body.set_jump(player_settings.get("jump", {}))
		side_body.land_effect = player_settings.get("landEffect", "")
		add_child(side_body)
		side_body.setup(room, player)
		side_body.state_motion = character_motion
		side_body.facing = -1 if player_picture.flip_h else 1
	if player != null:
		life = PlayerLife.new()
		life.name = "PlayerLife"
		life.max_hp = player_stats.hp
		life.hp = life.max_hp
		add_child(life)
		life.setup(self, hud, player_picture, player_file, character_motion)
		if side_body != null and (room.hazard.has("hero") or room.hazard.get("enemy") == "fall"):
			side_body.touched_hazard.connect(_hero_fell)
	if player != null:
		weapons = Weapons.new()
		weapons.name = "Weapons"
		add_child(weapons)
		weapons.setup(room_links.weapon(player_settings.get("weapon", "")), player_file.get_base_dir().get_base_dir())
		_put_in_hand(player_picture, player_file, weapons.item_path())
	fight = SideFight.new() if room.view == "side" else TopFight.new()
	fight.name = "SideFight" if room.view == "side" else "TopFight"
	game_canvas.add_child(fight)
	fight.start(self, data, placed)
	if not room._slip.is_empty():
		for play in fight.player_plays:
			if play.delivery.kind == "dash" and not SideFight._is_roll(play.skill):
				_ice_dashes.append(play)
				if play.has_signal("dash_ended"): # A game can keep an older combat add-on.
					play.dash_ended.connect(_coast)
	if character_motion != null:
		character_motion.warm(fight.player_plays.map(func(play: Node2D) -> String: return play.skill.motion))
	if weapons != null:
		weapons.changed.connect(_show_weapon.bind(player_picture, player_file))
	if data.has("task") or screen_layout.size() > 1 or fight.enemies.any(ScreenHud.configured_boss) \
			or (weapons != null and weapons.all.values().any(func(weapon: Dictionary) -> bool: return weapon.has("magazine"))):
		if life != null and (screen_layout.has("health") or screen_layout.get("hidden", {}).has("health")):
			life.hide_default_hearts()
		screen_hud = ScreenHud.new()
		screen_hud.name = "ScreenHud"
		screen_hud.weapons = weapons
		screen_hud.setup(screen_layout, room_links, life, pixel_screen != null, data)
		hud.add_child(screen_hud)
	objects = RoomObjects.new()
	objects.name = "RoomObjects"
	add_child(objects)
	objects.hide_counts = screen_layout.get("hidden", {}).has("collection")
	objects.hero_picture = player_picture
	objects.hero_top = player_top
	objects.pickup_effects = CharacterSettings.pickup_effects(settings_file)
	objects.setup(self, room, data, placed, room_links)
	if footpath != null:
		objects.footpath = footpath
		footpath.untied.connect(objects.untie)
	if side_body != null:
		side_body.up_taken = objects.takes_up
		side_body.footpath = footpath
	talk = RoomTalk.new()
	talk.name = "RoomTalk"
	add_child(talk)
	talk.setup(self, placed, data.get("actorAssets", {}), player_picture, player_top, room_links.talk_memory(), character_motion)
	talk.hint_changed.connect(_show_keys)
	if life != null:
		ending = RoomEnd.new()
		ending.name = "RoomEnd"
		add_child(ending)
		ending.setup(self, screen_layout, data.has("task"))
		ending.set_goal(data.get("goal"))
		room.problems.append_array(ending.problems)
	controls = UiLook.shown(_keys_line())
	var lines: Array[String] = []
	if not controls.is_empty() and pixel_screen != null and (_auto_guide or ProjectSettings.has_setting("workbench_pixel_screen/hud_size")):
		_guide = Label.new()
		_guide.autowrap_mode = info_label.autowrap_mode
		_hud_rows.add_child(_guide)
		_hud_rows.move_child(_guide, 0)
		if life != null:
			life.fell.connect(_guide.hide)
			life.fell.connect(info_label.show)
		_refresh_guide()
	elif not controls.is_empty():
		lines.append(controls)
	if fight != null and not fight.problem.is_empty():
		lines.append(fight.problem)
	if not objects.problem.is_empty():
		lines.append(objects.problem)
	lines.append_array(room.problems)
	info_label.text = "\n".join(lines)
	info_label.visible = _guide == null or not lines.is_empty()
	var ground_size := Vector2(data.ground.size[0], data.ground.size[1])
	var camera: Camera2D
	var bounds := room.camera_bounds(ground_size)
	var magnification := 1
	if room.view == "quarter":
		match camera_mode:
			CameraMode.FOLLOW_2X:
				magnification = 2
			CameraMode.AUTO:
				magnification = pixel_screen.camera_zoom(bounds) if pixel_screen != null else PixelScreen.large_screen_zoom(bounds)
	# Without the pixel screen, a room seen from above that fits the game's own screen keeps its still camera.
	var view_size := get_viewport().get_visible_rect().size
	var still := room.view != "quarter" and pixel_screen == null and Rect2((ground_size - view_size) / 2.0, view_size).encloses(bounds)
	if room.view != "side" and player != null and camera_mode != CameraMode.FIXED and not still:
		var following := MapLoader.QuarterCamera.new()
		game_canvas.add_child(following)
		following.follow(player, bounds, magnification)
		camera = following
	else:
		camera = Camera2D.new()
		camera.position = ground_size / 2.0
		game_canvas.add_child(camera)
		if pixel_screen != null and room.view != "side":
			camera.position = bounds.get_center().round()
			camera.zoom = Vector2.ONE * magnification
	camera.make_current()
	if room.view != "side" and player != null:
		var head := HeadRoom.new()
		head.camera = camera
		head.picture = player_picture
		head.top = player_top
		add_child(head)
	if room.has_quarter_box_walls and camera_mode == CameraMode.FIXED and pixel_screen == null:
		_fit_quarter_camera(camera, bounds)
		get_viewport().size_changed.connect(_fit_quarter_camera.bind(camera, bounds))
	if room.view == "side":
		camera.position = bounds.get_center()
		side_camera = camera
		_fit_side_camera(camera, bounds)
		if pixel_screen == null:
			get_viewport().size_changed.connect(_fit_side_camera.bind(camera, bounds))
	exit_label = Label.new()
	exit_label.position = Vector2(8, 6)
	exit_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	text_canvas.add_child(exit_label)
	if _hud_rows == null:
		exit_label.resized.connect(_place_info_below_exit)
	else:
		_hud_rows.move_child(exit_label, 0)
		exit_label.hide()
		if not controls.is_empty():
			_info_spacer = Control.new()
			_info_spacer.mouse_filter = Control.MOUSE_FILTER_IGNORE
			_info_spacer.hide()
			_hud_rows.add_child(_info_spacer)
			_hud_rows.move_child(_info_spacer, 1)
	_fit_info()
	if room_links != null:
		add_child(room_links)
		room_links.setup(self, room, data.get("exits", []), exit_label)
	objects.attach(info_label)
	if player != null:
		if room_links != null:
			room_links.settle_arrival(player)
		walk_start = room.safe_spot(player.position, room.spot("player"))
		player.position = walk_start
		_last_dry = walk_start
		if side_body != null:
			side_body.start = walk_start
	if starting or (life != null and screen_layout.has("pause")):
		var menu := ScreenMenu.new()
		add_child(menu)
		menu.setup(self, screen_layout, starting)
		if starting:
			hud.hide()
			menu.started.connect(hud.show, CONNECT_ONE_SHOT)
			if _hud_rows != null:
				_hud_rows.hide()
				menu.started.connect(_hud_rows.show, CONNECT_ONE_SHOT)
			menu.started.connect(_enter_music.bind(data), CONNECT_ONE_SHOT)
			menu.started.connect(_begin.bind(game_canvas), CONNECT_ONE_SHOT)
			return
	_begin(game_canvas)

func _enter_music(data: Dictionary) -> void:
	RoomMusic.enter(self, data.get("music"))
	RoomMusic.enter(self, data.get("ambience"), RoomMusic.AMBIENCE)

func _begin(game_canvas: Node) -> void:
	_process(0.0)
	if game_content != null:
		game_canvas.add_child(game_content.instantiate())

func walk_direction() -> Vector2:
	var direction := Vector2(
		int(Input.is_physical_key_pressed(KEY_RIGHT)) - int(Input.is_physical_key_pressed(KEY_LEFT)),
		int(Input.is_physical_key_pressed(KEY_DOWN)) - int(Input.is_physical_key_pressed(KEY_UP))
	)
	if _quarter_walk and room.view == "quarter" and direction.x != 0.0:
		direction.y *= 0.5
	return direction

func _notification(what: int) -> void:
	if what == NOTIFICATION_PAUSED:
		_stop_slide()

func _stop_slide() -> void:
	_ice_velocity = Vector2.ZERO
	_slide_cast = {}

func _coast(cast: Dictionary, velocity: Vector2) -> void:
	if room.slip_at(room.cell_at(player.position)) > 0:
		_slide_cast = cast
		_ice_velocity = velocity

## Exact distance for the prototype's 120 Hz easing, including the last fraction of a step.
## At half slipperiness the distance after releasing the key is halved, at any render rate.
func _glide(wanted: Vector2, slip: float, delta: float) -> Vector2:
	for play in _ice_dashes:
		if play.state.casts.is_empty():
			continue
		var clock: int = play.state.casts.back().clock - play._hit_from
		if clock >= 0 and clock < play.combat.dashMs:
			_stop_slide()
			return wanted * delta # The keys add to a dash as on a floor.
	if _slide_cast.get("hit", false):
		_stop_slide()
	var tail := slip * (1.0 / (9.0 if wanted == Vector2.ZERO else 14.0) - 1.0 / 120.0)
	var previous := _ice_velocity
	_ice_velocity = wanted + (previous - wanted) * pow(tail / (tail + 1.0 / 120.0), delta * 120.0)
	if _ice_velocity.distance_to(wanted) < 0.05:
		_ice_velocity = wanted
		_slide_cast = {}
	return wanted * delta + (previous - _ice_velocity) * tail

func _process(delta: float) -> void:
	if exit_label != null:
		_tick_guide(delta)
		_avoid_hud()
	if player == null or exit_label == null:
		return
	if life != null and (life.down or life.sinking):
		return
	if side_body != null:
		# room_links.gd writes exit_label in side rooms.
		var center := (player.position - Vector2(0, room.tile_size)).round()
		if pixel_screen != null:
			var half := Vector2(pixel_screen.base) / (side_camera.zoom * 2.0)
			var left := side_camera_bounds.position + half
			var right := side_camera_bounds.end - half
			center = center.clamp(left, right.max(left))
			if right.x < left.x:
				center.x = side_camera_bounds.get_center().x
			if right.y < left.y:
				center.y = side_camera_bounds.get_center().y
		side_camera.position = center
		return
	var direction := walk_direction()
	var before := player.position
	var wanted: Vector2 = direction.normalized() * walk_speed * fight.hero_rate()
	var winding := footpath != null and footpath.winding(before, direction)
	var slip := room.slip_at(room.cell_at(before)) if not room._slip.is_empty() else 0.0
	var sliding := slip > 0 and not winding and (ending == null or not ending.won)
	if winding:
		wanted *= Footpath.REWIND_RATE
	elif not sliding and character_motion.strides() and fight.hero_rate() > 0.0:
		wanted = Stride.sped_up(_walk_velocity, wanted, walk_speed, delta)
	if sliding and _ice_velocity == Vector2.ZERO:
		_ice_velocity = _walk_velocity # Onto the ice at the speed it walked.
	_walk_velocity = Vector2.ZERO if winding or sliding else wanted
	if not sliding and _ice_velocity != Vector2.ZERO:
		_stop_slide()
	var remaining := _glide(wanted, slip, delta) if sliding else wanted * delta
	var stopped := ""
	# A long frame must still stop at the first blocked cell. A very short frame walks its tiny step too:
	# the last step is the remainder itself, so this ends at exactly zero.
	while remaining != Vector2.ZERO:
		var step := remaining.limit_length(1.0)
		var next := footpath.back(player.position, step.length()) if winding else player.position + step
		if next == player.position:
			break
		# Rooms with heights walk by cell edges (cliffs, stairs); version 2 rooms keep the old cell check.
		stopped = room.blocked_by(player.position, next, room.hero_radius) if heights else ("" if room.pass_at(room.cell_at(next)) == "walk" and not room.hits_prop(player.position, next, room.hero_radius) else "blocked")
		# Flat rooms sample passability once per pixel. Winding at a different
		# speed can sample a blocked corner between two legal steps. Stay on
		# this exact segment and check the next pixel before stopping.
		if winding and not heights and not stopped.is_empty():
			next = footpath.back(player.position, step.length() + 1.0)
			if room.pass_at(room.cell_at(next)) == "walk" and not room.hits_prop(player.position, next, room.hero_radius):
				stopped = ""
		if not stopped.is_empty():
			_walk_velocity = Vector2.ZERO
			break
		if footpath != null:
			next = footpath.walk(player.position, next, winding)
			if next == player.position:
				_walk_velocity = Vector2.ZERO
				break
		remaining = remaining.move_toward(Vector2.ZERO, player.position.distance_to(next)) if winding else remaining - step
		player.position = next
		if sliding and room.slip_at(room.cell_at(next)) == 0:
			# Off the ice only the speed of the walk stays.
			if _ice_velocity.dot(wanted) > 0.0:
				_walk_velocity = _ice_velocity.project(wanted).limit_length(wanted.length())
			_stop_slide()
			break
	if sliding and not stopped.is_empty():
		_stop_slide()
	var moved := player.position - before
	_walked = _walked or (direction != Vector2.ZERO and moved != Vector2.ZERO)
	var coasting := sliding and direction == Vector2.ZERO
	character_motion.report_state("idle" if coasting or moved == Vector2.ZERO else "move", direction if sliding else moved)
	if not coasting:
		character_motion.walked(moved.length())
	if room.hazard_at(room.cell_at(player.position)):
		fall_through_floor()
		if life != null and life.sinking:
			return
	_last_dry = player.position
	if links == null:
		exit_label.text = room.exit_at(player.position)
		if _hud_rows != null:
			exit_label.visible = not exit_label.text.is_empty()
	if heights and scene_file_path.get_file() != "published.tscn":
		var lines: Array[String] = [_standing()]
		if not stopped.is_empty():
			lines[0] += " · 막힘: " + BLOCKED[stopped]
		info_label.show()
		if _guide == null and not controls.is_empty():
			lines.push_front(controls) # The keys stay the first line (Z 공격 in rooms with heights too).
		lines.append_array(room.problems)
		info_label.text = "\n".join(lines)

## "칸 (x, y) · N층", or the stair's two levels.
func _standing() -> String:
	var cell := room.cell_at(player.position)
	var level := room._level(cell)
	if room._stairs.has(cell):
		return "칸 (%d, %d) · 계단 %d층→%d층" % [cell.x, cell.y, level, level + 1]
	return "칸 (%d, %d) · %d층" % [cell.x, cell.y, level]
