extends SceneTree
## The sounds of the hero's cuts for a set input, to set beside the app's stage (tests/godot/motion-sounds.test.ts).

const SoundBox = preload("res://addons/workbench_play/sound_box.gd")

var numbers: Array = JSON.parse_string(FileAccess.get_file_as_string("res://record.json")).numbers
var steps: Array = JSON.parse_string(FileAccess.get_file_as_string("res://record.json")).steps
var used := 0
var frame := 0
var heard := []

func _initialize() -> void:
	_run.call_deferred()

func _number() -> float:
	used += 1
	return numbers[(used - 1) % numbers.size()]

func _key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _run() -> void:
	root.size = Vector2i(640, 360)
	change_scene_to_file("res://rooms/side/room.tscn")
	for i in 8:
		await process_frame
	for enemy: Dictionary in current_scene.get("fight").enemies:
		enemy.node.process_mode = Node.PROCESS_MODE_DISABLED
		enemy.stats.sight = 0.0
		enemy.node.position.x = 1200
	var hero: Node2D = current_scene.get("player")
	hero.position.x = 200
	for i in 30:
		await process_frame
	var box := SoundBox.of(hero.get_viewport())
	box.random = _number
	box.played.connect(func(what: Dictionary) -> void: if not what.enemy: heard.append([frame * 1000.0 / 60.0, what.sound, what.volume, what.file, what.pitch]))
	for step: Dictionary in steps:
		for code: String in step.keys:
			_key(OS.find_keycode_from_string(code), true)
		for i in int(step.frames):
			await physics_frame
			await process_frame
			frame += 1
		for code: String in step.keys:
			_key(OS.find_keycode_from_string(code), false)
	print("HEARD " + JSON.stringify(heard))
	quit()
