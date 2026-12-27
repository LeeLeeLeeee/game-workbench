extends SceneTree

const RoomLinks = preload("room_links.gd")

const SOURCE := "res://source/preview.tscn"
const QUARTER := "res://quarter/preview.tscn"
const WIDE := "res://generated/rooms/wide/published.tscn"
const DESTINATION := "res://generated/rooms/bell/published.tscn"

var _mark := {"asset": "hero", "at": [56, 48], "tag": "player", "scale": 1, "order": 0}
var _asset := {"file": "res://hero.png", "size": [16, 16], "anchor": [8, 16]}

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var enemy := Node.new()
	var other_enemy := Node.new()
	other_enemy.add_to_group("workbench_enemy")
	root.add_child(other_enemy)
	enemy.add_to_group("workbench_enemy")
	root.add_child(enemy)
	change_scene_to_file(SOURCE)
	await scene_changed
	var preview := current_scene
	var player: Node2D = preview.get("player")
	if player == null:
		player = preview.find_child("hero", true, false)
	var map: Node2D = preview.get("room")
	var gate := Vector2i(5, 2)
	await process_frame
	var nodes: Dictionary = map.get("_exits")
	var closed: Sprite2D = nodes.gate.sprite
	var missing: Sprite2D = nodes.missing.sprite
	var label: Label = preview.get("exit_label")
	var info: Label = preview.get("info_label")
	print("CLOSED ", map.pass_at(gate) == "block" and closed.texture.get_image().get_pixel(0, 0).r < 0.5)
	print("OPEN_FRAME ", missing.texture.get_image().get_pixel(0, 0).r > 0.5)
	player.position = map.exit_spot("missing") + Vector2(4, 0)
	await process_frame
	await process_frame
	print("MISSING ", current_scene == preview and label.text == "「큰 종 아래」가 아직 게임에 없습니다")
	# At the near edge of the broken exit, the player is also within half a cell of the key door.
	player.position = Vector2(20, 48)
	await process_frame
	await process_frame
	print("LOCK_WITH_LINK_ERROR ", label.text.begins_with("열쇠 필요") and label.text.contains("아직 게임에 없습니다"))
	print("LONG_LABEL_FITS ", label.get_line_count() > 1 and
		label.get_global_rect().end.x <= label.get_viewport_rect().end.x - 8.0 and
		info.position.y >= label.get_rect().end.y)
	var wrapped_info_y := info.position.y
	player.position = map.exit_spot("gate") - Vector2(10, 0)
	await process_frame
	await process_frame
	print("LOCKED_NOTICE ", label.text == "남은 적 2 · 「gate」 문")
	print("INFO_RETURNS_AFTER_WRAP ", info.position.y < wrapped_info_y)
	other_enemy.free()
	await process_frame
	await process_frame
	print("COUNT_NOTICE ", label.text == "남은 적 1 · 「gate」 문")
	player.position = map.exit_spot("gate")
	await process_frame
	await process_frame
	print("STAYED ", current_scene == preview)
	player.position = Vector2(20, 48)
	enemy.remove_from_group("workbench_enemy")
	enemy.queue_free()
	await process_frame
	await process_frame
	print("OPEN_WITH_LINK_ERROR ", label.text.begins_with("문이 열렸습니다") and
		label.text.contains("열쇠 필요") and label.text.contains("아직 게임에 없습니다"))
	for frame in 125:
		await process_frame
	print("LOCK_RETURNS_AFTER_OPEN ", label.text.begins_with("열쇠 필요") and label.text.contains("아직 게임에 없습니다"))
	player.position = Vector2(56, 48)
	await process_frame
	await process_frame
	print("OPENED ", map.pass_at(gate) == "walk" and closed.texture.get_image().get_pixel(0, 0).r > 0.5)
	var left := InputEventKey.new()
	left.keycode = KEY_LEFT # As a real key press carries both.
	left.physical_keycode = KEY_LEFT
	left.pressed = true
	Input.parse_input_event(left)
	player.position = map.exit_spot("gate")
	for frame in range(10):
		await process_frame
		if current_scene != null and current_scene.scene_file_path == DESTINATION:
			break
	if current_scene == null or current_scene.scene_file_path != DESTINATION:
		quit(1)
		return
	var arriving: Node2D = current_scene.get("player")
	if arriving == null:
		arriving = current_scene.find_child("hero", true, false)
	print("ARRIVED ", arriving.position.is_equal_approx(Vector2(24, 48)))
	for frame in 24:
		await process_frame
	left.pressed = false
	Input.parse_input_event(left)
	var stayed := current_scene != null and current_scene.scene_file_path == DESTINATION and arriving.position.x < 16
	print("HELD_LEFT_STAYS ", stayed)
	if stayed:
		arriving.position = Vector2(24, 48)
		await process_frame
		await process_frame
		arriving.position = Vector2(8, 48)
		for frame in 8:
			await process_frame
		print("CAN_RETURN ", current_scene != null and current_scene.scene_file_path == "res://generated/rooms/home/published.tscn")
	await _check_wide_door()
	await _check_quarter_door()
	_check_legacy_key_state()
	quit()

func _enter_wide() -> Node2D:
	set_meta(RoomLinks.ARRIVAL, {"path": WIDE, "exit": "outer", "mark": _mark, "asset": _asset})
	change_scene_to_file(WIDE)
	await scene_changed
	for frame in 20:
		await process_frame
	return current_scene.get("player")

## The landing cell of a door two cells wide is a door too. With no key held the hero can turn back at once.
func _check_wide_door() -> void:
	var hero := await _enter_wide()
	print("WIDE_DOOR_STAYS ", current_scene.scene_file_path == WIDE)
	hero.position = Vector2(8, 48)
	for frame in 3:
		await process_frame
	print("WIDE_DOOR_GUARDED ", current_scene != null and current_scene.scene_file_path == WIDE)
	set_meta(RoomLinks.ARRIVAL, {"path": DESTINATION, "exit": "west", "mark": _mark, "asset": _asset})
	change_scene_to_file(DESTINATION)
	await scene_changed
	for frame in 20:
		await process_frame
	(current_scene.get("player") as Node2D).position = Vector2(8, 48)
	for frame in 8:
		await process_frame
	print("RETURNS_AFTER_STOP ", current_scene != null and current_scene.scene_file_path == "res://generated/rooms/home/published.tscn")

func _check_quarter_door() -> void:
	var enemy := Node.new()
	enemy.add_to_group("workbench_enemy")
	root.add_child(enemy)
	change_scene_to_file(QUARTER)
	await scene_changed
	await process_frame
	var room := current_scene.get("room") as Node2D
	var player := current_scene.get("player") as Node2D
	var label := current_scene.get("exit_label") as Label
	# West exit [0,2] in a 6×4 room with 16-pixel cells. The two points are 5/8 and
	# 1/4 cell away across the diamond's inner edge, at fractional row 2.5.
	player.position = Vector2(25, 16.5)
	await process_frame
	await process_frame
	print("QUARTER_OUT_OF_RANGE ", label.text.is_empty())
	player.position = Vector2(22, 15)
	await process_frame
	await process_frame
	print("QUARTER_LOCKED ", room.pass_at(Vector2i(0, 2)) == "block" and label.text == "남은 적 1 · 문")
	var life: Node = current_scene.get("life")
	var links: Node = current_scene.get("links")
	life.set("down", true)
	links.call("_process", 0.0)
	print("DOWN_CLEARS_LOCK ", label.text.is_empty())
	life.set("down", false)
	enemy.free()
	await process_frame
	await process_frame
	print("QUARTER_OPEN ", room.pass_at(Vector2i(0, 2)) == "walk" and label.text == "문이 열렸습니다")
	for frame in 125:
		await process_frame
	print("QUARTER_OPEN_NOTICE_EXPIRED ", label.text.is_empty())
	# Simulate falling before the opening message expires.
	links.set("_open_notice_left", 2.0)
	links.call("_process", 0.0)
	life.set("down", true)
	links.call("_process", 0.0)
	print("DOWN_CLEARS_OPEN_TIMER ", label.text.is_empty() and links.get("_open_notice_left") == 0.0)
	life.set("down", false)

func _check_legacy_key_state() -> void:
	var preview := "res://generated/rooms/bell/2/room.tscn"
	var other := "res://generated/rooms/tower/published.tscn"
	var memory := {
		"count": 3,
		"picked": {preview: {"one": true}, DESTINATION: {"two": true}, other: {"three": true}},
		"opened": {preview: {"west": true}, DESTINATION: {"east": true}, "bell": {"north": true}}
	}
	var links := RoomLinks.new()
	set_meta(RoomLinks.ARRIVAL, {"path": preview, RoomLinks.KEY_RUN: memory})
	links.add_arriving_player({}, self, preview)
	print("LEGACY_KEYS_MERGED ", links.picked_key("one") and links.picked_key("two") and not links.picked_key("three"))
	print("LEGACY_DOORS_MERGED ", links.get("_opened_key_doors") == {"west": true, "east": true, "north": true})
	links.take_key("four")
	links.free()
	links = RoomLinks.new()
	set_meta(RoomLinks.ARRIVAL, {"path": DESTINATION, RoomLinks.KEY_RUN: memory})
	links.add_arriving_player({"roomId": "bell"}, self, DESTINATION)
	print("LEGACY_KEYS_REOPEN ", links.picked_key("four") and memory.count == 4)
	links.free()
	remove_meta(RoomLinks.ARRIVAL)
