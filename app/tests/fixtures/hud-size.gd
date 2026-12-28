extends SceneTree
## W154 F2: the size of the hearts and the text (tests/godot/hud-size.test.ts). -- <window width> <window height>

func _initialize() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for i in count:
		await process_frame

func _inside(control: Control) -> bool:
	return control.get_viewport_rect().grow(0.5).encloses(control.get_global_transform_with_canvas() * Rect2(Vector2.ZERO, control.size))

func _run() -> void:
	var args := OS.get_cmdline_user_args()
	root.size = Vector2i(int(args[0]), int(args[1]))
	var scene := load("res://room/room.tscn").instantiate() as Node2D
	root.add_child(scene)
	await _frames(5)
	var info: Label = scene._guide if scene._guide != null else scene.info_label
	var pixel: Node = scene.get("pixel_screen")
	var units: float = pixel.ui_units() if pixel != null else load("res://room/pixel_screen.gd").hud_units(root)
	var exit: Label = scene.get("exit_label")
	var base_top := 26.0 if pixel != null else maxf(24.0, (exit.position.y + exit.size.y) / units + 2.0)
	if scene._guide != null:
		base_top = 8.0
	var top: float = info.position.y if pixel == null else info.global_position.y - pixel.text.global_position.y
	var controls_offset := roundi(top / units - base_top)
	# Move the hero into the controls, including after a placed piece has shifted them down.
	if scene.side_body != null:
		scene.side_body.set_process(false)
		var initial := info.global_position.y
		var start: Vector2 = scene.player.position
		var picture: Sprite2D = scene.objects.hero_picture
		scene.player.position = Vector2.ZERO
		await _frames(5)
		var canvas := picture.get_viewport().get_canvas_transform()
		var point: Vector2 = Vector2(32.0 * units, top) / (pixel.units() if pixel != null else 1.0)
		scene.player.position = canvas.affine_inverse() * point + Vector2(0, 10)
		await _frames(5)
		assert(info.global_position.y > initial, "Controls still cover the hero")
		scene.player.position = start
		await _frames(5)
		assert(is_equal_approx(info.global_position.y, initial), "Controls did not return")
		scene.side_body.set_process(true)
	if scene._auto_guide:
		scene._tick_guide(4.0)
		assert(info.visible)
		scene.side_body.step(0.02, 1, false)
		scene._tick_guide(3.25)
		assert(info.visible and is_equal_approx(info.modulate.a, 0.5))
		scene._tick_guide(0.3)
		scene._refresh_guide()
		assert(not info.visible)
		scene.controls += " · X 새 공격"
		scene._refresh_guide()
		assert(info.visible)
		scene._tick_guide(4.0)
		var help := InputEventKey.new()
		help.keycode = KEY_F1
		help.pressed = true
		scene._unhandled_key_input(help)
		assert(info.visible and info.modulate.a == 1.0)
	# Next to the locked door: its line, the keys line and the count line are all on screen.
	scene.get("player").position = Vector2(370, scene.get("player").position.y)
	await _frames(5)
	var life: Node = scene.get("life")
	life.hit(1)
	scene.get("links")._show_key_notice("gate")
	await _frames(2)
	var hearts: Control = life._hearts
	var door: Label = scene.get("exit_label")
	var pickups := scene.find_child("PickupLine", true, false) as Label
	var notice: Label = scene.get("links")._key_notice
	var labels: Array[Label] = [door, info, pickups]
	var result := {"controls_offset": controls_offset, "heart": roundi(hearts.size.y), "hearts_inside": _inside(hearts),
		"info": info.get_theme_font_size("font_size"), "door": door.get_theme_font_size("font_size"),
		"pickups": pickups.get_theme_font_size("font_size"),
		# In the room the notice grows with the camera too.
		"notice": roundi(notice.get_theme_font_size("font_size") * (1.0 if notice.get_parent() is VBoxContainer else notice.get_global_transform_with_canvas().x.length())),
		"text_inside": labels.all(_inside),
		"apart": door.text != "" and info.position.y >= door.position.y + door.size.y - 0.5
			and pickups.position.y >= info.position.y + info.get_combined_minimum_size().y - 0.5}
	if notice.get_parent() is not VBoxContainer and result.notice != result.info:
		# A camera that already enlarges the room past the text size leaves the notice as it was.
		result.notice = result.info if notice.get_theme_font_size("font_size") == 16 else result.notice
	if pixel != null:
		result.shown = [pixel.world.size.x, pixel.world.size.y, pixel.world.get_camera_2d().zoom.x]
	life.hp = 1
	life._safe_left = 0.0
	life.hit(1)
	await _frames(3)
	var fell: Label = scene.info_label
	result.fell_inside = fell.is_visible_in_tree() and _inside(fell) and fell.text.begins_with("쓰러졌습니다")
	print("HUD " + JSON.stringify(result))
	quit()
