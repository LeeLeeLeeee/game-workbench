extends SceneTree
# Answers with what screen_feel.gd makes of the same fight as the app, and in a window draws it (screen-feel.test.ts).
const Play = preload("res://addons/workbench_play/workbench_play.gd")
const Feel = preload("res://addons/workbench_play/screen_feel.gd")

func _initialize():
	run.call_deferred()

func run():
	var input: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://input.json"))
	var headless := DisplayServer.get_name() == "headless"
	var out: Variant = {"fights": input.fights.map(fight), "key": await key()} if headless else await pictures()
	var file := FileAccess.open("res://output.json", FileAccess.WRITE)
	file.store_string(JSON.stringify(out, "", false, true))
	file.close()
	quit()

func start(view: Node, skill: String) -> Node2D:
	var play := Play.new()
	var attacker := Sprite2D.new()
	view.add_child(attacker)
	attacker.position = Vector2(100, 146)
	view.add_child(play)
	play.terrain_mask = 0
	if not play.configure(attacker, skill, "res://hero.json"): quit(1)
	for i in 2:
		var target := Sprite2D.new()
		view.add_child(target)
		target.position = Vector2(140 + i * 10, 146)
		target.texture = ImageTexture.create_from_image(block(Vector2i(8, 8), Color.RED))
		play.add_target("AB"[i], target, "res://hero.json", 9999, {"resistance": 100})
	return play

func block(size: Vector2i, color: Color) -> Image:
	var image := Image.create_empty(size.x, size.y, false, Image.FORMAT_RGBA8)
	image.fill(color)
	return image

func tap(code: Key) -> void:
	for down in [true, false]:
		var event := InputEventKey.new()
		event.physical_keycode = code
		event.pressed = down
		Input.parse_input_event(event)
		for i in 3: await process_frame

## F2 changes and keeps the player's choice, also while the game is paused. A file that cannot be read counts as off.
func key() -> Array:
	var view := SubViewport.new()
	root.add_child(view)
	var play := start(view, "res://saved.json")
	var feel := Feel.of(view)
	for i in 3: await process_frame
	var seen := [play.screen_hint(), Feel.less]
	paused = true
	await tap(KEY_F2)
	paused = false
	seen.append_array([Feel.less, Feel._read_less(), feel._notice.text, feel._notice.visible])
	var file := FileAccess.open(Feel.LESS_FILE, FileAccess.WRITE)
	file.store_string("[screen]\nless_motion=\"yes\"\n")
	file.close()
	seen.append(Feel._read_less())
	file = FileAccess.open(Feel.LESS_FILE, FileAccess.WRITE)
	file.store_string("not a settings file [[[ = ")
	file.close()
	seen.append(Feel._read_less())
	await tap(KEY_F2)
	seen.append_array([Feel.less, Feel._read_less()])
	InputMap.add_action("map")
	var own := InputEventKey.new()
	own.keycode = KEY_F2
	InputMap.action_add_event("map", own)
	await tap(KEY_F2)
	seen.append_array([Feel.less, play.screen_hint()])
	DirAccess.remove_absolute(ProjectSettings.globalize_path(Feel.LESS_FILE))
	return seen

func tint(color: Color) -> Array:
	return [color.a, color.to_html(false) if color.a > 0.0 else ""]

func fight(entry: Dictionary) -> Array:
	var view := SubViewport.new()
	root.add_child(view)
	var play := start(view, "res://" + entry.skill)
	play.set_physics_process(false)
	var feel := Feel.of(view)
	feel.set_physics_process(false)
	var rows := []
	for time in int(entry.ms):
		play.step_check({"aimX": 200, "aimY": 146, "dx": 0, "dy": 0, "fire": entry.presses.has(float(time))})
		feel._clock = play.state.time
		play._tell_screen()
		var own: Array = feel._plays[0].entries if not feel._plays.is_empty() else []
		var at: int = play.state.time
		var by: Vector2i = Feel.shake_at(own, at, play.skill.staging).by
		var tints: Array = [null, "A", "B"].map(func(id): return tint(Feel.flash_at(own, at, id, play.skill.staging, play.combat)))
		rows.append([by.x, by.y, Feel.white_at(own, at, play.skill.staging)] + tints)
	return rows

## Stripes of the world move, and a HUD does not.
func pictures() -> Dictionary:
	var view := SubViewport.new()
	view.size = Vector2i(240, 200)
	view.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(view)
	var ground := Sprite2D.new()
	var paint := block(Vector2i(240, 200), Color.BLACK)
	for y in 200:
		for x in 240: paint.set_pixel(x, y, Color8(x, y, 100))
	ground.texture = ImageTexture.create_from_image(paint)
	ground.centered = false
	view.add_child(ground)
	var hud := CanvasLayer.new()
	var heart := ColorRect.new()
	heart.color = Color.GREEN
	heart.position = Vector2(4, 4)
	heart.size = Vector2(10, 10)
	hud.add_child(heart)
	view.add_child(hud)
	var play := start(view, "res://picture.json")
	play.set_physics_process(false)
	var feel := Feel.of(view)
	await process_frame
	var event := {"kind": "hit", "time": 0, "targetId": "A"}
	play.set_physics_process(true)
	play._core = null # Stands still, so each picture is of the time asked for.
	var out := {}
	for time: int in [0, 4, 30, 300]:
		play.state.time = time
		var target: Node2D = play._targets.A.node
		feel._plays.assign([{"play": play, "shift": 0.0, "entries": [{"event": event, "sprite": target, "flash": true, "white": true}]}])
		await process_frame
		await RenderingServer.frame_post_draw
		var seen := view.get_texture().get_image()
		var spot := func(x: int, y: int) -> String: return seen.get_pixel(x, y).to_html(false)
		out[str(time)] = {"ground": spot.call(60, 60), "corner": spot.call(0, 199), "end": spot.call(239, 0), "heart": spot.call(5, 5), "beside": spot.call(20, 5),
			"by": var_to_str(Feel.shake_at(feel._plays[0].entries, time, play.skill.staging).by), "body": spot.call(140, 146)}
	Feel.less = true
	play.state.time = 4
	await process_frame
	await RenderingServer.frame_post_draw
	out.less = {"ground": view.get_texture().get_image().get_pixel(60, 60).to_html(false), "body": view.get_texture().get_image().get_pixel(140, 146).to_html(false)}
	Feel.less = false
	paused = true
	await process_frame
	await RenderingServer.frame_post_draw
	out.paused = view.get_texture().get_image().get_pixel(60, 60).to_html(false)
	return out
