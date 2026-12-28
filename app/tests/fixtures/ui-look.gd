extends SceneTree
# Reads the layouts and draws the boxes of cases.json with the game's own code; ui-look.test.ts compares them with the app's.

const Layout = preload("res://addon/screen_layout.gd")
const UiLook = preload("res://addon/ui_look.gd")

func _init() -> void:
	var cases: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	var result := {"read": [], "boxes": [], "wrapped": [], "sizes": {}}
	var gradient := Image.create_empty(5, 5, false, Image.FORMAT_RGBA8)
	for x in 5:
		gradient.set_pixel(x, 0, Color8(x, 0, 0))
	var wide := UiLook.compose(gradient, [1, 1, 1, 1], Vector2i(8, 5), true)
	result.gradient = []
	for x in 8:
		result.gradient.append(wide.get_pixel(x, 0).r8)
	# Clear black pixels along a stretched edge do not darken it.
	var edge := Image.create_empty(6, 6, false, Image.FORMAT_RGBA8)
	edge.fill_rect(Rect2i(0, 2, 6, 4), Color.WHITE)
	edge.fill_rect(Rect2i(3, 1, 3, 1), Color.WHITE)
	var stretched := UiLook.compose(edge, [1, 1, 1, 1], Vector2i(40, 6), true, true)
	result.edge = 255
	for x in 40:
		if stretched.get_pixel(x, 1).a > 0:
			result.edge = mini(result.edge, stretched.get_pixel(x, 1).r8)
	# A measured overlap covers whole screen pixels. Without one it is the bottom slice.
	result.overlap = []
	for tail: Dictionary in [{"overlap": 9}, {}]:
		UiLook._slots = {"bubble": {"scale": 4, "part": {"slice": [0, 0, 0, 18], "tail": tail}}}
		result.overlap.append(UiLook.tail_overlap(2.0))
	for layout: Dictionary in cases.layouts:
		result.read.append(not Layout.parse(layout).is_empty())
	UiLook.setup({"version": 1})
	result.plain = [UiLook.font == null, UiLook.has("health"), UiLook.has("talk"), UiLook.shown("↑ −1")]
	var plain := Label.new()
	result.plain.append(UiLook.style(plain, "text", 2.0))
	plain.free()
	UiLook.setup(Layout.read())
	for box: Dictionary in cases.boxes:
		var image := UiLook.compose(UiLook._image("basic", box.file), box.slice, Vector2i(box.size[0], box.size[1]))
		result.boxes.append(Marshalls.raw_to_base64(image.get_data()))
	for role: String in ["text", "damage", "talk", "end"]:
		result.sizes[role] = UiLook.px(role)
	result.button = []
	for state in ["normal", "hover", "pressed", "normal"]:
		result.button.append("#" + UiLook.ink("again", state).to_html(false))
	result.ink = UiLook.ink("talk").to_html(false)
	result.barHeight = UiLook.bar_height("health")
	result.shown = UiLook.shown("↑ −1")
	for words: String in cases.words:
		result.wrapped.append(UiLook.wrapped(words, 16, cases.room))
	result.enemy = [not UiLook.enemy_bar.is_empty()]
	UiLook.setup(cases.layouts[1])
	var pointer := UiLook.picture_size("pointer")
	result.smooth = [UiLook.has("heart"), pointer.x, pointer.y, UiLook.bar_height("health")]
	result.enemy.append(not UiLook.enemy_bar.is_empty())
	# A box still on screen outlives the ones made after it.
	var bar: Dictionary = UiLook._slots.health
	var kept: WeakRef = weakref(UiLook._texture(bar, bar.part.frame.file, bar.part.frame, Vector2i(40, 40), Vector2(10, 10)))
	for i in UiLook.KEPT:
		UiLook._texture(bar, bar.part.frame.file, bar.part.frame, Vector2i(41 + i, 40), Vector2(10, 10))
	result.kept = kept.get_ref() != null
	# Black clear pixels around a white dot do not darken it when it is made smaller.
	var dot := Image.create_empty(16, 16, false, Image.FORMAT_RGBA8)
	dot.fill_rect(Rect2i(5, 5, 6, 6), Color.WHITE)
	var small := UiLook._sampled(dot, Vector2i(4, 4))
	result.rim = small.get_pixel(1, 1).r8
	UiLook.setup(cases.layouts[2])
	result.enemy.append(not UiLook.enemy_bar.is_empty())
	UiLook.setup({})
	result.enemy.append(not UiLook.enemy_bar.is_empty())
	print("UI_LOOK " + JSON.stringify(result))
	quit()
