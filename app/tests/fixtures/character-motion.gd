extends SceneTree

const CharacterMotion = preload("res://character_motion.gd")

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
	var second_key := KEY_DOWN if view == "quarter" else KEY_NONE
	_key(KEY_LEFT, true)
	if second_key != KEY_NONE:
		_key(second_key, true)
	await _frames(6)
	_check(sprite.position != start and pictures.motion == "걷기", view + " walks")
	_check(sprite.flip_h and sprite.offset.x == -10, view + " mirrors around the feet")
	_check(sprite.offset.y == (-13 if view == "quarter" else -11), view + " aligns its feet")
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
		_key(KEY_UP, false)
		_key(KEY_RIGHT, false)
	else:
		_key(KEY_SPACE, true)
		await _frames(4)
		_check(pictures.motion == "뛰기", view + " jumps")
		_key(KEY_SPACE, false)
		await _frames(65)
	await _frames(3)
	_check(sprite.texture.get_width() == 16, view + " restores base at rest")

	_check(life.hit(1) and pictures.motion == "맞음", view + " shows hit")
	await _frames(7)
	_check(sprite.region_rect.position.x == 16 and sprite.self_modulate.a == 1.0, view + " plays hit in place")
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
	_key(KEY_RIGHT, true)
	await _frames(5)
	_key(KEY_RIGHT, false)
	_check(sprite.position.x > start.x and sprite.texture == base, "missing walk preserves movement and picture")
	life.hit(1)
	await _frames(8)
	_check(is_equal_approx(sprite.self_modulate.a, 0.3), "missing hit blinks")
	await _frames(65)
	life.hit(5)
	_check(is_equal_approx(sprite.self_modulate.a, 0.45) and sprite.texture == base, "missing defeat fades")
	preview.free()

func _check_opt_in() -> void:
	var file := FileAccess.open("res://workbench-character-motions.json", FileAccess.WRITE)
	file.store_string('{"version": 1, "names": {"move": "달리기", "hit": "비틀림"}}')
	file.close()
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
	pictures.free()
	sprite.free()

func _run() -> void:
	for view in ["top-down", "quarter", "side"]:
		await _check_room(view)
	await _check_missing()
	await _check_opt_in()
	if not failures.is_empty():
		printerr(failures)
		quit(1)
		return
	print("CHARACTER_MOTION_OK")
	quit()
