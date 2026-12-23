extends Control
## Presentation only. Combat and room state stay with the nodes that own them.

const Layout = preload("screen_layout.gd")
const MiniMap = preload("screen_minimap.gd")
const PixelScreen = preload("pixel_screen.gd")
const PlayerLife = preload("player_life.gd")
const CharacterSettings = preload("character_settings.gd")
const RoomLinks = preload("room_links.gd")
const Weapons = preload("weapons.gd")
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
var _images := {}
var _bosses: Array[Dictionary] = []
var _damage: Array[Dictionary] = []
var _minimap: MiniMap
var _damage_font := FontVariation.new()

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

func damaged(point: Vector2, amount: int) -> void:
	if layout.has("damageNumbers") and amount > 0:
		_damage.append({"point": point, "amount": amount, "age": 0.0})

func _process(delta: float) -> void:
	while not _bosses.is_empty() and (_bosses[0].hp <= 0 or not is_instance_valid(_bosses[0].node)):
		_bosses.pop_front()
	for entry: Dictionary in _damage:
		entry.age += delta
	_damage = _damage.filter(func(entry: Dictionary) -> bool: return entry.age < DAMAGE_SECONDS)
	queue_redraw()

func _measure() -> void:
	_units = 1 if pixel_screen else PixelScreen.hud_units(get_viewport())
	_screen = get_viewport().get_visible_rect().size

func _draw() -> void:
	_measure()
	if is_instance_valid(life) and layout.has("health"):
		_draw_health(layout.health)
	if not _bosses.is_empty():
		_draw_boss(_bosses[0])
	if layout.has("coin"):
		_counter("coin", links.hud_coin_count(), Color("#f5c66d"))
	if layout.has("key"):
		_counter("key", links.hud_key_count(), Color("#9ed9f2"))
	if _shows_ammo():
		_draw_ammo()
	if _minimap != null:
		_minimap.draw(self, _minimap_box(), links.hud_visited(), links.hud_routes(), _units)
	for entry: Dictionary in _damage:
		var point: Vector2 = get_viewport().get_canvas_transform() * entry.point
		var words := "−%d" % entry.amount
		var color := Color("#ffe7a5")
		color.a = minf(1.0, (DAMAGE_SECONDS - entry.age) * 5.0)
		var font_size := DAMAGE_FONT_SIZE * _units
		var width := _damage_font.get_string_size(words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x
		var at := Vector2(clampf(point.x - width / 2, 2.0 * _units, maxf(2.0 * _units, _screen.x - width - 2.0 * _units)),
			maxf((DAMAGE_FONT_SIZE + 2) * _units, point.y - (4 + 24 * entry.age) * _units))
		_text(at.round(), words, color, DAMAGE_FONT_SIZE, _damage_font)

func has_placed_pieces() -> bool:
	return ["health", "boss", "coin", "key", "ammo", "minimap"].any(func(key: String) -> bool: return layout.has(key))

## Boxes of placed pieces in HUD pixels, before magnification.
func placed_boxes() -> Array[Rect2]:
	_measure()
	var boxes: Array[Rect2] = []
	if is_instance_valid(life) and layout.has("health"):
		boxes.append(_health_box(layout.health))
	if layout.has("boss"):
		boxes.append(_box(layout.boss, Vector2(_width(layout.boss.width), 24)))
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

func _minimap_box() -> Rect2:
	var width := _width(layout.minimap.width)
	return _box(layout.minimap, Vector2(width, roundf(width * 0.62)))

func _width(value: float) -> float:
	return minf(value, _screen.x / _units)

func _box(piece: Dictionary, size_px: Vector2) -> Rect2:
	var drawn := (size_px * _units).min(_screen)
	return Rect2(Layout.place(piece.at, _screen / _units, drawn / _units) * _units, drawn)

func _text(at: Vector2, words: String, color := Color.WHITE, font_size := 11, font: Font = null) -> void:
	if font == null:
		font = ThemeDB.fallback_font
	draw_string_outline(font, at, words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size * _units, 2 * _units, Color(0, 0, 0, color.a * 0.85))
	draw_string(font, at, words, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size * _units, color)

func _text_width(words: String) -> float:
	return ThemeDB.fallback_font.get_string_size(words, HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x

func _bar(rect: Rect2, hp: int, max_hp: int, color: Color) -> void:
	draw_rect(rect, Color("#171621"))
	var inside := rect.grow(-_units)
	if inside.has_area():
		draw_rect(Rect2(inside.position, Vector2(roundf(inside.size.x * hp / max_hp), inside.size.y)), color)
	draw_rect(rect, Color("#d2b7b5"), false, _units)

func _health_box(piece: Dictionary) -> Rect2:
	if piece.style == "bar":
		return _box(piece, Vector2(_width(piece.get("width", 80)), 14))
	if piece.style == "number" or life.max_hp > 12:
		var padding := 18 if _images.has("health") or piece.style == "hearts" else 0
		var max_words := "%d/%d" % [life.max_hp, life.max_hp]
		return _box(piece, Vector2(padding + _text_width(max_words), 14))
	return _box(piece, Vector2(life.max_hp * 18 - 4, 14))

func _draw_health(piece: Dictionary) -> void:
	var box := _health_box(piece)
	var icon: Texture2D = _images.get("health")
	if piece.style == "bar":
		_bar(box, life.hp, life.max_hp, Color("#e8506a"))
		if icon != null:
			draw_texture_rect(icon, Rect2(box.position + Vector2.ONE * _units, Vector2.ONE * 12 * _units), false)
		return
	if piece.style == "number" or life.max_hp > 12:
		var has_icon: bool = icon != null or piece.style == "hearts"
		if has_icon:
			_heart(box.position, icon, life.hp > 0, 14 * _units)
		_text(box.position + Vector2(18 if has_icon else 0, 11) * _units, "%d/%d" % [life.hp, life.max_hp])
		return
	for i in life.max_hp:
		_heart(box.position + Vector2(i * 18 * _units, 0), icon, i < life.hp, 14 * _units)

func _heart(at: Vector2, icon: Texture2D, full: bool, side: float) -> void:
	if icon != null:
		draw_texture_rect(icon, Rect2(at, Vector2.ONE * side), false, Color.WHITE if full else Color(0.35, 0.35, 0.35, 0.65))
		return
	var shape := PlayerLife.Hearts._heart(at, side)
	draw_colored_polygon(shape, Color("#e8506a") if full else Color("#15131cba"))
	shape.append(shape[0])
	draw_polyline(shape, Color("#f1dce4"), _units)

func _counter_box(key: String, count: int) -> Rect2:
	return _box(layout[key], Vector2(18 + _text_width(str(count)), 14))

func _counter(key: String, count: int, color: Color) -> void:
	var words := str(count)
	var box := _counter_box(key, count)
	var at := box.position
	if _images.has(key):
		draw_texture_rect(_images[key], Rect2(at, Vector2.ONE * 14 * _units), false)
	elif key == "coin":
		draw_circle(at + Vector2(7, 7) * _units, 5 * _units, color)
		draw_arc(at + Vector2(7, 7) * _units, 4 * _units, 0, TAU, 12, Color("#ad7134"), _units)
	else:
		draw_arc(at + Vector2(5, 5) * _units, 3 * _units, 0, TAU, 12, color, 2 * _units)
		draw_line(at + Vector2(7, 7) * _units, at + Vector2(13, 13) * _units, color, 2 * _units)
		draw_line(at + Vector2(10, 11) * _units, at + Vector2(9, 13) * _units, color, 2 * _units)
	_text(at + Vector2(18, 11) * _units, words)

func _shows_ammo() -> bool:
	return is_instance_valid(weapons) and weapons.counts_shots()

func _ammo_words() -> String:
	return str(weapons.held.loaded) + (" / %d" % weapons.held.reserve if weapons.held.has("reserve") else "")

func _ammo_box() -> Rect2:
	return _box(layout.get("ammo", DEFAULT_AMMO), Vector2(18 + _text_width(_ammo_words()), 14))

func _draw_ammo() -> void:
	var box := _ammo_box()
	if _images.has("ammo"):
		draw_texture_rect(_images.ammo, Rect2(box.position, Vector2.ONE * 14 * _units), false)
	else:
		draw_rect(Rect2(box.position + Vector2(5, 5) * _units, Vector2(5, 8) * _units), Color("#d9a04a"))
		draw_rect(Rect2(box.position + Vector2(6, 2) * _units, Vector2(3, 3) * _units), Color("#f3e2b8"))
	_text(box.position + Vector2(18, 11) * _units, _ammo_words(), Color("#ff6b6b") if weapons.short_left > 0.0 else Color.WHITE)
	if weapons.reloading():
		var line := Rect2(box.position + Vector2(0, 15 * _units), Vector2(box.size.x, 2 * _units))
		draw_rect(line, Color("#171621"))
		draw_rect(Rect2(line.position, Vector2(roundf(line.size.x * weapons.reload_part()), line.size.y)), Color("#f3e2b8"))

func _draw_boss(boss: Dictionary) -> void:
	var piece: Dictionary = layout.get("boss", DEFAULT_BOSS)
	var box := _box(piece, Vector2(_width(piece.width), 24))
	var bar := Rect2(box.position + Vector2(0, 13 * _units), Vector2(box.size.x, 10 * _units))
	var color := Color("#bb576c")
	for phase: Dictionary in boss.settings.get("phases", []):
		if boss.hp <= CharacterSettings.phase_hp(boss.max_hp, phase.belowPercent):
			color = Color("#da7951")
	_bar(bar, boss.hp, boss.max_hp, color)
	for phase: Dictionary in boss.settings.get("phases", []):
		var edge: float = float(CharacterSettings.phase_hp(boss.max_hp, phase.belowPercent)) / boss.max_hp
		var x := bar.position.x + roundf(bar.size.x * edge)
		draw_line(Vector2(x, bar.position.y), Vector2(x, bar.end.y), Color("#fbd7a2"), _units)
	var title := str(boss.asset.get("displayName", boss.mark.asset))
	_text(Vector2(maxf(box.position.x, box.get_center().x - _text_width(title) * _units / 2), box.position.y + 10 * _units), title)
