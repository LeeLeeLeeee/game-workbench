extends SceneTree

const RoomMap = preload("res://addons/workbench_play/map.gd")
const TopFight = preload("res://addons/workbench_play/top_fight.gd")
const SideFight = preload("res://addons/workbench_play/side_fight.gd")

const Play = preload("res://addons/workbench_play/workbench_play.gd")
const Core = preload("res://addons/workbench_play/combat.gd")

class ShotPlay extends Node2D:
	var combat := {}
	var delivery := {"kind": "projectile", "radius": 4}
	var state := {"shots": []}

class RetryPlay extends Node2D:
	signal hit_received
	var skill := {}
	var durations: Array = []

class RetryHost extends Node2D:
	var room
	var player: Node2D
	var life

class RetryFight extends "res://addons/workbench_play/top_fight.gd":
	func _fighter(actor: Dictionary, _data: Dictionary) -> Dictionary:
		return actor

	func _reach(_skill: Dictionary, _durations: Array) -> float:
		return 0.0

	func _play(_actor: Dictionary, skill_id: String) -> Node2D:
		if skill_id == "skill-0":
			return null
		print("Z_AFTER_CONFIGURE ", skill_id)
		var play := RetryPlay.new()
		add_child(play)
		return play

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	if "skills" in OS.get_cmdline_user_args():
		_check_skills()
	elif "variants" in OS.get_cmdline_user_args():
		_check_variants()
	else:
		await _check_projectiles()
	quit()

func _check_skills() -> void:
	var fight := TopFight.new()
	var manifest: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://assets/hero/asset.json"))
	var fighter := {"mark": {"asset": "hero"}, "folder": "res://assets/hero", "motions": manifest.motions, "settings": {}}
	var skills := fight.read_skills()
	if skills.has("skill-2"):
		print("Z_AFTER_SHORT ", fight._ready_skills(fighter, [skills["skill-1"], skills["skill-2"]], {})[0].id)
		print("Z_AFTER_BLANK ", fight._ready_skills(fighter, [skills["skill-0"], skills["skill-2"]], {})[0].id)
		var good: Dictionary = skills["skill-1"].duplicate()
		good.motion = "attack"
		print("Z_WITH_VALID ", fight._ready_skills(fighter, [good, skills["skill-2"]], {})[0].id)
	fight.free()

func _check_variants() -> void:
	var fight := TopFight.new()
	var manifest: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://assets/hero/asset.json"))
	var fighter := {"mark": {"asset": "hero"}, "folder": "res://assets/hero", "motions": manifest.motions, "settings": {}}
	print("Z_AFTER_SHORT_DIRECT ", fight._ready_skills(fighter, fight.read_skills().values(), {})[0].id)
	fight.free()
	var retry := RetryFight.new()
	var host := RetryHost.new()
	host.player = Node2D.new()
	host.add_child(host.player)
	fighter.node = host.player
	fighter.left = false
	retry.start(host, {}, [fighter])
	retry.free()
	host.free()

func _picture_position(fight: Node2D, point: Vector2, legacy: bool) -> Vector2:
	var play := Play.new()
	fight.add_child(play)
	play.set("_attacker", fight)
	play.set("_projectile_position", fight._play_options({"sprite": fight}, "top").projectilePosition)
	var baked = play.get("_baked")
	var texture := ImageTexture.create_from_image(Image.create(1, 1, false, Image.FORMAT_RGBA8))
	var event := {"direction": {"x": 1, "y": 0}}
	var cast := {"shot": {"x": point.x, "y": point.y, "done": false}, "done": false, "ready": false}
	baked._layers.append({"data": {"cells": {"frameCount": 1, "durations": [100], "anchor": {"x": 0, "y": 0}},
		"textures": [texture], "layer": {"follow": "world"}}, "start": 0, "edge": 100, "frame": 0,
		"event": event, "cast": cast, "shot": cast.shot, "body": true, "projectile_picture": true, "legacy_picture": legacy,
		"attach": "projectile", "offset": Vector2.ZERO, "scale": 1.0, "flip": false})
	baked.step(play, Core.new(play, {"view": "top"}), 0, [])
	var displayed: Vector2 = baked._layers[0].sprite.global_position
	assert(cast.shot.x == point.x and cast.shot.y == point.y)
	play.free()
	return displayed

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
		fight.player_plays = [play] as Array[Node2D]
		fight.add_child(play)
		root.add_child(fight)
		fight.set_physics_process(false)
		var flat := Vector2(64, 32)
		var raised := Vector2(96, 48)
		print(view.to_upper() + "_NATIVE_PICTURE ", _picture_position(fight, raised, false))
		print(view.to_upper() + "_LEGACY_PICTURE ", _picture_position(fight, raised, true))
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
