extends Node
## Room pictures and hearts keep their pixels. Text is laid out in window pixels.

## The usual screen: hearts and text are drawn once their usual size for each of these a screen holds (hud_units).
const BASE := Vector2i(480, 270)
const MARGIN := 8.0
const UiLook = preload("ui_look.gd")
## Reads workbench_pixel_screen/own_size, so a screen of BASE twice over or more can be the game's own.
const OWN_SCREEN_API := 1
const SMOOTH_SCREEN_API := 2

## What the game shows at once, from project.godot (D1).
var base := _own_screen()
var world := SubViewport.new()
var text := Control.new()
var _border := ColorRect.new()
var _picture := SubViewportContainer.new()
var _old_minimum: Vector2i
var _scale := 1.0
var _smooth: bool = ProjectSettings.get_setting("workbench_pixel_screen/smooth", false)

## The size the person chose on the game map (own_size). Without that mark a size that holds BASE twice or more is the
## window's (Godot's own 1152×648 when none is written), as before D1.
static func _own_screen() -> Vector2i:
	var own := Vector2i(int(ProjectSettings.get_setting("display/window/size/viewport_width")),
		int(ProjectSettings.get_setting("display/window/size/viewport_height")))
	return BASE if _holds_twice(own) and not ProjectSettings.get_setting("workbench_pixel_screen/own_size", false) else own

static func _holds_twice(screen: Vector2i) -> bool:
	return mini(screen.x / BASE.x, screen.y / BASE.y) >= 2

func _ready() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	_border.color = Color.BLACK
	_border.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(_border)
	_picture.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR if _smooth else CanvasItem.TEXTURE_FILTER_NEAREST
	_picture.size = Vector2(base)
	world.size = base
	world.world_2d = World2D.new()
	world.canvas_item_default_texture_filter = Viewport.DEFAULT_CANVAS_ITEM_TEXTURE_FILTER_NEAREST
	world.snap_2d_transforms_to_pixel = true
	world.audio_listener_enable_2d = true # Only the window's own viewport hears 2D sounds by itself.
	_picture.add_child(world)
	layer.add_child(_picture)
	text.mouse_filter = Control.MOUSE_FILTER_IGNORE
	text.clip_contents = true
	layer.add_child(text)
	_old_minimum = get_window().min_size
	get_window().min_size = _old_minimum.max(BASE if _smooth else base)
	if _smooth:
		_fit_desktop(get_window())
	get_window().size_changed.connect(_fit)
	_fit()

# A new full-HD game can start with a window bigger than the monitor.
func _fit_desktop(window: Window) -> void:
	if window.mode != Window.MODE_WINDOWED or DisplayServer.get_name() == "headless":
		return
	var area := DisplayServer.screen_get_usable_rect(window.current_screen)
	var frame := window.get_size_with_decorations() - window.size
	var limit := area.size - frame
	if window.size.x <= limit.x and window.size.y <= limit.y:
		return
	window.size = window.size.min(limit)
	window.position = area.position + (area.size - window.size + frame) / 2

func _exit_tree() -> void:
	get_window().min_size = _old_minimum

func _fit() -> void:
	var available := get_window().get_visible_rect().size
	_border.size = available
	var fit := minf(available.x / base.x, available.y / base.y)
	_scale = fit if _smooth else maxf(1.0, floorf(fit))
	var dimensions := Vector2(base) * _scale
	_picture.scale = Vector2.ONE * _scale
	_picture.position = ((available - dimensions) / 2.0).floor()
	text.position = _picture.position
	text.size = dimensions
	for child in text.get_children():
		if child is Label:
			style(child)

func style(label: Label) -> void:
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var unit := ui_units()
	if UiLook.style(label, "text", unit):
		return
	label.add_theme_font_size_override("font_size", maxi(1, roundi(11 * unit)))
	label.add_theme_constant_override("outline_size", maxi(1, roundi(2 * unit)))
	label.add_theme_color_override("font_outline_color", Color("#14171e"))

## Without this node: how many times their usual size hearts and text are, one for every BASE the game's own screen
## holds. A larger window does not count, and a smaller one brings them down so they still fit.
static func hud_units(viewport: Viewport) -> int:
	var own := Vector2(ProjectSettings.get_setting("display/window/size/viewport_width"),
		ProjectSettings.get_setting("display/window/size/viewport_height"))
	var size := own.min(viewport.get_visible_rect().size)
	return maxi(1, floori(minf(size.x / BASE.x, size.y / BASE.y)))

## At the usual size the text keeps the game's own theme; `zoom` is how far a camera already enlarges it.
static func size_text(label: Label, hud: int, zoom := 1.0) -> void:
	if UiLook.style(label, "text", hud / zoom):
		return
	label.remove_theme_font_size_override("font_size")
	var wanted := roundi(11 * hud / zoom)
	if hud > 1 and wanted > label.get_theme_font_size("font_size"):
		label.add_theme_font_size_override("font_size", wanted)

## Hearts are drawn in the room viewport. Labels and dialogue use the same size in window pixels.
static func world_ui_units(height: float) -> int:
	# Older projects tied the size to the room filter. Keep it until a size is chosen.
	var fallback := 2 if ProjectSettings.get_setting("workbench_pixel_screen/smooth", false) else 1
	var choice := int(ProjectSettings.get_setting("workbench_pixel_screen/hud_size", fallback))
	var normal := maxi(1, roundi(height / BASE.y))
	return 1 if choice == 1 else normal + int(choice == 3)

func ui_units() -> float:
	return _scale * world_ui_units(base.y)

func units() -> float:
	return float(_scale)

## Without this node: 2, but 1 in a game whose own screen is so large that twice still shows more than BASE twice over,
## for a room that then does not fit.
static func large_screen_zoom(bounds: Rect2) -> int:
	var own := Vector2(ProjectSettings.get_setting("display/window/size/viewport_width"),
		ProjectSettings.get_setting("display/window/size/viewport_height"))
	var large := own.x >= BASE.x * 4 and own.y >= BASE.y * 4
	return 1 if large and (bounds.size.x * 2.0 > own.x or bounds.size.y * 2.0 > own.y) else 2

## 2 for a room that fits the screen twice. On a screen this large such rooms are ordinary ones, and every room keeps the
## same pixels.
func camera_zoom(bounds: Rect2) -> int:
	return 2 if not _holds_twice(base) and bounds.size.x * 2.0 <= base.x and bounds.size.y * 2.0 <= base.y else 1
