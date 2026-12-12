extends "side_fight.gd"
## 「해 보기」 in a room seen from above or a quarter-view room (W62b): Z swings the hero's skill toward the way it last
## walked, enemies walk about their spot, come at the hero in any direction and strike back. No gravity.
## Skill picking, the swing's sheets, flashing and defeat come from side_fight.gd; only the moving and aiming differ.
## Distances that decide what an enemy does (sight, ranged, patrol) are in cells of the room, so a quarter room's
## diamond cells count the same as square ones; how far a swing reaches stays in room pixels, as combat.gd tests hits.

## Which way the hero faces, in room pixels: the last way it moved.
var facing := Vector2.RIGHT
var _last := Vector2.ZERO

func start(host: Node, data: Dictionary, actors: Array) -> void:
	room = host.room
	_host = host
	if not ResourceLoader.exists(PLAY):
		problem = "싸움 부품(workbench_play.gd)이 게임에 없어 싸우지 않습니다."
		return
	var skills := read_skills()
	var used := used_skills()
	var fighters := actors.map(func(actor: Dictionary) -> Dictionary: return _fighter(actor, data))
	var hero: Variant = host.get("player")
	for fighter: Dictionary in fighters:
		if hero != null and fighter.node == hero:
			player = fighter
	for fighter: Dictionary in fighters:
		if fighter.mark.get("tag", "") in HP and not is_same(fighter, player):
			enemies.append(fighter)
	if not player.is_empty():
		_last = player.node.position
		facing = Vector2.LEFT if player.left else Vector2.RIGHT
		var chosen := pick(skills.values(), used, player.mark.asset)
		if not chosen.main.is_empty():
			player_play = _play(player, chosen.main)
		if player_play != null:
			hint = "Z 공격"
			player_play.hit_received.connect(_on_enemy_hit)
	for i in enemies.size():
		var enemy := enemies[i]
		enemy.id = "enemy-%d" % i
		enemy.role = enemy.mark.tag
		enemy.hp = HP[enemy.role]
		enemy.max_hp = enemy.hp
		enemy.home = enemy.node.position
		enemy.dir = -1.0 if enemy.left else 1.0
		enemy.rest_until = 0.0
		enemy.plays = []
		enemy.node.add_to_group(GROUP)
		if player_play != null:
			player_play.add_target(enemy.id, enemy.node, enemy.asset_path, enemy.hp)
		if player.is_empty():
			continue
		var chosen := pick(skills.values(), used, enemy.mark.asset)
		for id: String in [chosen.main, chosen.ranged if enemy.role == "boss" else ""]:
			if id.is_empty():
				continue
			var play := _play(enemy, id)
			if play == null:
				continue
			play.add_target("player", player.node, player.asset_path, PLAYER_HP)
			play.hit_received.connect(_on_player_hit.bind(play))
			enemy.plays.append({"play": play, "reach": _reach(skills[id]), "thrown": _kind(skills[id]) == "projectile"})

func _play(fighter: Dictionary, skill_id: String) -> Node2D:
	var play: Node2D = load(PLAY).new()
	add_child(play)
	# The room's collision layer (map.gd builds it for every view) stops knock-back and shots at walls, so the default
	# terrain_mask stays.
	if not play.configure(fighter.node, SKILLS.path_join(skill_id).path_join("skill.json"), fighter.asset_path,
			{"view": "top", "sprite": fighter.sprite}):
		play.queue_free()
		return null
	play.attack_frame.connect(func(motion: String, frame: int, _facing: Vector2) -> void: _show(fighter, motion, frame))
	return play

func player_attack() -> bool:
	if player_play == null or not player_play.can_act() or not player_can_act():
		return false
	return player_play.cast(player.node.global_position + facing * 16.0)

func _physics_process(delta: float) -> void:
	_clock += delta
	if player.is_empty() or not is_instance_valid(player.node):
		return
	_track_hero()
	var z := Input.is_physical_key_pressed(KEY_Z)
	if z and not _z_down:
		player_attack()
	_z_down = z
	if player_play != null:
		_settle(player, [player_play])
	for enemy in enemies:
		_settle(enemy, enemy.plays.map(func(entry: Dictionary) -> Node2D: return entry.play))
		_think_top(enemy, delta)
	queue_redraw()

## room_preview.gd walks the hero with the arrow keys: the hero faces the way it last moved, and its picture turns left
## or right with it.
func _track_hero() -> void:
	var moved: Vector2 = player.node.position - _last
	_last = player.node.position
	if moved.length_squared() < 0.0001:
		return
	facing = moved.normalized()
	if absf(moved.x) > 0.001 and (moved.x < 0.0) != player.left:
		_face(player, moved.x < 0.0)

## Distance in cells between two room points (diamond cells in a quarter room).
func cells_between(a: Vector2, b: Vector2) -> float:
	if room.view == "quarter":
		return (room._cell_point(a) - room._cell_point(b)).length()
	return a.distance_to(b) / room.tile_size

func _think_top(enemy: Dictionary, delta: float) -> void:
	if player_play != null and not player_play.can_act(enemy.id):
		return # Held by the hero's hit.
	for entry: Dictionary in enemy.plays:
		if not entry.play.can_act():
			return # Mid-swing.
	if _clock < enemy.rest_until:
		return
	var at: Vector2 = enemy.node.position
	var target: Vector2 = player.node.position
	var cells := cells_between(at, target)
	if not enemy.plays.is_empty():
		var near: Dictionary = enemy.plays[0]
		var thrown: Variant = null
		for entry: Dictionary in enemy.plays:
			if entry.thrown:
				thrown = entry
		if cells <= SIGHT_TILES and not near.thrown:
			_face_toward(enemy, target - at)
			if at.distance_to(target) > near.reach:
				_walk_to(enemy, room.next_step(at, target), CHASE_SPEED * delta)
			else:
				_strike(enemy, near.play)
			return
		if thrown != null and cells <= RANGED_TILES:
			_face_toward(enemy, target - at)
			_strike(enemy, thrown.play)
			return
	_wander(enemy, delta)

## Back and forth along the room's first cell axis near the enemy's own spot (left and right from above, down-right and
## up-left in a quarter room), turning at the range's ends and wherever the way is closed.
func _wander(enemy: Dictionary, delta: float) -> void:
	var axis := Vector2(room.tile_size / 2.0, room.tile_size / 4.0) if room.view == "quarter" else Vector2(room.tile_size, 0)
	var goal: Vector2 = enemy.home + axis * PATROL_TILES * enemy.dir
	var at: Vector2 = enemy.node.position
	if at.distance_to(goal) < 0.5 or not _walk_to(enemy, goal, PATROL_SPEED * delta):
		enemy.dir = -enemy.dir
	_face_toward(enemy, axis * enemy.dir)

## Moves the enemy up to `length` px straight toward `goal`; false (and no move) where the room is closed, the same test
## room_preview.gd walks the hero with.
func _walk_to(enemy: Dictionary, goal: Vector2, length: float) -> bool:
	var at: Vector2 = enemy.node.position
	var move := (goal - at).limit_length(length)
	if move.is_zero_approx():
		return true
	var next := at + move
	var heights := bool(_host.get("heights")) if is_instance_valid(_host) else false
	var closed: bool = not room.blocked_by(at, next).is_empty() if heights else room.pass_at(room.cell_at(next)) != "walk"
	if closed:
		return false
	enemy.node.position = next
	return true

func _face_toward(enemy: Dictionary, way: Vector2) -> void:
	if absf(way.x) > 0.001 and (way.x < 0.0) != enemy.left:
		_face(enemy, way.x < 0.0)

func _defeat(enemy: Dictionary) -> void:
	enemies.erase(enemy)
	enemy.node.remove_from_group(GROUP)
	if player_play != null:
		player_play.remove_target(enemy.id)
	for entry: Dictionary in enemy.plays:
		entry.play.queue_free()
	var fade := create_tween()
	fade.tween_property(enemy.node, "modulate:a", 0.0, 0.25)
	fade.tween_callback(enemy.node.queue_free)

## The health bar sits over the drawn picture, which a room with heights lifts above the ground point.
func _draw() -> void:
	for enemy in enemies:
		if not is_instance_valid(enemy.node):
			continue
		var feet: Vector2 = enemy.sprite.global_position if is_instance_valid(enemy.sprite) else enemy.node.global_position
		var top: Vector2 = to_local(feet) - Vector2(8, enemy.height + 5)
		draw_rect(Rect2(top, Vector2(16, 2)), Color(0, 0, 0, 0.6))
		draw_rect(Rect2(top, Vector2(16.0 * enemy.hp / enemy.max_hp, 2)), Color("d94b4b"))
