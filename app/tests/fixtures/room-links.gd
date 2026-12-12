extends SceneTree

const SOURCE := "res://source/preview.tscn"
const DESTINATION := "res://generated/rooms/bell/published.tscn"

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var enemy := Node.new()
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
	player.position = map.exit_spot("gate")
	await process_frame
	await process_frame
	print("STAYED ", current_scene == preview)
	player.position = Vector2(56, 48)
	enemy.remove_from_group("workbench_enemy")
	enemy.queue_free()
	await process_frame
	await process_frame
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
	quit()
