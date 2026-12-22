extends SceneTree
## W139: a motion whose canvas grew by the same number of columns on both sides draws the body where the base picture
## has it. Every picture has its body on the base picture's column 5 (row 15), so a wide cut has it on 5 + the added columns.

const CharacterMotion = preload("res://character_motion.gd")
const SideBody = preload("res://side_body.gd")
const SideFight = preload("res://side_fight.gd")
const PlayerLife = preload("res://player_life.gd")
const Directions = preload("res://directions.gd")
const Held = preload("res://addons/workbench_play/held.gd")

const ASSET := "res://hero/asset.json"
const BODY := 5.5

var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("_run")

func _check(got: Variant, want: Variant, name: String) -> void:
	if got != want:
		failures.append("%s: %s, not %s" % [name, got, want])

## The base picture as a room places it: its anchor (column 6, bottom) on the feet.
func _hero(left: bool, centered := false) -> Sprite2D:
	var sprite := Sprite2D.new()
	sprite.centered = centered
	sprite.texture = load("res://hero/기준그림.png") if ResourceLoader.exists("res://hero/기준그림.png") else \
		ImageTexture.create_from_image(Image.load_from_file("res://hero/기준그림.png"))
	sprite.region_enabled = true
	sprite.region_rect = Rect2(0, 0, 16, 16)
	sprite.flip_h = left
	sprite.offset = Vector2(6 - 16 if left else -6, -16) + (Vector2(8, 8) if centered else Vector2.ZERO)
	root.add_child(sprite)
	return sprite

## Where the body's column is from the feet, and the picture's bottom.
func _body(sprite: Sprite2D) -> Vector2:
	var rect := sprite.get_rect()
	var column := BODY + (rect.size.x - 16) / 2.0
	return Vector2(rect.position.x + (rect.size.x - column if sprite.flip_h else column), rect.end.y)

func _check_character_motion(left: bool, centered: bool) -> void:
	var name := "character_motion %s%s " % ["left" if left else "right", " centered" if centered else ""]
	var way := Vector2.LEFT if left else Vector2.RIGHT
	var sprite := _hero(left, centered)
	var pictures := CharacterMotion.new()
	root.add_child(pictures)
	pictures.setup(sprite, ASSET, {"side": true})
	pictures.set_process(false)
	var stand := _body(sprite)
	pictures.report_state("idle", way)
	pictures._process(0.0)
	_check([pictures.motion, _body(sprite)], ["대기", stand], name + "idle")
	pictures.report_state("attack", way, "공격", 0)
	_check([pictures.motion, sprite.get_rect().size.x, _body(sprite)], ["공격", 40.0, stand], name + "wide attack")
	var pose := pictures.attack_pose("공격", way)
	_check(pose.rect, sprite.get_rect(), name + "weapon cue picture")
	pictures.report_state("move", -way)
	_check(_body(sprite), Vector2(-stand.x, stand.y), name + "turned during the attack")
	pictures.report_state("move", way)
	pictures.report_state("hit", way)
	_check([pictures.motion, _body(sprite)], ["맞음", stand], name + "wide hit")
	pictures.finish_attack()
	pictures._process(10.0)
	pictures.report_state("idle", way)
	pictures._process(0.0)
	_check([pictures.motion, _body(sprite)], ["대기", stand], name + "idle again")
	pictures.free()
	sprite.free()

## An idle sheet wider than the base picture sets the feet too (setup measures the anchor on the base picture).
func _check_wide_idle(left: bool) -> void:
	var name := "wide idle %s " % ("left" if left else "right")
	var way := Vector2.LEFT if left else Vector2.RIGHT
	var sprite := _hero(left)
	var stand := _body(sprite)
	var pictures := CharacterMotion.new()
	root.add_child(pictures)
	pictures.setup(sprite, "res://wide-idle/asset.json", {"side": true})
	pictures.set_process(false)
	pictures.report_state("idle", way)
	pictures._process(0.0)
	_check([pictures.motion, _body(sprite)], ["대기", stand], name + "idle")
	pictures.report_state("attack", way, "공격", 0)
	_check(_body(sprite), stand, name + "attack")
	pictures.free()
	sprite.free()

func _check_fight(left: bool) -> void:
	var name := "side_fight %s " % ("left" if left else "right")
	var way := Vector2.LEFT if left else Vector2.RIGHT
	var sprite := _hero(left)
	var stand := _body(sprite)
	var fight := SideFight.new()
	var fighter: Dictionary = fight._fighter({"mark": {"asset": "hero"}, "sprite": sprite, "node": sprite,
		"registration": CharacterMotion._read(ASSET), "anchor": Vector2(6, 16), "room_feet": false, "box_anchor_y": 16.0},
		{"actorAssets": {"hero": {"file": "res://hero/기준그림.png", "size": [16, 16], "anchor": [6, 16]}}})
	fight._show(fighter, "공격", 0)
	_check([sprite.get_rect().size.x, _body(sprite)], [40.0, stand], name + "wide attack")
	_check(fight._play_options(fighter, "top").attackPose.call("공격", way).rect, sprite.get_rect(), name + "weapon cue picture")
	fight._face(fighter, not left)
	_check(_body(sprite), Vector2(-stand.x, stand.y), name + "turned during the attack")
	fight._face(fighter, left)
	fight._settle(fighter, [])
	_check([sprite.get_rect().size.x, _body(sprite)], [16.0, stand], name + "base again")
	fight.free()
	sprite.free()

func _check_side_body(left: bool) -> void:
	var name := "side_body %s " % ("left" if left else "right")
	var sprite := _hero(left)
	var stand := _body(sprite)
	var body := SideBody.new()
	body._picture = sprite
	body.facing = -1 if left else 1
	body._rest_texture = sprite.texture
	body._rest_region = sprite.region_rect
	body._read_motions("res://hero")
	for step in [[true, "걷기", 24.0], [false, "대기", 16.0], [true, "걷기", 24.0]]:
		body._animate(0.0, step[0])
		_check([body.motion, sprite.get_rect().size.x, _body(sprite)], [step[1], step[2], stand], name + step[1])
	body._animate(40.0, true)
	_check(sprite.region_rect, Rect2(24, 0, 24, 16), name + "second wide cut")
	body._face(1 if left else -1)
	_check(_body(sprite), Vector2(-stand.x, stand.y), name + "turned while walking")
	body._animate(0.0, false)
	_check(_body(sprite), Vector2(-stand.x, stand.y), name + "turned and standing")
	body.free()
	sprite.free()

func _check_fall(left: bool) -> void:
	var name := "player_life %s " % ("left" if left else "right")
	var sprite := _hero(left)
	var stand := _body(sprite)
	var life := PlayerLife.new()
	var host := Node2D.new()
	life._host = host
	life._picture = sprite
	life._fall = life._fall_motion("res://hero/기준그림.png")
	life._fall_down()
	_check([sprite.get_rect().size.x, _body(sprite)], [28.0, stand], name + "wide fall")
	life._fall_ms = 40.0
	life._show_fall_frame()
	_check([sprite.region_rect, _body(sprite)], [Rect2(28, 0, 28, 16), stand], name + "last cut of the wide fall")
	life.free()
	host.free()
	sprite.free()

## The hand is saved on the wide canvas, so the weapon stays by the same body column.
func _check_held(left: bool) -> void:
	var name := "held %s" % ("left" if left else "right")
	var way := Vector2.LEFT if left else Vector2.RIGHT
	var sprite := _hero(left)
	var pictures := CharacterMotion.new()
	root.add_child(pictures)
	pictures.setup(sprite, ASSET, {"side": true})
	pictures.set_process(false)
	var held := Held.new()
	root.add_child(held)
	held.setup(sprite, ASSET, "")
	held._weapon.texture = ImageTexture.create_from_image(Image.create_empty(16, 4, false, Image.FORMAT_RGBA8))
	held._size = 4
	held._poses = {"side": {"grip": [2, 1], "cell": 0}}
	pictures.report_state("idle", way)
	pictures._process(0.0)
	held._process(0.0)
	var at: Vector2 = held._weapon.position
	_check(held._weapon.visible, true, name + " shows at rest")
	pictures.report_state("attack", way, "공격", 0)
	held._process(0.0)
	_check([held._weapon.visible, held._weapon.position], [true, at], name + " in the wide attack")
	held.free()
	pictures.free()
	sprite.free()

func _run() -> void:
	for left in [false, true]:
		for centered in [false, true]:
			_check_character_motion(left, centered)
		_check_wide_idle(left)
		_check_fight(left)
		_check_side_body(left)
		_check_fall(left)
		_check_held(left)
	# An anchor saved on the base picture moves with a wider idle; one of the idle's own stays.
	var base := {"frameWidth": 16, "frameHeight": 16, "anchor": [6, 16]}
	_check(Directions.picture_anchor({"frameWidth": 24, "frameHeight": 16}, base, Vector2(8, 16)), Vector2(10, 16), "base anchor on a wide idle")
	_check(Directions.picture_anchor({"frameWidth": 24, "frameHeight": 16, "anchor": [9, 16]}, base, Vector2(8, 16)), Vector2(9, 16), "idle's own anchor")
	for failure in failures:
		print("FAILED ", failure)
	quit(1 if failures else 0)
