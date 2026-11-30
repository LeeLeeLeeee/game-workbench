extends SceneTree

const SIZE := Vector2i(480, 270)
const MODES := ["fixed", "follow-1", "follow-2"]
const SCENE := preload("room.tscn")
const MapLoader := preload("res://addons/workbench_play/map.gd")

func _initialize() -> void:
	capture.call_deferred()

func capture() -> void:
	var output := OS.get_cmdline_user_args()[0]
	root.size = SIZE
	root.content_scale_size = SIZE
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	RenderingServer.set_default_clear_color(Color("#10121a"))
	for height in [32, 48]:
		for mode in MODES.size():
			var scene := SCENE.instantiate()
			if mode != 2:
				scene.camera_mode = mode
			root.add_child(scene)
			if not is_instance_valid(scene.player) or not scene.room.has_node("Shadows"):
				push_error("Expected a visible player and the game palette shadows")
				quit(1)
				return
			# The visible part of the reference sprite is 48 px tall.
			scene.player.scale = Vector2.ONE * (height / 48.0)
			await process_frame
			await RenderingServer.frame_post_draw
			var image := root.get_texture().get_image()
			if image.get_size() != SIZE:
				image.resize(SIZE.x, SIZE.y, Image.INTERPOLATE_NEAREST)
			var filename := "%s-%d.png" % [MODES[mode], height]
			if image.save_png(output.path_join(filename)) != OK:
				push_error("Could not save " + filename)
				quit(1)
				return
			if not await check_camera(mode, scene):
				push_error("Unexpected camera position or zoom for " + MODES[mode])
				quit(1)
				return
			if mode == 2 and height == 48 and not await check_back_wall(scene, output):
				push_error("The camera cuts the top of the back wall")
				quit(1)
				return
			root.remove_child(scene)
			scene.queue_free()
	print("Archive room: 6 captures, 6 camera checks")
	quit()

func check_camera(mode: int, scene: Node2D) -> bool:
	var camera := root.get_camera_2d()
	var top: float = scene.room.camera_bounds(Vector2(448, 224)).position.y
	var zoom := maxi(mode, 1)
	if camera.zoom != Vector2.ONE * zoom:
		return false
	var middle := Vector2(224, 112 + (top / 2.0 if mode == 1 else 0.0))
	var initial := Vector2(240, 112.5) if mode == 2 else middle
	if not camera.get_screen_center_position().is_equal_approx(initial):
		return false
	var centers_at_2x := [Vector2(192, 104.5), Vector2(120, 67.5 + top), Vector2(328, 156.5)]
	var positions := [Vector2(192, 104), Vector2.ZERO, Vector2(448, 224)]
	for i in positions.size():
		scene.player.position = positions[i]
		await process_frame
		await process_frame
		var expected: Vector2 = centers_at_2x[i] if mode == 2 else middle
		if not camera.get_screen_center_position().is_equal_approx(expected):
			return false
	if mode == 1:
		var following := camera as MapLoader.QuarterCamera
		if following == null:
			return false
		following.follow(scene.player, Rect2(0, 0, 1024, 224), 1)
		scene.player.position = Vector2(500, 50)
		await process_frame
		await process_frame
		return camera.get_screen_center_position().is_equal_approx(Vector2(500, 112))
	return true

func check_back_wall(scene: Node2D, output: String) -> bool:
	scene.player.position = Vector2(160, 45)
	await process_frame
	await process_frame
	await RenderingServer.frame_post_draw
	var camera := root.get_camera_2d()
	var image := root.get_texture().get_image()
	var top: float = scene.room.camera_bounds(Vector2(448, 224)).position.y
	var background := image.get_pixel(0, 0)
	var top_row := 0
	for x in image.get_width():
		if image.get_pixel(x, 0) != background:
			top_row += 1
	print("Back wall: bounds y=", top, ", camera=", camera.get_screen_center_position(),
		", non-background top row pixels=", top_row)
	return top < 0 and camera.get_screen_center_position().y - 67.5 <= top \
		and top_row == 0 and image.save_png(output.path_join("follow-2-top.png")) == OK
