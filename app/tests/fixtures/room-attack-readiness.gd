extends SceneTree

const RoomMap = preload("res://addons/workbench_play/map.gd")
const TopFight = preload("res://addons/workbench_play/top_fight.gd")
const SideFight = preload("res://addons/workbench_play/side_fight.gd")

class ShotPlay extends Node2D:
	var delivery := {"kind": "projectile", "radius": 4}
	var state := {"shots": []}

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	if "skills" in OS.get_cmdline_user_args():
		_check_skills()
	else:
		await _check_projectiles()
	quit()

func _check_skills() -> void:
	var fight := TopFight.new()
	var manifest: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://assets/hero/asset.json"))
	var fighter := {"mark": {"asset": "hero"}, "folder": "res://assets/hero", "motions": manifest.motions}
	var skills := fight.read_skills()
	if skills.has("skill-2"):
		print("Z_AFTER_SHORT ", fight._pick_for(fighter, [skills["skill-1"], skills["skill-2"]], {}).main)
		print("Z_AFTER_BLANK ", fight._pick_for(fighter, [skills["skill-0"], skills["skill-2"]], {}).main)
		var good: Dictionary = skills["skill-1"].duplicate()
		good.motion = "attack"
		print("Z_WITH_VALID ", fight._pick_for(fighter, [good, skills["skill-2"]], {}).main)
	fight.free()

func _check_projectiles() -> void:
	var map := RoomMap.new()
	map.size = Vector2i(5, 5)
	map._height_step = 16
	map._levels = [PackedByteArray([0, 0, 0, 0, 0]), PackedByteArray([0, 0, 0, 0, 0]), PackedByteArray([0, 0, 0, 1, 0]),
		PackedByteArray([0, 0, 0, 0, 0]), PackedByteArray([0, 0, 0, 0, 0])]
	for view: String in ["quarter", "top", "side"]:
		map.view = view
		var fight := SideFight.new() if view == "side" else TopFight.new()
		var play := ShotPlay.new()
		fight.room = map
		fight.player_play = play
		fight.add_child(play)
		root.add_child(fight)
		fight.set_physics_process(false)
		var flat := Vector2(64, 32)
		var raised := Vector2(96, 48)
		play.state.shots = [{"id": 1, "x": flat.x, "y": flat.y}, {"id": 2, "x": raised.x, "y": raised.y}]
		fight.queue_redraw()
		await process_frame
		await RenderingServer.frame_post_draw
		var image := root.get_texture().get_image()
		var grey := Color("d4d4d5").to_html()
		var on_plane := image.get_pixelv(Vector2i(raised)).to_html() == grey
		if view == "quarter":
			print("QUARTER_FLAT ", image.get_pixelv(Vector2i(flat)).to_html() == grey)
			print("QUARTER_RAISED ", image.get_pixel(96, 32).to_html() == grey)
			print("QUARTER_PLANE_CLEAR ", not on_plane)
			print("QUARTER_SHOT_UNCHANGED ", play.state.shots[1].y == 48)
		else:
			print(view.to_upper() + "_PLANE ", on_plane)
		fight.free()
	map.free()
