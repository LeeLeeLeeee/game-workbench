extends Control
## Presentation only. Combat and room state stay with the nodes that own them.

const Layout = preload("screen_layout.gd")
const MiniMap = preload("screen_minimap.gd")
const PixelScreen = preload("pixel_screen.gd")
const PlayerLife = preload("player_life.gd")
const CharacterSettings = preload("character_settings.gd")
const RoomLinks = preload("room_links.gd")
const Weapons = preload("weapons.gd")
const UiLook = preload("ui_look.gd")
const DAMAGE_SECONDS := 0.65
const DAMAGE_FONT_SIZE := 16
const DEFAULT_AMMO := {"at": {"right": 8, "bottom": 8}}
const DEFAULT_BOSS := {"at": {"center": 0, "top": 8}, "width": 200}

var layout: Dictionary
var links: RoomLinks
var life: PlayerLife
var weapons: Weapons
var pixel_screen := false
var _units := 1
var _screen := Vector2.ZERO
var _talk_box := Rect2()
var _images := {}
var _bosses: Array[Dictionary] = []
var _damage: Array[Dictionary] = []
var _minimap: MiniMap
var _damage_font := FontVariation.new()
var _task_widths: Array[float] = []
var _task_scale := 0

func setup(config: Dictionary, room_links: RoomLinks, player_life: PlayerLife, pixel: bool, data: Dictionary) -> void:
	layout = config
	links = room_links
	life = player_life
	pixel_screen = pixel
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_damage_font.base_font = ThemeDB.fallback_font
	_damage_font.variation_embolden = 0.65
	for key: String in ["health", "coin", "key", "ammo"]:
		var path: String = layout.get(key, {}).get("image", "")
		var resource := "res://" + path
		if not path.is_empty() and (ResourceLoader.exists(resource) or FileAccess.file_exists(resource)):
			var texture := PlayerLife._texture(resource)
			if texture != null:
				_images[key] = texture
	if layout.has("minimap"):
		links.hud_visit()
		_minimap = MiniMap.new()
		_minimap.setup(links.hud_room_id(), data)

static func configured_boss(fighter: Dictionary) -> bool:
	return fighter.role == "boss" and (fighter.settings.has("hp") or not fighter.settings.get("phases", []).is_empty()
		or CharacterSettings.fighter_values(fighter.mark.get("override")).has("hp"))

func engaged(fighter: Dictionary) -> void:
	if fighter.role != "boss" or (not layout.has("boss") and not configured_boss(fighter)):
		return
	if not _bosses.any(func(boss: Dictionary) -> bool: return is_same(boss, fighter)):
		_bosses.append(fighter)

func shows_boss(fighter: Dictionary) -> bool:
	return not _bosses.is_empty() and is_same(_bosses[0], fighter)

func damaged(point: Vector2, amount: int, hero := false) -> void:
	if layout.has("damageNumbers") and amount > 0:
		_damage.append({"point": point, "amount": amount, "hero": hero, "age": 0.0})

func _process(delta: float) -> void:
	while not _bosses.is_empty() and (_bosses[0].hp <= 0 or not is_instance_valid(_bosses[0].node)):
		_bosses.pop_front()
	for entry: Dictionary in _damage:
		entry.age += delta
	_damage = _damage.filter(func(entry: Dictionary) -> bool: return entry.age < DAMAGE_SECONDS)
	queue_redraw()

func set_talk_box(box: Rect2) -> void:
	_talk_box = box
	if is_instance_valid(life) and not layout.has("health") and not layout.get("hidden", {}).has("health"):
		life.show_hearts_outside(box)
	queue_redraw() # The regular HUD process is paused during dialogue.

func _measure() -> void:
	_units = PixelScreen.world_ui_units(get_viewport().get_visible_rect().size.y) if pixel_screen else PixelScreen.hud_units(get_viewport())
	_screen = get_viewport().get_visible_rect().size

func _draw() -> void:
	_measure()
	if is_instance_valid(life) and layout.has("health"):
		_draw_health(layout.health)
	if not _bosses.is_empty() and not layout.get("hidden", {}).has("boss"):
		_draw_boss(_bosses[0])
	if layout.has("coin"):
		_counter("coin", links.hud_coin_count(), Color("#f5c66d"))
	if layout.has("key"):
		_counter("key", links.hud_key_count(), Color("#9ed9f2"))
	if _shows_ammo():
		_draw_ammo()
	if _minimap != null:
		_minimap.draw(self, _minimap_box(), links.hud_visited(), links.hud_routes(), _units)
	if showing_task():
		_draw_task()
	var occupied: Array[Rect2] = []
	for entry: Dictionary in _damage:
		var point: Vector2 = get_viewport().get_canvas_transform() * entry.point
		var words := "−%d" % entry.amount
		var color := Color("#ff869a") if entry.hero else Color("#ffe7a5")
		color.a = minf(1.0, (DAMAGE_SECONDS - entry.age) * 5.0)
		var custom := UiLook.font != null
		var size_px := (UiLook.px("damage") if custom else DAMAGE_FONT_SIZE) * _units
		var width := UiLook.width(words, size_px) if custom else _damage_font.get_string_size(words, HORIZONTAL_ALIGNMENT_LEFT, -1, size_px).x
		var at := _damage_position(point, entry, Vector2(width, size_px), occupied)
		if custom:
			UiLook.words(self, at, words, size_px, color, _units, true)
		else:
			_text(at, words, color, DAMAGE_FONT_SIZE, _damage_font)

## Place each number beside the closest overlapping group, including the outline.
func _damage_position(point: Vector2, entry: Dictionary, extent: Vector2, occupied: Array[Rect2]) -> Vector2:
	var pad := 3.0 * _units
	var x := clampf(point.x - extent.x / 2, pad, maxf(pad, _screen.x - extent.x - pad))
	# Keep the sideways shift while older hits fade away.
	var origin := x
	x = clampf(x + entry.get("shift", 0.0) * _units, pad, maxf(pad, _screen.x - extent.x - pad))
	var y := maxf(extent.y + pad, point.y - (4 + 24 * entry.age) * _units)
	var box := Rect2(Vector2(x, y - extent.y), extent).grow(pad)
	var left := box
	var right := box
	for other in occupied:
		if right.intersects(other):
			right.position.x = other.end.x
	for i in range(occupied.size() - 1, -1, -1):
		if left.intersects(occupied[i]):
			left.position.x = occupied[i].position.x - left.size.x
	if left.position.x >= 0 and (right.end.x > _screen.x or box.position.x - left.position.x < right.position.x - box.position.x):
		box = left
	else:
		box = right
	entry.shift = (box.position.x + pad - origin) / _units
	occupied.insert(occupied.bsearch_custom(box, func(a: Rect2, b: Rect2) -> bool: return a.position.x < b.position.x), box)
	return Vector2(box.position.x + pad, y).round()

func has_placed_pieces() -> bool:
	return ["health", "boss", "coin", "key", "ammo", "minimap"].any(func(key: String) -> bool: return layout.has(key))

## Boxes of placed pieces in HUD pixels, before magnification.
func placed_boxes() -> Array[Rect2]:
	_measure()
	var boxes: Array[Rect2] = []
	if is_instance_valid(life) and layout.has("health"):
		boxes.append(_health_box(layout.health))
	if layout.has("boss"):
		boxes.append(_boss_box(layout.boss))
	if layout.has("coin"):
		boxes.append(_counter_box("coin", links.hud_coin_count()))
	if layout.has("key"):
		boxes.append(_counter_box("key", links.hud_key_count()))
	if layout.has("ammo") and _shows_ammo():
		boxes.append(_ammo_box())
	if _minimap != null:
		boxes.append(_minimap_box())
	for i in boxes.size():
		boxes[i] = Rect2(boxes[i].position / _units, boxes[i].size / _units)
	return boxes

func showing_task() -> bool:
	return not links.task.is_empty() and not links.task_done and is_instance_valid(life) and not life.down

func _task_parts() -> Array:
	var parts := []
	if links.task.has("seconds"):
		var seconds := ceili(links.task_left - 0.000001)
		var hurry := seconds <= 5
		parts.append(["남은 시간", 9, Color.WHITE])
		parts.append(["%d:%02d" % [seconds / 60, seconds % 60], 16 if hurry else 12, Color("#ff907b" if hurry else "#ffda97")])
	if links.task.has("fell"):
		var count := links.task_felled.size()
		var done := count >= int(links.task.fell)
		var color := Color("#adcec4") if done else Color.WHITE
		parts.append(["쓰러뜨림", 9, color])
		parts.append(["%d / %d" % [mini(count, links.task.fell), links.task.fell], 11, color])
		parts.append(["완료" if done else "", 9, color])
	return parts

func task_box() -> Rect2:
	var boxes := placed_boxes()
	if life._hearts.visible:
		boxes.append(Rect2(life._hearts.position / _units, life._hearts.size / _units))
	if not _bosses.is_empty() and not layout.has("boss"):
		var boss := _boss_box(DEFAULT_BOSS)
		boxes.append(Rect2(boss.position / _units, boss.size / _units))
	# Reserve the largest clock and the completion mark before the first frame.
	if _task_scale != _units:
		_task_scale = _units
		_task_widths.clear()
		if links.task.has("seconds"):
			_task_widths.append(_task_width("남은 시간", 9))
			var minutes := str(int(links.task.seconds / 60)).length()
			_task_widths.append(_digits(minutes + 2, 16) + _task_width(":", 16))
		if links.task.has("fell"):
			_task_widths.append(_task_width("쓰러뜨림", 9))
			_task_widths.append(_digits(str(int(links.task.fell)).length(), 11) + _task_width(" / %d" % links.task.fell, 11))
			_task_widths.append(_task_width("완료", 9))
	var width := 10.0 + 6.0 * _task_widths.size()
	for slot in _task_widths:
		width += slot
	var size_px := _screen / _units
	var box := Rect2(floorf((size_px.x - width) / 2), 5, width, 23)
	box.position.y = Layout.info_top(box, size_px.y, boxes)
	return box

func _digits(count: int, size_px: int) -> float:
	var widest := 0.0
	for digit in 10:
		widest = maxf(widest, _task_width(str(digit), size_px))
	return widest * count

func _task_width(words: String, size_px: int) -> float:
	if UiLook.font != null:
		return ceilf(UiLook.width(words, size_px))
	return ceilf(ThemeDB.fallback_font.get_string_size(words, HORIZONTAL_ALIGNMENT_LEFT, -1, size_px * _units).x / _units)

func _draw_task() -> void:
	var box := task_box()
	var panel := Rect2(box.position * _units, box.size * _units)
	if _talk_box.intersects(panel):
		return
	draw_rect(panel, Color("#0c1324da"))
	var x := box.position.x + 8
	var parts := _task_parts()
	for i in parts.size():
		var part: Array = parts[i]
		var at := Vector2(x, floorf(box.get_center().y + part[1] * 0.38)) * _units
		if UiLook.font != null:
			UiLook.words(self, at, part[0], part[1] * _units, part[2])
		else:
			draw_string(ThemeDB.fallback_font, at, part[0], HORIZONTAL_ALIGNMENT_LEFT, -1, part[1] * _units, part[2])
		x += _task_widths[i] + 6

func _minimap_box() -> Rect2:
	var width := _width(layout.minimap.width)
	return _box(layout.minimap, Vector2(width, roundf(width * 0.62)))

func _width(value: float) -> float:
	return minf(value, _screen.x / _units)

func _box(piece: Dictionary, size_px: Vector2) -> Rect2:
	var drawn := (size_px * _units).min(_screen)
	return Rect2(Layout.place(piece.at, _screen / _units, drawn / _units) * _units, drawn)

func _text(at: Vector2, words: String, color := Color.WHITE, font_size := 11, font: Font = null) -> void:
	if UiLook.font != null:
		UiLook.words(self, at, words, UiLook.px("text") * _units, color, _units)
		return
	if font == null:
		font = ThemeDB.fallback_font
	draw_string_outline(font, at, words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size * _units, 4 * _units, Color(0, 0, 0, color.a * 0.85))
	draw_string(font, at, words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size * _units, color)

func _text_width(words: String) -> float:
	if UiLook.font != null:
		return UiLook.width(words, UiLook.px("text"))
	return ThemeDB.fallback_font.get_string_size(words, HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x

## A line of a picture and its words: how high, where the picture starts and where the words stand.
func _row() -> float:
	return 14.0 if UiLook.font == null else maxf(14.0, UiLook.height(UiLook.px("text")))

func _icon_top() -> float:
	return floorf((_row() - 14.0) / 2.0)

func _baseline() -> float:
	if UiLook.font == null:
		return 11.0
	var size := UiLook.px("text")
	return floorf((_row() - UiLook.height(size)) / 2.0) + UiLook.font.get_ascent(size)

func _bar(rect: Rect2, hp: int, max_hp: int, color: Color, slot: String) -> void:
	if UiLook.has(slot):
		UiLook.draw_bar(self, slot, rect, _units, float(hp) / max_hp)
		return
	draw_rect(rect, Color("#171621"))
	var inside := rect.grow(-_units)
	if inside.has_area():
		draw_rect(Rect2(inside.position, Vector2(roundf(inside.size.x * hp / max_hp), inside.size.y)), color)
	draw_rect(rect, Color("#d2b7b5"), false, _units)

func _health_box(piece: Dictionary) -> Rect2:
	if piece.style == "bar":
		return _box(piece, Vector2(_width(piece.get("width", 80)), _bar_height(piece, "health", 14)))
	if piece.style == "number" or life.max_hp > 12:
		var padding := 18 if _images.has("health") or piece.style == "hearts" else 0
		var max_words := "%d/%d" % [life.max_hp, life.max_hp]
		return _box(piece, Vector2(padding + _text_width(max_words), _row()))
	return _box(piece, Vector2(life.max_hp * 18 - 4, 14))

func _draw_health(piece: Dictionary) -> void:
	var box := _health_box(piece)
	if _talk_box.intersects(box):
		return
	var icon: Texture2D = _images.get("health")
	if piece.style == "bar":
		_bar(box, life.hp, life.max_hp, Color("#e8506a"), "health")
		if icon != null:
			draw_texture_rect(icon, Rect2(box.position + Vector2(1.0, floorf((box.size.y / _units - 12.0) / 2.0)) * _units, Vector2.ONE * 12 * _units), false)
		return
	if piece.style == "number" or life.max_hp > 12:
		var has_icon: bool = icon != null or piece.style == "hearts"
		if has_icon:
			_heart(box.position + Vector2(0, _icon_top()) * _units, icon, life.hp > 0, 14 * _units)
		_text(box.position + Vector2(18 if has_icon else 0, _baseline()) * _units, "%d/%d" % [life.hp, life.max_hp])
		return
	for i in life.max_hp:
		_heart(box.position + Vector2(i * 18 * _units, 0), icon, i < life.hp, 14 * _units)

func _heart(at: Vector2, icon: Texture2D, full: bool, side: float) -> void:
	if icon != null:
		draw_texture_rect(icon, Rect2(at, Vector2.ONE * side), false, Color.WHITE if full else Color(0.35, 0.35, 0.35, 0.65))
		return
	if UiLook.has("heart"):
		UiLook.draw_picture(self, "heart", Rect2(at, Vector2.ONE * side), full)
		return
	var shape := PlayerLife.Hearts._heart(at, side)
	draw_colored_polygon(shape, Color("#e8506a") if full else Color("#15131cba"))
	shape.append(shape[0])
	draw_polyline(shape, Color("#f1dce4"), _units)

func _counter_box(key: String, count: int) -> Rect2:
	return _box(layout[key], Vector2(18 + _text_width(str(count)), _row()))

func _counter(key: String, count: int, color: Color) -> void:
	var words := str(count)
	var row := _counter_box(key, count).position
	var at := row + Vector2(0, _icon_top()) * _units
	if _images.has(key):
		draw_texture_rect(_images[key], Rect2(at, Vector2.ONE * 14 * _units), false)
	elif key == "coin":
		draw_circle(at + Vector2(7, 7) * _units, 5 * _units, color)
		draw_arc(at + Vector2(7, 7) * _units, 4 * _units, 0, TAU, 12, Color("#ad7134"), _units)
	else:
		draw_arc(at + Vector2(5, 5) * _units, 3 * _units, 0, TAU, 12, color, 2 * _units)
		draw_line(at + Vector2(7, 7) * _units, at + Vector2(13, 13) * _units, color, 2 * _units)
		draw_line(at + Vector2(10, 11) * _units, at + Vector2(9, 13) * _units, color, 2 * _units)
	_text(row + Vector2(18, _baseline()) * _units, words)

func _shows_ammo() -> bool:
	return not layout.get("hidden", {}).has("ammo") and is_instance_valid(weapons) and weapons.counts_shots()

func _ammo_words() -> String:
	return str(weapons.held.loaded) + (" / %d" % weapons.held.reserve if weapons.held.has("reserve") else "")

func _ammo_box() -> Rect2:
	return _box(layout.get("ammo", DEFAULT_AMMO), Vector2(18 + _text_width(_ammo_words()), _row()))

func _draw_ammo() -> void:
	var box := _ammo_box()
	var at := box.position + Vector2(0, _icon_top()) * _units
	if _images.has("ammo"):
		draw_texture_rect(_images.ammo, Rect2(at, Vector2.ONE * 14 * _units), false)
	else:
		draw_rect(Rect2(at + Vector2(5, 5) * _units, Vector2(5, 8) * _units), Color("#d9a04a"))
		draw_rect(Rect2(at + Vector2(6, 2) * _units, Vector2(3, 3) * _units), Color("#f3e2b8"))
	_text(box.position + Vector2(18, _baseline()) * _units, _ammo_words(), Color("#ff6b6b") if weapons.short_left > 0.0 else Color.WHITE)
	if weapons.reloading():
		var line := Rect2(box.position + Vector2(0, box.size.y + _units), Vector2(box.size.x, 2 * _units))
		draw_rect(line, Color("#171621"))
		draw_rect(Rect2(line.position, Vector2(roundf(line.size.x * weapons.reload_part()), line.size.y)), Color("#f3e2b8"))

## The name over the bar.
func _boss_title() -> float:
	return 13.0 if UiLook.font == null else UiLook.height(UiLook.px("text")) + 1.0

## As high as the person made it, else as it was drawn; `usual` for the plain bar.
func _bar_height(piece: Dictionary, slot: String, usual: int) -> float:
	return float(piece.get("height", UiLook.bar_height(slot) if UiLook.has(slot) else usual))

func _boss_box(piece: Dictionary) -> Rect2:
	return _box(piece, Vector2(_width(piece.width), _boss_title() + _bar_height(piece, "boss", 10) + 1.0))

func _draw_boss(boss: Dictionary) -> void:
	var piece: Dictionary = layout.get("boss", DEFAULT_BOSS)
	var box := _boss_box(piece)
	if _talk_box.intersects(box):
		return
	var bar := Rect2(box.position + Vector2(0, _boss_title() * _units), Vector2(box.size.x, _bar_height(piece, "boss", 10) * _units))
	var color := Color("#bb576c")
	for phase: Dictionary in boss.settings.get("phases", []):
		if boss.hp <= CharacterSettings.phase_hp(boss.max_hp, phase.belowPercent):
			color = Color("#da7951")
	_bar(bar, boss.hp, boss.max_hp, color, "boss")
	if UiLook.has("boss"): # The marks stand on the filled part, not on the frame.
		var inside := UiLook.bar_inside("boss", bar.size / _units)
		bar = Rect2(bar.position + Vector2(inside.position) * _units, Vector2(inside.size) * _units)
	for phase: Dictionary in boss.settings.get("phases", []):
		var edge: float = float(CharacterSettings.phase_hp(boss.max_hp, phase.belowPercent)) / boss.max_hp
		var x := bar.position.x + roundf(bar.size.x * edge)
		draw_line(Vector2(x, bar.position.y), Vector2(x, bar.end.y), Color("#fbd7a2"), _units)
	var title := str(boss.asset.get("displayName", boss.mark.asset))
	_text(Vector2(maxf(box.position.x, box.get_center().x - _text_width(title) * _units / 2), box.position.y + (10.0 if UiLook.font == null else UiLook.font.get_ascent(UiLook.px("text"))) * _units), title)
