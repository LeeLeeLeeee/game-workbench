extends Node

const Assets = preload("assets.gd")

const BITE := 2.0 # How deep in the mouth a weapon is held, in px of the picture.

## Game animation name -> asset.json motion name. Sprite2D uses "기준그림" as its key.
var motions: Dictionary = {}
## The motion the sprite shows until it says which one (workbench_motion).
var base_motion := "기준그림"
var _target: Node2D
var _weapon: Sprite2D
var _character: Dictionary
var _poses: Dictionary
var _hold: Dictionary
var _size := 0
var _warned_items: Dictionary = {}
## The head of a snake or the body of a walker (snake_trail.gd, walk_trail.gd) that has the weapon in its mouth.
var _mouth: Sprite2D
var _jaw := Vector2.INF # Where it bites, from the picture's middle.

func _init() -> void:
	process_priority = 50 # After whatever chose this frame's picture.

func setup(sprite: Node2D, character_path: String, item_path: String, mouth: Sprite2D = null) -> void:
	if is_instance_valid(_weapon):
		_weapon.free()
	_target = sprite
	if not (sprite is Sprite2D or sprite is AnimatedSprite2D):
		return
	_character = Assets.read(character_path) if FileAccess.file_exists(character_path) else {}
	_weapon = Sprite2D.new()
	_weapon.centered = false
	_weapon.region_enabled = true
	_weapon.region_filter_clip_enabled = true
	_weapon.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_weapon.hide()
	_mouth = mouth
	if mouth == null:
		sprite.add_child(_weapon)
	else:
		_weapon.name = "Weapon"
		mouth.add_child(_weapon)
		sprite.get_meta(&"workbench_parts").append(_weapon) # It flashes with the rest.
	set_item(item_path)

func set_item(path: String) -> void:
	if not is_instance_valid(_weapon):
		return
	_weapon.hide()
	_weapon.texture = null
	_poses = {}
	_hold = {}
	if path.is_empty():
		return
	var item := Assets.read(path) if FileAccess.file_exists(path) else {}
	var pose_set: Variant = item.get("poseSet")
	if not pose_set is Dictionary:
		if not _warned_items.has(path):
			_warned_items[path] = true
			push_warning("무기 자세가 없습니다: " + path)
		return
	var sheet: Variant = pose_set.get("sheet")
	var size: Variant = item.get("size")
	var poses: Variant = pose_set.get("poses")
	if pose_set.get("version") != 1 or not poses is Dictionary or not _integer(size) or size <= 0:
		return
	if not sheet is String or sheet.get_file() != sheet or not sheet.to_lower().ends_with(".poses.png"):
		return
	var texture_path := path.get_base_dir().path_join(sheet)
	var texture: Texture2D
	if ResourceLoader.exists(texture_path, "Texture2D"):
		texture = load(texture_path) as Texture2D
	elif FileAccess.file_exists(texture_path):
		var image := Image.load_from_file(texture_path)
		if not image.is_empty():
			texture = ImageTexture.create_from_image(image)
	if texture == null or texture.get_width() != 4 * int(size) or texture.get_height() != int(size):
		return
	_weapon.texture = texture
	_size = int(size)
	_poses = poses
	var hold: Variant = item.get("hold")
	if hold is Dictionary:
		_hold = hold
	_process(0.0)

func _process(_delta: float) -> void:
	if not is_instance_valid(_weapon) or _weapon.texture == null:
		return
	_weapon.hide()
	if _mouth != null:
		_bite(_target.get_meta(&"workbench_motion", base_motion), _target.get_meta(&"workbench_cut", _target.frame))
	elif _target is Sprite2D:
		if _target.texture != null:
			_place(_target.get_meta(&"workbench_motion", base_motion), _target.get_meta(&"workbench_cut", _target.frame),
				_target.get_rect(), _target.flip_h, _target.flip_v)
	elif _target is AnimatedSprite2D:
		var sprite := _target as AnimatedSprite2D
		if sprite.sprite_frames == null or not sprite.sprite_frames.has_animation(sprite.animation):
			return
		var texture := sprite.sprite_frames.get_frame_texture(sprite.animation, sprite.frame)
		if texture == null:
			return
		var size := texture.get_size()
		var origin := sprite.offset - size * 0.5 if sprite.centered else sprite.offset
		_place(sprite.animation, sprite.frame, Rect2(origin, size), sprite.flip_h, sprite.flip_v)

## In the mouth: at the front of the painted picture and under it, pointing ahead. Of the motion that plays unseen only the
## swing counts, as its hand turns the weapon from how it is held; that hand's place is one on another picture.
func _bite(animation: String, frame: int) -> void:
	var motion: Variant = _character.get("motions", {}).get(motions.get(animation, animation))
	var hand: Variant = motion.get("hand") if motion is Dictionary else null
	var frames: Variant = hand.get("frames") if hand is Dictionary else null
	var point: Variant = frames[frame] if frames is Array and frame < frames.size() else null
	var held: Variant = _poses.get("held")
	var pose: Variant = _poses.get(point.get("pose"), held) if point is Dictionary else held
	for one: Variant in [held, pose]:
		if not one is Dictionary or not _pixel(one.get("grip"), Vector2(_size, _size)) or not _pixel(one.get("tip"), Vector2(_size, _size)) \
				or not _integer(one.get("cell")) or one.cell < 0 or one.cell >= 4:
			return
	if _jaw == Vector2.INF:
		var image := _mouth.texture.get_image()
		if image.is_compressed():
			image.decompress()
		var painted := Rect2(image.get_used_rect())
		_jaw = Vector2(painted.end.x - BITE, painted.get_center().y) - Vector2(image.get_size()) / 2.0
	_weapon.region_rect = Rect2(int(pose.cell) * _size, 0, _size, _size)
	_weapon.offset = -Vector2(pose.grip[0] + 0.5, pose.grip[1] + 0.5)
	_weapon.position = _jaw
	_weapon.rotation = -Vector2(held.tip[0] - held.grip[0], held.tip[1] - held.grip[1]).angle()
	_weapon.show_behind_parent = true
	_weapon.show()

func _place(animation: String, frame: int, rect: Rect2, flip_h: bool, flip_v: bool) -> void:
	var entries: Variant = _character.get("motions")
	if not entries is Dictionary:
		return
	var motion: Variant = entries.get(motions.get(animation, animation))
	if not motion is Dictionary:
		return
	var hand: Variant = motion.get("hand")
	if not hand is Dictionary or hand.get("version") != 1:
		return
	var frames: Variant = hand.get("frames")
	if not frames is Array or frame >= frames.size():
		return
	var point: Variant = frames[frame]
	var side: Variant = _hold.get("hand")
	var hands: Variant = hand.get("hands")
	var sided: bool = side in ["left", "right"] and hands is Dictionary
	# "edited" names the hands set in the game; without it a marked hand is one for every weapon.
	var edited: Variant = hand.get("edited")
	var manual: bool = hand.get("source") == "marked" and (not edited is Array or (side if sided else "any") in edited)
	if sided and (not manual or edited is Array):
		var track: Variant = hands.get(side)
		var chosen: Variant = track[frame] if track is Array and frame < track.size() else null
		var side_unknown: Variant = hand.get("sideUnknown")
		var fallback: bool = (not manual and side_unknown is Array and side_unknown.size() == frames.size()
			and side_unknown[frame] is bool and side_unknown[frame])
		if chosen != null or not fallback:
			point = chosen
	if not point is Dictionary:
		return
	var pose: Variant = _poses.get(point.get("pose"))
	if not pose is Dictionary:
		return
	var at: Variant = point.get("at")
	var grip: Variant = pose.get("grip")
	var cell: Variant = pose.get("cell")
	var layer: Variant = point.get("layer")
	if not _pixel(at, rect.size) or not _pixel(grip, Vector2(_size, _size)):
		return
	if not _integer(cell) or cell < 0 or cell >= 4 or layer not in ["front", "back"]:
		return
	var preferred_layer: Variant = _hold.get("layer")
	if not manual and preferred_layer in ["front", "back"]:
		layer = preferred_layer
	var x: float = at[0] - grip[0]
	var y: float = at[1] - grip[1]
	if flip_h:
		x = rect.size.x - _size - x
	if flip_v:
		y = rect.size.y - _size - y
	# The child uses the same local transform as the character canvas item.
	_weapon.position = (rect.position + Vector2(x + 0.5, y + 0.5)).floor()
	_weapon.region_rect = Rect2(int(cell) * _size, 0, _size, _size)
	_weapon.flip_h = flip_h
	_weapon.flip_v = flip_v
	_weapon.self_modulate = _target.self_modulate
	_weapon.show_behind_parent = layer == "back"
	_weapon.show()

func _pixel(value: Variant, bounds: Vector2) -> bool:
	return value is Array and value.size() == 2 and _integer(value[0]) and _integer(value[1]) \
		and value[0] >= 0 and value[0] < bounds.x and value[1] >= 0 and value[1] < bounds.y

func _integer(value: Variant) -> bool:
	return (value is int or value is float) and is_finite(value) and floor(value) == value
