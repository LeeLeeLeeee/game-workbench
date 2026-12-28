extends "side_fight.gd"
## 「해 보기」 in a room seen from above or a quarter-view room: Z swings the hero's skill toward the way it last
## walked, enemies walk about their spot, come at the hero in any direction and strike back. No gravity.
## Skill picking, the swing's sheets, flashing and defeat come from side_fight.gd; only the moving and aiming differ.
## Distances that decide what an enemy does (sight, ranged, patrol) are in cells of the room, so a quarter room's
## diamond cells count the same as square ones; how far a swing reaches stays in room pixels, as combat.gd tests hits.

## How far down the facing line the hero aims a shot. combat.gd sends a shot from where it starts toward the
## cast's aim, so with the aim this far a few steps walked during the wind-up cannot turn it: the shot leaves from where
## the hero is when it is let go and flies the way the hero faced at the cast.
const TOP_FOLLOW_API := 1
const TOP_LAUNCH_API := 2
const SHOT_AIM := 100000.0
## How near a wall a dash comes (combat.gd).
const LUNGE_RADIUS := 6.0
## Wait for two full trips across the same edge before holding a place in line.
const QUEUE_TURNS := 4
const NO_ATTACK := "주인공에게 공격 스킬이 없어 적을 잡을 수 없습니다"

## Which way the hero faces, in room pixels: the last way it moved.
var facing := Vector2.RIGHT
var _last := Vector2.ZERO
var _standins := false

func start(host: Node, data: Dictionary, actors: Array) -> void:
	room = host.room
	_host = host
	var fighters := _fighters(data, actors)
	if not problem.is_empty():
		return
	var hero: Variant = host.get("player")
	for fighter: Dictionary in fighters:
		if hero != null and fighter.node == hero:
			player = fighter
	for fighter: Dictionary in fighters:
		if fighter.mark.get("tag", "") in ENEMY_TAGS and not is_same(fighter, player):
			enemies.append(fighter)
	if not player.is_empty():
		_last = player.node.position
		facing = Vector2.LEFT if player.left else Vector2.RIGHT
		_arm_hero(_skills, _used)
		var clear_exit: bool = data.get("exits", []).any(func(exit: Dictionary) -> bool: return exit.get("opens") == "enemy-clear")
		var foes: bool = enemies.any(func(one: Dictionary) -> bool: return not one.has("standin")) or "spawns" in host and host.spawns.left() > 0
		if player_plays.is_empty() and (enemies.any(_ends_game) or clear_exit and foes):
			hint = NO_ATTACK
	for enemy in enemies:
		_enter(enemy)
		_standins = _standins or enemy.has("standin")
	# Hits on the hero go to player_life.gd through side_fight.gd's _on_player_hit.
	if _life() != null:
		_life().fell.connect(_let_go_of_hero)

## Makes one enemy ready to fight.
func _enter(enemy: Dictionary) -> void:
	if _pursuit == null and (enemy.mark.has("trailCells") or enemy.mark.get("lunge", {}).has("turnMs")):
		_pursuit = Pursuit.new()
	enemy.id = "enemy-%d" % _enemy_count
	_enemy_count += 1
	enemy.role = enemy.mark.tag
	enemy.stats = CharacterSettings.stats(enemy.role, enemy.settings, CharacterSettings.fighter_values(enemy.mark.get("override")))
	enemy.hp = enemy.stats.hp
	enemy.max_hp = enemy.hp
	enemy.status = Status.new_body(enemy.role == "boss")
	enemy.home = enemy.node.position
	enemy.dir = -1.0 if enemy.left else 1.0
	enemy.rest_until = 0.0
	enemy.roused_until = 0.0
	enemy.pictures_node = _enemy_motion(enemy)
	enemy.way = Vector2.ZERO
	enemy.plays = []
	# Nothing in this game can fell a stand-in then, so a door for a cleared room does not wait for it.
	if not enemy.has("standin") or not player_plays.is_empty():
		enemy.node.add_to_group(GROUP)
	for play in player_plays:
		play.add_target(enemy.id, enemy.node, enemy.asset_path, enemy.hp, _target_options(enemy))
	if enemy.snake != null:
		enemy.body_height = enemy.snake.reach
	_enter_parts(enemy)
	if player.is_empty():
		return
	for attack in _arm_enemy(enemy, _skills, _used):
		var play: Node2D = attack.play
		var target := _target_options(player)
		if enemy.mark.has("lunge"):
			# The warning is on the floor. Passing below it with only the head over the strip is a dodge.
			var half := minf(room.tile_size * 0.2, player.anchor_width * player.mark.get("scale", 1.0) * 0.5)
			target.hurtboxes = [{"id": "feet", "box": {"x": -half, "y": -half, "width": half * 2, "height": half * 2}}]
		play.add_target("player", player.node, player.asset_path, PLAYER_HP, target)
		play.hit_received.connect(_on_player_hit.bind(play))
		enemy.plays.append(attack)

func _play(fighter: Dictionary, skill_id: String) -> Node2D:
	var play: Node2D = load(PLAY).new()
	add_child(play)
	# The room's collision layer (map.gd builds it for every view) stops knock-back and shots at walls, so the default
	# terrain_mask stays.
	if not room._prop_blocks.is_empty() and "body_test" in play:
		play.body_test = room.prop_stops_body
	if not play.configure(fighter.node, SKILLS.path_join(skill_id).path_join("skill.json"), fighter.asset_path,
			_play_options(fighter, "top")):
		play.queue_free()
		return null
	play.skill = _facing_boxes(play.skill)
	_bind_fighter(play, fighter)
	play.attack_frame.connect(func(motion: String, frame: int, way: Vector2) -> void:
		if _takes_picture(fighter, play):
			_show(fighter, motion, frame, way))
	return play

## Review 1: a skill made for side rooms puts its hit boxes above the feet (the kit's 「추 내려치기」: y −40 to −12).
## combat.gd turns a box about the feet with the facing, so from above such a box would land beside the target, not
## ahead of the swing. Here a box wholly above the feet keeps its reach ahead and is centred across the facing line;
## a box that already reaches the feet line was made for a view from above and stays.
static func _facing_boxes(skill: Dictionary) -> Dictionary:
	var result := skill.duplicate(true)
	for entry: Variant in result.get("hitboxes", []):
		if not entry is Dictionary or not entry.get("box") is Dictionary:
			continue
		var box: Dictionary = entry.box
		var height := float(box.get("height", 0))
		if float(box.get("y", 0)) + height <= 0.0:
			box.y = -height / 2.0
	return result

func _aim(play: Node2D) -> Vector2:
	if _by_mouse(play):
		# The pointer is over the drawing: a raised floor lifts it, and the shot's picture flies above the ground it hits.
		var at := _mouse_at()
		at.y += float(play.combat.get("shotHeight", 0)) + (room.height_at(player.node.position) if room.view == "quarter" else 0.0)
		return at
	return player.node.global_position + facing * (SHOT_AIM if play.delivery.get("kind") == "projectile" else 16.0)

func _physics_process(delta: float) -> void:
	_clock += delta
	if player.is_empty() or not is_instance_valid(player.node):
		return
	_track_hero()
	_check_pushes()
	_step_flights(delta)
	_step_statuses(delta)
	_read_keys()
	_settle_hero()
	if _pursuit != null:
		_pursuit.step(self)
	for enemy in enemies:
		_settle_enemy(enemy)
		_follow_skills(enemy)
		enemy.before = enemy.node.position
		if not _mind_parts(enemy):
			_think_top(enemy, delta * Status.rate(enemy.status))
		if enemy.node.position != enemy.before:
			enemy.way = enemy.node.position - enemy.before
			if enemy.snake != null:
				enemy.snake.follow(true)
	_keep_apart(delta)
	if _standins:
		_touch_hero(true)
	for enemy in enemies:
		if enemy.snake != null:
			enemy.snake.follow(false)
			if enemy.snake.has_method("rest"):
				enemy.snake.rest()
			else: # Legs step once a tick.
				enemy.snake.tick(enemy.way, delta)
		_show_travel(enemy, _walked(enemy, delta), enemy.way)
		_move_parts(enemy, delta)
	_protect()
	_before_pushes()
	queue_redraw()

## room_preview.gd walks the hero with the arrow keys: the hero faces the way it last walked, and its picture turns left
## or right with it. Only a walk turns it: a hit's knock-back moves the hero too, but the hero keeps facing its enemy.
func _track_hero() -> void:
	var moved: Vector2 = player.node.position - _last
	_last = player.node.position
	if _down():
		return
	var keys := Vector2(
		int(Input.is_physical_key_pressed(KEY_RIGHT)) - int(Input.is_physical_key_pressed(KEY_LEFT)),
		int(Input.is_physical_key_pressed(KEY_DOWN)) - int(Input.is_physical_key_pressed(KEY_UP)))
	# On ice a turn aims immediately, even while momentum still carries the hero the other way.
	if keys != Vector2.ZERO and hero_rate() > 0.0 and room.slip_at(room.cell_at(_last)) > 0:
		moved = _host.walk_direction()
	if moved.length_squared() < 0.0001 or keys == Vector2.ZERO:
		return
	facing = moved.normalized()
	if _character_motion(player) != null:
		return
	if absf(moved.x) > 0.001 and (moved.x < 0.0) != player.left:
		_face(player, moved.x < 0.0)

## The swing's picture follows the way it goes, so only a hero without pictures of its own turns here.
func _turn_hero(way: float) -> void:
	if way != 0.0 and _character_motion(player) == null and (way < 0.0) != player.left:
		_face(player, way < 0.0)

## Distance in cells between two room points (diamond cells in a quarter room).
func cells_between(a: Vector2, b: Vector2) -> float:
	if room.view == "quarter":
		return (room._cell_point(a) - room._cell_point(b)).length()
	return a.distance_to(b) / room.tile_size

## The dash slides along walls (workbench_play.gd move_body). It has to end where its box still meets the hero.
func _lunge_open(enemy: Dictionary, play: Node2D) -> bool:
	var at: Vector2 = enemy.node.global_position
	var target: Vector2 = player.node.global_position
	# Terrain colliders alone do not include the closed edges of a raised floor.
	if not room.blocked_by(enemy.node.position, player.node.position, enemy.node.get_meta("foot_radius", Vector2.ZERO), true).is_empty():
		return false
	# This close to a wall it cannot start: it walks on.
	var steps := 0 if play.blocked(at.x, at.y, LUNGE_RADIUS) else ceili(at.distance_to(target) / 2.0)
	var step := (target - at) / maxi(1, steps)
	for i in steps:
		if not play.blocked(at.x + step.x, at.y, LUNGE_RADIUS):
			at.x += step.x
		if not play.blocked(at.x, at.y + step.y, LUNGE_RADIUS):
			at.y += step.y
	return at.distance_to(target) <= maxf(LUNGE_RADIUS * 1.5, room.tile_size / 2.0)

## A clear shortcut needs no search. With an obstacle, join the hero's shared route
## until a footprint is visible again. Never rebuild a flow field for every place in line.
func _chase_step(enemy: Dictionary, at: Vector2, target: Vector2, stop: bool, radius: Vector2) -> Vector2:
	if _pursuit != null and _pursuit.targets.has(enemy.id):
		var point: Vector2 = _pursuit.targets[enemy.id]
		if room.blocked_by(at, point, radius, true).is_empty():
			return point
		stop = true
	return room.next_step(at, target, stop, radius)

func _think_top(enemy: Dictionary, delta: float) -> void:
	if _busy(enemy) or _clock < enemy.rest_until:
		return
	if _down():
		_wander(enemy, delta)
		return
	var at: Vector2 = enemy.node.position
	var target: Vector2 = player.node.position
	var radius: Vector2 = enemy.node.get_meta("foot_radius", Vector2.ZERO)
	if enemy.has("standin") or enemy.mark.has("lunge"):
		_face_toward(enemy, target - at)
		if _try_lunge(enemy, cells_between(at, target), at.distance_to(target)):
			return
		if at.distance_to(target) > 1.0 or _pursuit != null and _pursuit.targets.has(enemy.id):
			_walk_to(enemy, _chase_step(enemy, at, target, true, radius), enemy.stats.speed * delta)
		return
	var cells := cells_between(at, target)
	_in_mind(enemy, cells)
	var way := _set_attack(enemy, cells)
	if way in ["near", "strike"]:
		_face_toward(enemy, target - at)
		if way == "near" and at.distance_to(target) > 1.0:
			_walk_to(enemy, _chase_step(enemy, at, target, false, radius), enemy.stats.speed * delta)
		return
	if way == "" and not enemy.usual.is_empty():
		var near: Dictionary = enemy.usual[0]
		var thrown: Variant = null
		for entry: Dictionary in enemy.usual:
			if entry.thrown:
				thrown = entry
		if cells <= enemy.stats.sight and not near.thrown:
			_face_toward(enemy, target - at)
			if at.distance_to(target) > near.reach:
				_walk_to(enemy, _chase_step(enemy, at, target, false, radius), enemy.stats.speed * delta)
			else:
				_strike(enemy, near.play)
			return
		if thrown != null and cells <= enemy.stats.thrown_sight and _clear_shot(enemy, thrown.play):
			_face_toward(enemy, target - at)
			_strike(enemy, thrown.play)
			return
	if way != "away" and not enemy.plays.is_empty() and _clock < enemy.roused_until:
		_face_toward(enemy, target - at)
		_walk_to(enemy, _chase_step(enemy, at, target, false, radius), enemy.stats.speed * delta)
		return
	_wander(enemy, delta)

## Back and forth along the room's first cell axis near the enemy's own spot (left and right from above, down-right and
## up-left in a quarter room), turning at the range's ends and wherever the way is closed.
func _wander(enemy: Dictionary, delta: float) -> void:
	if enemy.get("minds", false):
		return
	var axis := Vector2(room.tile_size / 2.0, room.tile_size / 4.0) if room.view == "quarter" else Vector2(room.tile_size, 0)
	var goal: Vector2 = enemy.home + axis * PATROL_TILES * enemy.dir
	var at: Vector2 = enemy.node.position
	var length: float = enemy.stats.patrol * delta
	var arrived := at.distance_to(goal) < 0.5
	if not arrived and _walk_to(enemy, goal, length):
		enemy.shut = false
	else:
		# Chased or pushed past a hazard, it is stopped both ways: it walks about here from now on.
		if not arrived and enemy.get("shut", false):
			enemy.home = at
		enemy.shut = not arrived and (enemy.get("shut", false) or room.hazard_at(room.cell_at(at + (goal - at).limit_length(length))))
		enemy.dir = -enemy.dir
	_face_toward(enemy, axis * enemy.dir)

func _shot_way(to_hero: Vector2) -> Vector2:
	return to_hero

## A quarter room is drawn at half height.
func _flat(offset: Vector2) -> Vector2:
	return offset * Vector2(1, 2) if room.view == "quarter" else offset

func _same_floor(enemy: Dictionary, other: Dictionary) -> bool:
	return room._levels.is_empty() or room.can_move(enemy.node.position, other.node.position)

func _spread(_from_hero: Vector2, index: int) -> Vector2:
	return Vector2.from_angle(index * 2.4) # The golden angle: no two of them go the same way.

func _give_way(enemy: Dictionary, push: Vector2) -> void:
	var step := push / Vector2(1, 2) if room.view == "quarter" else push
	# Along the wall when the way straight back is closed.
	var at: Vector2 = enemy.node.position
	for way: Vector2 in [step, step.orthogonal(), -step.orthogonal()]:
		var cell: Vector2i = room.cell_at(at + way)
		if room.hazard_at(cell) or room._level(cell) != room._level(room.cell_at(at)):
			continue
		if not _walk_to(enemy, at + way, way.length()):
			continue
		if room.view == "quarter" and at != enemy.before:
			_settle_queue(enemy)
		return

## A walker pushed back across a diamond edge can keep choosing alternating paths while
## waiting in line. Hold only a subpixel return trip, and only while the same step repeats.
func _settle_queue(enemy: Dictionary) -> void:
	var start: Vector2 = enemy.before
	var end: Vector2 = enemy.node.position
	if start.distance_squared_to(end) >= 1.0 or room.cell_at(start) == room.cell_at(end):
		return
	var previous: Dictionary = enemy.get("queue_crossing", {})
	var hero: Vector2 = player.node.position
	var repeats: bool = not previous.is_empty() and previous.hero == hero and _clock - previous.time < 0.2
	if repeats and previous.turns >= QUEUE_TURNS and start == previous.start and end == previous.end:
		previous.time = _clock
		enemy.node.position = start
		return
	var back: bool = repeats and previous.turns < QUEUE_TURNS and start.distance_squared_to(previous.end) < 1.0 \
		and room.cell_at(end) == room.cell_at(previous.start)
	var turns: int = previous.turns + 1 if back else 0
	enemy.queue_crossing = {"start": start, "end": end, "hero": hero, "time": _clock, "turns": turns}
	if turns >= QUEUE_TURNS:
		enemy.node.position = start

## Moves the enemy up to `length` px straight toward `goal`; false (and no move) where the room is closed, the same test
## room_preview.gd walks the hero with.
func _walk_to(enemy: Dictionary, goal: Vector2, length: float) -> bool:
	var at: Vector2 = enemy.node.position
	var move := (goal - at).limit_length(length)
	if move.is_zero_approx():
		return true
	var next := at + move
	if room.hazard_at(room.cell_at(next)) and not room.hazard_at(room.cell_at(at)):
		return false
	var heights := bool(_host.get("heights")) if is_instance_valid(_host) else false
	var radius: Vector2 = enemy.node.get_meta("foot_radius", Vector2.ZERO)
	var closed: bool = not room.blocked_by(at, next, radius).is_empty() if heights else room.pass_at(room.cell_at(next)) != "walk" or room.hits_prop(at, next, radius)
	if closed:
		return false
	enemy.node.position = next
	return true

func _face_toward(enemy: Dictionary, way: Vector2) -> void:
	enemy.way = way
	if absf(way.x) > 0.001 and (way.x < 0.0) != enemy.left:
		_face(enemy, way.x < 0.0)

## The old return has no marker. A harmless, defeated body still finishes its flight.
func _draw_return(enemy: Dictionary, feet: Vector2) -> void:
	if enemy.hp <= 0 or not enemy.has("flight"):
		return
	var f: Dictionary = enemy.flight
	if not f.has("miss") or not f.launch.get("again", {}).has("returning"):
		return
	var half: float = enemy.body_height * 0.5
	var center := to_local(feet) - Vector2(0, half)
	var radius := maxf(half, _apart_width(enemy) * 0.5) + 5.0
	draw_arc(center, radius, 0, TAU, 48, Color.WHITE, 5.0, true)
	draw_arc(center, radius, 0, TAU, 48, Color("#087f9a"), 3.0, true)

## The health bar sits over the drawn picture, which a room with heights lifts above the ground point.
func _draw() -> void:
	_draw_shots()
	var hud := _screen_hud()
	for enemy in enemies:
		if not is_instance_valid(enemy.node):
			continue
		var feet: Vector2 = enemy.sprite.global_position if is_instance_valid(enemy.sprite) else enemy.node.global_position
		var top: Vector2 = to_local(feet) - Vector2(8, _bar_height(enemy))
		_draw_return(enemy, feet)
		if hud != null and hud.shows_boss(enemy):
			continue
		if not UiLook.enemy_bar.is_empty():
			var units := _bar_units(enemy)
			UiLook.draw_enemy(self, top - Vector2(8 * (units - 1), 0), units, float(enemy.hp) / enemy.max_hp)
			continue
		draw_rect(Rect2(top, Vector2(16, 2)), Color(0, 0, 0, 0.6))
		draw_rect(Rect2(top, Vector2(16.0 * enemy.hp / enemy.max_hp, 2)), Color("d94b4b"))
