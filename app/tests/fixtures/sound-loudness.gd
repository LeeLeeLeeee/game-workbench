extends SceneTree
## How loud a game's sounds are where they leave for the speakers (tests/godot/motion-sounds.test.ts).

const Play = preload("res://addons/workbench_play/workbench_play.gd")
const PIXEL := "workbench_pixel_screen/enabled"

var tap := AudioEffectCapture.new()

func _initialize() -> void:
	_run.call_deferred()

func _wait(seconds: float) -> void:
	await create_timer(seconds, true, false, true).timeout

func _loud(frames: PackedVector2Array) -> float:
	var top := 0.0
	for one in frames:
		top = maxf(top, maxf(absf(one.x), absf(one.y)))
	return top

func _listen(seconds: float) -> float:
	tap.clear_buffer()
	await _wait(seconds)
	return _loud(tap.get_buffer(tap.get_frames_available()))

func _open(room: String, pixel: bool) -> Node2D:
	ProjectSettings.set_setting(PIXEL, pixel)
	change_scene_to_file("res://rooms/%s/room.tscn" % room)
	await _wait(0.6)
	for enemy: Dictionary in current_scene.get("fight").enemies:
		enemy.node.process_mode = Node.PROCESS_MODE_DISABLED
		enemy.node.position.x += 2000
	await _wait(0.3)
	return current_scene

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _run() -> void:
	root.size = Vector2i(640, 360)
	tap.buffer_length = 3.0
	AudioServer.add_bus_effect(0, tap)
	var cut := []
	var skill := []
	var silent := 0.0
	for pixel in [false, true]:
		var room := await _open("side", pixel)
		silent = maxf(silent, await _listen(0.3))
		_key(KEY_RIGHT, true)
		cut.append(await _listen(1.0))
		_key(KEY_RIGHT, false)
		room = await _open("plain", pixel)
		var hero: Node2D = room.get("player")
		var play := Play.new()
		hero.get_parent().add_child(play)
		play.configure(hero, "res://assets/skills/ring/skill.json", "res://assets/characters/plain/asset.json", {"view": "top"})
		play.step_check({"aimX": 300, "aimY": 100, "dx": 0, "dy": 0, "fire": true})
		skill.append(await _listen(0.5))
	await _open("side_song", false)
	await _wait(0.4)
	var music := await _listen(0.3)
	tap.clear_buffer()
	change_scene_to_file("res://rooms/side/room.tscn")
	await _wait(1.2)
	var frames := tap.get_buffer(tap.get_frames_available())
	var step := int(AudioServer.get_mix_rate() / 10.0)
	var fade := range(0, frames.size() - step, step).map(func(at: int) -> float: return _loud(frames.slice(at, at + step)))
	print("LOUD " + JSON.stringify({"cut": cut, "skill": skill, "silent": silent, "music": music, "fade": fade}))
	quit()
