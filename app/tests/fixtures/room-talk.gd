extends SceneTree
## tests/godot/room-talk.test.ts: a bubble over pictures with empty rows above the head, and a word wider than a line.

const RoomTalk = preload("res://addons/workbench_play/room_talk.gd")

class Host extends Node2D:
	var room := {"tile_size": 16, "view": "top-down"}
	var life: Variant = null
	var screen_hud: Node
	var pixel_screen: Variant = null
	var info_label: Label = null
	var exit_label: Label = null

## Stands in for held.gd: the cut the hand was last placed on.
class Hand extends Node:
	var cut := -1
	func _process(_delta: float) -> void:
		cut = get_parent().get_meta(&"workbench_cut", 0)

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

func _open(empty: int, line: String, feet := 200, x := 240, portrait := "") -> Node:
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
	var words := {"lines": [line], "lineMotions": [{"line": line, "motion": "happy", "bubble": portrait.is_empty()}]}
	var assets := {}
	if not portrait.is_empty():
		words.face = "actor"
		words.portrait = portrait
		assets.actor = {"file": "res://face.png", "size": [16, 16], "portrait": {"face": [1, 1, 14, 14], "bottom": 15, "facing": "left"},
			"motions": {"happy": {"durations": [100, 100], "file": "res://face.png"}}}
	talk.setup(host, [{"sprite": speaker, "mark": {"talk": words}}], assets, hero, -32.0)
	_press(talk)
	return talk

## A published room still has the old metadata when just the sampling mode is reimported.
func _check_portrait() -> void:
	var image := Image.create_empty(32, 16, false, Image.FORMAT_RGBA8)
	image.fill(Color.RED)
	image.fill_rect(Rect2i(16, 0, 16, 16), Color.GREEN)
	image.save_png("res://face.png")
	var file := FileAccess.open("res://asset.json", FileAccess.WRITE)
	file.store_string(JSON.stringify({"display": "smooth"}))
	file.close()
	for mode in ["large", "box"]:
		var talk := _open(0, "안녕!", 200, 240, mode)
		talk._frame = 1
		talk._draw_portrait()
		var face: Sprite2D = talk._smooth_face
		assert(face.texture.get_image().get_pixel(0, 0) == Color.GREEN)
		assert(face.show_behind_parent == (mode == "large"))
		talk.get_parent().free()
		paused = false

func _check_bodies() -> void:
	var image := Image.create_empty(60, 36, false, Image.FORMAT_RGBA8)
	for i in 3:
		image.fill_rect(Rect2i(i * 20, [9, 1, 10][i], 12, 22), Color.TEAL)
	var entry := {"frameWidth": 20, "frameHeight": 36, "frameCount": 3, "durations": [100, 220, 60], "loop": true, "directionGroundY": 34}
	image.save_png("res://offer.png")
	for view in ["side", "top-down", "quarter"]:
		var dirs := ["se", "sw", "nw", "ne"] if view == "quarter" else ["e", "s", "w", "n"]
		var motions := {"offer": entry}
		var names := ["offer"]
		for dir: String in dirs.slice(1):
			names.append("offer-" + dir)
			motions["offer-" + dir] = entry.merged({"of": "offer", "dir": dir})
			image.save_png("res://offer-" + dir + ".png")
		for display in ["pixel", "smooth"]:
			var file := FileAccess.open("res://asset.json", FileAccess.WRITE)
			file.store_string(JSON.stringify({"display": display, "directions": {"set": view, "base": dirs[0]}, "motions": motions}))
			file.close()
			var ways := [Vector2.RIGHT, Vector2.DOWN, Vector2.LEFT, Vector2.UP]
			var facing := [[0, 2], [1, 3], [2, 0], [3, 1]]
			if view == "quarter":
				ways = [Vector2(1, 0.5), Vector2(-1, 0.5), Vector2(-1, -0.5), Vector2(1, -0.5),
					Vector2.RIGHT, Vector2(1, 0.25), Vector2(1, -0.25), Vector2(1, 0.26), Vector2(1, -0.26)]
				facing.append_array([[0, 1], [0, 1], [0, 1], [0, 2], [3, 1]])
			for i in ways.size():
				var way: Vector2 = ways[i]
				var host := Host.new()
				host.room.view = view
				root.add_child(host)
				var hero := _person(0)
				var speaker := _person(0)
				hero.flip_h = true
				hero.set_meta(&"workbench_motion", "walk")
				speaker.position += way * 6
				speaker.scale = Vector2(2, 2)
				var feet := speaker.position
				var original := speaker.texture
				var hand := Hand.new()
				hand.process_mode = Node.PROCESS_MODE_DISABLED
				hero.add_child(hand)
				hero.set_meta(&"workbench_held", [hand])
				host.add_child(hero)
				host.add_child(speaker)
				var talk := RoomTalk.new()
				host.add_child(talk)
				var words := {"lines": ["Hi", "Gone", "Bye"], "lineMotions": [
					{"line": "Hi", "bubble": true, "motion": null, "heroMotion": "offer", "speakerMotion": "offer"},
					{"line": "Gone", "bubble": true, "motion": null, "speakerMotion": "removed"},
					{"line": "Bye", "motion": null, "speakerMotion": "offer"}]}
				talk.setup(host, [{"sprite": speaker, "anchor": Vector2(6, 32), "mark": {"asset": "bird", "talk": words}},
					{"sprite": hero, "anchor": Vector2(8, 32), "room_feet": true, "mark": {"asset": "bird"}}],
					{"bird": {"file": "res://offer.png", "size": [16, 32]}}, hero, -32.0)
				_press(talk)
				assert(paused and hero.get_meta(&"workbench_motion") == ("offer" if view == "side" else names[facing[i][0]]))
				assert(speaker.get_meta(&"workbench_motion") == ("offer" if view == "side" else names[facing[i][1]]))
				assert(speaker.offset == Vector2(-12 if view == "side" and way.x > 0 else -8, -34))
				assert(hero.offset.y == -32 and speaker.position == feet)
				var box := talk._box.position
				assert(is_equal_approx(talk._speaker_body.position.y, feet.y - 66))
				talk._process(9.0) # The time it took to read the pictures.
				assert(hero.get_meta(&"workbench_cut") == 0 and hand.cut == 0)
				talk._posed_at -= 2
				talk._process(0.099)
				assert(hero.get_meta(&"workbench_cut") == 0)
				talk._process(0.002)
				assert(hero.get_meta(&"workbench_cut") == 1 and speaker.get_meta(&"workbench_cut") == 1 and hand.cut == 1)
				assert(talk._box.position == box and box.y + talk._tail.end.y < feet.y - 66)
				talk._process(1.1)
				assert(speaker.get_meta(&"workbench_cut") == 2 and talk._box.position == box)
				_press(talk)
				assert(talk.line == "Gone" and talk._speaker_body == RoomTalk._body(speaker))
				assert(hero.flip_h and hero.get_meta(&"workbench_motion") == "walk" and not hero.has_meta(&"workbench_cut"))
				assert(speaker.texture == original and speaker.offset == Vector2(-8, -32) and not speaker.flip_h)
				_press(talk)
				assert(not talk._bubble and speaker.texture != original)
				_press(talk)
				assert(not paused and speaker.texture == original and speaker.position == feet)
				# The speaker leaves while it talks: the words go on, and nobody is left to talk to.
				_press(talk)
				speaker.free()
				_press(talk)
				assert(talk.line == "Gone" and talk._bubble and hero.get_meta(&"workbench_motion") == "walk" and hand.cut == 0)
				_press(talk)
				_press(talk)
				_press(talk)
				assert(not paused and talk.line == "")
				host.free()
	_check_idle()
	_check_idle()
	# A spark far over the head lifts the bubble by the height of the standing body, 32px, and no more.
	var sparks := Image.create_empty(20, 120, false, Image.FORMAT_RGBA8)
	sparks.fill_rect(Rect2i(4, 86, 12, 32), Color.TEAL)
	sparks.set_pixel(9, 0, Color.WHITE)
	sparks.save_png("res://offer.png")
	var file := FileAccess.open("res://asset.json", FileAccess.WRITE)
	file.store_string(JSON.stringify({"motions": {"offer": {"frameWidth": 20, "frameHeight": 120, "frameCount": 1, "directionGroundY": 118}}}))
	file.close()
	var host := Host.new()
	root.add_child(host)
	var hero := _person(0)
	var speaker := _person(0)
	host.add_child(hero)
	host.add_child(speaker)
	var talk := RoomTalk.new()
	host.add_child(talk)
	talk.setup(host, [{"sprite": speaker, "anchor": Vector2(8, 32), "mark": {"asset": "bird", "talk": {"lines": ["Hi"],
		"lineMotions": [{"line": "Hi", "bubble": true, "motion": null, "speakerMotion": "offer"}]}}}],
		{"bird": {"file": "res://offer.png", "size": [16, 32]}}, hero, -32.0)
	_press(talk)
	assert(speaker.get_meta(&"workbench_motion") == "offer" and is_equal_approx(talk._speaker_body.position.y, 200 - 64))
	host.free()
	paused = false

func _check_idle() -> void:
	var host := Host.new()
	root.add_child(host)
	var hero := _person(0)
	host.add_child(hero)
	var placed := [{"sprite": hero, "mark": {"asset": "bird"}}]
	for action in ["offer", "offer", "gone", ""]:
		var sprite := _person(0)
		host.add_child(sprite)
		placed.append({"sprite": sprite, "anchor": Vector2(8, 32), "mark": {"asset": "bird", "idleMotion": action, "idleOrder": placed.size() - 1}})
	var speaker: Sprite2D = placed[1].sprite
	speaker.position.x += 6
	speaker.flip_h = true
	placed[1].mark.talk = {"lines": ["Hi"], "lineMotions": [{"line": "Hi", "motion": null, "speakerMotion": "offer"}]}
	var talk := RoomTalk.new()
	host.add_child(talk)
	talk.setup(host, placed, {"bird": {"file": "res://offer.png", "size": [16, 32]}}, hero, -32.0)
	var idle := speaker.get_child(0)
	assert(speaker.get_meta(&"workbench_cut") == 0 and speaker.flip_h)
	assert(placed[2].sprite.get_meta(&"workbench_cut") == 1)
	assert(placed[3].sprite.get_child_count() == 0 and placed[4].sprite.get_child_count() == 0)
	idle._process(0.318)
	var texture := speaker.texture
	_press(talk)
	assert(paused and not idle.can_process() and not placed[2].sprite.get_child(0).can_process())
	assert(speaker.get_meta(&"workbench_cut") == 0)
	talk._posed_at -= 2
	talk._process(1.0)
	assert(speaker.get_meta(&"workbench_cut") == 2)
	_press(talk)
	assert(idle.can_process() and speaker.texture == texture and speaker.get_meta(&"workbench_cut") == 1)
	idle._process(0.003)
	assert(speaker.get_meta(&"workbench_cut") == 2)
	idle._process(0.060)
	assert(speaker.get_meta(&"workbench_cut") == 0)
	# A wide idle keeps the talking distance of the standing picture.
	var wide := Image.create_empty(96, 32, false, Image.FORMAT_RGBA8)
	wide.fill(Color.CORAL)
	speaker.region_enabled = false
	speaker.hframes = 1
	speaker.vframes = 1
	speaker.texture = ImageTexture.create_from_image(wide)
	speaker.position.x = hero.position.x - 50
	_press(talk)
	assert(not paused)
	speaker.position.x = hero.position.x - 20
	_press(talk)
	assert(paused)
	paused = false
	host.free()

func _conversation(links: Node, words: Dictionary, asset := "bird") -> Node:
	var host := Host.new()
	root.add_child(host)
	var hero := _person(0)
	var speaker := _person(0)
	host.add_child(hero)
	host.add_child(speaker)
	var body := {"file": "res://offer.png", "size": [16, 32]}
	var travel := preload("res://addons/workbench_play/character_motion.gd").new()
	host.add_child(travel)
	travel.setup(hero, "res://asset.json")
	var talk := RoomTalk.new()
	host.add_child(talk)
	var placed := [{"sprite": hero, "mark": {"asset": asset}}, {"id": "guide", "sprite": speaker,
		"anchor": Vector2(8, 32), "mark": {"asset": "guide", "talk": words}}]
	var assets := {"guide": body}
	assets[asset] = body
	talk.setup(host, placed, assets, hero, -32.0, links.talk_memory(), travel)
	return talk

func _check_after() -> void:
	var entry := {"frameWidth": 20, "frameHeight": 36, "frameCount": 3, "durations": [100, 220, 60]}
	var file := FileAccess.open("res://asset.json", FileAccess.WRITE)
	file.store_string(JSON.stringify({"motions": {"offer": entry.merged({"loop": false}), "back": entry}}))
	file.close()
	var image := Image.create_empty(60, 36, false, Image.FORMAT_RGBA8)
	image.fill(Color.TEAL)
	image.save_png("res://offer.png")
	image.save_png("res://back.png")
	var links := preload("res://addons/workbench_play/room_links.gd").new()
	links._room_id = "yard"
	var words := {"lines": ["Give", "Bye"], "again": {"line": "Thanks"}, "lineMotions": [
		{"line": "Give", "motion": null, "heroMotion": "back", "speakerMotion": "back",
			"after": {"hero": {"asset": "bird", "idle": "offer", "move": "back"}, "speakerIdle": "offer"}},
		{"line": "Bye", "motion": null, "bubble": true, "after": {"hero": {"asset": "bird", "idle": "back"}}}]}
	var talk := _conversation(links, words)
	_press(talk)
	assert(talk._travel._chosen.is_empty())
	_press(talk)
	assert(talk.line == "Bye" and talk._picture.get_meta(&"workbench_motion") == "offer")
	assert(talk._speaker.sprite.get_meta(&"workbench_motion") == "offer")
	talk._speaker.idle._process(0.42)
	talk._travel._show_travel(420)
	assert(talk._speaker.sprite.get_meta(&"workbench_cut") == 2)
	assert(talk._picture.get_meta(&"workbench_cut") == 2)
	talk.get_parent().free()
	# Leaving mid-sentence keeps only what was acknowledged.
	talk = _conversation(links, words)
	_press(talk)
	assert(talk.line == "Give" and talk._travel._chosen == {"idle": "offer", "move": "back"})
	_press(talk)
	_press(talk)
	assert(not paused and talk._travel._chosen == {"idle": "back", "move": "back"})
	_press(talk)
	assert(talk.line == "Thanks" and talk._bubble)
	_press(talk)
	talk.get_parent().free()
	links._room_id = "street"
	var next := {"lines": ["New"], "again": "off", "lineMotions": [{"line": "New", "motion": null,
		"after": {"hero": {"asset": "bird", "idle": "offer", "move": "missing"}, "speakerIdle": "missing"}}]}
	talk = _conversation(links, next)
	assert(talk._travel._chosen.idle == "back")
	_press(talk)
	_press(talk)
	_press(talk)
	assert(not paused and talk._travel._chosen == {"idle": "offer", "move": "back"})
	talk.get_parent().free()
	talk = _conversation(links, next)
	assert(talk._speakers.is_empty())
	talk.get_parent().free()
	links._room_id = "yard"
	talk = _conversation(links, words)
	_press(talk)
	assert(talk.line == "Thanks" and talk._travel._chosen == {"idle": "offer", "move": "back"})
	assert(talk._speaker.sprite.get_meta(&"workbench_motion") == "offer")
	talk.get_parent().free()
	links._room_id = "home"
	talk = _conversation(links, words, "mouse")
	_press(talk)
	_press(talk)
	_press(talk)
	assert(talk._travel._chosen.is_empty())
	talk.get_parent().free()
	links.free()

func _check_health() -> void:
	var talk := _open(0, "안녕!", 200, 240, "box")
	var host := talk.get_parent()
	var layer := CanvasLayer.new()
	host.add_child(layer)
	var life := preload("res://addons/workbench_play/player_life.gd").new()
	host.add_child(life)
	life.setup(host, layer, talk._picture)
	var hud := preload("res://addons/workbench_play/screen_hud.gd").new()
	host.screen_hud = hud
	hud.setup({"version": 1}, null, life, false, {})
	layer.add_child(hud)
	talk._lay_out()
	assert(paused and not life.can_process() and life._hearts.visible)
	hud.layout.hideHealthInTalk = true
	life._hearts.position.y = talk._box.get_rect().end.y
	talk._lay_out()
	assert(life._hearts.visible)
	life._hearts.position.y -= 1
	talk._lay_out()
	assert(not life._hearts.visible)
	talk._bubble = true
	talk._lay_out()
	assert(life._hearts.visible)
	talk._bubble = false
	talk._lay_out()
	assert(not life._hearts.visible)
	_press(talk)
	assert(not paused and life._hearts.visible)
	host.free()

func _run() -> void:
	root.size = Vector2i(480, 270)
	await process_frame
	_check_portrait()
	_check_health()
	_check_bodies()
	_check_after()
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
