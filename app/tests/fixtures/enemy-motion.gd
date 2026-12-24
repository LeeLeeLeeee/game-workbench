extends SceneTree
## W154 A1: an enemy's own walking, hit and falling pictures (tests/godot/enemy-motion.test.ts).

var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("_run")

func _check(ok: bool, name: String) -> void:
	if not ok:
		failures.append(name)

func _frames(count: int) -> void:
	for i in count:
		await physics_frame

func _open(room: String) -> Node2D:
	var scene := load("res://rooms/%s/room.tscn" % room).instantiate() as Node2D
	root.add_child(scene)
	await _frames(2)
	return scene

func _shown(sprite: Sprite2D) -> String:
	return str(sprite.get_meta(&"workbench_motion", ""))

func _count() -> int:
	return get_node_count_in_group("workbench_enemy")

## Swings until the enemy loses one health. A lost fight would restart the room, so the hero's health is kept full.
func _hit(scene: Node2D, fighter: Dictionary) -> bool:
	var fight = scene.get("fight")
	var before: int = fighter.hp
	for i in 300:
		scene.get("life").hp = 5
		if "facing" in fight:
			fight.facing = (fighter.node.position - fight.player.node.position).normalized()
		fight.player_attack()
		await physics_frame
		if fighter.hp < before:
			return true
	return false

func _moving(view: String) -> void:
	var scene := await _open(view + "_moving")
	var fight = scene.get("fight")
	var fighter: Dictionary = fight.enemies[0]
	var sprite: Sprite2D = fighter.sprite
	var seen: Array[String] = []
	var cuts := {}
	for i in 240:
		await physics_frame
		await process_frame
		var now := _shown(sprite)
		if seen.is_empty() or seen.back() != now:
			seen.append(now)
		if now == "걷기":
			cuts[sprite.get_meta(&"workbench_cut")] = true
			_check(sprite.flip_h, view + " walks toward the hero on its left")
		if fight.enemy_casts > 0 and now == "공격":
			break
	_check(seen.has("걷기") and not seen.has("뛰기") and seen.back() == "공격", "%s walks up, then strikes: %s" % [view, seen])
	_check(cuts.size() == 3, view + " plays every walking cut")

	_check(await _hit(scene, fighter), view + " is hit")
	await process_frame
	_check(_shown(sprite) == "맞기" and sprite.modulate == Color.WHITE, "%s flinches without the flash: %s" % [view, _shown(sprite)])
	await _hit(scene, fighter)
	await _hit(scene, fighter)
	# Out of the fight at once, on screen until the falling picture is over.
	_check(fighter.hp == 0 and _count() == 0 and fight.enemies.is_empty(), view + " leaves the fight at once")
	await _frames(2)
	_check(fighter.plays.all(func(entry: Dictionary) -> bool: return not is_instance_valid(entry.play)), view + " strikes no more")
	_check(is_instance_valid(sprite) and _shown(sprite) == "쓰러지기", view + " falls")
	var at: Vector2 = fighter.node.position
	var health: int = scene.get("life").hp
	fight.player_attack()
	await _frames(30)
	_check(is_instance_valid(sprite) and sprite.get_meta(&"workbench_cut") == 2 and fighter.node.modulate.a == 1.0, view + " falls to the last cut before it goes")
	_check(is_instance_valid(sprite) and fighter.node.position == at and scene.get("life").hp == health, view + " lies still")
	await _frames(30)
	_check(not is_instance_valid(sprite), view + " is gone after the fall")
	scene.free()

## No walking, hit or falling picture: the placed picture, the skill's own flash and the short fade.
func _still(view: String) -> void:
	var scene := await _open(view + "_still")
	var fight = scene.get("fight")
	var fighter: Dictionary = fight.enemies[0]
	var sprite: Sprite2D = fighter.sprite
	var texture := sprite.texture
	await _frames(20)
	_check(sprite.texture == texture and not sprite.has_meta(&"workbench_motion"), view + " keeps the placed picture while it walks")
	await _hit(scene, fighter)
	_check(sprite.modulate == Color.WHITE and sprite.has_node("WorkbenchFlash"), view + " flashes as the skill says")
	fight.player_play.skill.staging.flash = 0
	await _hit(scene, fighter)
	_check(sprite.modulate != Color.WHITE, view + " flashes red for a skill without a flash")
	await _hit(scene, fighter)
	_check(_count() == 0, view + " without motions leaves the fight at once")
	await _frames(6)
	_check(is_instance_valid(sprite) and fighter.node.modulate.a < 1.0, view + " fades")
	await _frames(20)
	_check(not is_instance_valid(sprite), view + " is gone after the fade")
	scene.free()

func _north() -> void:
	var scene := await _open("north_facing")
	var sprite: Sprite2D = scene.get("fight").enemies[0].sprite
	await _frames(20)
	_check(_shown(sprite) == "위걷기", "walks up with its own picture: " + _shown(sprite))
	scene.free()

func _run() -> void:
	root.size = Vector2i(640, 360)
	for view: String in ["side", "top", "quarter"]:
		await _moving(view)
		await _still(view)
	await _north()
	for failure in failures:
		print("FAILED " + failure)
	if failures.is_empty():
		print("ENEMY_MOTION_OK")
	quit()
