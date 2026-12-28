extends SceneTree

const Layout = preload("res://generated/workbench_room_runtime/screen_layout.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var report := {}
	var boss := {"at": {"center": 0, "top": 8}, "width": 80}
	report.center = [Layout.place(boss.at, Vector2(480, 270), Vector2(80, 24)).x,
		Layout.place(boss.at, Vector2(640, 360), Vector2(80, 24)).x]
	report.invalid = Layout.parse({"version": 1, "coin": {"at": {"left": 0, "top": 0}, "image": "../icon.png"}}).is_empty()
	var room: Node = load("res://generated/rooms/a/published.tscn").instantiate()
	root.add_child(room)
	var hud: Node = room.screen_hud
	if hud.layout.has("hidden"):
		room.life.hit(2)
		hud.links.remember_picked("coin-a", "coin")
		room.ending.goal = {"item": "coin", "count": 3, "area": [1, 1, 1, 1]}
		room.ending._goal_name = "동전"
		room.objects._show()
		var line: String = room.objects._label.text
		room.ending._goal_short = true
		room.objects._show()
		print("SCREEN_HUD " + JSON.stringify({"attached": not room.life._hearts.visible, "placed": hud.has_placed_pieces(),
			"damage": room.life.hp, "count": hud.links.hud_coin_count(), "line": line, "short": room.objects._label.text}))
		quit()
		return
	var first: Dictionary = room.fight.enemies[0]
	var second: Dictionary = room.fight.enemies[1]
	report.attached = hud != null and not room.life._hearts.visible
	report.missing_icon = hud._images.is_empty()
	report.bosses_before = hud._bosses.size()
	var legacy := first.duplicate()
	legacy["settings"] = {}
	legacy["mark"] = {}
	hud.engaged(legacy)
	report.legacy_hidden = hud._bosses.is_empty()
	hud.engaged(second)
	hud.engaged(first)
	hud.engaged(second)
	report.first_shown = hud.shows_boss(second) and not hud.shows_boss(first) and hud._bosses.size() == 2
	second.hp = 0
	hud._process(0)
	report.next_shown = hud.shows_boss(first)
	room.fight._hurt(first, first, -4)
	hud._process(0)
	report.bosses_after = hud._bosses.size()
	report.overkill = hud._damage[0].amount
	room.life.hit(2)
	room.life.hit(2)
	report.damage = [hud._damage.size(), hud._damage[1].amount, room.life.hp]
	hud._measure()
	var occupied: Array[Rect2] = []
	var point := Vector2(110, 110)
	var extent := Vector2(14, 14)
	var later := {"age": 0.0}
	var first_x: float = hud._damage_position(point, {"age": 0.2}, extent, occupied).x
	var next_x: float = hud._damage_position(point, later, extent, occupied).x
	occupied.clear()
	later.age = 0.3
	report.stable = first_x != next_x and hud._damage_position(point, later, extent, occupied).x == next_x
	report.visited_first = hud.links.hud_visited().keys()
	report.rooms = hud._minimap.rooms.keys()
	hud.links.remember_picked("coin-a", "coin")
	hud.links.remember_picked("gem-a", "gem")
	report.coin = hud.links.hud_coin_count()
	report.gem = hud.links._run.counts.get("gem", 0)
	var arrival := {}
	# A normal arrival carries the same run dictionary, including the picked way.
	arrival.merge({"path": "res://generated/rooms/b/published.tscn", "run": hud.links._run}, true)
	arrival.run.routes = {"a": {"east": {"room": "b", "exit": "west"}}}
	set_meta("workbench_room_arrival", arrival)
	room.queue_free()
	await process_frame
	var next: Node = load(arrival.path).instantiate()
	root.add_child(next)
	report.visited_next = next.screen_hud.links.hud_visited().keys()
	report.chosen = next.screen_hud.links.hud_routes().a.east.room
	print("SCREEN_HUD " + JSON.stringify(report))
	quit()
