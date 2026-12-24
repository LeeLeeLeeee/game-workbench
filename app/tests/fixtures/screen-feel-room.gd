extends SceneTree
## A hit in a room: the screen as it shakes, against the same moment standing still (tests/godot/screen-feel-room.test.ts).

func _initialize() -> void:
	call_deferred("_run")

func _shot(view: Viewport) -> Image:
	await process_frame
	await RenderingServer.frame_post_draw
	return view.get_texture().get_image()

func _mirror(at: int, size: int) -> int:
	return -at - 1 if at < 0 else 2 * size - 1 - at if at >= size else at

func _run() -> void:
	var out := {}
	for room: String in OS.get_cmdline_user_args():
		var scene := load("res://rooms/%s/room.tscn" % room).instantiate() as Node2D
		root.add_child(scene)
		scene.info_label.self_modulate.a = 0.0 # Its soft edges mix with the room; the hearts are enough.
		for i in 3: await physics_frame
		var fight = scene.fight
		var enemy: Dictionary = fight.enemies[0]
		var view: Viewport = scene.pixel_screen.world if scene.pixel_screen != null else root
		var before: int = enemy.hp
		for i in 200:
			scene.life.hp = 5
			if "facing" in fight: fight.facing = (enemy.node.position - fight.player.node.position).normalized()
			fight.player_attack()
			await physics_frame
			if enemy.hp < before: break
		var feel = view.get_meta(&"workbench_screen_feel")
		var play: Node2D = fight.player_play
		# Some frames later, when it moves both ways.
		for i in 6:
			await process_frame
			if absi(_by(feel, play).x) > 1 and _by(feel, play).y != 0: break
		await RenderingServer.frame_post_draw
		var by := _by(feel, play)
		var shaken := view.get_texture().get_image()
		paused = true
		var still := await _shot(view)
		# A px of the HUD the room shows through changes with the room.
		scene.room.hide()
		var over_nothing := await _shot(view)
		scene.room.show()
		var huds := []
		for one in view.find_children("*", "CanvasLayer", true, false):
			if one.layer > 0 and one.visible:
				one.hide()
				huds.append(one)
		var bare := await _shot(view)
		for one in huds: one.show()
		paused = false
		var zoom := roundi(view.get_canvas_transform().get_scale().x)
		var wrong := 0
		var hud := 0
		var clear := 0
		for y in still.get_height():
			for x in still.get_width():
				var on_hud := still.get_pixel(x, y) != bare.get_pixel(x, y)
				if on_hud and over_nothing.get_pixel(x, y) != still.get_pixel(x, y):
					clear += 1
					continue
				hud += int(on_hud)
				var from := Vector2i(_mirror(x - by.x * zoom, still.get_width()), _mirror(y - by.y * zoom, still.get_height()))
				wrong += int(shaken.get_pixel(x, y) != (still.get_pixel(x, y) if on_hud else bare.get_pixelv(from)))
		out[room] = {"hit": enemy.hp < before, "moved": by != Vector2i.ZERO, "hud": hud, "clear": clear, "wrong": wrong, "size": [still.get_width(), still.get_height()], "zoom": zoom}
		scene.free()
		await process_frame
	print("ROOM_FEEL " + JSON.stringify(out))
	quit()

func _by(feel, play: Node2D) -> Vector2i:
	for one: Dictionary in feel._plays:
		if one.play == play: return feel.shake_at(one.entries, play.state.time, play.skill.staging).by
	return Vector2i.ZERO
