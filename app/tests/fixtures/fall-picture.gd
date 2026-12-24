extends SceneTree
## W202: the picture off a ledge and of a jump, and the cut it stands on after a ledge (tests/godot/fall-picture.test.ts).

const CharacterMotion = preload("res://addons/workbench_play/character_motion.gd")

func _initialize() -> void:
	var cases: Array = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	var wrong := 0
	for at in cases.size():
		var one: Dictionary = cases[at]
		FileAccess.open("res://workbench-character-motions.json", FileAccess.WRITE).store_string(
			JSON.stringify({"version": 1, "names": {"move": one.move}}))
		var folder := "res://%d" % at
		var sprite := Sprite2D.new()
		sprite.texture = ImageTexture.create_from_image(Image.load_from_file(folder + "/기준그림.png"))
		var pictures := CharacterMotion.new()
		root.add_child(sprite)
		sprite.add_child(pictures)
		pictures.setup(sprite, folder + "/asset.json", {"side": true, "motions": one.chosen})
		pictures.report_state("move", Vector2.RIGHT)
		pictures._process(0.01)
		pictures.report_state("fall", Vector2.RIGHT)
		pictures.in_air(100.0, 400.0)
		pictures._process(0.01)
		var falls := str(sprite.get_meta(&"workbench_motion", ""))
		pictures.report_state("idle", Vector2.RIGHT)
		pictures._process(0.01)
		var stands: Variant = null
		if pictures.get("_event") == "land":
			stands = str(sprite.get_meta(&"workbench_motion", "")) if int(sprite.get_meta(&"workbench_cut", 0)) == 3 else "?"
		pictures.set("_event", "")
		pictures.report_state("jump", Vector2.RIGHT)
		pictures._process(0.01)
		var jumps := str(sprite.get_meta(&"workbench_motion", ""))
		if falls != one.falls or stands != one.stands or jumps != one.jumps:
			wrong += 1
			print("WRONG %s: %s, %s, %s" % [one.name, falls, stands, jumps])
		sprite.free()
	print("FALL_PICTURE_OK %d" % cases.size() if wrong == 0 else "FALL_PICTURE_FAILED")
	quit(0 if wrong == 0 else 1)
