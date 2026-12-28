extends RefCounted
## The pixel look of the game screen (workbench-screen.json `ui` and `font`): drawn parts from assets/ui/<set>/asset.json
## and a pixel font from assets/fonts/<id>/font.json. Without them every place draws as it did before.
## Everything here is in the game's own pixels and is enlarged by whole numbers only. Same rules as screenUi.ts.

const SETS := "res://assets/ui"
const FONTS := "res://assets/fonts"
## The usual height of each kind of text.
const USUAL := {"text": 11, "damage": 16, "talk": 12, "end": 24}
const LIGHT_INK := Color("#f4ead6")
const DARK_INK := Color("#241f2b")
const EDGE := Color("#14171e")
const AROUND: Array[Vector2] = [Vector2(-1, -1), Vector2(0, -1), Vector2(1, -1), Vector2(-1, 0), Vector2(1, 0), Vector2(-1, 1), Vector2(0, 1), Vector2(1, 1)]
## For a font without these signs.
const STAND_IN := {"↑": "▲", "↓": "▼", "←": "◀", "→": "▶", "−": "-"}
const KEPT := 64

## Null in a game without a pixel font.
static var font: FontFile
static var _font_px := 0
static var _sizes := {}
static var _slots := {}
static var _images := {}
static var _boxes := {}

static func setup(layout: Dictionary) -> void:
	font = null
	_slots = {}
	_images = {}
	_boxes = {}
	var chosen: Dictionary = layout.get("font", {})
	if not chosen.is_empty():
		_read_font(chosen)
	var sets := {}
	for slot: String in layout.get("ui", {}):
		var use: Dictionary = layout.ui[slot]
		if not sets.has(use.set):
			var raw: Variant = _json(SETS.path_join(use.set).path_join("asset.json"))
			sets[use.set] = raw.parts if raw is Dictionary and raw.get("parts") is Dictionary else {}
		var part: Variant = sets[use.set].get(use.part)
		if part is Dictionary and _drawable(use.set, use.part, part):
			_slots[slot] = {"set": use.set, "part": part}

static func _read_font(chosen: Dictionary) -> void:
	var folder := FONTS.path_join(chosen.id)
	var about: Variant = _json(folder.path_join("font.json"))
	if not about is Dictionary or not about.get("file") is String or not (about.get("px") is float and about.px >= 1.0):
		push_warning("도트 글꼴을 읽을 수 없습니다: " + folder)
		return
	var path := folder.path_join(about.file)
	var file: FontFile
	if ResourceLoader.exists(path, "FontFile"):
		file = load(path) as FontFile
	elif FileAccess.file_exists(path):
		file = FontFile.new()
		if file.load_dynamic_font(path) != OK:
			file = null
	if file == null:
		push_warning("도트 글꼴을 읽을 수 없습니다: " + path)
		return
	# A screen that fits any window also draws the letters at sizes between whole steps, where bare pixels break up.
	file.antialiasing = TextServer.FONT_ANTIALIASING_GRAY if ProjectSettings.get_setting("workbench_pixel_screen/smooth", false) else TextServer.FONT_ANTIALIASING_NONE
	file.hinting = TextServer.HINTING_NONE
	file.subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_DISABLED
	font = file
	_font_px = int(about.px)
	_sizes = chosen.get("sizes", {})

static func _json(path: String) -> Variant:
	return JSON.parse_string(FileAccess.get_file_as_string(path)) if FileAccess.file_exists(path) else null

static func _drawable(folder: String, name: String, part: Dictionary) -> bool:
	var pictures: Array = [part]
	if name == "bar":
		pictures = [part.get("frame"), part.get("fill")]
	elif name == "bubble":
		pictures.append(part.get("tail"))
	elif name == "button":
		pictures = [part.get("normal"), part.get("hover"), part.get("pressed")]
	return pictures.all(func(picture: Variant) -> bool:
		return picture is Dictionary and picture.get("file") is String and _image(folder, picture.file) != null)

static func _image(folder: String, file: String) -> Image:
	var path := SETS.path_join(folder).path_join(file)
	if not _images.has(path):
		var image: Image
		if ResourceLoader.exists(path, "Texture2D"):
			image = (load(path) as Texture2D).get_image()
		elif FileAccess.file_exists(path):
			image = Image.load_from_file(path)
		if image != null and not image.is_empty():
			if image.is_compressed():
				image.decompress()
			image.convert(Image.FORMAT_RGBA8)
		_images[path] = image
	return _images[path]

static func has(slot: String) -> bool:
	return _slots.has(slot)

## Single pictures keep their original size. A bubble's body is a box, its tail a picture.
static func picture(slot: String) -> Texture2D:
	if not has(slot):
		return null
	var use: Dictionary = _slots[slot]
	if not use.has("picture"):
		var part: Dictionary = use.part.tail if slot == "bubble" else use.part
		use.picture = ImageTexture.create_from_image(_image(use.set, part.file))
	return use.picture

static func tail_overlap() -> int:
	return int(_slots.bubble.part.slice[3])

## The widest edge of the slot's box.
static func edge(slot: String) -> int:
	var slice: Array = _slots[slot].part.slice
	return int(slice.max())

## Light text over a dark box and dark text over a light one.
static func ink(slot: String, state := "normal") -> Color:
	var use: Dictionary = _slots[slot]
	var key := "ink_" + state
	if not use.has(key):
		var part: Dictionary = use.part
		var image := _image(use.set, part.file if part.has("file") else part[state].file)
		var sum := 0.0
		var count := 0
		for y in range(int(part.slice[1]), image.get_height() - int(part.slice[3])):
			for x in range(int(part.slice[0]), image.get_width() - int(part.slice[2])):
				var color := image.get_pixel(x, y)
				if color.a > 0.0:
					sum += color.r8 * 0.299 + color.g8 * 0.587 + color.b8 * 0.114
					count += 1
		use[key] = DARK_INK if count > 0 and sum / count > 140.0 else LIGHT_INK
	return use[key]

static func draw_box(canvas: CanvasItem, slot: String, rect: Rect2, units: float, state := "normal", alpha := 1.0) -> void:
	var use: Dictionary = _slots[slot]
	var file: String = use.part.file if use.part.has("file") else use.part[state].file
	canvas.draw_texture_rect(_box(use.set, file, use.part.slice, Vector2i((rect.size / units).round())), rect, false, Color(1, 1, 1, alpha))

## The height a bar was drawn at.
static func bar_height(slot: String) -> int:
	return _image(_slots[slot].set, _slots[slot].part.frame.file).get_height()

## The full bar is drawn once and shown from the left up to `share`.
static func draw_bar(canvas: CanvasItem, slot: String, rect: Rect2, units: float, share: float) -> void:
	var use: Dictionary = _slots[slot]
	var part: Dictionary = use.part
	var whole := Vector2i((rect.size / units).round())
	canvas.draw_texture_rect(_box(use.set, part.frame.file, part.frame.slice, whole), rect, false)
	var inside := bar_inside(slot, whole)
	var cut := 0 if share <= 0.0 else maxi(1, roundi(inside.size.x * minf(1.0, share)))
	if cut < 1 or inside.size.x < 1 or inside.size.y < 1:
		return
	var shown := Vector2(cut, inside.size.y)
	canvas.draw_texture_rect_region(_box(use.set, part.fill.file, part.fill.slice, inside.size),
		Rect2(rect.position + Vector2(inside.position) * units, shown * units), Rect2(Vector2.ZERO, shown))

static func bar_inside(slot: String, whole: Vector2i) -> Rect2i:
	var inset: Array = _slots[slot].part.inset
	return Rect2i(int(inset[0]), int(inset[1]), whole.x - int(inset[0]) - int(inset[2]), whole.y - int(inset[1]) - int(inset[3]))

static func _box(folder: String, file: String, slice: Array, size: Vector2i) -> Texture2D:
	var key := [folder, file, size]
	if not _boxes.has(key):
		if _boxes.size() >= KEPT:
			_boxes.clear()
		_boxes[key] = ImageTexture.create_from_image(compose(_image(folder, file), slice, size.max(Vector2i.ONE)))
	return _boxes[key]

## Corners as they are; edges and middle repeated from the top left and cut at the end, never stretched.
static func compose(source: Image, slice: Array, size: Vector2i) -> Image:
	var made := Image.create_empty(size.x, size.y, false, Image.FORMAT_RGBA8)
	for across: Array in _cuts(source.get_width(), int(slice[0]), int(slice[2]), size.x):
		for down: Array in _cuts(source.get_height(), int(slice[1]), int(slice[3]), size.y):
			made.blit_rect(source, Rect2i(across[0], down[0], across[2], down[2]), Vector2i(across[1], down[1]))
	return made

## [from, to, length] along one side.
static func _cuts(whole: int, start: int, end: int, wanted: int) -> Array:
	if wanted < start + end:
		var first := mini(start, wanted)
		return [[0, 0, first], [whole - (wanted - first), first, wanted - first]]
	var middle := maxi(1, whole - start - end)
	var cuts := [[0, 0, start]]
	for at in range(start, wanted - end, middle):
		cuts.append([start, at, mini(middle, wanted - end - at)])
	cuts.append([whole - end, wanted - end, end])
	return cuts

## The height the font was drawn at, a whole number of times.
static func px(role: String) -> int:
	return _font_px * int(_sizes.get(role, maxi(1, roundi(float(USUAL[role]) / _font_px))))

## As px(), but fewer times when `words` would be wider than `width`.
static func px_within(role: String, words: String, units: float, width: float) -> int:
	var one := font.get_string_size(shown(words), HORIZONTAL_ALIGNMENT_LEFT, -1, _font_px).x
	return _font_px * clampi(floori(width / maxf(one, 1.0)), 1, roundi(px(role) * units / _font_px))

static func width(words: String, size: int) -> float:
	return font.get_string_size(shown(words), HORIZONTAL_ALIGNMENT_LEFT, -1, size).x

static func height(size: int) -> float:
	return font.get_ascent(size) + font.get_descent(size)

## Signs the font does not have are said with ones it has.
static func shown(words: String) -> String:
	if font == null:
		return words
	for sign: String in STAND_IN:
		if words.contains(sign) and not font.has_char(sign.unicode_at(0)):
			words = words.replace(sign, STAND_IN[sign])
	return words

## `at` is the baseline. `outline` is one dot, in the letters' own dots; `bold` letters are a dot wider and their outline two dots.
static func words(canvas: CanvasItem, at: Vector2, text: String, size: int, color: Color, outline := 0.0, bold := false) -> void:
	var line := shown(text)
	var from := at.round()
	var strokes: Array[Vector2] = [Vector2.ZERO]
	if bold:
		strokes.append(Vector2(outline, 0))
	if outline > 0.0:
		for ring in range(1, 3 if bold else 2):
			for way in AROUND:
				for stroke in strokes:
					canvas.draw_string(font, from + stroke + way * outline * ring, line, HORIZONTAL_ALIGNMENT_LEFT, -1, size, Color(EDGE, color.a))
	for stroke in strokes:
		canvas.draw_string(font, from + stroke, line, HORIZONTAL_ALIGNMENT_LEFT, -1, size, color)

## Lines that break at spaces only; a word wider than a whole line is the one thing cut inside.
static func wrapped(text: String, size: int, room: float) -> String:
	var lines: Array[String] = []
	for paragraph: String in shown(text).split("\n"):
		var line := ""
		for word: String in paragraph.split(" "):
			var longer := word if line.is_empty() else line + " " + word
			if width(longer, size) <= room:
				line = longer
				continue
			if not line.is_empty():
				lines.append(line)
			line = word
			while line.length() > 1 and width(line, size) > room:
				var count := line.length() - 1
				while count > 1 and width(line.left(count), size) > room:
					count -= 1
				lines.append(line.left(count))
				line = line.substr(count)
		lines.append(line)
	return "\n".join(lines)

## False, and nothing changes, in a game without a pixel font. A label's own outline is round, so it gets a shadow of one dot.
static func style(label: Label, role: String, units: float) -> bool:
	if font == null:
		return false
	label.add_theme_font_override("font", font)
	label.add_theme_font_size_override("font_size", _font_px * maxi(1, roundi(px(role) * units / _font_px)))
	label.add_theme_constant_override("outline_size", 0)
	label.add_theme_color_override("font_shadow_color", EDGE)
	label.add_theme_constant_override("shadow_outline_size", 0)
	for side: String in ["shadow_offset_x", "shadow_offset_y"]:
		label.add_theme_constant_override(side, maxi(1, roundi(units)))
	return true
