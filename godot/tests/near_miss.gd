extends SceneTree

const Near = preload("res://addons/workbench_play/near_miss.gd")
const Combat = preload("res://addons/workbench_play/combat.gd")

func _init() -> void:
	var near := Near.new(16)
	var own := [Rect2(0, 0, 20, 20)]
	for at: Vector2 in [Vector2(0, 34), Vector2(36, 0), Vector2(29, 32)]:
		for tick in 10:
			near.body("enemy", [Rect2(at, Vector2(10, 10))], own)
			assert(not near.finish())
		assert(near.finish())
		assert(not near.finish())
	near.body("enemy", [Rect2(32, 32, 10, 10)], own)
	assert(not near.finish() and not near.finish())
	for x in [30, 10, 30]:
		near.body("enemy", [Rect2(x, 0, 10, 10)], own)
		assert(not near.finish())
	assert(not near.finish())

	var host := {"state": {}, "combat": {}, "delivery": {}, "skill": {"damage": 1, "version": 2}}
	var combat := Combat.new(host, {"view": "top", "nearMiss": near.attack.bind(12)})
	var box := {"x": 0, "y": 0, "width": 20, "height": 20}
	var hurt := combat.rect(box, Vector2.ZERO, Vector2.RIGHT)
	var victims := [{"target": {"id": "player", "hp": 2}, "shapes": [{"shape": hurt}]}]
	var shot := {"id": 17, "hits": {}, "contacts": {}}
	for y in [40, 41]:
		var circle := {"kind": "circle", "x": 10, "y": y, "radius": 4}
		for sample in 16:
			combat.apply_group({}, 1, [{"shape": circle}], victims, shot)
		assert(not near.finish())
		assert(near.finish() == (y == 40))
	var melee := combat.rect(box, Vector2(10, 35), Vector2(1, 1).normalized())
	assert(is_equal_approx(Near.gap(melee, hurt), 15.0))
	near.attack(5, melee, hurt, false, 1)
	assert(not near.finish())
	near.attack(5, melee, hurt, true, 1)
	assert(not near.finish() and not near.finish())

	# A swing, a hand and the body of one enemy go by one after another: one pass.
	near.attack(1, melee, hurt, false, 1, "enemy-0-hand-0")
	near.body("enemy-0", [Rect2(0, 24, 10, 10)], own)
	assert(not near.finish())
	near.body("enemy-0", [Rect2(0, 24, 10, 10)], own)
	assert(near.finish())
	assert(not near.finish())
	# Felled beside the hero, with a swing under way.
	near.attack(2, melee, hurt, false, 1, "enemy-1")
	near.body("enemy-1", [Rect2(0, 24, 10, 10)], own)
	assert(not near.finish())
	near.forget("enemy-1")
	assert(not near.finish())
	# Near only in the safe time after a hit.
	near.body("enemy-2", [Rect2(0, 24, 10, 10)], own)
	assert(not near.finish(false))
	assert(not near.finish())
	print("near-miss OK")
	quit()
