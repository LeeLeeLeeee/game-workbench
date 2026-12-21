extends SceneTree
## Records each judgment shape and the live Sprite2D positions from WorkbenchPlay.
const Play = preload("res://addons/workbench_play/workbench_play.gd")
const ACTOR := "res://actor.json"

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	var runs: Array = []
	for view in ["top", "side", "quarter"]:
		for skill in ["native-stop", "native-pierce", "legacy-stop", "legacy-pierce"]:
			runs.append(_cast(skill, view))
	runs.append(_cast("melee", "top"))
	print(JSON.stringify({"runs": runs}))
	quit()

func _cast(skill: String, view: String) -> Dictionary:
	var parent := Node2D.new()
	parent.position = Vector2(300, -40)
	root.add_child(parent)
	var attacker := Node2D.new()
	attacker.position = Vector2(20, 80)
	parent.add_child(attacker)
	var play := Play.new()
	play.position = Vector2(-53, 87)
	parent.add_child(play)
	var melee := skill == "melee"
	var direction := Vector2(4, 0) if view == "side" or melee else Vector2(4, 4 if view == "top" else 2)
	var origin := attacker.global_position
	var aim := origin + direction * 16
	# TopFight uses the top combat rules for both top-down and quarter rooms.
	assert(play.configure(attacker, "res://assets/skills/%s/skill.json" % skill, ACTOR, {"view": "side" if view == "side" else "top"}))
	play.terrain_mask = 0
	play.shot_test = func(x: float, _y: float, radius: float) -> bool: return x + radius >= aim.x
	for index in 2:
		var target := Node2D.new()
		parent.add_child(target)
		target.global_position = origin + direction * (5 + index * 4)
		assert(play.add_target(str(index), target, ACTOR, 100, {"motion": "attack"}))
	var hits: Array = []
	var walls: Array = []
	play.combat_event.connect(func(event):
		if event.kind == "hit": hits.append(event.targetId)
		if event.kind == "wall": walls.append(event.attackShape)
	)
	var frames: Array = []
	for tick in 100 if not melee else 8:
		if melee and tick == 2: attacker.position.x += 7
		play.step_check({"aimX": aim.x, "aimY": aim.y, "dx": 0, "dy": 0, "fire": tick == 0})
		var sprites: Array = []
		for child in play.get_children():
			if child is Sprite2D and not child.is_queued_for_deletion():
				sprites.append([child.global_position.x, child.global_position.y])
		frames.append({"sprites": sprites, "shapes": play.state.attackShapes})
	parent.free()
	return {"skill": skill, "view": view, "hits": hits, "walls": walls, "frames": frames}
