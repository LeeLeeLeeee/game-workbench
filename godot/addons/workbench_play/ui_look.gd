extends RefCounted
## The pixel look of the game screen (workbench-screen.json `ui` and `font`): drawn parts from assets/ui/<set>/asset.json
## and a pixel font from assets/fonts/<id>/font.json. Without them every place draws as it did before.
## Smooth sources use four picture pixels per game pixel. Same rules as screenUi.ts.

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
static var enemy_bar := {}
static var _images := {}
static var _boxes := {}
static var _older_boxes := {}
## The hearts, tail and pointer on screen, one size each. Apart from the boxes: hearts are drawn once and stay.
static var _pictures := {}

static func setup(layout: Dictionary) -> void:
	font = null
	_slots = {}
	_images = {}
	_boxes = {}
	_older_boxes = {}
	_pictures = {}
	var chosen: Dictionary = layout.get("font", {})
	if not chosen.is_empty():
		_read_font(chosen)
	var sets := {}
	for slot: String in layout.get("ui", {}):
		var use: Dictionary = layout.ui[slot]
		if not sets.has(use.set):
			var raw: Variant = _json(SETS.path_join(use.set).path_join("asset.json"))
			sets[use.set] = raw if raw is Dictionary and raw.get("parts") is Dictionary else {}
		var data: Dictionary = sets[use.set]
		var part: Variant = data.get("parts", {}).get(use.part)
		if part is Dictionary and _drawable(use.set, use.part, part):
			_slots[slot] = {"set": use.set, "part": part, "scale": 4 if data.get("display") == "smooth" else 1}

	# Dot bars are opt-in. A smooth bar follows health, or the boss if it is the only bar.
	var bar: Dictionary = _slots.get("health", _slots.get("boss", {}))
	enemy_bar = _slots.get("enemy", bar if bar.get("scale") == 4 else {})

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
	elif name == "heart":
		pictures = [part.get("full"), part.get("empty")]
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

static func draw_enemy(canvas: CanvasItem, at: Vector2, units: int, share: float) -> void:
	var use := enemy_bar
	# A camera that enlarges the room shows more of a smooth source.
	var dots := units * maxi(1, roundi(canvas.get_canvas_transform().get_scale().x)) if use.scale == 4 else units
	if not use.has(dots):
		use[dots] = [_mini(use, use.part.frame, Vector2i(16, 4), dots), _mini(use, use.part.fill, Vector2i(14, 2), dots)]
	var pair: Array = use[dots]
	var top := at - Vector2(0, 2 * units)
	canvas.draw_texture_rect(pair[0], Rect2(top, Vector2(16, 4) * units), false)
	if share > 0:
		var minimum := units if use.scale == 4 else 1
		var shown := Vector2(maxi(minimum, roundi(14 * units * minf(share, 1))), 2 * units)
		# At one dot, show the solid centre instead of the transparent rounded cap.
		var from := Vector2(7 * units, 0) if use.scale == 4 and shown.x == minimum else Vector2.ZERO
		canvas.draw_texture_rect_region(pair[1], Rect2(top + Vector2.ONE * units, shown), Rect2(from * dots / units, shown * dots / units))

## Keep a one-dot rim, independent of the big bar's inset. Always sample the original for each screen size.
static func _mini(use: Dictionary, part: Dictionary, size: Vector2i, units: int) -> Texture2D:
	var source := _image(use.set, part.file)
	var wide := maxi(source.get_width(), roundi(source.get_height() * size.x / float(size.y)))
	var image := compose(source, part.slice, Vector2i(wide, source.get_height()), part.get("stretch", false) == true, use.scale == 4)
	image.resize(size.x * units, size.y * units, Image.INTERPOLATE_LANCZOS if use.scale == 4 else Image.INTERPOLATE_NEAREST)
	return ImageTexture.create_from_image(image)

## Single pictures keep their natural size. A bubble's body is a box, its tail a picture.
static func picture_size(slot: String) -> Vector2:
	var use: Dictionary = _slots[slot]
	var part: Dictionary = use.part.tail if slot == "bubble" else use.part
	return Vector2(_image(use.set, part.file).get_size()) / use.scale

static func draw_picture(canvas: CanvasItem, slot: String, rect: Rect2, full := true) -> void:
	var use: Dictionary = _slots[slot]
	var part: Dictionary = use.part
	if slot == "bubble":
		part = part.tail
	elif slot == "heart":
		part = part.full if full else part.empty
	var source := _image(use.set, part.file)
	if slot == "heart": # Smaller hearts keep their size, in the middle of their 14 pixels.
		var units := rect.size.x / 14.0
		var side := Vector2(source.get_size())
		rect = Rect2(rect.position + ((Vector2.ONE * 14 * use.scale - side) / 2.0).floor() * units / use.scale, side * units / use.scale)
	var raster := Vector2i(rect.size.round()).max(Vector2i.ONE) if use.scale == 4 else source.get_size()
	var key := [slot, part.file]
	if not _pictures.has(key) or Vector2i(_pictures[key].get_size()) != raster:
		_pictures[key] = ImageTexture.create_from_image(_sampled(source, raster))
	canvas.draw_texture_rect(_pictures[key], rect, false)

## On whole screen pixels when the set measured it, so half a pixel does not land on either side by chance. As bubblePlace.
static func tail_overlap(units: float) -> float:
	var bubble: Dictionary = _slots.bubble.part
	var scale := float(_slots.bubble.scale)
	return ceilf(bubble.tail.overlap / scale * units) if bubble.tail.has("overlap") else bubble.slice[3] / scale * units

## The widest edge of the slot's box.
static func edge(slot: String) -> float:
	var slice: Array = _slots[slot].part.slice
	return slice.max() / float(_slots[slot].scale)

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
	var size := Vector2i((rect.size / units * use.scale).round())
	canvas.draw_texture_rect(_texture(use, file, use.part, size, rect.size), rect, false, Color(1, 1, 1, alpha))

static func bar_height(slot: String) -> float:
	var use: Dictionary = _slots[slot]
	return _image(use.set, use.part.frame.file).get_height() / float(use.scale)

## The full bar is drawn once and shown from the left up to share. Keep one game pixel while alive.
static func draw_bar(canvas: CanvasItem, slot: String, rect: Rect2, units: float, share: float) -> void:
	var use: Dictionary = _slots[slot]
	var part: Dictionary = use.part
	var scale: int = use.scale
	var whole := Vector2i((rect.size / units * scale).round())
	canvas.draw_texture_rect(_texture(use, part.frame.file, part.frame, whole, rect.size), rect, false)
	var inside := bar_inside(slot, Vector2(whole) / scale)
	if share <= 0 or not inside.has_area():
		return
	var size := Vector2i((inside.size * scale).round())
	var cut := mini(size.x, maxi(scale, roundi(size.x * share)))
	var fill := _texture(use, part.fill.file, part.fill, size, inside.size * units)
	var portion := Vector2(float(cut) / size.x, 1)
	# A tiny fill must not disappear into the transparent left cap.
	var start := Vector2(floorf((1 - portion.x) * fill.get_width() / 2), 0) if scale == 4 and cut <= maxi(scale, part.fill.slice[0]) else Vector2.ZERO
	canvas.draw_texture_rect_region(fill, Rect2(rect.position + inside.position * units, inside.size * units * portion),
		Rect2(start, fill.get_size() * portion))

static func bar_inside(slot: String, whole: Vector2) -> Rect2:
	var use: Dictionary = _slots[slot]
	var inset: Array = use.part.inset
	var at: Vector2 = Vector2(inset[0], inset[1]) / use.scale
	return Rect2(at, whole - at - Vector2(inset[2], inset[3]) / use.scale)

## Assemble in source pixels before sampling at the destination size. Other parts may still need nearest filtering.
static func _texture(use: Dictionary, file: String, part: Dictionary, size: Vector2i, target: Vector2) -> Texture2D:
	var raster := Vector2i(target.round()).max(Vector2i.ONE) if use.scale == 4 else size
	var stretch: bool = part.get("stretch", false) == true
	var key := [use.set, file, part.slice, size, raster, stretch]
	if not _boxes.has(key):
		if _boxes.size() >= KEPT:
			_older_boxes = _boxes # Some of them are still on screen.
			_boxes = {}
		_boxes[key] = _older_boxes[key] if _older_boxes.has(key) else ImageTexture.create_from_image(_sampled(compose(_image(use.set, file), part.slice, size.max(Vector2i.ONE), stretch, use.scale == 4), raster))
	return _boxes[key]

static func _sampled(source: Image, size: Vector2i) -> Image:
	if source.get_size() == size:
		return source
	var image := source.duplicate() as Image
	image.fix_alpha_edges() # Clear pixels are often black, which would darken the rim.
	image.resize(size.x, size.y, Image.INTERPOLATE_LANCZOS)
	return image

## Keep corners at source scale. Repeat by default, or scale just the middle of each axis.
static func compose(source: Image, slice: Array, size: Vector2i, stretch := false, smooth := false) -> Image:
	var wide := Image.create_empty(size.x, source.get_height(), false, Image.FORMAT_RGBA8)
	for across: Array in _cuts(source.get_width(), int(slice[0]), int(slice[2]), size.x, stretch):
		_strip(wide, source, Rect2i(across[0], 0, across[2], source.get_height()), Vector2i(across[1], 0), Vector2i(across[3], source.get_height()), smooth)
	var made := Image.create_empty(size.x, size.y, false, Image.FORMAT_RGBA8)
	for down: Array in _cuts(source.get_height(), int(slice[1]), int(slice[3]), size.y, stretch):
		_strip(made, wide, Rect2i(0, down[0], size.x, down[2]), Vector2i(0, down[1]), Vector2i(size.x, down[3]), smooth)
	return made

static func _strip(target: Image, source: Image, rect: Rect2i, at: Vector2i, size: Vector2i, smooth: bool) -> void:
	if rect.size == size:
		target.blit_rect(source, rect, at)
		return
	var strip := source.get_region(rect)
	if smooth:
		strip.fix_alpha_edges() # As in _sampled.
	strip.resize(size.x, size.y, Image.INTERPOLATE_BILINEAR if smooth else Image.INTERPOLATE_NEAREST)
	target.blit_rect(strip, Rect2i(Vector2i.ZERO, size), at)

## [from, to, source length, target length] along one side.
static func _cuts(whole: int, start: int, end: int, wanted: int, stretch: bool) -> Array:
	if wanted <= start + end:
		var first := mini(start, wanted)
		var last := wanted - first
		return [[0, 0, first, first], [whole - last, first, last, last]]
	var middle := maxi(1, whole - start - end)
	var cuts := [[0, 0, start, start]]
	if stretch:
		cuts.append([start, start, middle, wanted - start - end])
	else:
		for at in range(start, wanted - end, middle):
			var length := mini(middle, wanted - end - at)
			cuts.append([start, at, length, length])
	cuts.append([whole - end, wanted - end, end, end])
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
