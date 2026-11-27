extends SceneTree

class DoorImage extends "res://scripts/mine_room.gd":
	var image: Image

	func _box(x: float, y: float, w: float, h: float, ink: Color) -> void:
		image.fill_rect(Rect2i(int(x), int(y), int(w), int(h)), ink)

	func render(is_open: bool) -> Image:
		image = Image.create_empty(34, 53, false, Image.FORMAT_RGBA8)
		door_open = is_open
		_draw_exit(Vector2(17, 53))
		return image

func _initialize() -> void:
	var folder := OS.get_cmdline_user_args()[0]
	var door := DoorImage.new()
	var closed := door.render(false).save_png(folder.path_join("mine-door-closed.png"))
	var opened := door.render(true).save_png(folder.path_join("mine-door-open.png"))
	door.free()
	quit(0 if closed == OK and opened == OK else 1)
