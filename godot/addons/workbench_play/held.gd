extends Node

const Assets = preload("assets.gd")

const BITE := 2.0 # How deep in the mouth a weapon is held, in px of the picture.

## Game animation name -> asset.json motion name. Sprite2D uses "기준그림" as its key.
var motions: Dictionary = {}
## The motion the sprite shows until it says which one (workbench_motion).
var base_motion := "기준그림"
var _target: Node2D
var _weapon: Sprite2D
var _weapon_cuts: Array[Texture2D] = []
var _hand: Sprite2D
var _folder: String
var _sheets := {}
var _original_frames: SpriteFrames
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
	_restore()
	if is_instance_valid(_hand):
		_hand.free()
	if is_instance_valid(_weapon):
		_weapon.free()
	_folder = character_path.get_base_dir()
	_sheets.clear()
	_target = sprite
	if not (sprite is Sprite2D or sprite is AnimatedSprite2D):
		return
	# A game can attach this node anywhere. Remember which sprite it follows.
	var holders: Array = sprite.get_meta(&"workbench_held", [])
	holders = holders.filter(func(node): return is_instance_valid(node) and node != self)
	holders.append(self)
	sprite.set_meta(&"workbench_held", holders)
	_character = Assets.read(character_path) if FileAccess.file_exists(character_path) else {}
	_weapon = Sprite2D.new()
	_weapon.centered = false
	_weapon.region_enabled = true
	_weapon.region_filter_clip_enabled = true
	_weapon.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS if _character.get("display") == "smooth" else CanvasItem.TEXTURE_FILTER_NEAREST
	_weapon.hide()
	_mouth = mouth
	if mouth == null:
		sprite.add_child(_weapon)
		_hand = Sprite2D.new()
		_hand.centered = false
		_hand.use_parent_material = true
		_hand.region_enabled = true
		_hand.region_filter_clip_enabled = true
		_hand.texture_filter = _weapon.texture_filter
		_hand.hide()
		sprite.add_child(_hand)
	else:
		_weapon.name = "Weapon"
		mouth.add_child(_weapon)
		sprite.get_meta(&"workbench_parts").append(_weapon) # It flashes with the rest.
	set_item(item_path)

func set_item(path: String) -> void:
	if not is_instance_valid(_weapon):
		return
	_weapon.hide()
	_restore()
	_weapon.texture = null
	_weapon_cuts = []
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
	_size = int(size)
	var smooth: bool = item.get("display") == "smooth" or _character.get("display") == "smooth"
	_weapon.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS if smooth else CanvasItem.TEXTURE_FILTER_NEAREST
	if smooth:
		_weapon_cuts = Assets.smooth_sheet(texture_path, Vector2i(_size, _size), 4)
	_weapon.texture = texture if _weapon_cuts.is_empty() else _weapon_cuts[0]
	_poses = poses
	var hold: Variant = item.get("hold")
	if hold is Dictionary:
		_hold = hold
	if _target is AnimatedSprite2D and _mouth == null:
		_replace_frames(_target)
	_process(0.0)

func _restore() -> void:
	if is_instance_valid(_hand):
		_hand.hide()
	if not is_instance_valid(_target):
		return
	if _target is Sprite2D and _target.has_meta(&"workbench_original"):
		_target.texture = _target.get_meta(&"workbench_original")
		_target.remove_meta(&"workbench_original")
	if _target is AnimatedSprite2D and _original_frames != null:
		_set_frames(_target, _original_frames)
		_original_frames = null

# One decision per motion. Never put the old weapon back on a cut with no grip.
func _pair(animation: String) -> Dictionary:
	var key: String = motions.get(animation, animation)
	if _sheets.has(key):
		return _sheets[key]
	_sheets[key] = {}
	var entries: Variant = _character.get("motions")
	var entry: Variant = entries.get(key) if entries is Dictionary else null
	var extra: Variant = entry.get("weaponless") if entry is Dictionary else null
	if not extra is Dictionary or key.get_file() != key:
		return {}
	var path := _folder.path_join(key + ".png")
	var hash: Variant = extra.get("sheetSha256")
	if not hash is String or hash.length() != 64 or not hash.is_valid_hex_number(false):
		return {}
	# An exported pack keeps the imported texture but omits the source PNG.
	var original := FileAccess.file_exists(path)
	if original and FileAccess.get_sha256(path) != hash:
		return {}
	if not original and not ResourceLoader.exists(path, "Texture2D"):
		return {}
	for field in ["frameWidth", "frameHeight", "frameCount"]:
		if not _integer(entry.get(field)) or entry[field] <= 0:
			return {}
	var size := Vector2i(entry.frameWidth * entry.frameCount, entry.frameHeight)
	var pair := {}
	for part in ["body", "hand"]:
		if not extra.get(part) is String:
			return {}
		var bytes := Marshalls.base64_to_raw(extra[part])
		var image := Image.new()
		if bytes.is_empty() or image.load_png_from_buffer(bytes) != OK or image.get_size() != size:
			return {}
		if _character.get("display") == "smooth" and _target is Sprite2D:
			pair[part] = Assets.smooth_frames(image, Vector2i(entry.frameWidth, entry.frameHeight), int(entry.frameCount))
		else:
			pair[part] = ImageTexture.create_from_image(image)
	_sheets[key] = pair
	return pair

# Only edit a private copy. Other characters may share this SpriteFrames resource.
func _replace_frames(sprite: AnimatedSprite2D) -> void:
	var source := sprite.sprite_frames
	if source == null:
		return
	var copy: SpriteFrames
	for animation in source.get_animation_names():
		var pair := _pair(animation)
		if pair.is_empty():
			continue
		var entry: Dictionary = _character.motions[motions.get(animation, animation)]
		if source.get_frame_count(animation) != entry.frameCount:
			continue
		if copy == null:
			copy = source.duplicate()
		for i in range(int(entry.frameCount)):
			var frame := AtlasTexture.new()
			frame.atlas = pair.body
			frame.region = Rect2(i * entry.frameWidth, 0, entry.frameWidth, entry.frameHeight)
			copy.set_frame(animation, i, frame, source.get_frame_duration(animation, i))
	if copy != null:
		_original_frames = source
		_set_frames(sprite, copy)

func _set_frames(sprite: AnimatedSprite2D, frames: SpriteFrames) -> void:
	var animation := sprite.animation
	var frame := sprite.frame
	var progress := sprite.frame_progress
	# Replacing SpriteFrames calls stop(). Read the custom speed even during a zero speed_scale freeze.
	var playing := sprite.is_playing()
	var scale := sprite.speed_scale
	sprite.speed_scale = 1.0
	var speed := sprite.get_playing_speed()
	sprite.speed_scale = scale
	# The temporary reset to frame 0 must not trigger another hit on the restored frame.
	var blocked := sprite.is_blocking_signals()
	sprite.set_block_signals(true)
	sprite.sprite_frames = frames
	if playing:
		sprite.play(animation, speed)
	else:
		sprite.animation = animation
	sprite.set_frame_and_progress(frame, progress)
	sprite.set_block_signals(blocked)

func _process(_delta: float) -> void:
	if not is_instance_valid(_weapon) or _weapon.texture == null:
		return
	_weapon.hide()
	if is_instance_valid(_hand):
		_hand.hide()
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

func _weapon_pose(cell: int) -> void:
	if not _weapon_cuts.is_empty():
		_weapon.texture = _weapon_cuts[cell]
		cell = 0
	_weapon.region_rect = Rect2(cell * _size, 0, _size, _size)

## In the mouth: at the front of the painted picture and under it, pointing ahead. Of the motion that plays unseen only the
## swing counts, as its hand turns the weapon from how it is held; that hand's place is one on another picture.
func _bite(animation: String, frame: int) -> void:
	var motion: Variant = _character.get("motions", {}).get(motions.get(animation, animation))
	var bite := _bite_pose(motion, frame)
	if bite.is_empty():
		return
	var pose: Dictionary = bite.pose
	_weapon_pose(int(pose.cell))
	_weapon.offset = -Vector2(pose.grip[0] + 0.5, pose.grip[1] + 0.5)
	_weapon.position = _jaw
	_weapon.rotation = bite.angle
	_weapon.show_behind_parent = true
	_weapon.show()

func _bite_pose(motion: Variant, frame: int) -> Dictionary:
	var hand: Variant = motion.get("hand") if motion is Dictionary else null
	var frames: Variant = hand.get("frames") if hand is Dictionary else null
	var point: Variant = frames[frame] if frames is Array and frame < frames.size() else null
	var held: Variant = _poses.get("held")
	var pose: Variant = _poses.get(point.get("pose"), held) if point is Dictionary else held
	for one: Variant in [held, pose]:
		if not one is Dictionary or not _pixel(one.get("grip"), Vector2(_size, _size)) or not _pixel(one.get("tip"), Vector2(_size, _size)) \
				or not _integer(one.get("cell")) or one.cell < 0 or one.cell >= 4:
			return {}
	if _jaw == Vector2.INF:
		var image := _mouth.texture.get_image()
		if image.is_compressed():
			image.decompress()
		var painted := Rect2(image.get_used_rect())
		_jaw = Vector2(painted.end.x - BITE, painted.get_center().y) - Vector2(image.get_size()) / 2.0
	return {"pose": pose, "angle": -Vector2(held.tip[0] - held.grip[0], held.tip[1] - held.grip[1]).angle()}

func _place(animation: String, frame: int, rect: Rect2, flip_h: bool, flip_v: bool) -> void:
	var entries: Variant = _character.get("motions")
	if not entries is Dictionary:
		return
	var motion: Variant = entries.get(motions.get(animation, animation))
	if not motion is Dictionary:
		return
	var pair := _pair(animation)
	if _target is Sprite2D:
		if not pair.is_empty() and pair.body is Array:
			pair = {"body": pair.body[frame], "hand": pair.hand[frame]} if frame < pair.body.size() else {}
		if not pair.is_empty() and pair.body.get_size() == _target.texture.get_size():
			if _target.texture != pair.body:
				_target.set_meta(&"workbench_original", _target.texture)
				_target.texture = pair.body
		else:
			_target.remove_meta(&"workbench_original")
			pair = {}
	elif _original_frames == null or _target.sprite_frames.get_frame_count(animation) != motion.get("frameCount"):
		pair = {}
	var grip_data := _grip(motion, frame, rect.size)
	if grip_data.is_empty():
		return
	var at: Array = grip_data.at
	var grip: Array = grip_data.pose.grip
	var cell: int = int(grip_data.pose.cell)
	var layer: String = grip_data.layer
	var x: float = at[0] - grip[0]
	var y: float = at[1] - grip[1]
	if flip_h:
		x = rect.size.x - _size - x
	if flip_v:
		y = rect.size.y - _size - y
	# The child uses the same local transform as the character canvas item.
	_weapon.position = (rect.position + Vector2(x + 0.5, y + 0.5)).floor()
	_weapon_pose(int(cell))
	_weapon.flip_h = flip_h
	_weapon.flip_v = flip_v
	_weapon.self_modulate = _target.self_modulate
	_weapon.show_behind_parent = layer == "back"
	_weapon.show()
	if layer == "front" and not pair.is_empty():
		_hand.texture = pair.hand
		var cell_x := 0.0 if _hand.texture.get_width() == rect.size.x else frame * rect.size.x
		_hand.region_rect = Rect2(Vector2(cell_x, 0), rect.size)
		_hand.position = rect.position
		_hand.flip_h = flip_h
		_hand.flip_v = flip_v
		_hand.self_modulate = _target.self_modulate
		_hand.show()

func _pixel(value: Variant, bounds: Vector2) -> bool:
	return value is Array and value.size() == 2 and _integer(value[0]) and _integer(value[1]) \
		and value[0] >= 0 and value[0] < bounds.x and value[1] >= 0 and value[1] < bounds.y

func _integer(value: Variant) -> bool:
	return (value is int or value is float) and is_finite(value) and floor(value) == value


func _grip(motion: Dictionary, frame: int, size: Vector2) -> Dictionary:
	var hand: Variant = motion.get("hand")
	if not hand is Dictionary or hand.get("version") != 1:
		return {}
	var frames: Variant = hand.get("frames")
	if not frames is Array or frame >= frames.size():
		return {}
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
		return {}
	var pose: Variant = _poses.get(point.get("pose"))
	if not pose is Dictionary:
		return {}
	var at: Variant = point.get("at")
	var grip: Variant = pose.get("grip")
	var cell: Variant = pose.get("cell")
	var layer: Variant = point.get("layer")
	if not _pixel(at, size) or not _pixel(grip, Vector2(_size, _size)):
		return {}
	if not _integer(cell) or cell < 0 or cell >= 4 or layer not in ["front", "back"]:
		return {}
	var preferred_layer: Variant = _hold.get("layer")
	if not manual and preferred_layer in ["front", "back"]:
		layer = preferred_layer
	return {"at": at, "pose": pose, "layer": layer}

func equipped() -> bool:
	return is_instance_valid(_weapon) and _weapon.texture != null

# Sample the requested attack, even before this tick's sprite has been drawn.
func tip(motion: Dictionary, frame: int, size: Vector2):
	if _mouth != null:
		var bite := _bite_pose(motion, frame)
		if bite.is_empty():
			return null
		var pose: Dictionary = bite.pose
		var delta := Vector2(pose.tip[0] - pose.grip[0], pose.tip[1] - pose.grip[1])
		return _mouth.to_global(_jaw + delta.rotated(bite.angle))
	for i in range(frame, -1, -1):
		var data := _grip(motion, i, size)
		if data.is_empty():
			continue
		var pose: Dictionary = data.pose
		if not _pixel(pose.get("tip"), Vector2(_size, _size)):
			return null
		return [data.at[0] + pose.tip[0] - pose.grip[0], data.at[1] + pose.tip[1] - pose.grip[1]]
	return null
