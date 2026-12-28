extends Node
## Side-view moves for one character in a map.gd room whose view is "side": ← → walk, gravity, Space or ↑ jump from the
## ground (jump.gd). "block" cells stop the body on every side (a jump bumps its head), "platform" cells only hold it from above, so
## it jumps up through them and stands on top. Falling out of the bottom of the room, or touching a hazard cell,
## puts it back where it started. With player_input off nothing reads the keys: side_fight.gd steps enemies itself.
## The moved node keeps the feet at its position; the body is a box above them. While its picture is a Sprite2D cut from
## a sheet (region_enabled), the body turns it to the side it walks and plays 「뛰기」 (or 「걷기」) and 「대기」 from asset.json.

signal touched_hazard

const MapLoader = preload("map.gd")
const Status = preload("status.gd")
const Stride = preload("stride.gd")
const Footpath = preload("footpath.gd")
const Jump = preload("jump.gd")
const RoomEffects = preload("room_effects.gd")
const LAND_CELLS := 1.5
## The fastest fall, in cells per second.
const FALL_CELLS: float = Jump.DEFAULTS.fallCells

@export var speed := 80.0
## How high a jump lifts the feet, in cells.
@export var jump_cells := 3.25
## Seconds from leaving the ground to the top of a jump; gravity follows from this and jump_cells.
@export var rise_seconds := 0.4
## The box that collides, in cells: width and height. Under one cell, so the body fits the one-cell door openings
## rooms draw in their pass grid, though the picture is taller.
@export var box_cells := MapLoader.SIDE_BOX

var room: MapLoader
var body: Node2D
var footpath: Footpath
var velocity := Vector2.ZERO
var land_effect := ""
var _fallen := 0.0
var on_floor := false
## In the air because it jumped, until it stands again; walking off a ledge is not a jump.
var jumped := false
## 1 looks right (the picture as drawn), -1 looks left.
var facing := 1
## While it shoots at the mouse it keeps looking there (1 or -1) whichever way it walks; 0 looks where it walks.
var held_facing := 0
var stand_attack: Callable
## Where a fall out of the room puts the body back.
var start := Vector2.ZERO
## The motion on show: "", 「대기」, 「뛰기」 or 「걷기」.
var motion := ""
## The room preview can give the picture to character_motion.gd while keeping this body for movement.
var state_motion: Node
## false while the game plays its own motion on the picture (an attack, say); the body then leaves the picture alone.
var animate := true
## false for a body something else steps (an enemy): the arrow keys and Space are left alone.
var player_input := true
## Asked when ↑ is pressed standing still: true when it is for something at the feet (room_objects.gd), so it does not jump.
var up_taken := Callable()
## The status on the one it moves (status.gd): it stops or slows the walk.
var status := {}

var _picture: Sprite2D
var _rest_texture: Texture2D
var _rest_region := Rect2()
var _motions := {}
var _motion_ms := 0.0
var _stride := Stride.new()
var walked := false
var _was_moving := false
var _jump_was_down := false
var _jump := Jump.new()
var _left_y := 0.0 # Where its last jump left the floor.
var _asked_by_up := false

## mover: the node whose position is the feet. picture: its Sprite2D, to turn and animate. asset_file: a picture next to
## the character's asset.json (map.json's actorAssets file), for the motions.
func setup(map: MapLoader, mover: Node2D, picture: Sprite2D = null, asset_file := "") -> void:
	room = map
	body = mover
	start = map.safe_spot(mover.position, map.spot("player"))
	_picture = picture
	process_priority = -1
	if picture == null:
		return
	facing = -1 if picture.flip_h else 1
	_rest_texture = picture.texture
	_rest_region = picture.region_rect
	if picture.region_enabled and not asset_file.is_empty():
		_read_motions(asset_file.get_base_dir())

## What a person set for this character's jump (character_settings.gd); {} leaves it as it is.
func set_jump(values: Dictionary) -> void:
	jump_cells = values.get("cells", jump_cells)
	if values.has("riseMs"):
		rise_seconds = values.riseMs / 1000.0
	_jump.set_up(values)

func _notification(what: int) -> void:
	if what == NOTIFICATION_PAUSED: # A talk began: the key was for that.
		_jump.forget()

func _process(delta: float) -> void:
	if not player_input:
		return
	var jump_down := Input.is_physical_key_pressed(KEY_SPACE) or Input.is_physical_key_pressed(KEY_UP)
	var direction := int(Input.is_physical_key_pressed(KEY_RIGHT)) - int(Input.is_physical_key_pressed(KEY_LEFT))
	var jump := jump_down and not _jump_was_down
	if jump and up_taken.is_valid() and not Input.is_physical_key_pressed(KEY_SPACE) and up_taken.call():
		jump = false
	if jump:
		_asked_by_up = not Input.is_physical_key_pressed(KEY_SPACE)
	step(delta, direction, jump, jump_down)
	_jump_was_down = jump_down

## One frame: direction is -1, 0 or 1; jump asks for a jump this frame (jump.gd says when it is taken); held: its key is
## still down.
func step(delta: float, direction: int, jump: bool, held := true) -> void:
	if room == null or body == null:
		return
	delta = minf(delta, 0.05)
	var rate := Status.rate(status)
	if rate == 0.0:
		direction = 0
		jump = false
		held = true
		_jump.forget()
	var cell := float(room.tile_size)
	var gravity := _gravity()
	if held_facing != 0 and rate > 0.0:
		_face(held_facing)
	elif direction != 0:
		_face(direction)
	on_floor = _grounded(body.position)
	if on_floor:
		jumped = false
		if _asked_by_up and not jump and up_taken.is_valid() and up_taken.call():
			_jump.forget()
	if _jump.starts(jump, on_floor, jumped, delta * 1000.0):
		velocity.y = -gravity * rise_seconds
		on_floor = false
		jumped = true
		if state_motion != null:
			state_motion.leaps()
		_left_y = body.position.y
	if jumped and not held:
		velocity.y = _jump.let_go(velocity.y, (_left_y - body.position.y) / cell, jump_cells, gravity, cell)
	var strides := _strides()
	var walks := on_floor
	if stand_attack.is_valid() and stand_attack.call():
		velocity.x = 0.0
	elif strides and walks and rate > 0.0:
		velocity.x = Stride.sped_up(Vector2(velocity.x, 0), Vector2(direction * speed * rate, 0), speed, delta).x
	else:
		velocity.x = direction * speed * rate
	var fell := velocity.y
	velocity.y = minf(velocity.y + gravity * delta, FALL_CELLS * cell)
	var from := body.position.x
	var winding := footpath != null and on_floor and velocity.x != 0.0 and footpath.winding(body.position, Vector2(direction, 0))
	_move_x(direction * speed * rate * delta * Footpath.REWIND_RATE if winding else velocity.x * delta, winding)
	var step_px := (body.position.x - from) * facing
	walked = walked or (direction != 0 and step_px != 0.0)
	if not walks or held_facing == 0 and step_px < 0.0: # In the air, or still stopping after it turned.
		step_px = 0.0
	var before_y := body.position.y
	_move_y((fell + velocity.y) / 2.0 * delta if _jump.exact and not walks else velocity.y * delta)
	var wet := _touches_hazard(body.position)
	if wet or body.position.y - box_cells.y * cell > room.size.y * cell:
		var controlled := player_input
		if wet:
			touched_hazard.emit()
		if not controlled or player_input: # A sinking hero returns after the splash.
			body.position = room.safe_spot(start, room.spot("player"))
		velocity = Vector2.ZERO
		_jump.forget()
		_fallen = 0.0
	elif not land_effect.is_empty():
		_land(body.position.y - before_y, cell)
	var moving := direction != 0 or strides and velocity.x != 0.0
	if state_motion != null:
		var state := "idle"
		if not on_floor:
			state = "jump" if jumped else "fall"
		elif moving:
			state = "move"
		state_motion.report_state(state, Vector2(facing, 0))
		state_motion.walked(step_px)
		state_motion.in_air(velocity.y, leap())
		motion = state_motion.motion
	elif animate and rate > 0.0:
		if moving and not _was_moving or on_floor and not walks:
			_stride.restart()
		_was_moving = moving
		_stride.wait(delta)
		if _picture != null:
			_stride.walk(step_px / absf(_picture.global_scale.x))
		_animate(delta * 1000.0 * rate, moving)

func _gravity() -> float:
	return 2.0 * jump_cells * float(room.tile_size) / (rise_seconds * rise_seconds)

## The speed a jump leaves the floor with, in px/s.
func leap() -> float:
	return _gravity() * rise_seconds

## Whether the cuts of its walk go by how far it walks. It then takes a moment to reach its speed and to stop.
func _strides() -> bool:
	if state_motion != null:
		return state_motion.strides()
	return not _motions.get(_walk_name(), {}).get("strides", []).is_empty()

func _walk_name() -> String:
	return "뛰기" if _motions.has("뛰기") else "걷기"

func _move_x(distance: float, winding: bool) -> void:
	while absf(distance) > 0.0001:
		var part := clampf(distance, -1.0, 1.0)
		var next := footpath.back(body.position, absf(part)) if winding else body.position + Vector2(part, 0)
		if _hits_block(next):
			velocity.x = 0.0
			return
		if footpath != null and on_floor and next != body.position:
			next = footpath.walk(body.position, next, winding)
		if next == body.position:
			velocity.x = 0.0
			return
		body.position = next
		distance -= part

func _land(distance: float, cell: float) -> void:
	_fallen = maxf(0.0, _fallen + distance)
	# on_floor still describes the last step when we just crossed a ledge.
	if not on_floor or velocity.y > 0.0:
		return
	if _fallen >= LAND_CELLS * cell:
		var flash := RoomEffects.once(room, land_effect, body.global_position)
		if flash != null:
			flash.set_pause_mode(Tween.TWEEN_PAUSE_PROCESS) # Landing can reach the goal, which stops the game.
	_fallen = 0.0

func _move_y(distance: float) -> void:
	var cell := float(room.tile_size)
	while absf(distance) > 0.0001:
		var part := clampf(distance, -1.0, 1.0)
		var next := body.position + Vector2(0, part)
		if part < 0.0 and _hits_block(next):
			velocity.y = 0.0
			return
		var floor_y := room.side_prop_top(next, box_cells)
		if part > 0.0 and (_hits_cell(next) or _crosses_platform(body.position, next.y)):
			floor_y = minf(floor_y, floorf(next.y / cell) * cell)
		if part > 0.0:
			floor_y = minf(floor_y, room.stand_top(body.position, next.y))
		if part > 0.0 and floor_y < INF:
			body.position.y = floor_y
			velocity.y = 0.0
			on_floor = true
			return
		body.position = next
		distance -= part

func _grounded(at: Vector2) -> bool:
	return _hits_block(at + Vector2(0, 0.01)) or _crosses_platform(at, at.y + 0.01) or room.stand_top(at, at.y + 0.01) < INF

## Whether feet going down from at.y to to_y pass the top of a platform cell under the body.
func _crosses_platform(at: Vector2, to_y: float) -> bool:
	var cell := float(room.tile_size)
	var row := ceili(at.y / cell - 0.0001)
	if to_y <= row * cell:
		return false
	for x in _columns(at.x):
		if _pass(Vector2i(x, row)) == "platform":
			return true
	return false

func _hits_block(at: Vector2) -> bool:
	return _hits_cell(at) or room.side_prop_top(at, box_cells) < INF

func _hits_cell(at: Vector2) -> bool:
	var cell := float(room.tile_size)
	var top := floori((at.y - box_cells.y * cell) / cell)
	var bottom := floori((at.y - 0.0001) / cell)
	for x in _columns(at.x):
		for y in range(top, bottom + 1):
			if _pass(Vector2i(x, y)) == "block":
				return true
	return false

func _touches_hazard(at: Vector2) -> bool:
	var cell := float(room.tile_size)
	for x in _columns(at.x):
		for y in range(floori((at.y - box_cells.y * cell) / cell), floori((at.y - 0.0001) / cell) + 1):
			if room.hazard_at(Vector2i(x, y)):
				return true
	return false

func _columns(x: float) -> Array:
	var cell := float(room.tile_size)
	var half := box_cells.x * cell / 2.0
	return range(floori((x - half) / cell), floori((x + half - 0.0001) / cell) + 1)

## The room's sides are walls; above and below it is open air.
func _pass(cell: Vector2i) -> String:
	if cell.x < 0 or cell.x >= room.size.x:
		return "block"
	if cell.y < 0 or cell.y >= room.size.y:
		return "walk"
	return room.pass_at(cell)

func _face(side: int) -> void:
	if side == facing:
		return
	facing = side
	_stride.restart()
	if _picture == null:
		return
	# Mirrored about the foot point, as the room editor's 「보는 쪽: 왼쪽」.
	# One cut's width, also while the game shows a sheet with hframes (an attack).
	var width := _picture.get_rect().size.x
	_picture.flip_h = side < 0
	_picture.offset.x = -_picture.offset.x - width

func _read_motions(folder: String) -> void:
	# Only this file and map.gd sit next to a room's preview scene, so asset.json is read here rather than by assets.gd.
	var file := folder.path_join("asset.json")
	if not FileAccess.file_exists(file):
		return
	var asset: Variant = JSON.parse_string(Engine.get_meta(&"workbench_live").text(file) if Engine.has_meta(&"workbench_live") else FileAccess.get_file_as_string(file))
	if not asset is Dictionary or not asset.get("motions") is Dictionary:
		return
	for name in ["대기", "뛰기", "걷기"]:
		var entry: Variant = asset.motions.get(name)
		if not entry is Dictionary:
			continue
		# A wider canvas grew by the same columns on both sides, so its width differs by an even number.
		var size := Vector2(entry.get("frameWidth", 0), entry.get("frameHeight", 0))
		if size.x <= 0 or size.y != _rest_region.size.y or fmod(size.x - _rest_region.size.x, 2.0) != 0.0:
			continue
		var durations: Variant = entry.get("durations")
		if not durations is Array or durations.size() != int(entry.get("frameCount", 0)) \
				or durations.any(func(ms: Variant) -> bool: return not (ms is int or ms is float) or ms <= 0):
			continue
		var texture := _texture(folder.path_join(name + ".png"))
		if texture != null:
			_motions[name] = {"texture": texture, "size": size, "durations": durations, "loop": entry.get("loop", true),
				"strides": Stride.strides_of(entry, durations.size())}

static func _texture(path: String) -> Texture2D:
	if ResourceLoader.exists(path, "Texture2D"):
		return load(path) as Texture2D
	var image := Image.load_from_file(path)
	return null if image.is_empty() else ImageTexture.create_from_image(image)

func _animate(ms: float, moving: bool) -> void:
	if _picture == null:
		return
	var want := "대기"
	if moving and not (_strides() and on_floor and _stride.stuck()):
		want = _walk_name()
	if not _motions.has(want):
		want = ""
	if want != motion:
		motion = want
		_motion_ms = 0.0
		_picture.texture = _rest_texture if want.is_empty() else _motions[want].texture
		var width := _picture.get_rect().size.x
		_picture.region_rect = _rest_region if want.is_empty() else Rect2(_rest_region.position, _motions[want].size)
		# The feet stay in the middle of what the canvas grew by, whichever way the picture faces.
		_picture.offset.x -= (_picture.get_rect().size.x - width) / 2.0
	if want.is_empty():
		return
	var entry: Dictionary = _motions[want]
	if want != "대기" and not entry.strides.is_empty():
		_picture.region_rect.position.x = Stride.walk_cut(entry.strides, _stride.px) * entry.size.x
		return
	_motion_ms += ms
	var total := 0.0
	for duration in entry.durations:
		total += float(duration)
	var time := fmod(_motion_ms, total) if entry.loop else minf(_motion_ms, total - 0.001)
	var frame := 0
	for duration in entry.durations:
		time -= float(duration)
		if time < 0.0:
			break
		frame += 1
	_picture.region_rect.position.x = frame * entry.size.x
