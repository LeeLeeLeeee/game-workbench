extends SceneTree

const CharacterMotion = preload("res://character_motion.gd")
const Held = preload("res://addons/workbench_play/held.gd")
const Assets = preload("res://addons/workbench_play/assets.gd")
const Directions = preload("res://directions.gd")

var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		failures.append(name)

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _open(view: String) -> Node2D:
	var preview := load("res://%s/preview.tscn" % view).instantiate() as Node2D
	root.add_child(preview)
	return preview

func _check_room(view: String) -> void:
	var preview := _open(view)
	var sprite := preview.get("player") as Sprite2D
	var pictures: CharacterMotion = preview.get("character_motion")
	var life: Node = preview.get("life")
	var start := sprite.position
	var base := sprite.texture
	await _frames(3)
	_check(sprite.texture == base and not sprite.flip_h, view + " starts with the placed base picture")
	var second_key := KEY_DOWN if view == "quarter" else KEY_NONE
	_key(KEY_LEFT, true)
	if second_key != KEY_NONE:
		_key(second_key, true)
	await _frames(6)
	_check(sprite.position != start and pictures.motion == ("뛰기" if view == "side" else "걷기"), view + " walks")
	_check(sprite.flip_h and sprite.offset.x == -10, view + " mirrors around the feet")
	var expected_y := {"quarter": -13, "top-down": -11, "side": -16}
	_check(sprite.offset.y == expected_y[view], view + " aligns its feet")
	_check(sprite.region_rect.position.x == 16, view + " advances the walking frame")
	_key(KEY_LEFT, false)
	if second_key != KEY_NONE:
		_key(second_key, false)
	if view == "top-down" or view == "quarter":
		_key(KEY_UP, true)
		if view == "quarter":
			_key(KEY_RIGHT, true)
		await _frames(5)
		_check(pictures.motion == ("위걷기" if view == "top-down" else "대각걷기") and not sprite.flip_h,
			view + " chooses its original direction")
		_key(KEY_RIGHT, false)
		if view == "quarter":
			_key(KEY_LEFT, true)
			await _frames(3)
			_check(pictures.motion == "대각걷기" and sprite.flip_h, "northwest mirrors the northeast walk")
			_key(KEY_LEFT, false)
		_key(KEY_UP, false)
	else:
		_key(KEY_SPACE, true)
		await _frames(4)
		_check(pictures.motion == "뛰기", view + " jumps")
		_key(KEY_SPACE, false)
		await _frames(65)
	await _frames(3)
	_check(sprite.texture.get_width() == 16, view + " restores base at rest")
	if view == "top-down":
		var asset := Assets.read("res://top-down/asset.json")
		_check(Directions.ground_y(Assets.motion(asset, "베기", 10.0)) == 10, "the add-on's motion reader keeps the foot row")
		pictures.report_state("attack", Vector2.RIGHT, "베기", 0)
		_check(sprite.offset.y == -10 and sprite.frame == 0, "the planned strike plants the foot with the sword tip below it")
		pictures.report_state("attack", Vector2.RIGHT, "베기", 1)
		_check(sprite.offset.y == -10 and sprite.frame == 1, "the airborne cut keeps the same foot row")
		pictures.finish_attack()
		pictures.report_state("attack", Vector2.RIGHT, "쏘기", 0)
		_check(sprite.offset.y == -16, "the old sheet still uses the base picture's bottom")
		pictures.finish_attack()

	var back := view == "quarter"
	_check(life.hit(1) and pictures.motion == ("대각맞음" if back else "맞음"), view + " shows hit")
	if back:
		_check(sprite.flip_h, "northwest mirrors the northeast hit")
	await _frames(7)
	_check(sprite.region_rect.position.x == (16 if back else 20) and sprite.self_modulate.a == 1.0, view + " plays hit in place")
	_check(not life.hit(1) and life.hp == 4, view + " keeps its existing invulnerability")
	await _frames(65)
	_check(life.hit(5) and life.down and pictures.motion == "쓰러짐", view + " shows defeat")
	await _frames(25)
	_check(sprite.region_rect.position.x == 16 and pictures.motion == "쓰러짐", view + " holds final defeat frame")
	preview.free()

func _check_missing() -> void:
	var preview := _open("missing")
	var sprite := preview.get("player") as Sprite2D
	var life: Node = preview.get("life")
	var start := sprite.position
	var base := sprite.texture
	_check(sprite.offset.y == -10, "initial picture uses the rig foot row before its saved anchor")
	_key(KEY_RIGHT, true)
	await _frames(5)
	_key(KEY_RIGHT, false)
	_check(sprite.position.x > start.x and sprite.texture == base, "missing walk preserves movement and picture")
	_check(sprite.offset.y == -10, "first move keeps the same foot row")
	life.hit(1)
	await _frames(8)
	_check(is_equal_approx(sprite.self_modulate.a, 0.3), "missing hit blinks")
	await _frames(65)
	life.hit(5)
	_check(is_equal_approx(sprite.self_modulate.a, 0.45) and sprite.texture == base, "missing defeat fades")
	preview.free()

func _check_missing_side_defeat() -> void:
	var preview := _open("missing-side")
	var sprite := preview.get("player") as Sprite2D
	var life: Node = preview.get("life")
	_key(KEY_LEFT, true)
	await _frames(5)
	_key(KEY_LEFT, false)
	var texture := sprite.texture
	var cut := sprite.region_rect
	var offset := sprite.offset
	_check(cut.position.x == 16 and sprite.flip_h, "side defeat starts on a mirrored moving frame")
	life.hit(5)
	await _frames(16)
	_check(sprite.texture == texture and sprite.region_rect == cut and sprite.offset == offset
		and sprite.flip_h and is_equal_approx(sprite.self_modulate.a, 0.45), "missing side defeat fades the current frame")
	preview.free()

## Every motion on show, in order, over the next frames.
func _shown(pictures: CharacterMotion, count: int) -> Array[String]:
	var seen: Array[String] = []
	for i in count:
		await process_frame
		if seen.is_empty() or seen.back() != pictures.motion:
			seen.append(pictures.motion)
	return seen

func _check_jump() -> void:
	var preview := _open("jump")
	var sprite := preview.get("player") as Sprite2D
	var pictures: CharacterMotion = preview.get("character_motion")
	var body: Node = preview.get("side_body")
	var seen := await _shown(pictures, 5)
	_check(seen == [""], "standing at the start is no landing: %s" % [seen])
	_key(KEY_SPACE, true)
	seen = await _shown(pictures, 70)
	_key(KEY_SPACE, false)
	_check(seen == ["", "점프", "착지", ""] or seen == ["점프", "착지", ""], "jumps and lands once: %s" % [seen])
	sprite.position.y -= 40
	_key(KEY_LEFT, true)
	seen = await _shown(pictures, 60)
	_key(KEY_LEFT, false)
	_check(seen.slice(-3) == ["뛰기", "착지", "뛰기"] and not "점프" in seen and seen.count("착지") == 1 and sprite.flip_h,
		"falls without having jumped, lands once and runs on: %s" % [seen])
	await _frames(3)
	# A hit in the air stays on show through the landing, and no landing follows it.
	sprite.position.y -= 8
	body.velocity = Vector2.ZERO
	await _frames(2)
	preview.get("life").hit(1)
	seen = await _shown(pictures, 40)
	_check(seen == ["맞음", ""], "a hit in the air wins over the landing: %s" % [seen])
	# Jumping again cuts the landing short.
	sprite.position.y -= 8
	seen = await _shown(pictures, 12)
	_check(seen.back() == "착지", "lands from a short drop: %s" % [seen])
	_key(KEY_SPACE, true)
	seen = await _shown(pictures, 4)
	_key(KEY_SPACE, false)
	_check(seen.back() == "점프", "jumps out of a landing: %s" % [seen])
	await _frames(2)
	preview.free()
	# With a picture of its own for falling: only when it did not jump, and not on the way down from a jump.
	preview = _open("fall")
	pictures = preview.get("character_motion")
	await _frames(3)
	preview.get("player").position.y -= 40
	seen = await _shown(pictures, 60)
	_check(seen.slice(-3) == ["떨어지기", "착지", ""] and not "점프" in seen, "falls with its own picture: %s" % [seen])
	_key(KEY_SPACE, true)
	seen = await _shown(pictures, 70)
	_key(KEY_SPACE, false)
	_check(seen.slice(-3) == ["점프", "착지", ""] and not "떨어지기" in seen, "comes down from a jump with the jump: %s" % [seen])
	await _frames(2)
	preview.free()

func _check_skill_during_hit(view: String, left := false) -> void:
	var preview := _open(view)
	var sprite := preview.get("player") as Sprite2D
	var pictures: CharacterMotion = preview.get("character_motion")
	var fight: Node = preview.get("fight")
	var play: Node2D = fight.get("player_play")
	if play == null:
		_check(false, view + " configures the hero's skill")
		preview.free()
		return
	play.set_physics_process(false)
	var points: Array[Vector2] = []
	play.effect_requested.connect(func(_id, at, _event): points.append(at))
	var reach := -100 if left else 100
	var aim := sprite.global_position + Vector2(reach, reach if view == "quarter" else 0)
	var input := {"aimX": aim.x, "aimY": aim.y, "dx": 0, "dy": 0, "fire": true}
	play.step_check(input)
	input.fire = false
	var attack_name := "방향휘두르기" if view == "top-down" or left else "휘두르기"
	_check(pictures.motion == attack_name and sprite.hframes == 2 and sprite.frame == 0 and sprite.flip_h == left, view + " starts the skill facing the cast direction")
	preview.get("life").hit(1)
	_check(pictures.motion == "맞음" and not sprite.flip_h, view + " shows a hit during the skill")
	_key(KEY_LEFT, true)
	if view == "quarter":
		_key(KEY_DOWN, true)
	await _frames(5)
	_key(KEY_LEFT, false)
	_key(KEY_DOWN, false)
	if view == "side":
		_check(pictures.motion == "맞음" and sprite.flip_h and sprite.offset == Vector2(-12, -9), "side hit, two columns wider on each side, turns about the feet")
	for i in 35:
		play.step_check(input)
	var tip := {"side": Vector2(-7.5, -6.5), "top-down": Vector2(5.5, -10.5), "quarter": Vector2(5.5 if left else 7.5, -9.5)}
	_check(points.size() == 1 and points[0].is_equal_approx(sprite.to_global(Vector2(-tip[view].x, tip[view].y) if left else tip[view])), view + " keeps the attack's weapon cue during the hit")
	_check(pictures.motion == "맞음" and sprite.hframes == 1, view + " keeps showing the hit after the skill frame changes")
	await _frames(13)
	_check(pictures.motion == attack_name and sprite.hframes == 2 and sprite.frame == 1
		and sprite.flip_h == (left or view == "side"), view + " restores the latest skill frame without a new signal")
	if left:
		var held := Held.new()
		preview.add_child(held)
		held.setup(sprite, "res://%s/asset.json" % view, "")
		held._weapon.texture = ImageTexture.create_from_image(Image.create_empty(16, 4, false, Image.FORMAT_RGBA8))
		held._size = 4
		held._poses = {"side": {"grip": [2, 1], "cell": 0}}
		held._process(0)
		_check(held._weapon.visible and held._weapon.flip_h and held._weapon.position == Vector2(-7, -11 if view == "quarter" else -12),
			view + " held item follows the mirrored hand point and grip on the second cut")
	for i in 1800:
		play.step_check(input)
	await _frames(3)
	_check(sprite.texture.get_width() == 16 and sprite.flip_h, view + " returns to the last movement direction")
	preview.free()

func _settings(names: Dictionary) -> void:
	var file := FileAccess.open("res://workbench-character-motions.json", FileAccess.WRITE)
	file.store_string(JSON.stringify({"version": 1, "names": names}))
	file.close()

func _check_opt_in() -> void:
	_settings({"move": "  달리기 \t", "hit": "비틀림"})
	var preview := _open("side")
	_key(KEY_RIGHT, true)
	await _frames(5)
	_key(KEY_RIGHT, false)
	var room_pictures: CharacterMotion = preview.get("character_motion")
	_check(room_pictures.motion == "달리기", "room reads the saved walking name")
	preview.free()

	var sprite := Sprite2D.new()
	sprite.texture = ImageTexture.create_from_image(Image.load_from_file("res://side/기준그림.png"))
	sprite.offset = Vector2(2, -8)
	root.add_child(sprite)
	var original := sprite.get_rect()
	var pictures := CharacterMotion.new()
	root.add_child(pictures)
	pictures.setup(sprite, "res://side/asset.json", {"side": true})
	await _frames(2)
	_check(sprite.get_rect() == original, "the opted-in centered sprite keeps its base offset")
	_check(pictures.report_state("attack", Vector2.LEFT) and pictures.motion == "쏘기" and sprite.flip_h,
		"an attack without its own picture plays the default")
	_check(pictures.report_state("attack", Vector2.RIGHT, "휘두르기", 1)
		and pictures.motion == "휘두르기" and sprite.hframes == 2 and sprite.frame == 1, "a skill drives its own picture and frame")
	pictures.finish_attack()
	_check(sprite.get_rect() == original, "the skill can release the sprite")
	_check(pictures.report_state("hit") and pictures.motion == "비틀림", "saved name is used on a hit")
	_check(not pictures.report_state("attack") and pictures.motion == "비틀림", "a hit takes precedence over an attack")
	_check(pictures.report_state("attack", Vector2.RIGHT, "휘두르기", 1), "skill frame is accepted while hit")
	pictures.finish_attack()
	pictures._process(0.3)
	_check(sprite.get_rect() == original and pictures.motion.is_empty(), "a skill finished during a hit stays finished")

	pictures.report_state("move", Vector2.RIGHT)
	pictures._process(0.05)
	var old_walk: Texture2D = pictures._pick("걷기", Vector2.RIGHT).texture
	_check(pictures.report_state("defeat") and pictures.motion == "쓰러짐", "first asset is defeated")
	_settings({"move": " \t ", "attack": " \n "})
	var next := Sprite2D.new()
	next.texture = ImageTexture.create_from_image(Image.load_from_file("res://top-down/기준그림.png"))
	root.add_child(next)
	pictures.setup(next, "res://top-down/asset.json")
	pictures._process(0.05)
	_check(pictures.motion.is_empty(), "setup resets defeated and movement states")
	_check(pictures._pick("걷기", Vector2.ZERO).texture != old_walk, "setup clears cached choices for the previous asset")
	pictures.report_state("move", Vector2.DOWN)
	pictures._process(0.01)
	_check(pictures.motion == "걷기" and next.region_rect.position.x == 0 and next.texture != old_walk,
		"setup resets names, timings and sheets, and blank names use defaults")
	_check(pictures.report_state("attack") and pictures.motion == "쏘기", "blank attack name uses its default")
	_check(pictures.report_state("hit") and pictures.motion == "맞음", "an omitted name clears the previous override")
	pictures.free()
	sprite.free()
	next.free()

func _check_direction_cache() -> void:
	var preview := _open("top-down")
	var pictures: CharacterMotion = preview.get("character_motion")
	var before := pictures._choices.size()
	var right_fallback := pictures._pick("휘두르기", Vector2(0.1, -1))
	var left_fallback := pictures._pick("휘두르기", Vector2(-0.1, -1))
	_check(not right_fallback.flip and left_fallback.flip, "missing north pictures keep their horizontal fallback")
	_check(pictures._pick("없는동작", Vector2.UP).is_empty(), "missing motions have no sheet")
	var count := pictures._choices.size()
	_check(count == before + 3, "caches both fallback flips and missing motions")
	for i in range(1, 30):
		pictures._pick("휘두르기", Vector2(i / 100.0, -1))
		pictures._pick("없는동작", Vector2(0, -i))
	_check(pictures._choices.size() == count, "reuses cached choices across angles in the same sector")
	preview.free()

func _check_idle_use() -> void:
	var path := "res://top-down/asset.json"
	var asset := Assets.read(path)
	asset.motions["idle"] = asset.motions["기준그림"]
	asset.motions["기준그림-e"] = asset.motions["동쪽기준"]
	FileAccess.open(path, FileAccess.WRITE).store_string(JSON.stringify(asset))
	DirAccess.copy_absolute("res://top-down/기준그림.png", "res://top-down/idle.png")
	DirAccess.copy_absolute("res://top-down/동쪽기준.png", "res://top-down/기준그림-e.png")
	_settings({"move": "idle", "attack": "idle"})
	var sprite := Sprite2D.new()
	sprite.texture = ImageTexture.create_from_image(Image.load_from_file("res://top-down/기준그림.png"))
	root.add_child(sprite)
	var pictures := CharacterMotion.new()
	root.add_child(pictures)
	pictures.setup(sprite, path)
	pictures.report_state("idle", Vector2.RIGHT)
	pictures._process(0.05)
	_check(pictures.motion == "기준그림-e", "idle uses the east basis")
	pictures.report_state("move", Vector2.RIGHT)
	pictures._process(0.05)
	_check(pictures.motion == "idle", "movement reusing the idle name keeps the motion")
	_check(pictures.report_state("attack", Vector2.RIGHT) and pictures.motion == "idle",
		"attack reusing the idle name keeps the motion")
	pictures.free()
	sprite.free()

func _check_aixel_names() -> void:
	var path := "res://top-down/asset.json"
	var asset := Assets.read(path)
	for names: Array in [["맞음", "맞기"], ["쓰러짐", "쓰러지기"]]:
		asset.motions[names[1]] = asset.motions[names[0]]
		DirAccess.copy_absolute("res://top-down/%s.png" % names[0], "res://top-down/%s.png" % names[1])
	FileAccess.open(path, FileAccess.WRITE).store_string(JSON.stringify(asset))
	_settings({})
	_check_reactions(path, "맞음", "쓰러짐", "the default names come before aixel's")
	asset.motions.erase("맞음")
	asset.motions.erase("쓰러짐")
	FileAccess.open(path, FileAccess.WRITE).store_string(JSON.stringify(asset))
	_check_reactions(path, "맞기", "쓰러지기", "aixel's names stand in for the default ones")
	_settings({"hit": "비틀림", "defeat": "없는동작"})
	_check_reactions(path, "비틀림", "", "a name the person chose is not replaced")

func _check_reactions(path: String, hit: String, defeat: String, name: String) -> void:
	var sprite := Sprite2D.new()
	sprite.texture = ImageTexture.create_from_image(Image.load_from_file("res://top-down/기준그림.png"))
	root.add_child(sprite)
	var pictures := CharacterMotion.new()
	root.add_child(pictures)
	pictures.setup(sprite, path)
	_check(pictures.report_state("hit") and pictures.motion == hit, name + " (hit)")
	_check(pictures.report_state("defeat") == (defeat != "") and (defeat == "" or pictures.motion == defeat), name + " (defeat)")
	pictures.free()
	sprite.free()

func _check_smooth_cuts() -> void:
	var sheet := Image.create(32, 16, false, Image.FORMAT_RGBA8)
	sheet.fill(Color.RED)
	sheet.fill_rect(Rect2i(16, 0, 16, 16), Color.GREEN)
	var cuts := Assets.smooth_frames(sheet, Vector2i(16, 16), 2)
	for i in 2:
		var image := cuts[i].get_image()
		_check(image.has_mipmaps(), "smooth cut has smaller levels")
		var data := image.get_data()
		_check(data.decode_u32(data.size() - 4) == [0xff0000ff, 0xff00ff00][i], "1px mip excludes adjacent cut")

## Several of one big character: its sheet is cut once, while the room opens, and let go with the last of them.
func _check_shared_cuts() -> void:
	DirAccess.make_dir_absolute("res://smooth")
	Image.create(16, 16, false, Image.FORMAT_RGBA8).save_png("res://smooth/기준그림.png")
	Image.create(32, 16, false, Image.FORMAT_RGBA8).save_png("res://smooth/걷기.png")
	var file := FileAccess.open("res://smooth/asset.json", FileAccess.WRITE)
	file.store_string(JSON.stringify({"display": "smooth", "motions": {"기준그림": {"frameWidth": 16, "frameHeight": 16, "frameCount": 1},
		"걷기": {"frameWidth": 16, "frameHeight": 16, "frameCount": 2, "durations": [100, 100]}}}))
	file.close()
	var shown: Array[Texture2D] = []
	var kept: WeakRef
	for i in 2:
		var sprite := Sprite2D.new()
		sprite.texture = ImageTexture.create_from_image(Image.create(16, 16, false, Image.FORMAT_RGBA8))
		root.add_child(sprite)
		var pictures := CharacterMotion.new()
		sprite.add_child(pictures)
		pictures.setup(sprite, "res://smooth/asset.json", {"side": true})
		pictures.warm([])
		_check(pictures._sheets.has("걷기"), "smooth walk is ready before the first step")
		pictures.report_state("move", Vector2.RIGHT)
		pictures._process(0.0)
		shown.append(sprite.texture)
	_check(shown[0].get_width() == 16 and shown[0] == shown[1], "same smooth characters share their cuts")
	kept = weakref(shown[0])
	shown.clear()
	for sprite in root.get_children().filter(func(node: Node) -> bool: return node is Sprite2D):
		sprite.free()
	_check(kept.get_ref() == null, "smooth cuts are let go with the last character")

func _run() -> void:
	_check_smooth_cuts()
	_check_shared_cuts()
	for view in ["top-down", "quarter", "side"]:
		await _check_room(view)
		await _check_skill_during_hit(view)
	await _check_skill_during_hit("top-down", true)
	await _check_skill_during_hit("quarter", true)
	await _check_missing()
	await _check_missing_side_defeat()
	await _check_jump()
	_check_direction_cache()
	await _check_opt_in()
	_check_idle_use()
	_check_aixel_names()
	if not failures.is_empty():
		printerr(failures)
		quit(1)
		return
	print("CHARACTER_MOTION_OK")
	quit()
