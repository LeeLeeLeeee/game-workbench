extends SceneTree
## W168: the weapon's grip stays on the hand of the cut each character shows, in a side room and in one seen from above.

## Last of a frame's work: what it sees is what the frame draws.
class Drawn extends Node:
	signal ready_to_draw
	func _init() -> void:
		process_priority = 1000
	func _process(_delta: float) -> void:
		ready_to_draw.emit()

var failed := false
var drawn := Drawn.new()

func _initialize() -> void:
	call_deferred("_run")

func check(ok: bool, what: String) -> void:
	if not ok:
		failed = true
		print("FAILED ", what)

func weapon_of(sprite: Sprite2D) -> Sprite2D:
	for child in sprite.get_children():
		if child is Sprite2D and child.visible:
			return child
	return null

## How far the grip is from the hand of the cut on show, in room pixels.
func gap(sprite: Sprite2D, asset: Dictionary, fallback := "기준그림") -> float:
	var weapon := weapon_of(sprite)
	if weapon == null:
		return INF
	var motion: String = sprite.get_meta(&"workbench_motion", fallback)
	var cut: int = sprite.get_meta(&"workbench_cut", 0)
	var hand: Dictionary = asset.motions[motion].hand.frames[cut]
	var at := Vector2(hand.at[0] + 0.5, hand.at[1] + 0.5)
	var grip := Vector2(3.5, 12.5)
	if sprite.flip_h:
		at.x = 16.0 - at.x
		grip.x = 16.0 - grip.x
	if weapon.show_behind_parent != (hand.layer == "back") or weapon.flip_h != sprite.flip_h:
		return INF
	return (sprite.to_global(sprite.get_rect().position + at)).distance_to(weapon.to_global(grip))

func sprite_of(scene: Node, asset: String) -> Sprite2D:
	return scene.room.find_child(asset, true, false)

func key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.keycode = code
	event.pressed = down
	Input.parse_input_event(event)

func _run() -> void:
	root.size = Vector2i(640, 360)
	root.add_child(drawn)
	for smooth in [false, true]:
		await _rooms(smooth)
	if not failed:
		print("HELD ROOM OK")
	quit()

func _rooms(smooth: bool) -> void:
	const path := "res://assets/characters/hero/asset.json"
	var asset: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(path))
	if smooth:
		asset.display = "smooth"
		FileAccess.open(path, FileAccess.WRITE).store_string(JSON.stringify(asset))
	for view: String in ["side", "top"]:
		var scene: Node2D = load("res://rooms/%s/room.tscn" % view).instantiate()
		root.add_child(scene)
		await drawn.ready_to_draw
		await drawn.ready_to_draw
		var hero := sprite_of(scene, "hero")
		if smooth:
			for picture in [hero, weapon_of(hero)]:
				check(picture.texture_filter == CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS, view + " smooth filter")
				check(picture.texture.get_width() == 16 and picture.texture.get_image().has_mipmaps(), view + " isolated picture")
			var copy := Sprite2D.new()
			preload("res://addons/workbench_play/screen_feel.gd").copy_picture(hero, copy)
			check(copy.texture == hero.texture and copy.texture_filter == hero.texture_filter, view + " smooth ghost and flash")
			copy.free()
		check(gap(hero, asset) < 0.01, "%s standing %s" % [view, gap(hero, asset)])
		check(gap(sprite_of(scene, "guard"), asset) < 0.01, view + " guard")
		for name: String in ["lost", "plain", "handless"]:
			check(weapon_of(sprite_of(scene, name)) == null, "%s %s has a weapon" % [view, name])
		var seen := {}
		for code: Key in [KEY_RIGHT, KEY_LEFT]:
			key(code, true)
			for i in 30:
				await drawn.ready_to_draw
				seen["%s %s" % [hero.get_meta(&"workbench_motion", ""), hero.flip_h]] = true
				check(gap(hero, asset) < 0.01, "%s walking, tick %d: %s" % [view, i, gap(hero, asset)])
			key(code, false)
		check(seen.has("걷기 true") and seen.has("걷기 false"), "%s walked both ways: %s" % [view, seen.keys()])
		key(KEY_Z, true)
		var cuts := {}
		for i in 24:
			await drawn.ready_to_draw
			if hero.get_meta(&"workbench_motion", "") == "공격":
				cuts[hero.get_meta(&"workbench_cut")] = true
			check(gap(hero, asset) < 0.01, "%s striking, tick %d: %s" % [view, i, gap(hero, asset)])
			if i == 2:
				key(KEY_Z, false)
		check(cuts.size() == 3, "%s showed the strike's cuts %s" % [view, cuts.keys()])
		hero.self_modulate.a = 0.3
		await drawn.ready_to_draw
		await drawn.ready_to_draw
		if weapon_of(hero) != null:
			check(is_equal_approx(weapon_of(hero).self_modulate.a, hero.self_modulate.a), view + " weapon blinks with the body")
		scene.free()
