extends SceneTree
# Answers with what the add-on makes of the same input as the app (skill-status.test.ts).
const Play = preload("res://addons/workbench_play/workbench_play.gd")
const Look = preload("res://addons/workbench_play/status_look.gd")

func _initialize():
	run.call_deferred()

func run():
	var input: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://input.json"))
	var out := {"fight": fight(input.fight), "looks": input.looks.map(look)}
	if DisplayServer.get_name() != "headless":
		out = {}
		for i in input.pictures.size(): await picture(input.pictures[i], i)
	var file := FileAccess.open("res://output.json", FileAccess.WRITE)
	file.store_string(JSON.stringify(out, "", false, true))
	file.close()
	quit()

## Which status the skill gives and which one the attacker has can change while it goes on.
func fight(entry: Dictionary) -> Dictionary:
	var play := Play.new()
	var attacker := Node2D.new()
	var target := Node2D.new()
	for node in [attacker, target, play]: root.add_child(node)
	play.set_physics_process(false)
	play.terrain_mask = 0
	attacker.position = Vector2(100, 146)
	target.position = Vector2(140, 146)
	var events := []
	play.combat_event.connect(func(event): events.append([int(event.time), event.kind, event.hpAfter, event.get("damage")]))
	if not play.configure(attacker, "res://skill.json", "res://hero.json"): quit(1)
	play.add_target("A", target, "res://hero.json", 100, {"resistance": 100})
	var clocks := []
	for time in int(entry.ms):
		for change in entry.changes:
			if change.at != time: continue
			if change.has("status"): play._core.rules.status = change.status
			if change.has("held"): play.hold_status({"status": {"move": change.held}} if change.held else {})
		play.step_check({"aimX": 200, "aimY": 146, "dx": 0, "dy": 0, "fire": entry.presses.has(float(time))})
		if time % 50 == 0: clocks.append([int(play.state.targets[0].clock), int(play.state.clock)])
	return {"events": events, "clocks": clocks}

func image(file: String) -> Image:
	return Image.load_from_file("res://" + file)

func figure(cut: Dictionary) -> Dictionary:
	return Look.figure_in(image(cut.file).get_region(Rect2i(cut.frame * cut.width, 0, cut.width, cut.height)), cut.height)

func look(entry: Dictionary) -> Dictionary:
	var body := figure(entry.cut)
	var place: Dictionary = entry.place
	place.stand = Look.stand_of(figure(entry.standing), -entry.standing.width / 2.0)
	return {"body": [body.x0, body.x1, body.top], "look": Look.look_at(body, entry.status, place)}

## The picture on the screen, body and all.
func picture(entry: Dictionary, index: int) -> void:
	var view := SubViewport.new()
	view.size = Vector2i(240, 200)
	view.transparent_bg = true
	view.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(view)
	var sprite := Sprite2D.new()
	sprite.centered = false
	sprite.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	sprite.texture = ImageTexture.create_from_image(image(entry.cut.file))
	sprite.region_enabled = true
	sprite.region_rect = Rect2(entry.cut.frame * entry.cut.width, 0, entry.cut.width, entry.cut.height)
	sprite.flip_h = entry.place.flip
	sprite.offset = Vector2(-entry.cut.width / 2.0, -entry.cut.height)
	sprite.scale = Vector2.ONE * entry.place.scale
	sprite.position = Vector2(120, 170)
	view.add_child(sprite)
	var status := {"look": entry.status, "at": 0, "until": 99999, "since": 0, "move": "keep"}
	if entry.place.has("ended"): status.endedAt = 5000
	var effect := Look.new()
	effect.setup(sprite, {"clock": 5000 + int(entry.place.ended) if entry.place.has("ended") else int(entry.place.age), "status": status},
		{"texture": ImageTexture.create_from_image(image(entry.standing.file)), "rect": Rect2(0, 0, entry.standing.width, entry.standing.height),
			"anchor": Vector2(entry.standing.width / 2.0, entry.standing.height)})
	root.add_child(effect)
	for i in 3: await process_frame
	await RenderingServer.frame_post_draw
	view.get_texture().get_image().save_png("res://picture-%d.png" % index)
	effect.queue_free()
	view.queue_free()
