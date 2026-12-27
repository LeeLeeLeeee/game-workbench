extends "ground_ink.gd"
## Only the player's own steps consult the thread. Room passability and enemy movement stay unchanged.

const BakedEffects = preload("baked_effects.gd")
const RoomEnd = preload("room_end.gd")
const RoomMusic = preload("room_music.gd")
const SoundBox = preload("sound_box.gd")
const REWIND_RATE := 2.5
const LIFETIME := 2.0

signal untied(pickup: Dictionary)

var knots: Array[Dictionary] = []
var distance := 0.0
var show_knots := false
var points: Array[Vector2] = []
var blocks := false
var body := 20.0
var thickness := 3
var ink := Color("#ffe184")

var _stamp: Texture2D
var _spacing := 0
var _expired := 0.0
var _short := false
var _time := 0.0
var _times: Array[float] = []
var margin := 8.0
var _block_sound := ""
var _rewind_sound := ""
var _hit_at := Vector2.INF # Where it was last blocked.
var _rewound := false
var _reel: AudioStreamPlayer
var _held := Vector2.ZERO
var _light := -1.0
var _flash := 0.0
var _contact := Vector2.ZERO
var _along := Vector2.ZERO
var _segments: Dictionary[Vector4, Stroke] = {}

func setup(settings: Dictionary, body_width: float, tile: int) -> void:
	z_index = -3
	show_knots = settings.get("knots", false)
	_short = settings.get("short", false)
	blocks = settings.get("blocks", false)
	if blocks:
		_block_sound = settings.get("blockSound", "")
		_rewind_sound = settings.get("rewindSound", "")
		process_priority = 1 # After both the side body and the other views have walked.
	margin = tile * 0.5
	_spacing = tile
	if settings.has("effect"):
		var layers := BakedEffects.new().layers_of(settings.effect)
		if layers.size() == 1:
			var cuts: Array = layers[0].textures
			_stamp = cuts[floori(cuts.size() * 0.5)]
	thickness = settings.get("width", 3)
	body = maxf(body_width, thickness * 2.5 + 1.0)
	ink = Color.from_string(settings.get("color", ""), ink)

## Keep winding around bends while the same direction is held. A short stray step
## at the corner can also be wound in by aiming down the preceding segment.
func winding(at: Vector2, direction: Vector2) -> bool:
	if direction.is_zero_approx() or not blocks or not ends_at(at):
		_held = Vector2.ZERO
		return false
	if direction == _held:
		return true
	_held = Vector2.ZERO
	var left := margin
	for i in range(points.size() - 1, 0, -1):
		if not points[i - 1].is_finite():
			break
		if points[i].direction_to(points[i - 1]).dot(direction.normalized()) > 0.92:
			_held = direction
			return true
		left -= points[i].distance_to(points[i - 1])
		if left < 0.0:
			break
	return false

func ends_at(at: Vector2) -> bool:
	return has_line() and at.is_equal_approx(points.back())

func has_line() -> bool:
	return points.size() >= 2 and points[-2].is_finite()

func back(at: Vector2, length: float) -> Vector2:
	if not has_line():
		return at
	return at.move_toward(points[-2], length)

## Called after the terrain test, in steps no longer than one pixel.
func walk(at: Vector2, next: Vector2, winding_back := false) -> Vector2:
	if points.is_empty() or not at.is_equal_approx(points.back()):
		# A jump or respawn starts a separate stroke, never a connecting line.
		if not points.is_empty():
			_append(Vector2.INF)
		_append(at)
	var step := next - at
	if winding_back:
		_hit_at = Vector2.INF
		_rewound = true
		if next.is_equal_approx(points[-2]):
			points.pop_back()
			next = points.back()
		else:
			points[-1] = next
		distance = maxf(0.0, distance - at.distance_to(next))
		while not knots.is_empty() and knots[-1].distance > distance + 0.001:
			untied.emit(knots.pop_back().pickup)
		queue_redraw()
		return next
	if blocks and _crosses(next):
		# Pressing on, a shorter step can still creep into what is left of the last pixel. That is not another hit.
		if at.distance_to(_hit_at) > 1.0 and not _block_sound.is_empty():
			_play(_block_sound, false)
		_hit_at = at
		return at
	if next.distance_to(_hit_at) > 1.0:
		_hit_at = Vector2.INF
	distance += step.length()
	# Keep both ends of stairs, so a straight walk can change slope on screen.
	var edge := ground != null and ground.cell_at(at) != ground.cell_at(next)
	if not edge and has_line() and (not _short or _times[-1] == _time) and points[-2].direction_to(at).dot(step.normalized()) > 0.9999:
		points[-1] = next
	else:
		_append(next)
	queue_redraw()
	return next

func _append(point: Vector2) -> void:
	points.append(point)
	if _short:
		_times.append(_time)

func _crosses(next: Vector2) -> bool:
	var skip := body
	var reach := (body + thickness) * 0.5
	var at := points[-1]
	var old := false
	var hit := -1
	for i in range(points.size() - 1, 0, -1):
		var a := points[i]
		var b := points[i - 1]
		if not a.is_finite() or not b.is_finite():
			old = true
			continue
		if old:
			# A stroke cut off by a jump or a hazard can no longer be wound in. Someone put down on one has to be able
			# to walk along it and off it; from outside it still blocks.
			if Geometry2D.get_closest_point_to_segment(at, a, b).distance_squared_to(at) <= reach * reach:
				return false
			var near := Geometry2D.get_closest_point_to_segment(next, a, b)
			if hit < 0 and near.distance_squared_to(next) <= reach * reach:
				hit = i
				_contact = near
			continue
		var length := a.distance_to(b)
		if skip >= length:
			# A sharp turn needs a body width on each arm of the bend.
			if i != points.size() - 1:
				skip -= length
			continue
		a = a.move_toward(b, skip)
		skip = 0.0
		var nearest := Geometry2D.get_closest_point_to_segment(next, a, b)
		if nearest.distance_squared_to(next) > reach * reach:
			continue
		# Stepping away from it is never crossing it.
		if nearest.distance_squared_to(next) > Geometry2D.get_closest_point_to_segment(at, a, b).distance_squared_to(at):
			continue
		_contact = nearest
		hit = i
		break
	if hit < 0:
		return false
	_along = points[hit].direction_to(points[hit - 1])
	_flash = 0.28
	queue_redraw()
	return true

func shine(seconds: float) -> void:
	var sweep := create_tween().set_pause_mode(Tween.TWEEN_PAUSE_PROCESS)
	sweep.tween_method(func(value: float) -> void:
		_light = value
		queue_redraw()
	, -body, distance + body, seconds)

func _play(id: String, loop: bool) -> AudioStreamPlayer:
	var heard: Dictionary = SoundBox.of(get_viewport()).next(id)
	if heard.is_empty() or heard.stream == null:
		return null
	var player := AudioStreamPlayer.new()
	player.stream = RoomMusic.looped(heard.stream) if loop else RoomEnd.once(heard.stream)
	player.pitch_scale = heard.pitch
	player.volume_linear = 0.6
	if not loop:
		player.finished.connect(player.queue_free)
	add_child(player)
	player.play()
	return player

func _process(delta: float) -> void:
	# Many one-pixel steps can share one frame. Only steps actually taken count.
	if _rewound and _reel == null and not _rewind_sound.is_empty():
		_reel = _play(_rewind_sound, true)
	if not _rewound and _reel != null:
		_reel.stop()
		_reel.queue_free()
		_reel = null
	_rewound = false
	if _flash > 0.0:
		_flash -= delta
		queue_redraw()

	if not _short:
		return
	_time += delta
	while not _times.is_empty() and _times[0] <= _time - LIFETIME:
		_times.pop_front()
		var first := points.pop_front() as Vector2
		if first.is_finite() and not points.is_empty() and points[0].is_finite():
			_expired += first.distance_to(points[0])
			distance -= first.distance_to(points[0])
		queue_redraw()
	while not knots.is_empty() and knots[0].time <= _time - LIFETIME:
		knots.pop_front()
		queue_redraw()

func tie(pickup: Dictionary) -> void:
	if not has_line() or not (blocks or show_knots):
		return
	var sprite := pickup.get("sprite", pickup.node) as Sprite2D
	knots.append({"time": _time, "pickup": pickup, "at": points.back(), "distance": distance, "texture": sprite.texture if sprite else null})
	queue_redraw()

func _picture(texture: Texture2D, at: Vector2, scale: float) -> void:
	var size := (texture.get_size() * scale).round().max(Vector2.ONE)
	texture.draw_rect(_canvas(at), Rect2((_project(at) - size * 0.5).round(), size), false)

func _exit_tree() -> void:
	_segments.clear()
	super()

func _draw() -> void:
	super()
	if _raised():
		var segments: Dictionary[Vector4, Stroke] = {}
		for i in range(1, points.size()):
			var a := points[i - 1]
			var b := points[i]
			if not a.is_finite() or not b.is_finite():
				continue
			var key := Vector4(a.x, a.y, b.x, b.y)
			segments[key] = _segments[key] if _segments.has(key) else _floor_line(a, b, thickness)
			segments[key].paint(ink)
		_segments = segments
	else:
		_flat_line()
	if points.size() >= 2:
		_details()

func _flat_line() -> void:
	var offset := Vector2.ONE * (0.5 if thickness % 2 else 0.0)
	var line := PackedVector2Array()
	var canvas := get_canvas_item()
	for i in range(1, points.size()):
		var a := points[i - 1]
		var b := points[i]
		if not a.is_finite() or not b.is_finite():
			if line.size() > 1:
				RenderingServer.canvas_item_add_polyline(canvas, line, PackedColorArray([ink]), thickness)
			line.clear()
			continue
		if line.is_empty():
			line.append(a.round() + offset)
		var to := b.round() + offset
		if to == line[-1]:
			continue
		if line.size() > 1 and (line[-1] - line[-2]).dot(to - line[-1]) < 0.0:
			# Joined, a turn back would stick out in a long spike.
			RenderingServer.canvas_item_add_polyline(canvas, line, PackedColorArray([ink]), thickness)
			line = PackedVector2Array([line[-1]])
		line.append(to)
	if line.size() > 1:
		RenderingServer.canvas_item_add_polyline(canvas, line, PackedColorArray([ink]), thickness)

func _highlight(a: Vector2, b: Vector2, color: Color) -> void:
	if _raised():
		_floor_line(a, b, thickness + 3).paint(color)
		return
	RenderingServer.canvas_item_add_line(get_canvas_item(), a.round(), b.round(), color, thickness + 3)

func _details() -> void:
	if _light >= 0.0 or _stamp != null:
		var passed := 0.0
		var stamp_at := _spacing - fmod(_expired, _spacing)
		for i in range(1, points.size()):
			var a := points[i - 1]
			var b := points[i]
			if not a.is_finite() or not b.is_finite():
				continue
			var end := passed + a.distance_to(b)
			while _stamp != null and stamp_at <= end:
				_picture(_stamp, a.move_toward(b, stamp_at - passed), _spacing * 0.65 / maxf(_stamp.get_width(), _stamp.get_height()))
				stamp_at += _spacing
			if _light >= 0.0 and _light + body >= passed and _light - body <= end:
				var start := a.move_toward(b, maxf(0.0, _light - body - passed))
				var stop := b.move_toward(a, maxf(0.0, end - _light - body))
				_highlight(start, stop, Color.WHITE)
			passed = end
	if _flash > 0.0:
		var bright := Color(1, 1, 1, minf(1.0, _flash * 6.0))
		var span := _along * body * 0.55
		_highlight(_contact - span, _contact + span, bright)
	if not show_knots:
		return
	for knot in knots:
		var texture: Texture2D = knot.texture
		if texture != null:
			_picture(texture, knot.at, minf(0.65, 12.0 / maxf(texture.get_width(), texture.get_height())))
