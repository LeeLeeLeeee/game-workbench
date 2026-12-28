extends SceneTree

const ROOM := "res://generated/rooms/a/published.tscn"
const Feel = preload("res://addons/workbench_play/screen_feel.gd")

func _initialize() -> void:
	_run.call_deferred()

func _press(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.keycode = code
	event.physical_keycode = code
	event.pressed = down
	root.push_input(event, true)

func _key(code: Key) -> void:
	_press(code, true)
	_press(code, false)

func _click(at: Vector2, down: bool) -> void:
	var event := InputEventMouseButton.new()
	event.position = at
	event.button_index = MOUSE_BUTTON_LEFT
	event.pressed = down
	root.push_input(event, true)

func _run() -> void:
	var report := {}
	change_scene_to_file(ROOM)
	await scene_changed
	_key(KEY_ESCAPE)
	report.old = not paused and not current_scene.has_node("ScreenMenu")
	var layout := FileAccess.open("res://workbench-screen.json", FileAccess.WRITE)
	layout.store_string('{"version":1,"pause":true}')
	layout.close()
	AudioServer.set_bus_volume_db(0, -9)
	reload_current_scene()
	await scene_changed
	var room := current_scene
	var menu := room.get_node("ScreenMenu")
	var menu_script: Script = menu.get_script()
	InputMap.add_action("ui_quit_room")
	var escape := InputEventKey.new()
	escape.keycode = KEY_ESCAPE
	InputMap.action_add_event("ui_quit_room", escape)
	_key(KEY_ESCAPE)
	report.reserved = not paused
	InputMap.erase_action("ui_quit_room")
	paused = true
	_key(KEY_ESCAPE)
	report.busy = paused and not menu.visible
	paused = false
	room.life.down = true
	_key(KEY_ESCAPE)
	report.down = not paused
	room.life.down = false
	room.ending.won = true
	_key(KEY_ESCAPE)
	report.ending = not paused
	room.ending.won = false
	_key(KEY_ESCAPE)
	report.frozen = paused and menu.visible and not room.can_process()
	_key(KEY_UP)
	_key(KEY_ENTER)
	_key(KEY_DOWN)
	var before := Feel.less
	_key(KEY_Z)
	var bar: Rect2 = menu._bar()
	_click(bar.position, true)
	report.mute = AudioServer.get_bus_effect(0, 0).volume_db == -INF
	var move := InputEventMouseMotion.new()
	move.position = bar.get_center()
	root.push_input(move, true)
	_click(move.position, false)
	report.mouse = menu._selected == 0 and menu._volume == 5
	_key(KEY_RIGHT)
	var file := ConfigFile.new()
	file.load(Feel.LESS_FILE)
	report.saved = file.get_value("audio", "volume") == 60 and file.get_value("screen", "less_motion") == (not before)
	var effect := AudioServer.get_bus_effect(0, 0) as AudioEffectAmplify
	report.master = is_equal_approx(effect.volume_db, linear_to_db(0.6)) and not AudioServer.is_bus_mute(0) and AudioServer.get_bus_volume_db(0) == -9
	_key(KEY_ESCAPE)
	report.back = paused and not menu._settings and menu._selected == 2
	_key(KEY_DOWN)
	_key(KEY_SPACE)
	report.resumed = not paused and not menu.visible
	_key(KEY_ESCAPE)
	_key(KEY_DOWN)
	_key(KEY_ENTER)
	await process_frame
	await process_frame
	report.restarted = not is_instance_valid(room) and not paused
	report.restored = current_scene.get_node("ScreenMenu")._volume == 6 and AudioServer.get_bus_effect_count(0) == 1
	# A key still down when the menu closes waits, or the hero would jump.
	menu = current_scene.get_node("ScreenMenu")
	_key(KEY_ESCAPE)
	_press(KEY_UP, true)
	_key(KEY_DOWN)
	_key(KEY_ENTER)
	report.waits = paused and not menu.visible
	_press(KEY_UP, false)
	report.goes_on = not paused
	_key(KEY_ESCAPE)
	_press(KEY_UP, true)
	_key(KEY_ESCAPE)
	root.focus_exited.emit()
	report.focus = not paused
	_press(KEY_UP, false)
	# A room published by an older app runs from its own copy of these scripts.
	change_scene_to_file("res://generated/rooms/old_runtime/published.tscn")
	await scene_changed
	report.two_copies = AudioServer.get_bus_effect_count(0) == 1 and current_scene.get_node("ScreenMenu")._volume == 6 and current_scene.get_node("ScreenMenu").get_script() != menu_script
	reload_current_scene()
	await scene_changed
	current_scene.talk._start()
	_key(KEY_ESCAPE)
	report.talking = current_scene.talk.line == "반가워요." and paused and not current_scene.get_node("ScreenMenu").visible
	reload_current_scene()
	await scene_changed
	current_scene.ending._arrive({"hide": true}, Vector2i(3, 3))
	_key(KEY_ESCAPE)
	report.arrival = current_scene.ending.showing and paused and not current_scene.get_node("ScreenMenu").visible
	DirAccess.remove_absolute(ProjectSettings.globalize_path(Feel.LESS_FILE))
	print("MENU ", JSON.stringify(report))
	quit()
