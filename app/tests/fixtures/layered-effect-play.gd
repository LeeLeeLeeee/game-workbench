extends SceneTree
## M38 E6: plays layer effects through the add-on's own playback (baked_effects.gd request() and step()) and reads, at
## each time, which layers draw, at which frame, with the additive material or not, and their z.
## The project holds res://assets/effects/<id>/ as the app wrote it (effect.json, layers/*.png, baked/latest.json and
## the bake). The cast starts at time 0; cast.ready turns true at "readyAt" (ms), cast.done at "doneAt".
## Input: {"runs": [{"effect": id, "projectile"?: bool, "readyAt": ms, "doneAt": ms, "times": [ms, …]}, …]}
##   projectile: request the effect in a projectile slot (attach "projectile", projectile_picture on), as workbench_play.gd does.
## Prints {"runs": [{"layers": [accepted layer ids], "times": [[{"id", "frame", "add", "z"}, …], …]}, …]}
## Usage: Godot --headless --path <game> --script res://layered-effect-play.gd -- <input.json>

const BakedEffects = preload("res://addons/workbench_play/baked_effects.gd")
const Core = preload("res://addons/workbench_play/combat.gd")

class Attacker extends Node2D:
	func get_baked_anchor(_attach: String, _event: Dictionary, _cast: Dictionary) -> Variant:
		return Vector2(100, 100)

	func get_attacker_z_index() -> int:
		return 0

	func shot_height() -> float:
		return 0.0

	func turns_shots() -> bool:
		return false

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var input: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0]))
	var core = Core.new(null, {"view": "side"})
	var runs: Array = []
	for run in input.runs:
		var attacker := Attacker.new()
		root.add_child(attacker)
		var baked = BakedEffects.new()
		var cast := {"id": 1, "done": false, "ready": false, "shot": {"x": 100, "y": 100, "vx": 1.0, "vy": 0.0, "done": false}}
		var event := {"time": 0, "seq": 0, "kind": "cast", "castId": 1, "direction": {"x": 1, "y": 0}}
		var projectile: bool = run.get("projectile", false)
		baked.request(run.effect, "projectile" if projectile else "attacker", Vector2.ZERO, event, cast, 1.0, false, projectile)
		var times: Array = []
		for time in run.times:
			cast.ready = int(time) >= int(run.readyAt)
			cast.done = int(time) >= int(run.doneAt)
			cast.shot.done = cast.done
			baked.step(attacker, core, int(time), [])
			var row: Array = []
			for entry in baked._layers:
				if not entry.has("sprite") or int(time) < entry.start: continue
				var sprite: Sprite2D = entry.sprite
				row.append({"id": entry.data.layer.id, "frame": entry.frame, "add": sprite.material != null, "z": sprite.z_index})
			times.append(row)
		runs.append({"layers": baked._read_bake(run.effect).keys(), "times": times})
		baked.clear()
		attacker.queue_free()
	print(JSON.stringify({"runs": runs}))
	quit(0)
