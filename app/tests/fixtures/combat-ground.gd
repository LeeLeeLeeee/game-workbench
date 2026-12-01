extends SceneTree
## The add-on's own floor judgement in a top (quarter) view, for one table of cases (W8-H0, H1–H2): for each attack box,
## hurt box and aim, whether a target standing at each point is touched. A target's hurt box comes from the add-on's
## hurt_shapes (its motion's box, or the top-view default when the motion has none), facing the attacker as the add-on
## turns it. Prints {"rows": ["0101…", …]} in the order of the input cases.
## Usage: Godot --headless --path <game> --script res://combat-ground.gd -- <input.json>

const Core = preload("res://addons/workbench_play/combat.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var input: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0]))
	var core = Core.new(null, {"view": "top", "hurtbox": {"x": -12, "y": -30, "width": 24, "height": 30}})
	var origin := Vector2(input.origin[0], input.origin[1])
	var rows: Array = []
	for item in input.cases:
		var aim := Vector2(item.aim[0], item.aim[1]).normalized()
		var attack: Dictionary = core.rect(item.box, origin, aim)
		var row := ""
		for p in input.points:
			# Points are in the aim's frame: forward, then to the right of the aim.
			var at: Vector2 = origin + aim * float(p[0]) + Vector2(-aim.y, aim.x) * float(p[1])
			var target := {"x": at.x, "y": at.y, "facing": core.direction(origin.x - at.x, origin.y - at.y), "clock": 0, "age": 0}
			if item.hurt != null:
				target.motion = {"durations": [100], "hurtboxes": [{"id": "body", "from": 0, "to": 0, "box": item.hurt}]}
				target.motionFrame = 0
			var hit := false
			for shape in core.hurt_shapes(target):
				if core.contact(attack, shape.shape) != null:
					hit = true
					break
			row += "1" if hit else "0"
		rows.append(row)
	print(JSON.stringify({"rows": rows}))
	quit(0)
