extends SceneTree
## tests/godot/room-talk.test.ts: a bubble over pictures with empty rows above the head, and a word wider than a line.

const RoomTalk = preload("res://addons/workbench_play/room_talk.gd")

class Host extends Node2D:
	var room := {"tile_size": 16, "view": "top-down"}
	var life: Variant = null
	var pixel_screen: Variant = null
	var info_label: Label = null
	var exit_label: Label = null

func _initialize() -> void:
	_run.call_deferred()

func _press(talk: Node) -> void:
	for down: bool in [true, false]:
		var event := InputEventKey.new()
		event.physical_keycode = KEY_Z
		event.pressed = down
		Input.parse_input_event(event)
		Input.flush_buffered_events()
		talk._read_keys()

func _person(empty: int) -> Sprite2D:
	var image := Image.create_empty(16, 32 + empty, false, Image.FORMAT_RGBA8)
	image.fill_rect(Rect2i(2, empty, 12, 32), Color.CORAL)
	var sprite := Sprite2D.new()
	sprite.centered = false
	sprite.texture = ImageTexture.create_from_image(image)
	sprite.region_enabled = true
	sprite.region_rect = Rect2(Vector2.ZERO, image.get_size())
	sprite.offset = Vector2(-8, -32 - empty)
	sprite.position = Vector2(240, 200)
	return sprite

func _open(empty: int, line: String, feet := 200, x := 240) -> Node:
	var host := Host.new()
	root.add_child(host)
	var speaker := _person(empty)
	var hero := _person(0)
	speaker.position = Vector2(x, feet)
	hero.position = speaker.position
	host.add_child(speaker)
	host.add_child(hero)
	var talk := RoomTalk.new()
	host.add_child(talk)
	talk.setup(host, [{"sprite": speaker, "mark": {"talk": {"lines": [line], "lineMotions": [{"line": line, "motion": null, "bubble": true}]}}}], {}, hero, -32.0)
	_press(talk)
	return talk

func _run() -> void:
	root.size = Vector2i(480, 270)
	await process_frame
	var gaps := []
	for empty: int in [0, 8, 24]:
		var talk := _open(empty, "안녕!")
		gaps.append(168.0 - talk._box.position.y - talk._tail.end.y)
		talk.get_parent().free()
		paused = false
	var talk := _open(0, "잠겨 문은\n" + "W".repeat(40))
	var outside := 0
	var pages := 0
	while talk._layer.visible and pages < 9:
		pages += 1
		for i in talk._label.text.length():
			var at: Rect2 = talk._label.get_character_bounds(i)
			if at.has_area() and talk._label.text[i] != " " and (talk._label.position.x + at.position.x < 0.0 or talk._label.position.x + at.end.x > talk._box.size.x):
				outside += 1
		_press(talk)
	talk.get_parent().free()
	root.size = Vector2i(384, 128)
	await process_frame
	talk = _open(0, "가\n나\n다", 92)
	var starts := []
	while talk._layer.visible and starts.size() < 4:
		starts.append(talk._label.lines_skipped)
		_press(talk)
	talk.get_parent().free()
	talk = _open(0, "옆으로", 80)
	var beside: bool = talk._side == -1 and talk._box.get_rect().end.x < talk._speaker_body.position.x
	# The painted body is 2px narrower than its picture on each side.
	var gap_beside: float = 234.0 - talk._box.get_rect().end.x - (talk._tail.end.y - talk._box.size.x)
	talk.get_parent().free()
	paused = false
	# A larger window wraps a sideways bubble into fewer lines while its last page is open.
	root.size = Vector2i(240, 128)
	await process_frame
	talk = _open(0, "W".repeat(40), 80, 120)
	var narrow: int = talk._label.get_line_count()
	talk._label.lines_skipped = narrow - 1
	root.size = Vector2i(480, 270)
	await process_frame
	talk._lay_out()
	var resized := [talk._label.get_line_count() < narrow, talk._label.get_visible_line_count()]
	print("ROOM_TALK ", JSON.stringify({"gaps": gaps, "outside": outside, "pages": pages, "starts": starts, "beside": beside, "gap_beside": gap_beside, "resized": resized}))
	quit()
