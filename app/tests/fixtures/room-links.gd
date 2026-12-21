extends SceneTree

const SOURCE := "res://source/preview.tscn"
const QUARTER := "res://quarter/preview.tscn"
const DESTINATION := "res://generated/rooms/bell/published.tscn"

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
	print("CLOSED ", map.pass_at(gate) == "block" and closed.texture.get_image().get_pixel(0, 0).r < 0.5)
	print("OPEN_FRAME ", missing.texture.get_image().get_pixel(0, 0).r > 0.5)
	player.position = map.exit_spot("missing")
	await process_frame
	await process_frame
	print("MISSING ", current_scene == preview and label.text == "「큰 종 아래」가 아직 게임에 없습니다")
	player.position = map.exit_spot("gate") - Vector2(10, 0)
	await process_frame
	await process_frame
	print("LOCKED_NOTICE ", label.text == "「gate」 문 · 남은 적 2")
	other_enemy.free()
	await process_frame
	await process_frame
	print("COUNT_NOTICE ", label.text == "「gate」 문 · 남은 적 1")
	player.position = map.exit_spot("gate")
	await process_frame
	await process_frame
	print("STAYED ", current_scene == preview)
	player.position = Vector2(56, 48)
	enemy.remove_from_group("workbench_enemy")
	enemy.queue_free()
	await process_frame
	await process_frame
	print("OPEN_NOTICE ", label.text == "문이 열렸습니다")
	print("OPENED ", map.pass_at(gate) == "walk" and closed.texture.get_image().get_pixel(0, 0).r > 0.5)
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
	await _check_quarter_door()
	quit()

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
	print("QUARTER_LOCKED ", room.pass_at(Vector2i(0, 2)) == "block" and label.text == "문 · 남은 적 1")
	enemy.free()
	await process_frame
	await process_frame
	print("QUARTER_OPEN ", room.pass_at(Vector2i(0, 2)) == "walk" and label.text == "문이 열렸습니다")
	for frame in 125:
		await process_frame
	print("QUARTER_OPEN_NOTICE_EXPIRED ", label.text.is_empty())
