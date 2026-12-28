extends SceneTree
## W303 in whole rooms: what a hero and two speakers of one asset look like after a talk, and what a run remembers.

const HERO := "res://assets/characters/hero/asset.json"
const GUIDE := "res://assets/characters/guide/asset.json"
const HINT := "인물 앞에서"

## Last of a frame's work, also in a stopped game: what it sees is what the frame draws.
class Drawn extends Node:
	signal ready_to_draw
	func _init() -> void:
		process_priority = 1000
		process_mode = Node.PROCESS_MODE_ALWAYS
	func _process(_delta: float) -> void:
		ready_to_draw.emit()

var failed := false
var drawn := Drawn.new()
var asset: Dictionary

func _initialize() -> void:
	call_deferred("_run")

func check(ok: bool, what: String) -> void:
	if not ok:
		failed = true
		print("FAILED ", what)

func key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func wait(count: int) -> void:
	for i in count:
		await drawn.ready_to_draw

func press(code: Key) -> void:
	key(code, true)
	await wait(3)
	key(code, false)
	await wait(3)

func hero() -> Sprite2D:
	return current_scene.character_motion._sprite

func motion(sprite: Sprite2D) -> String:
	return sprite.get_meta(&"workbench_motion", "")

## How far the weapon's grip is from the hand of the cut on show.
func gap() -> float:
	var sprite := hero()
	for child in sprite.get_children():
		if child is Sprite2D and child.visible:
			var frame: Dictionary = asset.motions[motion(sprite)].hand.frames[sprite.get_meta(&"workbench_cut", 0)]
			var at := Vector2(frame.at[0] + 0.5, frame.at[1] + 0.5)
			var grip := Vector2(3.5, 12.5)
			if sprite.flip_h:
				at.x = 16.0 - at.x
				grip.x = 16.0 - grip.x
			return sprite.to_global(sprite.get_rect().position + at).distance_to(child.to_global(grip))
	return INF

func open(name: String) -> void:
	change_scene_to_file("res://generated/rooms/%s/published.tscn" % name)
	await scene_changed
	await wait(4)

func swapped(old: Node) -> void:
	while current_scene == old or current_scene == null:
		await process_frame
	await wait(4)

func guides() -> Array:
	return current_scene.room.find_children("*", "Sprite2D", true, false).filter(func(node: Node) -> bool:
		return node.position.x in [90.0, 200.0] or node.get_parent().position.x in [90.0, 200.0])

func _run() -> void:
	root.size = Vector2i(640, 360)
	root.add_child(drawn)
	asset = JSON.parse_string(FileAccess.get_file_as_string(HERO))
	asset.motions["걷기"].strides = [2, 2, 2]
	asset.motions["빈손걷기"].strides = [6, 3, 6]
	FileAccess.open(HERO, FileAccess.WRITE).store_string(JSON.stringify(asset))
	var guide: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(GUIDE))
	guide.motions["물기"].loop = false
	FileAccess.open(GUIDE, FileAccess.WRITE).store_string(JSON.stringify(guide))
	for view: String in ["side", "top_down", "quarter"]:
		await _states(view)
		await _runs(view)
	if not failed:
		print("TALK AFTER OK")
	quit()

func _states(view: String) -> void:
	await open(view)
	var pictures: Node = current_scene.character_motion
	var speaker: Sprite2D = current_scene.talk._speakers.filter(func(one: Dictionary) -> bool: return one.sprite.global_position.x == 90.0)[0].sprite
	check(motion(speaker) == "대기", view + " the speaker moves while it stands")
	check(motion(hero()) == "대기" and gap() < 0.01, "%s stands %s %s" % [view, motion(hero()), gap()])
	await press(KEY_Z)
	check(paused and current_scene.talk.line == "받아!", view + " talks")
	await press(KEY_Z)
	check(paused and current_scene.talk.line == "고마워!" and motion(hero()) == "빈손대기", "%s next line %s" % [view, motion(hero())])
	check(gap() < 0.01, "%s the weapon follows the new stand while the words are up: %s" % [view, gap()])
	await press(KEY_Z)
	check(not paused and motion(hero()) == "빈손대기" and gap() < 0.01, view + " after the talk")
	await wait(30)
	check(motion(speaker) == "물기" and speaker.get_meta(&"workbench_cut") == 2, "%s a one-time stand ends on its last cut: %s" % [view, motion(speaker)])
	check(HINT in current_scene.info_label.text, view + " the other speaker keeps the hint")
	key(KEY_RIGHT, true)
	var cuts := {}
	for i in 30:
		await wait(1)
		if motion(hero()) == "빈손걷기":
			cuts[hero().get_meta(&"workbench_cut")] = true
			check(hero().get_meta(&"workbench_cut") == preload("res://addons/workbench_play/stride.gd").walk_cut([6, 3, 6], pictures._stride.px), view + " cut by distance")
	key(KEY_RIGHT, false)
	check(cuts.size() == 3 and pictures.strides(), "%s walks with the new strides %s" % [view, cuts.keys()])
	await wait(12)
	check(motion(hero()) == "빈손대기", "%s stops %s" % [view, motion(hero())])
	current_scene.player.position.x = 145 # Away from both, so Z strikes.
	await wait(2)
	await press(KEY_Z)
	check(motion(hero()) == "공격", view + " strikes " + motion(hero()))
	await wait(60)
	check(motion(hero()) == "빈손대기", "%s after a strike %s" % [view, motion(hero())])
	pictures.report_state("hit")
	check(motion(hero()) == "맞음", view + " is hit")
	await wait(30)
	check(motion(hero()) == "빈손대기", "%s after a hit %s" % [view, motion(hero())])
	if view == "side":
		await press(KEY_SPACE)
		check(motion(hero()) == "점프", "side jumps " + motion(hero()))
		await wait(80)
		check(motion(hero()) == "빈손대기", "side after a jump " + motion(hero()))

func _speakers() -> Array:
	return current_scene.talk._speakers.map(func(one: Dictionary) -> float: return one.sprite.global_position.x)

func _runs(name: String) -> void:
	await open(name)
	var fire: bool = current_scene.links.has_rest()
	for i in 3:
		await press(KEY_Z)
	check(_speakers() == [200.0], "%s only the one talked to is done: %s" % [name, _speakers()])
	# Walk to the other one of the same asset: it still has all its lines.
	current_scene.player.position.x = 190
	await wait(2)
	await press(KEY_Z)
	check(current_scene.talk.line == "받아!", "%s the twin starts from the first line: %s" % [name, current_scene.talk.line])
	await press(KEY_Z)
	await press(KEY_Z)
	await press(KEY_Z)
	check(current_scene.talk.line == "또 왔네", "%s then says one line: %s" % [name, current_scene.talk.line])
	await press(KEY_Z)
	var old := current_scene
	old.links._run.talks.rooms.elsewhere = {"x": {"done": true}}
	old.life.restart()
	await swapped(old)
	check(current_scene.links._run.talks.heroes.has("hero") and current_scene.links._run.talks.rooms.has("elsewhere") == fire, "%s a fall keeps the talks only with a campfire" % name)
	check(motion(hero()) == ("빈손대기" if fire else "대기"), "%s after a fall %s" % [name, motion(hero())])
	check(_speakers().size() == (1 if fire else 2), "%s after a fall %s" % [name, _speakers()])
	if fire:
		var bitten: Dictionary = current_scene.talk._speakers[0]
		check(motion(bitten.sprite) == "물기" and bitten.sprite.get_meta(&"workbench_cut") == 2, "%s a one-time stand is at its end when the room opens: %s" % [name, bitten.sprite.get_meta(&"workbench_cut")])
	old = current_scene
	old.life.start_over()
	await swapped(old)
	check(motion(hero()) == "대기" and _speakers().size() == 2, "%s a new game forgets" % name)
	# Both of them silenced: nothing is left to say, so the keys line does not offer it.
	for one: Dictionary in current_scene.talk._speakers:
		one.talk = one.talk.merged({"again": "off"}, true)
	for at: float in [80.0, 190.0]:
		current_scene.player.position.x = at
		await wait(2)
		for i in 3:
			await press(KEY_Z)
	await wait(2)
	check(_speakers().is_empty() and not HINT in current_scene.info_label.text, "%s the keys line still offers a talk: %s" % [name, current_scene.info_label.text])
