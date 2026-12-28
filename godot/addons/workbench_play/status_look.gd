extends Node
## Draws the status of one character on its picture: the ground and some pieces behind it, the rest before it, and its
## own cells in five colours. It reads the cut on show, so it goes with any motion, turned either way and at any scale.
## Where every cell goes is the same as in the app's statusLook.ts.

const Status = preload("status.gd")
const Art = preload("status_art.gd")
const Baked = preload("baked_effects.gd")
const KINDS := ["ice", "fire", "poison", "shock"]
const GROW_MS := 250
## The five colours of a status made from an effect, as status.ts makes them: [times, plus] of each channel.
const SHADES := [[0.25, 0], [0.55, 0], [1.0, 0], [0.6, 102], [0.25, 191]]
const ICE_ORDER := [1, 3, 0, 2, 3, 1, 2, 0, 3, 1]
const ICE_HIGH := [34, 26, 21, 12]
const LITTLE := 45.0 # Bodies lower than this would be lost under the pieces.
const USUAL := 84.0
const GROUND := {"ice": [3, 2, 1], "fire": [3, 2, 2], "poison": [2, 1, 1], "shock": [2, 1, 1]}
const MASK := 0xffffffff
const COLOURS := "shader_type canvas_item;
uniform int kind;
uniform vec4 ramp[5];
uniform ivec4 cell; // Where the cut is in the sheet, and its size.
uniform int feet;
uniform int reach; // How many rows from the feet are covered, before the ragged edge.
uniform bool all;
uniform int age;
uniform bool filtered; // A smooth picture is averaged where it is drawn smaller.

uint noise(int a, int b, int c) {
	uint n = uint(a) * 374761393u + uint(b) * 668265263u + uint(c) * 1274126177u + 1013904223u;
	n = (n ^ (n >> 15u)) * 0x2c1b3c6du;
	n = (n ^ (n >> 12u)) * 0x297a2d39u;
	return n ^ (n >> 15u);
}

void fragment() {
	ivec2 texel = ivec2(floor(UV / TEXTURE_PIXEL_SIZE));
	// A copy left behind (combat.trail) can show another cut of the sheet.
	ivec2 corner = cell.xy + ivec2(floor(vec2(texel - cell.xy) / vec2(cell.zw))) * cell.zw;
	ivec2 at = texel - corner;
	vec4 own = texelFetch(TEXTURE, texel, 0);
	if (filtered) own = texture(TEXTURE, UV);
	uint ragged = noise(at.x, 1, 0);
	int jag = int(ragged >= 858993460u) + int(ragged >= 1717986919u) + int(ragged >= 2576980378u) + int(ragged >= 3435973837u);
	if (own.a > 0.0 && (all || feet - 1 - at.y + jag < reach)) {
		ivec3 rgb = ivec3(round(own.rgb * 255.0));
		int light = rgb.r * 30 + rgb.g * 59 + rgb.b * 11;
		int i = min(4, light * 62 / 255000);
		bool edge = at.x == 0 || at.x == cell.z - 1 || at.y == 0
			|| texelFetch(TEXTURE, texel - ivec2(1, 0), 0).a == 0.0 || texelFetch(TEXTURE, texel + ivec2(1, 0), 0).a == 0.0
			|| texelFetch(TEXTURE, texel - ivec2(0, 1), 0).a == 0.0;
		if (kind == 0 && edge && light > 3060) i = min(4, i + 1);
		if (kind == 1) {
			uint spark = noise(at.x, at.y, age / 110);
			if (edge && spark > 1503238553u) i = 3;
			else if (spark > 3994319585u) i = min(4, i + 2);
		}
		if (kind == 3) {
			int beat = age / 120 % 3; // At most three flashes a second.
			i = beat == 2 ? -1 : beat == 1 ? 4 - i : min(4, i + 1);
		}
		if (i >= 0) own.rgb = ramp[i].rgb;
	}
	COLOR = own;
}
"

static var _shader: Shader
static var _pieces := {}
static var _boxes := {}
static var _effects := Baked.new() # Each effect is read once for all who hold a status.

var _sprite: Node2D
var _body: Dictionary
var _back := Layer.new()
var _front := Layer.new()
var _material := ShaderMaterial.new()
var _own_material: Material
var _coloured := false
var _images := {}
var _figures := {}
var _stand := {}
var _effect := ""
var _turning: Array[Dictionary] = [] # The layers of the effect: its sprite, cells, textures and layer.

## Paints dots and pieces at whole px from the feet.
class Layer extends Node2D:
	var kind := ""
	var dots: Array = []
	var pieces: Array = []
	var over: Array = []
	var picture_of: Callable # piece_texture

	func _draw() -> void:
		_dots(dots)
		for piece: Array in pieces:
			var picture: Texture2D = picture_of.call(piece[0], piece[1])
			if piece[4]:
				draw_set_transform(Vector2(piece[2] + picture.get_width(), piece[3]), 0.0, Vector2(-1, 1))
				draw_texture(picture, Vector2.ZERO)
				draw_set_transform(Vector2.ZERO)
			else:
				draw_texture(picture, Vector2(piece[2], piece[3]))
		_dots(over)

	func _dots(list: Array) -> void:
		for dot: Array in list:
			draw_rect(Rect2(dot[0], dot[1], 1, 1), Color(Art.RAMPS[kind][dot[2]]))

## sprite: the character's Sprite2D or AnimatedSprite2D with its origin at the feet. body: see status.gd.
## standing: the picture it stands in (texture, rect in it, anchor of the feet); without it the first cut on show counts.
func setup(sprite: Node2D, body: Dictionary, standing := {}) -> void:
	if not standing.is_empty():
		var figure := _figure_of({"texture": standing.texture, "region": Rect2i(standing.rect), "rect": Rect2(-standing.anchor, standing.rect.size)})
		if not figure.is_empty():
			_stand = stand_of(figure, -standing.anchor.x)
	_sprite = sprite
	_body = body
	process_priority = 90 # After the motions chose the cut.
	if _shader == null:
		_shader = Shader.new()
		_shader.code = COLOURS
	_material.shader = _shader
	_back.show_behind_parent = true
	for layer: Layer in [_back, _front]:
		layer.picture_of = piece_texture
		layer.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		sprite.add_child(layer)

func _process(_delta: float) -> void:
	if not is_instance_valid(_sprite):
		queue_free()
		return
	var status: Dictionary = _body.get("status", {})
	var cut := _cut() if not status.is_empty() else {}
	var figure := _figure_of(cut) if not cut.is_empty() else {}
	_back.visible = not figure.is_empty()
	_front.visible = _back.visible
	_colour(status, cut, figure)
	if figure.is_empty():
		return
	var look: Dictionary = status.look
	var place := {"left": cut.rect.position.x, "flip": cut.flip, "scale": _sprite.global_transform.get_scale().x, "age": int(_body.clock - status.at)}
	if _stand.is_empty() and not cut.flip:
		_stand = stand_of(figure, cut.rect.position.x)
	if not _stand.is_empty():
		place.stand = _stand
	if status.has("endedAt"):
		place.ended = int(_body.clock - status.endedAt)
	var made := look_at(figure, look, place)
	# One px of a piece is one px of the game, whatever the scale of the character.
	var stand := _sprite.global_transform.affine_inverse() * Transform2D(0.0, _sprite.global_position)
	for layer: Layer in [_back, _front]:
		layer.kind = look.kind
		layer.transform = stand
		layer.queue_redraw()
	_back.dots = made.ground
	_back.pieces = made.back
	_front.pieces = made.front
	_front.over = made.burst + made.scatter
	_turn({} if place.has("ended") else look.get("effect", {}), place)

## The layers of an effect loop on their own while the status is on, those of an order below 0 behind the body.
func _turn(effect: Dictionary, place: Dictionary) -> void:
	var id: String = effect.get("id", "")
	if id != _effect:
		_effect = id
		for entry in _turning:
			entry.sprite.queue_free()
		_turning.clear()
		for entry: Dictionary in _effects.layers_of(id):
			var sprite := Sprite2D.new()
			Baked.place_display(sprite, Baked.display_of(entry.cells), Vector2(entry.cells.anchor.x, entry.cells.anchor.y), 1.0, false)
			if entry.layer.get("blend") == "add" or entry.cells.get("blend") == "add":
				sprite.material = Baked.add_material()
			(_back if int(entry.layer.get("order", 0)) < 0 else _front).add_child(sprite)
			_turning.append({"sprite": sprite, "cells": entry.cells, "textures": entry.textures, "layer": entry.layer})
	if _turning.is_empty():
		return
	var spot := effect_spot(place.get("stand", _stand), place.flip, place.scale, effect.at)
	for entry in _turning:
		var since: int = place.age - int(entry.layer.get("delayMs", 0))
		entry.sprite.visible = since >= 0
		entry.sprite.position = spot + Vector2(entry.layer.get("offsetX", 0), entry.layer.get("offsetY", 0))
		if since >= 0:
			entry.sprite.texture = entry.textures[frame_at(entry.cells.durations, since)]

static func frame_at(durations: Array, since: int) -> int:
	var left: int = since % int(durations.reduce(func(sum: float, ms: float) -> float: return sum + ms, 0.0))
	for frame in durations.size():
		left -= int(durations[frame])
		if left < 0:
			return frame
	return 0

## Where the effect is put, in whole px from the feet.
static func effect_spot(stand: Dictionary, flip: bool, scale: float, at: String) -> Vector2:
	if stand.is_empty():
		return Vector2.ZERO
	return Vector2(_round((-stand.middle if flip else stand.middle) * scale), 0 if at == "feet" else _round(-stand.tall * scale / 2.0))

static func ramp_of(look: Dictionary) -> Array:
	if not look.has("effect"):
		return Art.RAMPS[look.kind].map(func(hex: String) -> Color: return Color(hex))
	var colour := Color(look.effect.colour)
	return SHADES.map(func(shade_of: Array) -> Color:
		return Color8(_round(colour.r8 * shade_of[0] + shade_of[1]), _round(colour.g8 * shade_of[0] + shade_of[1]), _round(colour.b8 * shade_of[0] + shade_of[1])))

func _colour(status: Dictionary, cut: Dictionary, figure: Dictionary) -> void:
	var on: bool = not figure.is_empty() and not status.has("endedAt") and status.look.layers.body.on
	if on != _coloured and not _sprite.has_meta(&"sinking"):
		_coloured = on
		if on:
			_own_material = _sprite.material
		_sprite.material = _material if on else _own_material
	if not on:
		return
	var region: Rect2i = cut.region
	_material.set_shader_parameter("filtered", _sprite.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS)
	for entry: Array in shade(figure, status.look, int(_body.clock - status.at)):
		_material.set_shader_parameter(entry[0], entry[1])
	_material.set_shader_parameter("cell", Vector4i(region.position.x, region.position.y, region.size.x, region.size.y))

## What the shader needs besides the place of the cut.
static func shade(figure: Dictionary, look: Dictionary, age: int) -> Array:
	return [["kind", KINDS.find("poison" if look.has("effect") else look.kind)], ["ramp", PackedColorArray(ramp_of(look))],
		["feet", figure.feet], ["age", age], ["all", look.cover == 100 and age >= GROW_MS],
		["reach", ceili((figure.feet - figure.top) * float(look.cover) / 100.0 * minf(1.0, age / float(GROW_MS)))]]

## The cut on show: its sheet, where it is there, and its box around the feet.
func _cut() -> Dictionary:
	if _sprite is Sprite2D:
		if _sprite.texture == null:
			return {}
		var whole: Rect2 = _sprite.region_rect if _sprite.region_enabled else Rect2(Vector2.ZERO, _sprite.texture.get_size())
		var size := whole.size / Vector2(_sprite.hframes, _sprite.vframes)
		return {"texture": _sprite.texture, "region": Rect2i(whole.position + Vector2(_sprite.frame_coords) * size, size),
			"rect": _sprite.get_rect(), "flip": _sprite.flip_h}
	var frames: SpriteFrames = _sprite.sprite_frames
	var texture := frames.get_frame_texture(_sprite.animation, _sprite.frame) if frames != null and frames.has_animation(_sprite.animation) else null
	if texture == null:
		return {}
	var rect := Rect2(_sprite.offset - texture.get_size() / 2.0 if _sprite.centered else _sprite.offset, texture.get_size())
	if texture is AtlasTexture:
		return {"texture": texture.atlas, "region": Rect2i(texture.region), "rect": rect, "flip": _sprite.flip_h}
	return {"texture": texture, "region": Rect2i(Vector2i.ZERO, texture.get_size()), "rect": rect, "flip": _sprite.flip_h}

func _figure_of(cut: Dictionary) -> Dictionary:
	var feet := roundi(-cut.rect.position.y)
	var key := [cut.texture, cut.region, feet]
	if not _figures.has(key):
		if not _images.has(cut.texture):
			var image: Image = cut.texture.get_image()
			if image != null and image.is_compressed():
				image.decompress()
			_images[cut.texture] = image
		var sheet: Image = _images[cut.texture]
		_figures[key] = figure_in(sheet.get_region(cut.region), feet) if sheet != null and not sheet.is_empty() else {}
	return _figures[key]

static func piece_texture(name: String, cut: int) -> Texture2D:
	var key := "%s:%d" % [name, cut]
	if not _pieces.has(key):
		var piece: Dictionary = Art.PIECES[name]
		var image := Image.create_empty(piece.width, piece.height, false, Image.FORMAT_RGBA8)
		for i: int in piece.width * piece.height:
			if piece.cuts[cut][i] != ".":
				image.set_pixel(i % int(piece.width), floori(i / float(piece.width)), Color(Art.RAMPS[piece.kind][int(piece.cuts[cut][i])]))
		_pieces[key] = ImageTexture.create_from_image(image)
	return _pieces[key]

# The trunk of a cut, as the app's bodyBox.ts finds it: a spear, a scarf or a hat's brim is not part of its width.

static func figure_in(picture: Image, stands: int) -> Dictionary:
	var width := picture.get_width()
	var height := picture.get_height()
	var feet := mini(stands, height)
	if feet <= 0:
		return {}
	var painted := BitMap.new()
	painted.create_from_image_alpha(picture, 0.0)
	var mask := painted.convert_to_image() # One byte a cell, 255 where it is painted.
	var used := picture.get_region(Rect2i(0, 0, width, feet)).get_used_rect()
	if not used.has_area():
		return {}
	var figure := {"feet": feet, "width": width, "height": height, "cells": mask.get_data(), "top": used.position.y, "under": {}}
	var count: Array[int] = []
	count.resize(width)
	count.fill(0)
	var columns := mask.get_region(Rect2i(0, 0, width, feet))
	columns.rotate_90(CLOCKWISE) # Each column is a row now, so its bytes lie together.
	var bytes := columns.get_data()
	for x in range(used.position.x, used.end.x):
		count[x] = bytes.slice(x * feet, (x + 1) * feet).count(255)
	var wide := _trunk_width(count, feet - used.position.y, used.size.x > feet - used.position.y)
	if wide == 0:
		wide = used.size.x
	var x0 := 0
	var most := -1
	var sum: int = count.slice(0, wide).reduce(func(a: int, b: int) -> int: return a + b, 0)
	for from in width - wide + 1:
		if sum > most:
			most = sum
			x0 = from
		if from + wide < width:
			sum += count[from + wide] - count[from]
	figure.x0 = x0
	figure.x1 = x0 + wide
	for least: float in [wide * 0.35, 1.0]:
		for y in range(used.position.y, feet):
			if _widest(figure, y) >= least:
				figure.top = y
				return figure
	return {}

static func on(figure: Dictionary, x: int, y: int) -> bool:
	return x >= 0 and y >= 0 and x < figure.width and y < figure.height and figure.cells[y * figure.width + x] != 0

static func _widest(figure: Dictionary, y: int) -> int:
	var most := 0
	var row := 0
	for x in range(figure.x0, figure.x1):
		row = row + 1 if on(figure, x, y) else 0
		most = maxi(most, row)
	return most

static func _trunk_width(count: Array[int], tall: int, long: bool) -> int:
	var half := floori(maxi(1, _round(tall * 0.1)) / 2.0)
	var size := count.size()
	var low := range(size).map(func(x: int) -> int: return count.slice(maxi(0, x - half), x + half + 1).min())
	var full := range(size).map(func(x: int) -> int: return low.slice(maxi(0, x - half), x + half + 1).max())
	var least := maxf(1.0, full.max() * (0.3 if long else 0.5))
	var runs: Array[Vector2i] = []
	var start := -1
	for x in size + 1:
		if x < size and full[x] >= least:
			if start < 0:
				start = x
		elif start >= 0:
			runs.append(Vector2i(start, x))
			start = -1
	if runs.is_empty():
		return 0
	if long:
		return runs[-1].y - runs[0].x
	var total: int = full.reduce(func(a: int, b: int) -> int: return a + b, 0)
	var sum := 0
	var middle := 0
	for x in size:
		sum += full[x]
		if sum >= total / 2.0:
			middle = x
			break
	var best := runs[0]
	for run in runs:
		if run.x <= middle and middle < run.y:
			return run.y - run.x
		if mini(absi(run.x - middle), absi(run.y - middle)) < mini(absi(best.x - middle), absi(best.y - middle)):
			best = run
	return best.y - best.x

# From here on the app's statusLook.ts, number for number. A dot is [x, y, colour], a piece [name, cut, x, y, flip].

static func noise(a: int, b: int, c := 0) -> float:
	var n := (a * 374761393 + b * 668265263 + c * 1274126177 + 1013904223) & MASK
	n = ((n ^ (n >> 15)) * 0x2c1b3c6d) & MASK
	n = ((n ^ (n >> 12)) * 0x297a2d39) & MASK
	return (n ^ (n >> 15)) / 4294967296.0

static func _shown(k: int, seed: int, strength: float) -> bool:
	return noise(k, seed, 7) * 100.0 < strength - (100.0 if k % 2 != 0 else 0.0)

static func _round(value: float) -> int:
	return floori(value + 0.5)

static func _part(value: float) -> float:
	return value - floorf(value)

## How the character stands, in px of the sheet from its feet, not turned.
static func stand_of(body: Dictionary, left: float) -> Dictionary:
	return {"middle": left + (body.x0 + body.x1) / 2.0, "wide": float(body.x1 - body.x0), "tall": float(body.feet - body.top)}

## place: left (of the cut from the feet, in px of the sheet), flip, scale, age, ended once it is over, and stand (stand_of).
static func look_at(body: Dictionary, status: Dictionary, place: Dictionary) -> Dictionary:
	var look := {"ground": [], "back": [], "front": [], "burst": [], "scatter": []}
	var kind: String = status.kind
	var layers: Dictionary = status.layers
	var scale: float = place.scale
	var age: int = place.age
	var at_x := func(x: int) -> float:
		return (place.left + body.width - x - 0.5 if place.flip else place.left + x + 0.5) * scale
	var middle: float = (at_x.call(body.x0) + at_x.call(body.x1 - 1)) / 2.0
	var wide: float = (body.x1 - body.x0) * scale
	var tall: float = (body.feet - body.top) * scale
	if place.has("ended"):
		if layers.attach.on and place.ended < Status.END_MS:
			_burst(look, kind, layers.attach.strength, middle, wide, tall, place.ended)
		return look
	var reach := tall * float(status.cover) / 100.0 * minf(1.0, age / float(GROW_MS))
	var base := {"middle": middle, "wide": wide, "tall": tall}
	if place.has("stand"):
		var stand: Dictionary = place.stand
		base = {"middle": (-stand.middle if place.flip else stand.middle) * scale, "wide": stand.wide * scale, "tall": stand.tall * scale}
	var little: bool = base.tall < LITTLE
	var size := minf(2.5, maxf(0.4, base.tall / USUAL))
	if layers.ground.on:
		_ground(look, kind, layers.ground.strength, base.middle, base.wide, age)
	if layers.scatter.on:
		_scatter(look, kind, layers.scatter.strength * size, base.middle, base.wide, base.tall, age)
	if not layers.attach.on:
		return look

	var strength: float = layers.attach.strength
	var row := func(high: float) -> int: return body.feet - 1 - floori(high / scale)
	var edge := func(side: int, y: int) -> int:
		for i: int in body.x1 - body.x0:
			var x: int = body.x0 + i if side < 0 else body.x1 - 1 - i
			if on(body, x, y):
				return x
		return -1
	var column := func(offset: float) -> int: return floori((body.x0 + body.x1) / 2.0 + offset / scale)
	var outward := func(side: int) -> int: return -side if place.flip else side

	if kind == "fire":
		var put := func(k: int, seed: int, x: int, high: float) -> void:
			var cut := floori((age + noise(k, seed, 2) * 480.0) / 80.0) % 6
			(look.front if not little and posmod(floori(k / 2.0), 3) == 0 else look.back).append(["flame", cut, x - 8, _round(-high) - 19, noise(k, seed, 3) < 0.5])
		for side: int in [-1, 1]:
			var k := 0
			while true:
				var high := 2 + k * 3.5 + noise(k, side, 1) * 4.0
				if high >= reach:
					break
				var x: int = edge.call(side, row.call(high)) if _shown(k, side, strength) else -1
				if x >= 0:
					put.call(k, side, _round(at_x.call(x)) + outward.call(side) * -2, high)
				k += 1
		var most := floori(wide / 7.0)
		for k in range(-most, most + 1):
			var x: int = column.call(k * 3.5)
			if x < body.x0 or x >= body.x1 or not _shown(k, 5, strength):
				continue
			var y := 0
			while y < body.feet and not on(body, x, y):
				y += 1
			var high: float = (body.feet - y) * scale
			if y < body.feet and high < reach:
				put.call(k, 5, _round(at_x.call(x)), high)
	if kind == "ice":
		var most := floori((base.wide / 2.0 + 6.0) / 3.5)
		for k in range(-most, most + 1):
			if not _shown(k, 11, strength) or age < 40 + noise(k, 11, 1) * 160.0:
				continue
			var want: int = ICE_ORDER[posmod(floori(k / 2.0), 10)]
			var cut := 3 if ICE_HIGH[want] > base.tall * minf(50.0, status.cover) / 100.0 else want
			(look.back if cut == 0 or little and posmod(floori(k / 2.0), 2) == 1 else look.front).append(["ice", cut, _round(base.middle + k * 3.5) - 7, 2 - posmod(k, 2) - 36, k < 0 and cut in [1, 2]])
		most = floori(wide / 10.0)
		for k in range(-most, most + 1):
			var x: int = column.call(k * 5.0)
			if x < body.x0 or x >= body.x1 or not _shown(k, 12, strength) or age < 150 + noise(k, 12, 1) * 100.0:
				continue
			var high: float = (body.feet - _underside(body, x)) * scale
			if high < reach and high >= 16.0:
				look.front.append(["icicle", posmod(k, 3), _round(at_x.call(x)) - 6, _round(-high) - 1, posmod(k, 4) < 2])
	if kind == "poison":
		for side: int in [-1, 1]:
			var k := 0
			while true:
				var high := tall * 0.2 + k * 6.5 + noise(k, side, 21) * 4.0
				if high >= reach:
					break
				var x: int = edge.call(side, row.call(high)) if high >= 18.0 and _shown(k, side + 20, strength) else -1
				if x >= 0:
					look.front.append(["drip", floori((age + noise(k, side, 22) * 660.0) / 110.0) % 6, _round(at_x.call(x)) - outward.call(side) * 2 - 5,
						_round(-high) - 1, noise(k, side, 23) < 0.5])
				k += 1
		for i in maxi(1, _round(wide * tall * strength / 57800.0)):
			var time := age + noise(i, 24) * 1200.0
			var cut := floori(time / 100.0) % 12
			var turn := floori(time / 1200.0)
			var x: int = body.x0 + floori((body.x1 - body.x0) * noise(i, 25, turn))
			var high := tall * (0.15 + 0.5 * noise(i, 26, turn))
			if cut < 5 and high < reach and on(body, x, row.call(high)):
				look.front.append(["bubble", cut, _round(at_x.call(x)) - 5, _round(-high) - 6, false])
	if kind == "shock":
		var beat := floori(age / 70.0)
		for i in maxi(1, _round(strength * 0.03 * (0.4 if little else maxf(1.0, size)))):
			var high := noise(i, 31, beat) * reach
			var x: int = -1 if noise(i, 32, beat) < 0.25 else edge.call(-1 if noise(i, 33, beat) < 0.5 else 1, row.call(high))
			if x < 0:
				continue
			var cut := 3 if little else floori(noise(i, 34, beat) * 4.0)
			var box := _drawn_box("bolt", cut)
			look.front.append(["bolt", cut, _round(at_x.call(x)) - floori((box.position.x + box.end.x) / 2.0),
				mini(-box.end.y, _round(-high) - floori((box.position.y + box.end.y) / 2.0)), noise(i, 35, beat) < 0.5])
	return look

## The row of the first underside in this column where an icicle can hang, or the feet. Kept with the cut.
static func _underside(body: Dictionary, x: int) -> int:
	if not body.under.has(x):
		body.under[x] = body.feet
		for y in range(body.feet - floori((body.feet - body.top) * 0.9), body.feet - floori((body.feet - body.top) * 0.32)):
			if [-2, -1, 0, 1, 2].all(func(i: int) -> bool: return on(body, x + i, y)) and not [1, 2, 3].any(func(i: int) -> bool: return on(body, x, y + i)):
				body.under[x] = y
				break
	return body.under[x]

static func _drawn_box(name: String, cut: int) -> Rect2i:
	var key := "%s:%d" % [name, cut]
	if not _boxes.has(key):
		_boxes[key] = piece_texture(name, cut).get_image().get_used_rect()
	return _boxes[key]

static func _ground(look: Dictionary, kind: String, strength: float, middle: float, wide: float, age: int) -> void:
	var across := (wide / 2.0 + 9.0) * strength / 100.0 * minf(1.0, age / float(GROW_MS))
	var to := floori(across)
	var centre := _round(middle)
	if across <= 0.0:
		return
	for y in range(-3, 4):
		for x in range(-to, to + 1):
			var far := x * x / (across * across) + y * y / 12.0
			if far < 0.6 or far < 1.0 and posmod(x + y, 2) == 1:
				look.ground.append([centre + x, y, GROUND[kind][0 if far < 0.3 else 1 if far < 0.7 else 2]])

static func _scatter(look: Dictionary, kind: String, strength: float, middle: float, wide: float, tall: float, age: int) -> void:
	var put := func(x: int, y: int, c: int) -> void: look.scatter.append([x, y, c])
	for i in _round(16.0 * strength / 100.0):
		var p := _part(age / 1000.0 * (0.3 + noise(i, 40) * 0.4) + noise(i, 41))
		var sway := (absf(_part(age / 3140.0 + noise(i, 43)) * 2.0 - 1.0) * 2.0 - 1.0) * 4.0
		var x := _round(middle + (noise(i, 42) - 0.5) * (wide + 44.0) + sway)
		if kind == "ice":
			var y := _round(-tall - 12.0 + p * (tall + 10.0))
			var c := 4 if p < 0.5 else 3
			put.call(x, y, c)
			if i % 3 == 0:
				for next: Vector2i in [Vector2i(-1, 0), Vector2i(1, 0), Vector2i(0, -1), Vector2i(0, 1)]:
					put.call(x + next.x, y + next.y, c)
		elif kind == "fire":
			var y := _round(-10.0 - p * (tall + 34.0))
			put.call(x, y, 4 if p < 0.4 else 3 if p < 0.75 else 1)
			if p < 0.5:
				put.call(x, y + 1, 2)
		elif kind == "poison":
			var y := _round(-p * (tall + 16.0))
			if p < 0.9:
				put.call(x - 1, y, 3)
				put.call(x + 1, y, 3)
				put.call(x, y - 1, 4)
				put.call(x, y + 1, 2)
		elif noise(i, 45, floori(age / 70.0)) > 0.4:
			var y := _round(-tall * noise(i, 44, floori(age / 100.0)))
			put.call(x, y, 4)
			put.call(x + 1, y, 2)

static func _burst(look: Dictionary, kind: String, strength: float, middle: float, wide: float, tall: float, ended: int) -> void:
	var e := ended / 1000.0
	for i in _round(60.0 * strength / 100.0):
		if noise(i, 50) <= ended / float(Status.END_MS):
			continue
		var x := _round(middle + wide * (noise(i, 51) - 0.5) + (noise(i, 52) - 0.5) * 110.0 * e)
		var y := mini(0, _round(-tall * noise(i, 53) - (50.0 if kind in ["fire", "poison"] else 34.0) * e + (170.0 * e * e if kind == "ice" else 0.0)))
		var c := i % 2 if kind == "fire" else 1 + i % 4
		look.burst.append_array([[x, y, c], [x + 1, y, c], [x, y - 1, c]])
		if kind == "ice":
			look.burst.append([x + 1, y - 1, 4])
