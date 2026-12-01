extends SceneTree
## Plays the latest bake of one effect through the add-on's own playback (baked_effects.gd request() and step(), W10-N2)
## and reads the sprites it draws at the given times: rectangle in game px, filter, whether the frame has mipmaps and
## whether the picture is mirrored. The game's rule, for pixel and smooth layers alike: the picture is mirrored around its
## anchor only when the skill's flip is on and the attacker faces left; offsets (the skill's and the layer's) always follow
## the facing.
## The project holds res://assets/effects/<id>/ as the app wrote it (effect.json, sheet.png, baked/latest.json and the bake);
## it need not be imported. The cast starts at time 0 on an attacker standing at "attach", facing "direction".
## Input: {"effect": id, "attach": [x, y], "direction": [x, y], "scale": s, "flip": bool, "offset"?: [x, y], "times": [ms, …]}
##   offset is the skill's effect offset (offsetX, offsetY; +x = the attacker's facing), default [0, 0].
## Prints {"layers": [layer ids the add-on accepted],
##   "times": [[{"x", "y", "width", "height", "filter", "mipmaps", "mirrored", "smallest"}, …], …]}
## smallest is the colour of the frame's smallest mipmap as "#rrggbbaa" (null without mipmaps): with a sheet whose cells are
## plain colours it shows that each frame's mipmaps were made from that frame alone, without the next cell bleeding in.
## with one list per time. filter is "nearest", "linear" (with mipmaps) or "other-<enum value>".
## Usage: Godot --headless --path <game> --script res://baked-play.gd -- <input.json>

const BakedEffects = preload("res://addons/workbench_play/baked_effects.gd")
const Core = preload("res://addons/workbench_play/combat.gd")
const FILTERS := {CanvasItem.TEXTURE_FILTER_NEAREST: "nearest", CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS: "linear"}

## Stands in for workbench_play.gd: the attacker's spot is the attach point of every layer.
class Attacker extends Node2D:
	var spot := Vector2.ZERO

	func get_baked_anchor(_attach: String, _event: Dictionary, _cast: Dictionary) -> Variant:
		return spot

	func get_attacker_z_index() -> int:
		return 0

## The colour of the 1×1 (or smallest) mipmap, read from the image's own data.
func _smallest(texture: Texture2D) -> Variant:
	var image := texture.get_image()
	if image == null or not image.has_mipmaps() or image.get_format() != Image.FORMAT_RGBA8:
		return null
	var data := image.get_data()
	var at := image.get_mipmap_offset(image.get_mipmap_count())
	return Color8(data[at], data[at + 1], data[at + 2], data[at + 3]).to_html(true)

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var input: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0]))
	var attacker := Attacker.new()
	attacker.spot = Vector2(input.attach[0], input.attach[1])
	root.add_child(attacker)
	var core = Core.new(null, {"view": "side"})
	var baked = BakedEffects.new()
	var cast := {"id": 1, "done": false, "ready": false}
	var event := {"time": 0, "seq": 0, "kind": "cast", "castId": 1, "direction": {"x": input.direction[0], "y": input.direction[1]}}
	var offset: Array = input.get("offset", [0, 0])
	baked.request(input.effect, "attacker", Vector2(offset[0], offset[1]), event, cast, float(input.scale), bool(input.flip))
	var times: Array = []
	for time in input.times:
		baked.step(attacker, core, int(time), [])
		var row: Array = []
		for child in attacker.get_children():
			var sprite := child as Sprite2D
			if sprite == null or sprite.is_queued_for_deletion() or sprite.texture == null:
				continue
			var rect: Rect2 = (sprite.global_transform * sprite.get_rect()).abs()
			# ImageTexture.has_mipmaps() answers false even with mipmaps; the image it holds tells.
			row.append({"x": rect.position.x, "y": rect.position.y, "width": rect.size.x, "height": rect.size.y,
				"filter": FILTERS.get(sprite.texture_filter, "other-%d" % sprite.texture_filter),
				"mipmaps": sprite.texture.get_image().has_mipmaps(), "mirrored": sprite.scale.x < 0, "smallest": _smallest(sprite.texture)})
		times.append(row)
	print(JSON.stringify({"layers": baked._read_bake(input.effect).keys(), "times": times}))
	quit(0)
