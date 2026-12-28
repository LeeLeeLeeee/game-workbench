extends Node2D
## 「해 보기」 in a side room: Z swings the hero's skill, enemies patrol, chase and strike back.
## room_preview.gd makes one after placing the characters and calls start(). The combat itself is workbench_play.gd,
## one node per attacker skill, as README.md 「공격 시작과 피격 처리」 shows.

const RoomPlay = preload("workbench_play.gd")
const PLAY := "res://addons/workbench_play/workbench_play.gd"
const Assets = preload("assets.gd")
const UiLook = preload("ui_look.gd")
const PixelScreen = preload("pixel_screen.gd")
const SideBody = preload("side_body.gd")
const Directions = preload("directions.gd")
const CharacterMotion = preload("character_motion.gd")
const CharacterSettings = preload("character_settings.gd")
const Status = preload("status.gd")
const StatusLook = preload("status_look.gd")
const NearMiss = preload("near_miss.gd")
var _near: NearMiss
var _smooth_heads := {}
const SKILLS := "res://assets/skills"
const NAMES := "res://workbench-skills.json"
const LAUNCH_API := 3
const Combat = preload("combat.gd")
const NEAR_MISS_API := 1 # Reports near misses to the hero in all three views.
const TOUCH_API := 1 # An enemy set to `touch` hurts the hero it touches in a side room.
const GROUP := "workbench_enemy"
const KINDS := ["melee", "dash", "projectile", "area"]

const ENEMY_TAGS := ["enemy", "boss"]

# The numbers in one place. Lengths are in cells of the room. Health, speeds and sights are in character_settings.gd.
const PLAYER_HP := 999999 # combat.gd never sees the hero die: player_life.gd (room_preview.life) keeps the health.
const PATROL_TILES := 2.0 # How far an enemy walks from its spot either way.
const SAME_HEIGHT_TILES := 1.5 # How far above or below still counts as the same floor.
const APART_TILES := 0.75 # Enemies nearer to each other than this make room.
const MAX_APART_TILES := 1.5 # A wide picture must still let the next enemy follow through a corridor.
const APART_SPEED := 160.0 # px/s at which one standing right on another gives way; less the farther apart they are.
const REST := 0.6 # s an enemy waits after each attack, on top of the skill's own cooldown.
const ROUSED := 8.0 # s a hit keeps an enemy after a hero out of its sight: half a 640 px screen at the usual speed.
const ROUSED_NEAR := 1.0 # s of that left once the hero is in its sight. After it an enemy loses the hero as before.
const TOUCH_DAMAGE := 1
const FLASH := Color(1, 0.35, 0.35)
const PART_TURN_SECONDS := 0.12 # In which a hand on a snake or a walker comes upright when it goes off, and turns back.
const WALK_SHOWN := 8.0 # px/s from which an enemy counts as walking; one waiting its turn behind another stands.
const BAR_GAP := 5.0 # px between an enemy and the health bar over it.
const PUSH_LATE_MS := 100 # A blow's last push can be seen this much after its own time.
const WALK_HOLD := 0.1 # s an enemy's walking picture stays after a step, so turning round at a wall does not blink.

## The guide line's part for this, empty when the hero has no skill.
var hint := ""
var _key_names: Array[String] = []
var problem := ""
var enemy_casts := 0
var player_attacked := false

var room
var _host: Node
var player: Dictionary = {}
## The skill on Z, or the first one the hero has.
var player_play: Node2D
## The hero's skills by key (character_settings.gd KEYS), the one that needs no key, and each of them once.
var player_keys: Dictionary = {}
var player_auto: Node2D
var player_plays: Array[Node2D] = []
## The skill each weapon puts on Z, by item, and what Z does without one (weapons.gd).
var _weapon_plays: Dictionary = {}
var _own_z: Node2D
var enemies: Array[Dictionary] = []
var _enemy_count := 0
var _skills := {}
var _used := {}
var _contact_only := false
## Defeated enemies whose falling picture still plays.
var _fallen: Array[Dictionary] = []
## Defeated enemies whose status still comes apart.
var _leaving: Array[Dictionary] = []
var _status_ms := 0.0
const FOLLOW_API := 1
const Pursuit = preload("pursuit.gd")
var _pursuit: Pursuit
var _clock := 0.0
var _keys_down := {}
var _early_key := ""
var _early_play: Node2D
var _early_until := 0

## Picks a character's skills from skill.json contents: the ones the game uses (a name in workbench-skills.json) first,
## then by id in natural order (skill-2 before skill-10). "main" is the first, "ranged" the first other one that is thrown
## (projectile), for a boss to use from afar. Ids are "" when there is none.
static func _ranked_skills(skills: Array, used: Dictionary, character: String) -> Array:
	var own := skills.filter(func(skill) -> bool: return _owns(character, skill) and not _is_roll(skill))
	own.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		if used.has(a.id) != used.has(b.id):
			return used.has(a.id)
		return String(a.id).naturalnocasecmp_to(b.id) < 0)
	return own

static func _owns(character: String, skill: Variant) -> bool:
	return skill is Dictionary and skill.get("version") == 2 and skill.get("id") is String and skill.get("character") == character \
		and _kind(skill) in KINDS

## A dash with no hit box only moves the body (구르기), so nobody picks it as an attack by itself.
static func _is_roll(skill: Dictionary) -> bool:
	return _kind(skill) == "dash" and skill.get("hitboxes") is Array and skill.hitboxes.is_empty()

static func pick(skills: Array, used: Dictionary, character: String) -> Dictionary:
	var own := _ranked_skills(skills, used, character)
	var result := {"main": "", "ranged": ""}
	if own.is_empty():
		return result
	result.main = own[0].id
	for skill: Dictionary in own:
		if skill.id != result.main and _kind(skill) == "projectile":
			result.ranged = skill.id
			break
	return result

func _notification(what: int) -> void:
	if what == NOTIFICATION_PAUSED:
		_early_key = ""

func _ready_skills(fighter: Dictionary, skills: Array, used: Dictionary) -> Array:
	return _ranked_skills(skills, used, fighter.mark.asset).filter(func(skill: Dictionary) -> bool:
		return _has_attack_motion(fighter, skill))

func _configured_attacks(fighter: Dictionary, skills: Array, used: Dictionary, boss := false) -> Array[Dictionary]:
	var attacks: Array[Dictionary] = []
	for skill: Dictionary in _ready_skills(fighter, skills, used):
		var thrown := _kind(skill) == "projectile"
		if not attacks.is_empty() and not thrown:
			continue
		var play := _play(fighter, skill.id)
		if play == null:
			continue
		attacks.append({"id": skill.id, "play": play, "reach": _reach(play.skill, play.durations), "thrown": thrown})
		if not boss or attacks.size() == 2:
			break
	return attacks

## The play of one skill a person chose, or null when it is gone, another character's or without its motion: nothing
## takes its place. plays: the ones made so far by skill id.
func _chosen_play(fighter: Dictionary, skills: Dictionary, id: String, plays: Dictionary) -> Node2D:
	if not plays.has(id):
		var skill: Variant = skills.get(id)
		var usable: bool = _owns(fighter.mark.asset, skill) and _has_attack_motion(fighter, skill)
		plays[id] = _play(fighter, id) if usable else null
	return plays[id]

## Gives the hero its skills: the first attack on Z, or the keys the person set, and the one that needs no key.
func _arm_hero(skills: Dictionary, used: Dictionary) -> void:
	player.status = Status.new_body(true)
	if player.settings.get("nearMiss", {}).get("enabled", false):
		_near = NearMiss.new(player.settings.nearMiss.cells * room.tile_size)
	if _body() != null and "stand_attack" in _body():
		_body().stand_attack = _standing
	for one: Variant in [_character_motion(player), _body()]:
		if one != null and "status" in one:
			one.status = player.status
	var settings: Dictionary = player.settings
	var plays := {}
	var names: Array[String] = []
	if settings.has("keys"):
		for key: String in CharacterSettings.KEYS:
			var play := _chosen_play(player, skills, settings.keys[key], plays) if settings.keys.has(key) else null
			if play != null:
				player_keys[key] = play
				names.append("%s %s" % [CharacterSettings.KEY_NAMES.get(key, key), play.skill.get("name", "")])
	else:
		for attack: Dictionary in _configured_attacks(player, skills.values(), used):
			plays[attack.id] = attack.play
			player_keys.Z = attack.play
			names.append("Z 공격")
	if settings.has("auto"):
		player_auto = _chosen_play(player, skills, settings.auto, plays)
	var weapons := _weapons()
	if weapons != null:
		for item: String in weapons.all:
			var play := _chosen_play(player, skills, weapons.all[item].skill, plays)
			if play != null:
				_weapon_plays[item] = play
				weapons.skills[weapons.all[item].skill] = true
		weapons.changed.connect(_take_up)
	_own_z = player_keys.get("Z")
	_key_names = names
	for play: Variant in plays.values():
		if play != null:
			player_plays.append(play)
			play.hit_received.connect(_on_enemy_hit.bind(play))
	_take_up()

func _weapons() -> Node:
	var weapons: Variant = _host.get("weapons")
	return weapons if weapons is Node and is_instance_valid(weapons) else null

## Z does what the weapon in the hand does, and every hit of the hero counts its damage.
func _take_up() -> void:
	var weapons := _weapons()
	var play: Node2D = _weapon_plays.get(weapons.held.item) if weapons != null else null
	var z := play if play != null else _own_z
	if z != null:
		player_keys.Z = z
	else:
		player_keys.erase("Z")
	player_play = player_keys.get("Z", player_plays[0] if not player_plays.is_empty() else null)
	var names := _key_names
	if play != null:
		names = names.filter(func(name: String) -> bool: return not name.begins_with("Z "))
		names.push_front("Z " + str(play.skill.get("name", "")))
	hint = " · ".join(names)
	if weapons == null:
		return
	for one in player_plays:
		if one.has_method("hold_item"): # A game's older combat add-on has none.
			one.hold_item(weapons.item_path())

## An enemy's skills: the usual ones unless the person set its attacks, and every one a list of theirs names.
func _arm_enemy(enemy: Dictionary, skills: Dictionary, used: Dictionary) -> Array[Dictionary]:
	if enemy.mark.has("lunge"):
		enemy.usual = []
		enemy.settings = enemy.settings.merged({"touch": false}, true)
		return _lunge_attack(enemy)
	var settings: Dictionary = enemy.settings
	var attacks: Array[Dictionary] = []
	if not settings.has("attacks"):
		attacks = _configured_attacks(enemy, skills.values(), used, enemy.role == "boss")
	enemy.usual = attacks.duplicate()
	var plays := {}
	for attack in attacks:
		plays[attack.id] = attack.play
	for list: Array in [settings.get("attacks", [])] + settings.get("phases", []).map(func(phase: Dictionary) -> Array: return phase.attacks):
		for one: Dictionary in list:
			if plays.has(one.skill):
				continue
			var play := _chosen_play(enemy, skills, one.skill, plays)
			if play != null:
				attacks.append({"id": one.skill, "play": play, "reach": _reach(play.skill, play.durations), "thrown": _kind(play.skill) == "projectile"})
	for attack in attacks:
		attack.play.combat.erase("aim") # The mouse is the player's: an enemy aims at the hero as before.
	return attacks

## A room-local dash uses the same cast, warning, hit and near-miss checks as a character skill.
func _lunge_attack(enemy: Dictionary) -> Array[Dictionary]:
	var side: bool = room.view == "side"
	var half := minf(room.tile_size * 0.4, enemy.anchor_width * enemy.mark.get("scale", 1.0) * 0.5)
	var height: float = enemy.height if side else half * 2
	var box := {"x": -half, "y": -height if side else -half, "width": half * 2, "height": height}
	var dash_ms := Pursuit.DASH_MS
	var skill := {"id": "@lunge", "version": 2, "motion": "lunge", "damage": 1, "cooldownMs": 0, "activeStart": 0, "activeEnd": 0,
		"hitboxes": [{"id": "body", "from": 0, "to": 0, "group": 1, "box": box}],
		"staging": {"hitstop": 0, "knockback": 0, "flash": 0, "shake": 0, "shakeMs": 0, "screenFlash": 0},
		"combat": {"delivery": {"kind": "dash"}, "warn": {"fromMs": -int(enemy.mark.lunge.warnMs), "toMs": 0},
			"dashMs": dash_ms, "dashDistance": 0, "recoveryMs": 550, "knockMs": 0, "knockEase": "out",
			"knockDirection": "away", "reaction": "hit", "stunMs": 0, "hitstopTarget": "both", "flashStrength": 0}}
	var play := RoomPlay.new()
	add_child(play)
	if side:
		play.terrain_mask = 0
	else:
		play.z_index = -1
	var options := _play_options(enemy, "side" if side else "top")
	options.erase("attackPose")
	options.erase("attackBoxY")
	# Fit the chosen picture to the same dash. The warning and the hit window stay put.
	var motion: String = enemy.mark.lunge.get("motion", "")
	var timing := Assets.motion({"motions": enemy.motions}, motion, 10.0) if not motion.is_empty() else {}
	var durations := [dash_ms]
	if not timing.is_empty():
		var count: int = mini(timing.durations.size(), dash_ms)
		durations.clear()
		for i in count:
			durations.append(floori(dash_ms * (i + 1.0) / count) - floori(dash_ms * float(i) / count))
		skill.motion = motion
		skill.activeEnd = count - 1
		skill.hitboxes[0].to = count - 1
		play.attack_frame.connect(func(pose: String, frame: int, way: Vector2) -> void:
			if _takes_picture(enemy, play):
				_show(enemy, pose, frame, way))
	if not play.configure_data(enemy.node, skill, {"motions": {skill.motion: {"durations": durations}}}, options):
		play.queue_free()
		return []
	_bind_fighter(play, enemy)
	return [{"id": skill.id, "play": play, "thrown": false}]

func _in_lunge_range(enemy: Dictionary, offset: Vector2) -> bool:
	if room.view == "side":
		return absf(offset.y) <= SAME_HEIGHT_TILES * room.tile_size and absf(offset.x) <= enemy.mark.lunge.cells * room.tile_size and enemy.body.on_floor
	return cells_between(enemy.node.position, player.node.position) <= enemy.mark.lunge.cells

func _try_lunge(enemy: Dictionary, cells: float, distance: float) -> bool:
	if not enemy.mark.has("lunge") or cells > enemy.mark.lunge.cells or enemy.plays.is_empty():
		return false
	var play: Node2D = enemy.plays[0].play
	var ordered: bool = enemy.mark.lunge.has("turnMs")
	if ordered and _pursuit.turn != enemy.id:
		return false
	if not ordered and not _lunge_open(enemy, play):
		return false
	var gap := minf(distance, enemy.mark.lunge.get("stopPx", 0))
	play.combat.dashDistance = distance - gap
	# Keep the front of the warning and hit at the target even though the feet stop short.
	var box: Dictionary = play.skill.hitboxes[0].box
	box.width = -2.0 * box.x + gap
	if room.view == "quarter":
		# Raised floors draw at 0 and would hide the warning.
		play.z_index = 0 if room.height_at(enemy.node.position) > 0 or room.height_at(player.node.position) > 0 else -1
	_strike(enemy, play)
	if ordered:
		_pursuit.started(enemy, _clock)
	return true

## Whether a lunge at the hero gets there: no wall and no gap in the floor on the way, as _walk moves.
func _lunge_open(enemy: Dictionary, _play: Node2D) -> bool:
	var at: Vector2 = enemy.node.position
	var way: float = player.node.position.x - at.x
	var length: float = absf(way) - room.tile_size / 2.0
	if enemy.body._touches_hazard(at + Vector2(way, 0)):
		return false
	var inside: bool = enemy.body._hits_block(at)
	var gone := 0.0
	while gone < length:
		gone = minf(gone + 4.0, length)
		var next := Vector2(at.x + signf(way) * gone, at.y)
		if enemy.body._touches_hazard(next) or room.ledge_at(next).size.x <= 0.0 or not inside and enemy.body._hits_block(next):
			return false
	return true

## What the attacks a person set do now: "" when none are set, so the enemy thinks as usual, "away" when the hero is out
## of its notice, "near" when it has to come nearer, "strike" when it struck.
## reaches: false while a flying enemy is not at the hero's height yet.
func _set_attack(enemy: Dictionary, cells: float, reaches := true) -> String:
	var list: Variant = CharacterSettings.attacks_at(enemy.settings, enemy.hp, enemy.max_hp)
	if list == null:
		return ""
	if list.is_empty() or not _in_mind(enemy, enemy.get("notice", cells)):
		return "away"
	var chosen := CharacterSettings.attack_at(list, cells) if reaches else {}
	for entry: Dictionary in enemy.plays:
		if entry.id == chosen.get("skill") and (not entry.thrown or _clear_shot(enemy, entry.play)):
			_strike(enemy, entry.play)
			return "strike"
	return "near"

## Whether the hero, this many cells away, is in the enemy's sight or hit it a moment ago from out of it. A body and
## its hands are roused as one.
func _in_mind(enemy: Dictionary, cells: float) -> bool:
	var whole := _whole(enemy)
	if cells > enemy.stats.sight:
		return _clock < whole.roused_until
	whole.roused_until = minf(whole.roused_until, _clock + ROUSED_NEAR)
	return true

func _has_attack_motion(fighter: Dictionary, skill: Dictionary) -> bool:
	var name: Variant = skill.get("motion")
	var first: Variant = skill.get("activeStart")
	var last: Variant = skill.get("activeEnd")
	if not name is String or name.is_empty() or not (first is int or first is float) or not (last is int or last is float):
		return false
	var timing := Assets.motion({"motions": fighter.motions}, name, 10.0)
	if timing.is_empty() or first < 0 or last < first or timing.durations.size() <= last:
		return false
	var layout := [timing.get("frameWidth"), timing.get("frameHeight"), timing.get("frameCount")]
	if not layout.all(func(value: Variant) -> bool:
		return (value is int or value is float) and value > 0 and value == floor(value)):
		return false
	return layout[2] > last and _has_visible_attack_frames(fighter.folder.path_join(timing.name + ".png"),
		int(layout[0]), int(layout[1]), int(layout[2]))

func _has_visible_attack_frames(path: String, width: int, height: int, count: int) -> bool:
	# The imported sheet first, as it is drawn: an exported game has no other, and only a sheet not imported yet is read as a file.
	var texture: Texture2D = load(path) if ResourceLoader.exists(path, "Texture2D") else null
	var image: Image
	if texture != null:
		image = texture.get_image()
	elif FileAccess.file_exists(path):
		image = Image.load_from_file(path)
	if image == null or image.is_empty():
		return false
	if image.get_height() != height or image.get_width() % width != 0 or image.get_width() / width < count:
		return false
	if image.is_compressed() and image.decompress() != OK:
		return false
	var playable_width := width * count
	if playable_width < image.get_width():
		image = image.get_region(Rect2i(0, 0, playable_width, height))
	return image.get_used_rect().has_area()

static func _kind(skill: Dictionary) -> String:
	var combat: Variant = skill.get("combat")
	if not combat is Dictionary or not combat.get("delivery") is Dictionary:
		return ""
	return str(combat.delivery.get("kind", ""))

static func _read(path: String) -> Variant:
	if not FileAccess.file_exists(path):
		return null
	return JSON.parse_string(Assets.text(path))

static func read_skills() -> Dictionary:
	var skills := {}
	if not DirAccess.dir_exists_absolute(SKILLS):
		return skills
	for folder in DirAccess.get_directories_at(SKILLS):
		var data: Variant = _read(SKILLS.path_join(folder).path_join("skill.json"))
		if data is Dictionary and data.get("id") == folder:
			skills[folder] = data
	return skills

static func used_skills() -> Dictionary:
	var used := {}
	var table: Variant = _read(NAMES)
	if table is Dictionary and table.get("skills") is Dictionary:
		for entry: Variant in table.skills.values():
			if entry is Dictionary and entry.get("skill") is String:
				used[entry.skill] = true
	return used

## A new game can try contact damage before it has the skill add-on.
func _fighters(data: Dictionary, actors: Array) -> Array:
	if ResourceLoader.exists(PLAY):
		_skills = read_skills()
		_used = used_skills()
	else:
		_contact_only = true
		var assets: Dictionary = data.get("actorAssets", {})
		actors = actors.filter(func(actor: Dictionary) -> bool:
			return actor.mark.get("tag") == "player" or actor.mark.has("lunge") or assets.get(actor.mark.asset, {}).has("standin"))
		if not actors.any(func(actor: Dictionary) -> bool: return actor.mark.has("lunge") or assets.get(actor.mark.asset, {}).has("standin")):
			problem = "싸움 부품(workbench_play.gd)이 게임에 없어 싸우지 않습니다."
			return []
	return actors.map(func(actor: Dictionary) -> Dictionary: return _fighter(actor, data))

func start(host: Node, data: Dictionary, actors: Array) -> void:
	room = host.room
	_host = host
	process_priority = -2 # _stop_at_walls comes before side_body.gd walks the hero on from there.
	var fighters := _fighters(data, actors)
	if not problem.is_empty():
		return
	var hero: Variant = host.get("player")
	for fighter: Dictionary in fighters:
		var tag: String = fighter.mark.get("tag", "")
		if hero != null and fighter.node == hero or hero == null and tag == "player" and (player.is_empty() or int(fighter.mark.order) < int(player.mark.order)):
			player = fighter
	for fighter: Dictionary in fighters:
		if fighter.mark.get("tag", "") in ENEMY_TAGS and not is_same(fighter, player):
			enemies.append(fighter)
	if not player.is_empty():
		_arm_hero(_skills, _used)
	for enemy in enemies:
		_enter(enemy)
		if enemy.pictures_node != null:
			enemy.pictures_node.warm(enemy.plays.map(func(entry: Dictionary) -> String: return entry.play.skill.motion))
	if _life() != null:
		# A boss that ends the game falls with the hero when both are struck in one step, whoever swings first.
		_life().fell.connect(_let_go_of_hero, CONNECT_DEFERRED if enemies.any(_ends_game) else 0)

## An enemy that comes in later (room_spawns.gd). Without the fight add-on it only stands there, as the others do.
func add_enemy(actor: Dictionary, data: Dictionary) -> void:
	if not problem.is_empty() or _contact_only:
		return
	var enemy := _fighter(actor, data)
	enemies.append(enemy)
	_enter(enemy)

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
	enemy.plays = []
	enemy.fly = enemy.settings.get("fly", false) and not enemy.mark.has("lunge")
	# Enemies stand on the floor and fall like the hero; _walk moves them left and right.
	enemy.body = SideBody.new()
	enemy.body.player_input = false
	add_child(enemy.body)
	enemy.body.setup(room, enemy.node)
	if room.hazard.get("enemy") == "fall" and not enemy.fly:
		enemy.body.touched_hazard.connect(_touched_hazard.bind(enemy))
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
		play.add_target("player", player.node, player.asset_path, PLAYER_HP, _target_options(player))
		play.hit_received.connect(_on_player_hit.bind(play))
		enemy.plays.append(attack)

## The hands on a body fight on their own and share its health. Only the body is an enemy to the room: its exits, its
## record of the defeated and its health bar.
func _enter_parts(enemy: Dictionary) -> void:
	enemy.parts_from = enemy.node.position
	for i: int in enemy.parts.size():
		var part: Dictionary = enemy.parts[i]
		part.id = "%s-hand-%d" % [enemy.id, i]
		part.role = enemy.role
		part.stats = CharacterSettings.stats(enemy.role, part.settings)
		part.hp = enemy.hp
		part.max_hp = enemy.max_hp
		part.rest_until = 0.0
		part.status = enemy.status
		part.pictures_node = _enemy_motion(part)
		part.way = Vector2.ZERO
		part.placed_left = part.left
		part.plays = []
		for play in player_plays:
			play.add_target(part.id, part.node, part.asset_path, part.hp, {"body": enemy.id}.merged(_target_options(part)))
		if player.is_empty():
			continue
		for attack in _arm_enemy(part, _skills, _used):
			attack.play.add_target("player", player.node, player.asset_path, PLAYER_HP, _target_options(player))
			attack.play.hit_received.connect(_on_player_hit.bind(attack.play))
			part.plays.append(attack)

## Only the head of a snake can be hit, and only the body of one with legs.
func _target_options(fighter: Dictionary) -> Dictionary:
	var options := {"status": fighter.status, "tremorSprite": fighter.sprite, "roomLaunch": true}
	if fighter.snake != null:
		options.hurtboxes = [{"id": "head", "box": _trail_box(fighter)}]
	if fighter.has("standin"):
		var width: float = fighter.anchor_width * float(fighter.mark.get("scale", 1.0))
		options.asset = {"motions": {}}
		options.hurtboxes = [{"id": "body", "box": {"x": -width * 0.5, "y": -fighter.height, "width": width, "height": fighter.height}}]
	if room.view == "side":
		options.hurtBoxY = _hurt_box_y.bind(fighter)
	if is_same(fighter, player):
		options.takesStatus = func() -> bool: return _life() == null or _life().open()
	return options

func _trail_box(fighter: Dictionary) -> Dictionary:
	var box: Rect2 = fighter.snake.box
	return {"x": box.position.x, "y": box.position.y, "width": box.size.x, "height": box.size.y, "turn": false}

## How fast the hero walks now, 1 as usual.
func hero_rate() -> float:
	if _standing():
		return 0.0
	return 1.0 if player.is_empty() else Status.rate(player.status)

func _standing() -> bool:
	for play in player_plays:
		if play.combat.get("stand", false) and _swinging(play):
			return true
	return false

func _bind_fighter(play: Node2D, fighter: Dictionary) -> void:
	if play.has_method("hold_status"): # A game's older combat add-on puts no status on anyone.
		play.hold_status(fighter.status)
	# A flying one and a hand go over hazards as over floors.
	var walks: bool = not fighter.get("fly", false) and not fighter.has("part")
	if walks and not is_same(fighter, player) and "body_test" in play and _kind(play.skill) == "dash":
		play.body_test = _enemy_dash_blocked.bind(fighter.node, fighter.get("body"), play.body_test)

## The target can move during the warning. Guard the actual dash as well, but let hits push their victims.
func _enemy_dash_blocked(actor: Node2D, from: Vector2, to: Vector2, attacker: Node2D, body: Node, props: Callable) -> bool:
	if props.is_valid() and props.call(actor, from, to):
		return true
	if actor != attacker:
		return false
	var at: Vector2 = room.to_local(to)
	if body != null:
		return body._touches_hazard(at)
	return room.hazard_at(room.cell_at(at)) and not room.hazard_at(room.cell_at(room.to_local(from)))

## A character has one status, however many skills can hit it, and its hands share it.
func _step_statuses(delta: float) -> void:
	_status_ms += delta * 1000.0
	var steps := int(_status_ms)
	_status_ms -= steps
	for fighter: Dictionary in [player] + enemies + _leaving:
		var body: Dictionary = fighter.status
		if not body.has("status"):
			body.clock += steps
			continue
		for one: Dictionary in [fighter] + fighter.parts:
			_show_status(one)
		var damage := 0
		for i in steps:
			body.clock += 1
			var done := Status.step(body, body.clock)
			damage += done.damage
			if done.ends:
				Status.end(body, body.clock)
		if damage == 0:
			continue
		if not is_same(fighter, player):
			_hurt(fighter, fighter, maxi(0, fighter.hp - damage))
		elif _life() != null:
			_life().drain(damage)

func _show_status(one: Dictionary) -> void:
	if one.sprite is AnimatedSprite2D:
		one.sprite.speed_scale = Status.rate(one.status)
	if one.has("look") or not (one.sprite is Sprite2D or one.sprite is AnimatedSprite2D):
		return
	one.look = StatusLook.new()
	add_child(one.look)
	if one.snake != null:
		one.look.setup(one.snake.stand, one.status)
		return
	one.look.setup(one.sprite, one.status, {"texture": one.base.texture, "anchor": one.anchor,
		"rect": one.base.rect if one.base.region else Rect2(Vector2.ZERO, one.base.texture.get_size())} if one.has("base") else {})

func _fighter(actor: Dictionary, data: Dictionary) -> Dictionary:
	var mark: Dictionary = actor.mark
	var asset: Dictionary = data.get("actorAssets", {}).get(mark.asset, {})
	var file: String = asset.get("file", "")
	var sprite: Node2D = actor.sprite
	var motions: Variant = actor.registration.get("motions")
	var fighter := {"placement": actor.get("id", ""), "node": actor.node, "sprite": sprite, "mark": mark, "folder": file.get_base_dir(),
		"asset_path": file.get_base_dir().path_join("asset.json"), "base_motion": file.get_file().get_basename(), "anchor": actor.anchor,
		"anchor_width": float(asset.get("size", [0, 32])[0]),
		"room_feet": actor.room_feet, "box_anchor_y": actor.box_anchor_y, "snake": actor.get("snake"),
		"height": float(asset.get("size", [0, 32])[1]) * float(mark.get("scale", 1.0)), "sheet": "", "left": false, "tween": null,
		"settings": _settings_for(mark.asset), "asset": actor.registration, "motions": motions if motions is Dictionary else {}, "pictures": {}}
	if asset.has("standin"):
		fighter.standin = true
		if mark.get("tag") == "enemy":
			fighter.settings = {"touch": true, "attacks": []}
	if mark.get("tag") == "boss":
		var room_settings := CharacterSettings.read(mark.get("override"))
		if room_settings.has("phases"):
			fighter.settings = fighter.settings.merged({"phases": room_settings.phases}, true)
	fighter.parts = actor.get("parts", []).map(func(hand: Dictionary) -> Dictionary:
		return _fighter(hand, data).merged({"part": hand.part, "away": false}))
	if sprite is Sprite2D:
		fighter.left = sprite.flip_h
		fighter.base = {"texture": sprite.texture, "region": sprite.region_enabled, "rect": sprite.region_rect}
	elif sprite is AnimatedSprite2D:
		fighter.left = sprite.flip_h
	return fighter

## What the person set for this character, from room_preview.gd.
func _settings_for(asset: String) -> Dictionary:
	var all: Variant = _host.get("character_settings") if is_instance_valid(_host) else null
	return all.get(asset, {}) if all is Dictionary else {}

func _play(fighter: Dictionary, skill_id: String) -> Node2D:
	var play: Node2D = load(PLAY).new()
	add_child(play)
	# Side rooms' floor collision sits right under the feet, where knock-back and shots are tested; the walking below
	# keeps characters on their floor instead.
	play.terrain_mask = 0
	# Shots (울림 탄) still end in the room's block cells and outside the room.
	# A shot made at the feet sits on the floor's top edge: like the feet, the edge counts as the cell above.
	# A game's older combat add-on has no shot_test: its shots pass walls as they always did.
	if "shot_test" in play:
		play.shot_test = func(x: float, y: float, _radius: float) -> bool:
			return room.pass_at(room.cell_at(room.to_local(Vector2(x, y)) - Vector2(0, 0.001))) == "block"
	if not room._prop_blocks.is_empty() and "body_test" in play:
		play.body_test = room.prop_stops_body
	if not play.configure(fighter.node, SKILLS.path_join(skill_id).path_join("skill.json"), fighter.asset_path,
			_play_options(fighter, "side")):
		play.queue_free()
		return null
	_bind_fighter(play, fighter)
	play.attack_frame.connect(func(motion: String, frame: int, _facing: Vector2) -> void:
		if _takes_picture(fighter, play):
			_show(fighter, motion, frame))
	return play

func _play_options(fighter: Dictionary, view: String) -> Dictionary:
	var options := {"view": view, "sprite": fighter.sprite, "projectilePosition": _shot_position}
	if _near != null and not is_same(fighter, player):
		options.nearMiss = _near.attack.bind(fighter.id)
	var pictures := _character_motion(fighter)
	if pictures != null:
		options.attackPose = func(motion: String, way: Vector2) -> Dictionary:
			if view == "side":
				way = Vector2.LEFT if _facing_left(fighter) else Vector2.RIGHT
			return pictures.attack_pose(motion, way)
	elif fighter.sprite is Sprite2D and (view == "top" or fighter.asset.get("display") == "smooth"):
		options.attackPose = func(motion: String, way: Vector2) -> Dictionary:
			if view == "side":
				way = Vector2.LEFT if _facing_left(fighter) else Vector2.RIGHT
			var picture := _attack_picture(fighter, motion, way)
			if picture.is_empty():
				return {}
			var sprite: Sprite2D = fighter.sprite
			var size := Vector2(picture.width, picture.height)
			var origin := Vector2(_picture_x(fighter, picture.width, picture.flip), -_picture_ground(fighter, picture))
			if sprite.centered:
				origin -= size / 2.0
			return {"rect": Rect2(origin, size), "frames": picture.columns * picture.rows,
				"flip": picture.flip, "entry": fighter.motions[picture.motion]}
	if view == "side":
		options.attackBoxY = _attack_box_y.bind(fighter)
	return options

func _attack_box_y(motion: String, box: Dictionary, fighter: Dictionary) -> float:
	var pictures := _character_motion(fighter)
	var ground: float = fighter.anchor.y
	if pictures != null:
		var way := Vector2.LEFT if _facing_left(fighter) else Vector2.RIGHT
		var pose: Dictionary = pictures.attack_pose(motion, way)
		if not pose.is_empty():
			ground = -pose.rect.position.y
	else:
		var picture := _attack_picture(fighter, motion, Vector2.ZERO)
		if not picture.is_empty():
			ground = _picture_ground(fighter, picture)
	return _box_delta_y(fighter, box, ground)

func _hurt_box_y(box: Dictionary, fighter: Dictionary) -> float:
	var sprite: Variant = fighter.sprite
	var ground: float = -sprite.get_rect().position.y if sprite is Sprite2D else fighter.anchor.y
	if fighter.get("pictures_node") != null:
		ground = fighter.anchor.y # The box belongs to the placed picture, whichever motion is on show.
	return _box_delta_y(fighter, box, ground)

func _box_delta_y(fighter: Dictionary, box: Dictionary, picture_ground: float) -> float:
	var ground: Variant = box.get("groundY", fighter.box_anchor_y)
	if not (ground is int or ground is float) or not is_finite(ground):
		ground = fighter.box_anchor_y
	return (float(ground) - picture_ground) * fighter.sprite.global_transform.y.length()

## How far ahead the skill strikes, in room pixels: the farthest hit box edge (and dash) for a hit, the boss's range for a shot.
func _reach(skill: Dictionary, durations: Array) -> float:
	if _kind(skill) in ["projectile", "area"]:
		return CharacterSettings.THROWN_SIGHT * room.tile_size
	var far := 0.0
	var boxes: Array = skill.get("hitboxes", []).filter(func(box: Variant) -> bool: return box is Dictionary and box.get("box") is Dictionary)
	var dash: float = skill.combat.get("dashDistance", 0) if _kind(skill) == "dash" else 0.0
	var until := func(frame: int) -> int: return durations.slice(0, frame).reduce(func(sum, ms): return sum + int(ms), 0)
	# With a box time set, a dash counts only what it covers by then (directReach in combatPrimitives.ts).
	var timed := dash > 0.0 and boxes.any(func(box: Dictionary) -> bool: return box.has("hitMs"))
	for box: Dictionary in boxes:
		var moved := dash
		if timed:
			var end: int = until.call(int(box.to) + 1)
			if box.has("hitMs"):
				end = mini(end, until.call(int(box.from)) + int(box.hitMs))
			moved = dash * clampf((end - 1 - until.call(int(skill.activeStart))) / float(skill.combat.dashMs), 0.0, 1.0)
		far = maxf(far, float(box.box.get("x", 0)) + float(box.box.get("width", 0)) + moved)
	return far if far > 0.0 else float(room.tile_size)

func enemy_hp(node: Node2D) -> int:
	for enemy in enemies:
		if enemy.node == node:
			return enemy.hp
	return 0

## False while an enemy's hit still holds the hero.
func player_can_act() -> bool:
	for enemy in _with_parts():
		for entry: Dictionary in enemy.plays:
			if not entry.play.can_act("player"):
				return false
	return true

## The enemies and the hands on them.
func _with_parts() -> Array:
	var all := []
	for enemy in enemies:
		all.append(enemy)
		all.append_array(enemy.parts)
	return all

func player_attack() -> bool:
	return _cast(player_play)

## The body does one skill at a time; the one that needs no key goes beside them. Cooldowns are each skill's own.
func _cast(play: Node2D) -> bool:
	if _down() or play == null or not play.can_act() or not player_can_act():
		return false
	if play != player_auto and _swings_other(play):
		return false
	var aim := _aim(play)
	if _by_mouse(play):
		_turn_hero(aim.x - player.node.global_position.x)
	return play.cast(aim)

func _swings_other(play: Node2D) -> bool:
	return player_plays.any(func(other: Node2D) -> bool: return other != play and other != player_auto and _swinging(other))

## In the skill's motion or its recovery; a cooldown left after that does not count. recovers: false for the motion alone.
static func _swinging(play: Node2D, recovers := true) -> bool:
	if play.state.casts.is_empty() or play.state.casts.back().ready:
		return false
	var length: float = play.durations.reduce(func(sum: float, ms: float) -> float: return sum + ms, 0.0)
	if play.combat.get("shots") is Dictionary and _kind(play.skill) == "projectile": # The last shot can leave after the motion.
		var start: float = play.durations.slice(0, play.skill.activeStart).reduce(func(sum: float, ms: float) -> float: return sum + ms, 0.0)
		length = maxf(length, start + (play.combat.shots.count - 1) * play.combat.shots.get("gapMs", 0))
	return play.state.casts.back().clock < length + (play.combat.recoveryMs if recovers else 0) or play.state.time < play.state.stopUntil

func _aim(play: Node2D) -> Vector2:
	if _by_mouse(play):
		return _mouse_at()
	return player.node.global_position + Vector2(-16.0 if _facing_left(player) else 16.0, 0.0)

## A skill that shoots toward the mouse (combat.aim).
static func _by_mouse(play: Node2D) -> bool:
	return play.combat.get("aim") == "mouse"

## The mouse in the room, also through the pixel screen and the camera.
func _mouse_at() -> Vector2:
	if is_instance_valid(_host) and _host.has_method("screen_to_game"):
		return _host.screen_to_game(get_tree().root.get_mouse_position())
	return get_global_mouse_position()

func _turn_hero(way: float) -> void:
	if way == 0.0:
		return
	if _body() == null:
		_face(player, way < 0.0)
		return
	player.left = way < 0.0
	_body().held_facing = -1 if way < 0.0 else 1
	_body()._face(_body().held_facing)

## A hero that walks one way and shoots the other keeps looking where it shoots until the swing is over.
func _hold_aim() -> void:
	if _body() != null:
		_body().held_facing = 0
	for play in player_plays:
		if _by_mouse(play) and _swinging(play):
			_turn_hero(play.state.casts.back().facing.x)

## Whether this play's frames go on the character now: a skill from a key comes before the one without.
func _takes_picture(fighter: Dictionary, play: Node2D) -> bool:
	if is_same(fighter, player) and play == player_auto and _swings_other(play):
		return false
	fighter.shown = play
	return true

func _read_keys() -> void:
	var objects: Variant = _host.get("objects")
	var used: bool = objects is Object and is_instance_valid(objects) and objects.get("used_at") == Engine.get_physics_frames()
	# A remapped door key can also be bound to a skill.
	var used_action := used and InputMap.has_action(&"interact") and Input.is_action_just_pressed(&"interact")
	var cast := false
	var fresh := false
	for key: String in player_keys:
		var down := CharacterSettings.key_down(key)
		if down and not _keys_down.get(key, false) and not cast and not used_action and not (key == "Z" and used):
			fresh = true
			_early_key = ""
			cast = _press(key, true)
		_keys_down[key] = down
	if not fresh and not _early_key.is_empty():
		_retry_key(used)
	if player_auto != null:
		_cast(player_auto)

func _press(key: String, fresh: bool) -> bool:
	var weapons := _weapons() if key == "Z" else null
	if weapons != null and not weapons.can_fire():
		if fresh:
			weapons.refused()
		return false
	var play: Node2D = player_keys[key]
	if _cast(play):
		player_attacked = true
		if weapons != null:
			weapons.fired()
		return true
	if fresh and player.settings.get("earlyAttack", false) and not _down():
		_early_key = key
		_early_play = play
		_early_until = play.state.time + 100
	return false

func _retry_key(used: bool) -> void:
	if (_early_key == "Z" and used) or _down() or player_keys.get(_early_key) != _early_play:
		_early_key = ""
		return
	# A physics frame can straddle the deadline. Use the actual ready event within that frame.
	var now: int = _early_play.state.time
	if now > _early_until and not _ready_in_time(now):
		_early_key = ""
		return
	if _press(_early_key, false) or now > _early_until:
		_early_key = ""

func _ready_in_time(now: int) -> bool:
	# Another key only waits for the swing, not that skill’s cooldown. Each skill has its own clock.
	var ready: int = _early_play.state.get("lastReady", -1)
	for other in player_plays:
		if other == _early_play or other == player_auto or not other.state.has("swingEnd"): continue
		ready = maxi(ready, now - (other.state.time - other.state.swingEnd))
	return ready >= _early_until - 100 and ready <= _early_until

func _settle_hero() -> void:
	if player_plays.is_empty() or _down():
		return
	if not player.settings.has("keys") and player_auto == null and _weapon_plays.is_empty():
		_settle(player, player_plays)
	elif not player.has("shown") or not _swinging(player.shown):
		_settle(player, []) # One skill's cooldown must not hold its last picture while others can go.

func _physics_process(delta: float) -> void:
	_clock += delta
	if player.is_empty() or not is_instance_valid(player.node):
		return
	_stop_at_walls()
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
		_fall(enemy, delta)
		if enemy.has("wet_at"):
			continue
		enemy.before = enemy.node.position
		if _mind_parts(enemy):
			continue
		if enemy.fly:
			_think_flying(enemy, delta * Status.rate(enemy.status))
		elif enemy.body.on_floor:
			_think(enemy, delta * Status.rate(enemy.status))
		if enemy.snake != null:
			enemy.snake.follow(true)
	_drown_touched()
	_keep_apart(delta)
	for enemy in enemies:
		_step_trail(enemy, delta)
		var airborne: bool = not enemy.fly and not enemy.body.on_floor
		_show_travel(enemy, _walked(enemy, delta), Vector2.LEFT if enemy.left else Vector2.RIGHT, airborne)
		if airborne and enemy.pictures_node != null:
			enemy.pictures_node.in_air(enemy.body.velocity.y, enemy.body.leap())
		_move_parts(enemy, delta)
	_touch_hero()
	_protect()
	_before_pushes()
	for fighter: Dictionary in [player] + enemies:
		fighter.mark_at = fighter.node.position # The skills move them next, as this node's children.
	for enemy in _fallen:
		var height: float = enemy.node.position.y
		_fall(enemy, delta)
		_step_trail(enemy, delta)
		if enemy.node.position.y < height:
			enemy.node.hide() # Fell out of the room or onto a hazard: the body went back to its start.
	queue_redraw()

func _process(_delta: float) -> void:
	if not player.is_empty() and is_instance_valid(player.node):
		_stop_at_walls()
		_hold_aim()
		for enemy in enemies:
			_follow_skills(enemy)
			_hold_parts(enemy) # A dash or a push moved the body.

## A felled one comes down.
func _flies(enemy: Dictionary) -> bool:
	return enemy.fly and enemy.hp > 0

## Gravity and landing. One that is put back at its start lies down or stands anew there.
func _fall(enemy: Dictionary, delta: float) -> void:
	if _flies(enemy) or enemy.has("flight"):
		return
	enemy.body.step(delta, 0, false)
	if enemy.snake == null:
		return
	if enemy.snake.moved().length() > room.tile_size:
		enemy.snake.reset()
	enemy.snake.follow(false)

## Once a tick, after everything moved it. Where a side room's enemy can be hit is mirrored with the way it looks.
func _step_trail(enemy: Dictionary, delta: float) -> void:
	if enemy.snake == null:
		return
	enemy.snake.follow(false)
	var look := Vector2.LEFT if _facing_left(enemy) else Vector2.RIGHT
	var flies := _flies(enemy)
	enemy.snake.tick(look, delta, not flies and enemy.body.on_floor, Vector2.ZERO if flies else enemy.body.velocity)
	_look_target(enemy, look)

func _look_target(fighter: Dictionary, look: Vector2) -> void:
	for play in player_plays:
		for target: Dictionary in play.state.targets:
			if target.id == fighter.id:
				target.facing = look

## The skills move the enemies after this node does. A snake goes on by its own dash, is pushed by a blow, and lies down
## anew where anything else put it.
func _follow_skills(enemy: Dictionary) -> void:
	if enemy.snake == null or enemy.snake.moved() == Vector2.ZERO:
		return
	var pushed := player_plays.any(func(play: Node2D) -> bool: return _pushes(play, enemy.id))
	var dashes: bool = enemy.plays.any(func(entry: Dictionary) -> bool: return _kind(entry.play.skill) == "dash" and _swinging(entry.play))
	if not pushed and not dashes and enemy.snake.moved().length() > room.tile_size:
		enemy.snake.reset()
		return
	enemy.snake.follow(dashes and not pushed)

## One flight per enemy across all of the hero's skills, including the hit that took its last heart.
func _launch(enemy: Dictionary, f: Dictionary) -> void:
	if enemy.mark.get("noLaunch", false) and not enemy.mark.has("spawn"):
		return
	Combat.select_return(f, enemies)
	enemy.flight = f
	if enemy.has("body") and not enemy.fly:
		enemy.body.velocity = Vector2(0, f.velocity.y)
		enemy.body.on_floor = false
	for play in player_plays:
		for target: Dictionary in play.state.targets:
			if target.id == enemy.id:
				target.erase("knock")
	for entry: Dictionary in enemy.plays:
		if entry.play.state.shots.is_empty(): # Those already let go fly on.
			entry.play.set_physics_process(false)

## The hero leaves the room: one killed in the air is down now, with what it drops. A boss that ends the game is not,
## unless the room's time just ended (bosses).
func land_killed(bosses := false) -> void:
	for enemy: Dictionary in enemies.duplicate():
		if enemy.has("flight") and enemy.hp <= 0 and (bosses or not _ends_game(enemy)):
			_land(enemy)

func _land(enemy: Dictionary) -> void:
	enemy.erase("flight")
	if enemy.hp <= 0:
		_react(enemy, enemy)
		return
	for entry: Dictionary in enemy.plays:
		entry.play.set_physics_process(true)

func _step_flights(delta: float) -> void:
	for enemy: Dictionary in enemies.filter(func(e: Dictionary) -> bool: return e.has("flight")):
		var f: Dictionary = enemy.flight
		var ms := delta * 1000.0
		var wait := minf(ms, f.get("wait", 0))
		f.wait = f.get("wait", 0) - wait
		ms = minf(ms - wait, f.left)
		if ms <= 0:
			continue
		f.left -= ms
		var side: bool = enemy.has("body") and not enemy.fly
		if side:
			f.velocity.y = minf(enemy.body.velocity.y + enemy.body._gravity() * ms / 1000.0, enemy.body.FALL_CELLS * room.tile_size)
			enemy.body.velocity.y = f.velocity.y
		var radius: Vector2 = enemy.node.get_meta("foot_radius", Vector2.ZERO)
		var closed := func(from: Vector2, to: Vector2) -> bool:
			return enemy.body._hits_block(to) if enemy.has("body") else not room.can_move(from, to, radius)
		var steps := maxi(1, ceili(f.velocity.length() * ms / 1000.0))
		for i in steps:
			var at: Vector2 = enemy.node.position
			var next: Vector2 = at + f.velocity * (ms / (steps * 1000.0))
			var blocked: bool = closed.call(at, Vector2(next.x, at.y) if side else next)
			if blocked:
				var wall_x: bool = side or closed.call(at, Vector2(next.x, at.y))
				var wall_y: bool = not side and closed.call(at, Vector2(at.x, next.y))
				Combat.rebound(f, player.node.position - at, wall_x, wall_y)
				if f.left <= 0:
					break
				continue
			if side:
				enemy.node.position.x = next.x
				enemy.body._move_y(next.y - at.y)
				next = enemy.node.position
			else:
				enemy.node.position = next
			if room.hazard.get("enemy") == "fall" and not enemy.settings.get("fly", false):
				_fall_on_path(enemy, at, next)
			if not enemy.has("flight"):
				break
			if f.has("miss") and f.velocity.dot(player.node.position - next) <= 0:
				if enemy.hp > 0 and f.miss > 0:
					_missed_return(enemy, f.miss)
				f.erase("miss")
			_hit_bodies(enemy, f)
			if side and enemy.body.on_floor and f.velocity.y > 0 and (f.launch.to == "up" or f.velocity.x == 0):
				f.left = 0
				break
		if f.left <= 0 and enemy.has("flight"):
			_land(enemy)

## Give the hero until the returning enemy passes. A new hit replaces the flight before then.
func _missed_return(enemy: Dictionary, damage: int) -> void:
	var life := _life()
	if life == null or not life.open() or player_plays.any(func(play: Node2D) -> bool: return _part_left(play, "safe") > 0.0):
		return
	var body := _standing_boxes(player)
	for box: Rect2 in _standing_boxes(enemy):
		if not body.any(func(own: Rect2) -> bool: return box.intersects(own)):
			continue
		if life.hit(damage) and not life.reaction_picture:
			_flash(player)
		return

func _hit_bodies(enemy: Dictionary, f: Dictionary) -> void:
	var hit: Dictionary = f.launch.hit
	if f.chain.count >= hit.most:
		return
	# A body that stays put can die on contact and leave the list even when the blow passes on.
	for other in enemies.duplicate() if hit.damage > 0 else enemies:
		if f.chain.count >= hit.most:
			return
		if other.hp <= 0 or f.chain.seen.has(other.id):
			continue
		var gap := _flat(other.node.position - enemy.node.position)
		if gap.length() > (_apart_width(enemy) + _apart_width(other)) * 0.5 or not _same_floor(enemy, other):
			continue
		var next := Combat.transfer(f, other.id, other.get("flight", {}))
		if hit["pass"] > 0:
			_launch(other, next)
		if hit.damage > 0:
			_hurt(other, other, maxi(0, other.hp - int(hit.damage)))
			if other.hp > 0 and not other.has("flight"): # _hurt shows a blow without a skill only on one in flight.
				_react(other, other)

## Skills move the bodies between physics ticks. Check the whole push, even past a narrow strip.
func _before_pushes() -> void:
	if room.hazard.get("enemy") != "fall":
		return
	for enemy in enemies:
		if not enemy.settings.get("fly", false):
			enemy.push_from = enemy.node.position

func _check_pushes() -> void:
	if room.hazard.get("enemy") != "fall":
		return
	for i in range(enemies.size() - 1, -1, -1):
		var enemy := enemies[i]
		if enemy.has("push_from"):
			_fall_on_path(enemy, enemy.push_from, enemy.node.position)

func _fall_on_path(enemy: Dictionary, at: Vector2, to: Vector2) -> void:
	var direction := at.direction_to(to)
	# Side actors stand on the upper edge of the solid floor cell.
	var sole := Vector2(0, 0.01) if enemy.has("body") else Vector2.ZERO
	# One that starts on a hazard may dash out of it by itself.
	var leaving: bool = room.hazard_at(room.cell_at(at - sole)) and not enemy.has("flight") and not player_plays.any(func(play: Node2D) -> bool: return _pushes(play, enemy.id))
	while at != to:
		at = at.move_toward(to, 1.0)
		var wet: bool = room.hazard_at(room.cell_at(at - sole))
		leaving = leaving and wet
		if wet and not leaving:
			_drown(enemy, at, direction)
			return

func _drown(enemy: Dictionary, at: Vector2, direction: Vector2) -> void:
	var sole := Vector2(0, 0.01) if enemy.has("body") else Vector2.ZERO
	enemy.node.position = at
	enemy.hp = 0
	Status.end(enemy.status, enemy.status.clock)
	enemy.erase("flight")
	_defeat(enemy, _sink_point(at, direction, sole))

# Carry the feet past the lip, staying on this stretch of water.
func _sink_point(at: Vector2, direction: Vector2, sole: Vector2) -> Vector2:
	for i in range(roundi(room.tile_size * 0.65)):
		var next := at + direction
		if not room.hazard_at(room.cell_at(next - sole)) or not room.blocked_by(at - sole, next - sole).is_empty():
			break
		at = next
	return at

## A side room's body touches a hazard with its shoulder, or by falling, before its feet are over one, and would go back
## to its start. One that starts on a hazard still does.
func _touched_hazard(enemy: Dictionary) -> void:
	if enemy.hp > 0 and enemy.has("push_from") and not enemy.body._touches_hazard(enemy.push_from):
		enemy.wet_at = enemy.node.position

func _drown_touched() -> void:
	for i in range(enemies.size() - 1, -1, -1):
		var enemy := enemies[i]
		if not enemy.has("wet_at"):
			continue
		var at: Vector2 = enemy.wet_at
		var sole := Vector2(0, 0.01)
		var direction := Vector2.DOWN
		for dx in range(1, ceili(enemy.body.box_cells.x * room.tile_size / 2.0) + 1):
			if room.hazard_at(room.cell_at(at - sole)):
				break
			for way: Vector2 in [Vector2.LEFT, Vector2.RIGHT]:
				if room.hazard_at(room.cell_at(at + way * dx - sole)):
					at += way * dx
					direction = way
					break
		_drown(enemy, at, direction)

static func _pushes(play: Node2D, id: String) -> bool:
	for target: Dictionary in play.state.targets:
		if target.id == id:
			return target.has("knock") and play.state.time <= maxi(target.lastHit, target.stopUntil) + play.combat.knockMs + PUSH_LATE_MS
	return false

## The skills of a side room know no walls (its floor would count as one), so whoever a dash or a push moved since the
## last look stops in front of the first wall on the way.
func _stop_at_walls() -> void:
	for fighter: Dictionary in [player] + enemies:
		if not fighter.has("mark_at"):
			continue
		var body: Object = _body() if is_same(fighter, player) else fighter.body
		var at: Vector2 = fighter.mark_at
		var to: Vector2 = fighter.node.position
		fighter.erase("mark_at")
		if body == null or at.x == to.x or body._hits_block(at):
			continue
		while at.x != to.x:
			var next := Vector2(move_toward(at.x, to.x, 1.0), to.y)
			if body._hits_block(next):
				fighter.node.position.x = at.x
				break
			at = next

func _near_pass() -> void:
	var hero := _standing_boxes(player)
	for enemy: Dictionary in _with_parts():
		# Only a body that hurts can be dodged: from above that is a stand-in's (top_fight.gd).
		if enemy.settings.get("touch", false) and (room.view == "side" or enemy.has("standin")):
			_near.body(enemy.id, _standing_boxes(enemy), hero)
	if not _near.finish(_life() == null or _life().open()): return
	var cue: Dictionary = player.settings.nearMiss
	var at: Vector2 = player.node.global_position
	if cue.has("sound"):
		preload("sound_box.gd").of(get_viewport()).play_cut({"sound": cue.sound, "volume": 100}, at, false)
	if cue.has("effect"):
		preload("room_effects.gd").once(self, cue.effect, at)

## A skill's 「안 맞음」 and 「막기」 keep the one who casts it from every skill of the other side, each of which has its own
## copy of who it can hit.
func _protect() -> void:
	if _near != null and not _down():
		_near_pass()
	var against: Array[Node2D] = []
	for enemy in _with_parts():
		for entry: Dictionary in enemy.plays:
			against.append(entry.play)
		_shield(enemy.id, enemy.plays.map(func(entry: Dictionary) -> Node2D: return entry.play), player_plays)
	_shield("player", player_plays, against)

func _shield(id: String, own: Array, against: Array[Node2D]) -> void:
	var safe_ms := 1000.0 if id == "player" and _down() else 0.0
	var guard: Variant = null
	for play: Node2D in own:
		safe_ms = maxf(safe_ms, _part_left(play, "safe"))
		if _part_left(play, "guard") > 0.0:
			guard = play.state.facing if not play.get("_pending_fire") else play._pending_aim - Vector2(play.state.x, play.state.y)
	for play in against:
		for target: Dictionary in play.state.targets:
			if target.id != id:
				continue
			target.defense = "invincible" if safe_ms > 0.0 else "block" if guard != null else "normal"
			target.invincibleMs = play.state.time + ceili(safe_ms)
			target.blockPercent = 100 if guard != null else 0
			if guard != null:
				target.facing = Vector2(signf(guard.x), 0) if room.view == "side" else guard.normalized()

## How many ms of this part of a skill's motion (combat.safe, combat.guard) are left, 0 outside it. It ends with the motion.
static func _part_left(play: Node2D, name: String) -> float:
	var part: Variant = play.combat.get(name)
	if not part is Dictionary:
		return 0.0
	var clock := mini(0, int(play.combat.get("warn", {}).get("fromMs", 0))) # Cast in this very frame.
	if not play.get("_pending_fire"):
		if play.state.casts.is_empty():
			return 0.0
		clock = play.state.casts.back().clock
	var length: float = play.durations.reduce(func(sum: float, ms: float) -> float: return sum + ms, 0.0)
	return maxf(0.0, minf(part.toMs, length) - clock) if clock >= part.fromMs else 0.0

func _walked(enemy: Dictionary, delta: float) -> bool:
	delta *= Status.rate(enemy.status)
	return enemy.node.position.distance_to(enemy.before) > minf(WALK_SHOWN, enemy.stats.patrol / 2.0) * delta

## Tells the enemy's own pictures whether it walks, stands or is in the air.
func _show_travel(enemy: Dictionary, moved: bool, way: Vector2, airborne := false) -> void:
	if enemy.pictures_node == null:
		return
	if moved:
		enemy.walked_at = _clock
	var state := "fall" if airborne else "move" if _clock - enemy.get("walked_at", -1.0) < WALK_HOLD else "idle"
	enemy.pictures_node.report_state(state, way)
	# From `before` on only its own steps moved it: skills and falling come at other times.
	var step: Vector2 = enemy.node.position - enemy.before
	enemy.pictures_node.walked(-step.length() if step.dot(way) < 0.0 else step.length())

func _follow_side(enemy: Dictionary, delta: float) -> bool:
	if _pursuit == null or not _pursuit.targets.has(enemy.id):
		return false
	var dx: float = _pursuit.targets[enemy.id].x - enemy.node.position.x
	if absf(dx) > 1.0:
		_face(enemy, dx < 0)
		_walk(enemy, signf(dx) * minf(absf(dx), enemy.stats.speed * delta))
	return true

func _think(enemy: Dictionary, delta: float) -> void:
	if _busy(enemy) or _clock < enemy.rest_until:
		return
	if _down():
		_patrol(enemy, delta)
		return
	var to: Vector2 = player.node.global_position - enemy.node.global_position
	var distance := absf(to.x)
	var tile: float = room.tile_size
	var toward: float = signf(to.x) if to.x != 0.0 else enemy.dir
	if enemy.has("standin") or enemy.mark.has("lunge"):
		_face(enemy, toward < 0)
		if absf(to.y) <= SAME_HEIGHT_TILES * tile and _try_lunge(enemy, distance / tile, distance):
			return
		if _follow_side(enemy, delta):
			return
		_walk(enemy, toward * minf(distance, enemy.stats.speed * delta))
		return
	var same_height := absf(to.y) <= SAME_HEIGHT_TILES * tile
	_in_mind(enemy, distance / tile)
	var way := _set_attack(enemy, distance / tile) if same_height else ""
	if way in ["near", "strike"]:
		_face(enemy, toward < 0)
		if way == "near" and distance > 1.0 and not _follow_side(enemy, delta):
			_walk(enemy, toward * enemy.stats.speed * delta)
		return
	if way == "" and same_height and not enemy.usual.is_empty():
		var near: Dictionary = enemy.usual[0]
		var thrown: Variant = null
		for entry: Dictionary in enemy.usual:
			if entry.thrown:
				thrown = entry
		if distance <= enemy.stats.sight * tile and not near.thrown:
			_face(enemy, toward < 0)
			if distance > near.reach:
				if _follow_side(enemy, delta):
					return
				_walk(enemy, toward * enemy.stats.speed * delta)
			else:
				_strike(enemy, near.play)
			return
		if thrown != null and distance <= enemy.stats.thrown_sight * tile and _clear_shot(enemy, thrown.play):
			_face(enemy, toward < 0)
			_strike(enemy, thrown.play)
			return
	if way != "away" and not enemy.plays.is_empty() and _clock < enemy.roused_until:
		_face(enemy, toward < 0)
		if distance > tile and not _follow_side(enemy, delta):
			_walk(enemy, toward * enemy.stats.speed * delta)
		return
	_patrol(enemy, delta)

## A flying enemy: straight at the hero it notices, down or up to the hero's height to strike, and back to its own spot.
func _think_flying(enemy: Dictionary, delta: float) -> void:
	if _busy(enemy) or _clock < enemy.rest_until:
		return
	var to: Vector2 = player.node.global_position - enemy.node.global_position
	var way := "away" if _down() else _reach_for(enemy, to, to.length() / room.tile_size)
	if way in ["near", "strike"]:
		_face(enemy, to.x < 0.0 if to.x != 0.0 else enemy.left)
		if way == "near" and to.length() > 1.0:
			_fly(enemy, to.normalized() * enemy.stats.speed * delta)
	elif enemy.node.position.y != enemy.home.y:
		var back: Vector2 = enemy.node.position.move_toward(enemy.home, enemy.stats.patrol * delta) - enemy.node.position
		_face(enemy, back.x < 0.0 if back.x != 0.0 else enemy.left)
		_fly(enemy, back)
	else:
		_patrol(enemy, delta)

## What an enemy that crosses the air does about the hero, as _set_attack answers.
func _reach_for(enemy: Dictionary, to: Vector2, cells: float) -> String:
	var level: bool = room.view != "side" or absf(to.y) <= room.tile_size / 2.0
	var way := _set_attack(enemy, cells, level)
	if way != "" or enemy.usual.is_empty():
		return way
	var notice: float = enemy.get("notice", cells)
	var near: Dictionary = enemy.usual[0]
	way = "near" if _in_mind(enemy, notice) else "away"
	for entry: Dictionary in enemy.usual:
		var reaches: bool = notice <= enemy.stats.thrown_sight and _clear_shot(enemy, entry.play) if entry.thrown \
			else way == "near" and _flat(to).length() <= entry.reach
		if level and reaches and (not entry.thrown or near.thrown or notice > enemy.stats.sight):
			_strike(enemy, entry.play)
			return "strike"
	return way

## Distance in cells between two room points.
func cells_between(a: Vector2, b: Vector2) -> float:
	return a.distance_to(b) / room.tile_size

## A body with hands stands and looks at the hero while it or one of them notices the hero. Their places swap when it
## turns, so it calls them back first. True when it does nothing else meanwhile.
func _mind_parts(enemy: Dictionary) -> bool:
	if enemy.parts.is_empty():
		return false
	enemy.minds = _notices(enemy)
	var out: bool = enemy.parts.any(func(part: Dictionary) -> bool: return part.away)
	var dx: float = player.node.position.x - enemy.node.position.x
	# On a snake or a walker they go round with its head or body, so nothing swaps.
	enemy.calls_back = enemy.minds and enemy.snake == null and dx != 0.0 and (dx < 0.0) != enemy.left
	if not enemy.minds or not enemy.calls_back:
		return out and not enemy.minds
	if out or _busy(enemy):
		return true
	enemy.calls_back = false
	enemy.dir = signf(dx)
	enemy.way = Vector2(dx, 0)
	_face(enemy, dx < 0.0)
	return false

func _notices(enemy: Dictionary) -> bool:
	return not _down() and (_in_mind(enemy, cells_between(enemy.node.position, player.node.position))
		or enemy.parts.any(func(part: Dictionary) -> bool:
			return _in_mind(part, cells_between(_part_home(enemy, part), player.node.position))))

## The hands on a body: each goes where the body goes until the hero is within its sight of its own place there, then
## reaches for the hero over floors and walls, strikes and comes back.
func _move_parts(enemy: Dictionary, delta: float) -> void:
	var reach := delta * Status.rate(enemy.status)
	if enemy.snake != null and not enemy.parts.is_empty():
		enemy.snake._process(0.0) # Its head or body looks where it went by now, and the hands go by that.
	for part: Dictionary in enemy.parts:
		_settle_enemy(part)
		part.before = part.node.position
		if _busy(part) or _clock < part.rest_until and not enemy.calls_back:
			part.away = true
		elif enemy.calls_back or not _reach_out(part, _part_home(enemy, part), reach):
			if not part.away:
				continue
			# As fast as the body on top of its own speed, or it would never catch up with one walking off.
			var step: float = part.stats.speed * reach + enemy.node.position.distance_to(enemy.parts_from)
			part.node.position = part.node.position.move_toward(_part_home(enemy, part), step)
			part.away = part.node.position != _part_home(enemy, part)
			part.way = part.node.position - part.before
	_hold_parts(enemy)
	for part: Dictionary in enemy.parts:
		if enemy.snake != null:
			_turn_part(enemy, part, delta)
		if room.view == "side":
			part.way = Vector2.LEFT if part.left else Vector2.RIGHT
		_show_travel(part, part.away and _walked(part, delta), part.way)
	enemy.parts_from = enemy.node.position

func _part_home(enemy: Dictionary, part: Dictionary) -> Vector2:
	if enemy.snake != null:
		var drawn: Vector2 = room.to_local(enemy.snake.front.to_global(Vector2(part.part.at[0], part.part.at[1])))
		# A raised floor lifts the picture of the hand as it lifts the body's.
		return drawn + Vector2(0, room.height_at(enemy.node.position) if room.view == "quarter" else 0.0)
	var at := Vector2(part.part.at[0], part.part.at[1]) * float(enemy.mark.scale)
	return enemy.node.position + (at * Vector2(-1, 1) if enemy.left else at)

## A hand on a snake or a walker is turned as the head or body it sits on. Off to strike it comes upright, as its own
## pictures are drawn, and on its way back it turns again.
func _turn_part(enemy: Dictionary, part: Dictionary, delta: float) -> void:
	part.held = move_toward(part.get("held", 1.0), 0.0 if part.away else 1.0, delta / PART_TURN_SECONDS)
	part.sprite.rotation = lerp_angle(0.0, _part_turn(enemy), part.held)
	if part.away:
		part.sprite.position.y = move_toward(part.sprite.position.y, 0.0, room.tile_size * delta / PART_TURN_SECONDS)
		return
	# Where it can be hit turns with its picture. From the side combat.gd only mirrors it.
	var look := Vector2.LEFT if part.left else Vector2.RIGHT
	_look_target(part, look if room.view == "side" else look.rotated(part.sprite.rotation))

## How far the head or body is turned from the picture that looks right, or from its mirror image when it is mirrored.
func _part_turn(enemy: Dictionary) -> float:
	var front: Transform2D = enemy.snake.front.global_transform
	return wrapf(front.get_rotation() - (PI if front.determinant() < 0.0 else 0.0), -PI, PI)

## Keeps the hands that are not away in their place on the body, turned as it is.
func _hold_parts(enemy: Dictionary) -> void:
	for part: Dictionary in enemy.parts:
		if part.away:
			continue
		part.node.position = _part_home(enemy, part)
		if enemy.snake != null and room.view == "quarter": # Beside a cliff its place is over another floor than the body's.
			part.sprite.position.y = room.height_at(part.node.position) - room.height_at(enemy.node.position)
		var mirrored: bool = enemy.left if enemy.snake == null else enemy.snake.front.global_transform.determinant() < 0.0
		var left: bool = mirrored != part.part.has("facing")
		if left != part.left:
			_face(part, left)
		part.way = Vector2.ZERO if left == part.placed_left else Vector2.LEFT if left else Vector2.RIGHT
		if room.view != "side" and part.pictures_node != null:
			part.pictures_node.facing = part.way # Out of the direction it last struck in.

## One step at the hero; false when it has nothing to do there.
func _reach_out(part: Dictionary, home: Vector2, delta: float) -> bool:
	if _down() or part.plays.is_empty():
		return false
	var to: Vector2 = player.node.position - part.node.position
	part.notice = cells_between(home, player.node.position)
	var way := _reach_for(part, to, cells_between(part.node.position, player.node.position))
	if way not in ["near", "strike"]:
		return false
	part.away = true
	part.way = to
	_face(part, to.x < 0.0 if to.x != 0.0 else part.left)
	if way == "near":
		part.node.position += to.limit_length(part.stats.speed * delta)
	return true

## Each way on its own, so it slides along a wall or a ceiling; false when neither is open.
func _fly(enemy: Dictionary, step: Vector2) -> bool:
	var moved := false
	for part: Vector2 in [Vector2(step.x, 0), Vector2(0, step.y)]:
		if part != Vector2.ZERO and not enemy.body._hits_block(enemy.node.position + part):
			enemy.node.position += part
			moved = true
	return moved

## Held by the hero's hit or in the middle of a swing.
func _busy(enemy: Dictionary, giving_way := false) -> bool:
	if enemy.has("flight"):
		return true
	if player_plays.any(func(play: Node2D) -> bool: return not play.can_act(enemy.id)):
		return true
	# Once a room lunge has landed, its recovery prevents a new attack, not making room.
	if giving_way and room.view != "side" and enemy.mark.has("lunge") and not enemy.plays.is_empty():
		var play: Node2D = enemy.plays[0].play
		return play._pending_fire or _swinging(play, false) or Status.stops(enemy.status)
	return enemy.plays.any(func(entry: Dictionary) -> bool: return not entry.play.can_act())

## Whether a shot let go now would reach the hero: the play's own wall test along the way the shot flies.
func _clear_shot(enemy: Dictionary, play: Node2D) -> bool:
	var from: Vector2 = enemy.node.global_position
	var way := _shot_way(player.node.global_position - from)
	var origin: Variant = play.delivery.get("origin")
	var anchors: Dictionary = play.skill.get("anchors", {})
	if origin is String and anchors.has(origin):
		from = play._core.placed(from, play._core.anchor_at(anchors[origin], int(play.skill.activeStart)), way.normalized())
		way = _shot_way(player.node.global_position - from)
	var radius := float(play.delivery.radius)
	# The hero's body meets the shot a little before its feet point.
	var length := way.length() - minf(8.0, room.tile_size / 2.0)
	var at := 0.0
	while at < length:
		var point := from + way.normalized() * at
		if play.blocked(point.x, point.y, radius):
			return false
		at += maxf(2.0, radius)
	return true

## Side shots fly level.
func _shot_way(to_hero: Vector2) -> Vector2:
	return Vector2(to_hero.x, 0.0)

## The resting picture keeps the gap steady through attacks and changes of direction.
func _apart_width(enemy: Dictionary) -> float:
	var minimum: float = APART_TILES * room.tile_size
	if room.view == "side":
		return minimum
	# A snake or a walker hides its resting picture; its box is the head or body that is drawn.
	var width: float = enemy.snake.box.size.x if enemy.snake != null \
		else _painted_bounds(enemy).size.x * float(enemy.mark.get("scale", 1.0))
	return clampf(width, minimum, MAX_APART_TILES * room.tile_size)

## Of two enemies too near each other, the one farther from the hero gives way, so the first keeps its place and the
## others line up behind it. One in a swing or held by a hit stays. Every push is found before anyone moves: else both
## of two at the same distance would count themselves as the first.
func _keep_apart(delta: float) -> void:
	if enemies.size() < 2:
		return
	var widths := enemies.map(_apart_width)
	var from_hero: Array = enemies.map(func(enemy: Dictionary) -> Vector2: return _flat(enemy.node.position - player.node.position))
	var pushes: Array[Vector2] = []
	for i in enemies.size():
		var push := Vector2.ZERO
		for j in enemies.size():
			var away: Vector2 = from_hero[i] - from_hero[j]
			var gap := away.length()
			var limit: float = (widths[i] + widths[j]) * 0.5
			if i == j or enemies[j].has("flight") or gap >= limit or not _same_floor(enemies[i], enemies[j]):
				continue
			var behind: float = from_hero[i].length() - from_hero[j].length()
			if behind < 0.0 or behind == 0.0 and i < j:
				continue
			if gap < 0.01:
				away = _spread(from_hero[i], i)
			push += away.normalized() * (limit / maxf(gap, 0.01) - 1.0) # The nearest one counts most.
		pushes.append(push.limit_length(1.0) * APART_SPEED * delta)
	for i in enemies.size():
		if pushes[i] != Vector2.ZERO and not _busy(enemies[i], true):
			_give_way(enemies[i], pushes[i])

## The distance as the eye reads it; only left and right count in a side room.
func _flat(offset: Vector2) -> Vector2:
	return Vector2(offset.x, 0.0)

func _same_floor(enemy: Dictionary, other: Dictionary) -> bool:
	return absf(enemy.node.position.y - other.node.position.y) < room.tile_size

## Which way one of several enemies on the very same spot goes.
func _spread(from_hero: Vector2, _index: int) -> Vector2:
	return Vector2.LEFT if from_hero.x < 0.0 else Vector2.RIGHT

func _give_way(enemy: Dictionary, push: Vector2) -> void:
	if not enemy.fly and not enemy.body.on_floor:
		return
	enemy.dir = signf(push.x) # One walking about its spot turns round.
	_walk(enemy, push.x)

func _strike(enemy: Dictionary, play: Node2D) -> void:
	if play.cast(player.node.global_position):
		enemy_casts += 1
		var hud := _screen_hud()
		if hud != null:
			hud.engaged(_whole(enemy))
		enemy.rest_until = _clock + REST

## The enemy a hand is on; the enemy itself when it is none.
func _whole(one: Dictionary) -> Dictionary:
	for enemy in enemies:
		if enemy.parts.any(func(part: Dictionary) -> bool: return is_same(part, one)):
			return enemy
	return one

## Back and forth near the enemy's own spot, turning at the range's ends, at walls and at the floor's edges.
func _patrol(enemy: Dictionary, delta: float) -> void:
	if enemy.get("minds", false):
		return
	var range: float = PATROL_TILES * room.tile_size
	var x: float = enemy.node.position.x
	if x < enemy.home.x - range:
		enemy.dir = 1.0
	elif x > enemy.home.x + range:
		enemy.dir = -1.0
	var next: float = x + enemy.dir * enemy.stats.patrol * delta
	var inside: bool = absf(next - enemy.home.x) <= range or absf(next - enemy.home.x) < absf(x - enemy.home.x)
	if not inside or not _walk(enemy, next - x):
		enemy.dir = -enemy.dir
	_face(enemy, enemy.dir < 0)

## Moves along the floor the enemy stands on; false (and no move) at a wall or the floor's end.
## Gravity and landing come from the enemy's side_body.gd.
func _walk(enemy: Dictionary, dx: float) -> bool:
	if dx == 0.0:
		return true
	if enemy.fly:
		return _fly(enemy, Vector2(dx, 0))
	var at: Vector2 = enemy.node.position
	var front := Vector2(at.x + dx + signf(dx) * 4.0, at.y)
	if enemy.body._touches_hazard(at + Vector2(dx, 0)) or room.ledge_at(front).size.x <= 0.0:
		return false
	var tile: float = room.tile_size
	for i in maxi(1, ceili(enemy.height / tile)):
		var y := at.y - 1.0 - minf(i * tile, maxf(enemy.height - 1.0, 0.0))
		if room.pass_at(room.cell_at(Vector2(front.x, y))) == "block":
			return false
	if room.side_prop_top(at + Vector2(dx, 0), enemy.body.box_cells) < INF:
		return false
	enemy.node.position.x += dx
	return true

func _on_enemy_hit(target: Node2D, event: Dictionary, play: Node2D) -> void:
	for one: Dictionary in _with_parts():
		if one.node != target:
			continue
		if event.kind != "hit":
			return # Its own 「안 맞음」 or 「막기」 took it.
		var enemy := _whole(one)
		var before: int = enemy.hp
		# Two shots in one step can land on a body and its hand, each with its own copy of the health.
		var left := int(event.get("hpAfter", enemy.hp)) if enemy.parts.is_empty() else maxi(0, before - int(event.get("damage", 0)))
		enemy.roused_until = _clock + ROUSED
		if event.has("launchWay"):
			var way := Vector2(event.launchWay.x, event.launchWay.y)
			var launch: Dictionary = play.combat.launch
			var f := Combat.flight(launch, way * launch.speed, enemy.id)
			f.wait = play.skill.staging.hitstop if play.combat.hitstopTarget != "attacker" and not event.get("replaces", []).has("hitstop") else 0
			_launch(enemy, f)
		_hurt(enemy, one, left, play, play.has_method("flashes") and play.flashes(event))
		return

## Leaves the enemy this much health. one: it or the hand that was hit. play: the skill that did it, null for its status.
## flashed: the skill has a flash of its own (screen_feel.gd).
func _hurt(enemy: Dictionary, one: Dictionary, left: int, play: Node2D = null, flashed := false) -> void:
	var before: int = enemy.hp
	enemy.hp = left
	var hud := _screen_hud()
	if hud != null and enemy.hp < before:
		hud.engaged(enemy)
		var feet: Vector2 = one.sprite.global_position if is_instance_valid(one.sprite) else one.node.global_position
		hud.damaged(feet - Vector2(0, _bar_height(one)), before - maxi(0, enemy.hp), false)
	for each: Dictionary in [enemy] + enemy.parts:
		each.hp = enemy.hp
		for other in player_plays:
			if other != play or not enemy.parts.is_empty():
				other.set_target_hp(each.id, enemy.hp) # Each skill keeps its own copy of the enemy.
	if enemy.hp <= 0:
		Status.end(enemy.status, enemy.status.clock)
	elif play == null and not enemy.has("flight"):
		return
	_react(enemy, one, play, flashed)

func _react(enemy: Dictionary, one: Dictionary, play: Node2D = null, flashed := false) -> void:
	var defeated: bool = enemy.hp <= 0 and not enemy.has("flight")
	for each: Dictionary in [enemy] + enemy.parts if defeated else [one]:
		var pictures := _character_motion(each)
		var shown: bool = pictures != null and pictures.report_state("defeat" if defeated else "hit")
		if shown and play != null and play.has_method("reaction_shown"):
			play.reaction_shown(each.id)
		if (not shown or each.snake != null) and not flashed: # A snake's sheet is not seen, so all of it flashes.
			_flash(each)
	if defeated:
		_defeat(enemy)

## A thing of the room the hero's attacks can hit, a jar or a crate (room_objects.gd). It stays where it is.
## box: where it can be hit, from the node. hit: called with the health it has left.
func add_thing(id: String, node: Node2D, file: String, box: Rect2, hp: int, hit: Callable) -> void:
	for play in player_plays:
		if not play.add_target(id, node, file, hp, {"resistance": 100, "facing": Vector2.RIGHT, "takesStatus": func() -> bool: return false}):
			continue
		play.state.targets.back().motion = {"durations": [1000], "loop": true, "hurtboxes": [{"id": "thing", "from": 0, "to": 0,
			"box": {"x": box.position.x, "y": box.position.y, "width": box.size.x, "height": box.size.y}}]}
		play.hit_received.connect(func(target: Node2D, event: Dictionary) -> void:
			if target != node or event.kind != "hit":
				return
			var left := int(event.hpAfter)
			for other in player_plays:
				if left > 0:
					other.set_target_hp(id, left) # Each skill keeps its own copy.
				else:
					other.remove_target(id)
			hit.call(left))

## An enemy with `touch` set hurts the hero while their bodies overlap; player_life.gd keeps the hero safe for a moment
## after each. A skill's 「안 맞음」 goes through it.
func _touch_hero(standins_only := false) -> void:
	var life := _life()
	if life == null or not life.open() or player_plays.any(func(play: Node2D) -> bool: return _part_left(play, "safe") > 0.0):
		return
	var touching := _with_parts().filter(func(enemy: Dictionary) -> bool:
		return not enemy.has("flight") and (not standins_only or enemy.has("standin")) and enemy.settings.get("touch", false))
	if touching.is_empty():
		return
	var body := _standing_boxes(player)
	for enemy: Dictionary in touching:
		if not _standing_boxes(enemy).any(func(box: Rect2) -> bool: return body.any(func(own: Rect2) -> bool: return box.intersects(own))):
			continue
		if life.hit(TOUCH_DAMAGE) and not life.reaction_picture:
			_flash(player)
		return

## Where the skills hit this one while it stands, in the room: the boxes of its standing motion's first cut.
func _standing_boxes(fighter: Dictionary) -> Array:
	if fighter.has("standin") or _contact_only:
		var size := Vector2(fighter.anchor_width * float(fighter.mark.get("scale", 1.0)), fighter.height)
		return [Rect2(fighter.node.global_position - Vector2(size.x * 0.5, size.y), size)]
	if fighter.snake != null and not fighter.has("standing"):
		fighter.registered = false
		fighter.standing = [_trail_box(fighter)]
	if not fighter.has("standing"):
		var motions := Directions.available_motions(fighter.motions, fighter.folder)
		var own := [Directions.idle_name(motions), "기준그림"].filter(func(name: String) -> bool:
			return motions.get(name, {}).get("hurtboxes") is Array)
		fighter.registered = not own.is_empty()
		fighter.standing = [load(PLAY).DEFAULT_HURTBOX] if own.is_empty() else motions[own[0]].hurtboxes.filter(
			func(hurt: Dictionary) -> bool: return hurt.from == 0).map(func(hurt: Dictionary) -> Dictionary: return hurt.box)
	var way := -1.0 if _facing_left(fighter) else 1.0
	return fighter.standing.map(func(box: Dictionary) -> Rect2:
		var y: float = box.y + (_hurt_box_y(box, fighter) if fighter.registered else 0.0)
		return Rect2(fighter.node.global_position + Vector2(minf(box.x * way, (box.x + box.width) * way), y), Vector2(box.width, box.height)))

func _on_player_hit(_target: Node2D, event: Dictionary, play: Node2D) -> void:
	play.set_target_hp("player", PLAYER_HP)
	var damage: Variant = event.get("damage")
	var life := _life()
	var hit: bool = life != null and (damage is int or damage is float) and life.hit(int(damage))
	if hit and not life.reaction_picture and not (play.has_method("flashes") and play.flashes(event)):
		_flash(player)
	if (not hit or life.reaction_picture) and play.has_method("reaction_shown"):
		play.reaction_shown("player")

## The guide line's word for turning shakes and flashes down, "" when no skill of the room has any.
func screen_hint() -> String:
	var plays: Array = []
	plays.append_array(player_plays)
	for enemy in _with_parts():
		plays.append_array(enemy.plays.map(func(entry: Dictionary) -> Node2D: return entry.play))
	for play in plays:
		var word: String = play.screen_hint() if play.has_method("screen_hint") else ""
		if not word.is_empty():
			return word
	return ""

func _screen_hud() -> Node:
	return _host.get("screen_hud") if is_instance_valid(_host) and "screen_hud" in _host else null

## room_preview.gd's player_life.gd, or null.
func _life() -> Object:
	var life: Variant = _host.get("life") if is_instance_valid(_host) else null
	return life if life is Object and is_instance_valid(life) else null

## The hero just fell: out of every enemy swing at once, so a push under way stops where it is and a
## swing still going lands nothing more; the hero's own swing (a dash too) stops. The fresh room starts them again.
func _let_go_of_hero() -> void:
	Status.end(player.status, player.status.clock)
	for enemy in _with_parts():
		for entry: Dictionary in enemy.plays:
			entry.play.remove_target("player")
	for play in player_plays:
		play.set_physics_process(false)

## True while the hero lies fallen.
func _down() -> bool:
	return _life() != null and (_life().down or _life().get("sinking") == true)

## Out of the enemy group at once (exits count it), then its falling picture if it has one, a short fade and gone.
static var _sink_shader: Shader

static func _submerge(one: Dictionary, fade: Tween, seconds: float) -> void:
	var shadow: Node = one.sprite.get_node_or_null("Shadow")
	if shadow != null:
		shadow.hide()
		shadow.set_process(false)
	if _sink_shader == null:
		_sink_shader = Shader.new()
		_sink_shader.code = """
			shader_type canvas_item;
			uniform float surface = 0.0;
			varying float local_y;
			void vertex() { local_y = VERTEX.y; }
			void fragment() { if (local_y > surface) { discard; } }
		"""
	var water := ShaderMaterial.new()
	water.shader = _sink_shader
	one.sprite.material = water
	one.sprite.set_meta(&"sinking", true) # status_look.gd leaves the material alone.
	fade.tween_method(func(y: float) -> void: water.set_shader_parameter("surface", y), 0.0, -one.height / one.sprite.scale.y, seconds)

func sink_hero(picture: Sprite2D, fade: Tween, direction: Vector2) -> void:
	for play in player_plays:
		if play.delivery.kind == "dash":
			play.state.casts.clear()
	for enemy in _with_parts():
		for entry: Dictionary in enemy.plays:
			for target: Dictionary in entry.play.state.targets:
				if target.id == "player":
					target.erase("knock")
	var sole := Vector2(0, 0.01) if room.view == "side" else Vector2.ZERO
	var at := _sink_point(_host.player.position, direction, sole)
	_sink_picture({"node": _host.player, "sprite": picture, "height": picture.get_rect().size.y * picture.scale.y}, fade, at)

func _sink_picture(one: Dictionary, fade: Tween, sink_at: Vector2) -> void:
	if sink_at != Vector2.INF:
		fade.tween_property(one.node, "position", sink_at, 0.12)
		if one.node == _host.get("player"):
			fade.tween_callback(_life().hit_water)
		fade.tween_callback(_host.fall_at.bind(room.to_global(sink_at)))
	var sink_seconds := 0.48
	_submerge(one, fade, sink_seconds)
	fade.parallel().tween_property(one.node, "scale", Vector2.ONE * 0.05, sink_seconds)
	fade.parallel().tween_property(one.node, "modulate:a", 0.0, 0.25).set_delay(sink_seconds - 0.25)

func _defeat(enemy: Dictionary, sink_at := Vector2.INF) -> void:
	var sinking := sink_at != Vector2.INF
	enemies.erase(enemy)
	if _near != null:
		_near.forget(enemy.id)
	enemy.node.remove_from_group(GROUP)
	var links: Variant = _host.get("links") if is_instance_valid(_host) else null
	if links is Object and is_instance_valid(links):
		links.remember_felled(enemy.placement)
	var objects: Variant = _host.get("objects") if is_instance_valid(_host) else null
	if objects is Object and is_instance_valid(objects):
		objects.enemy_fell(enemy)
	var all: Array = [enemy] + enemy.parts # The hands go with the body.
	_leaving.append(enemy)
	var seconds := 0.0
	for one: Dictionary in all:
		for play in player_plays:
			play.remove_target(one.id)
		for entry: Dictionary in one.plays:
			entry.play.set_physics_process(false) # A swing under way lands nothing more, not even this frame.
			entry.play.queue_free()
		var pictures := _character_motion(one)
		seconds = maxf(seconds, pictures.event_seconds() if pictures != null else 0.0)
	if not sinking and enemy.has("body") and seconds > 0.0:
		_fallen.append(enemy) # One struck in the air still comes down.
	for one: Dictionary in all:
		var fade := create_tween()
		if sinking:
			_sink_picture(one, fade, sink_at if is_same(one, enemy) else Vector2.INF)
			fade.tween_callback(_remove.bind(one))
			continue
		if one.snake == null:
			fade.tween_interval(seconds)
		fade.tween_property(one.node, "modulate:a", 0.0, 0.25 if one.snake == null else seconds + 0.25)
		fade.tween_callback(_remove.bind(one))
	var ending: Variant = _host.get("ending") if is_instance_valid(_host) else null
	if _ends_game(enemy) and ending is Object and is_instance_valid(ending):
		ending.win(maxf(seconds + 0.25, 0.6 if sinking else 0.0)) # The end screen stops the game: sink first.

## Placed with 「쓰러뜨리면 게임 끝」 (map.json actors[].end). Not for those that come in from a spot.
static func _ends_game(enemy: Dictionary) -> bool:
	return is_same(enemy.mark.get("end"), true) and not enemy.mark.has("spawn")

func _remove(enemy: Dictionary) -> void:
	_fallen.erase(enemy)
	_leaving.erase(enemy)
	for node: Variant in [enemy.get("body"), enemy.pictures_node, enemy.get("look"), enemy.node]:
		if is_instance_valid(node):
			node.queue_free()

func _flash(fighter: Dictionary) -> void:
	var sprite: Node2D = fighter.sprite
	if not is_instance_valid(sprite):
		return
	if fighter.tween != null and fighter.tween.is_valid():
		fighter.tween.kill()
	sprite.modulate = FLASH
	fighter.tween = create_tween()
	fighter.tween.tween_property(sprite, "modulate", Color.WHITE, 0.15)

## side_body.gd (room_preview.side_body) knows which way the hero faces; otherwise the picture does.
func _body() -> Object:
	var body: Variant = _host.get("side_body") if is_instance_valid(_host) else null
	return body if body is Object and is_instance_valid(body) else null

func _facing_left(fighter: Dictionary) -> bool:
	if is_same(fighter, player) and _body() != null and _body().get("facing") != null:
		return float(_body().get("facing")) < 0.0
	if fighter.get("pictures_node") != null:
		return fighter.left
	var sprite: Variant = fighter.sprite
	return sprite.flip_h if sprite is Sprite2D or sprite is AnimatedSprite2D else fighter.left

## Turns a placed picture about its foot point, as the room editor's 「보는 쪽: 왼쪽」 does.
func _face(fighter: Dictionary, left: bool) -> void:
	fighter.left = left
	if fighter.get("pictures_node") != null:
		return
	var sprite: Variant = fighter.sprite
	if sprite is AnimatedSprite2D:
		sprite.flip_h = left
	if not sprite is Sprite2D:
		return
	var width: float = sprite.get_rect().size.x
	sprite.flip_h = left
	sprite.offset.x = _picture_x(fighter, width, left)

func _character_motion(fighter: Dictionary) -> Node:
	if is_same(fighter, player) and is_instance_valid(_host) and "character_motion" in _host:
		return _host.get("character_motion")
	return fighter.get("pictures_node")

## The enemy's own walking, hit and falling pictures, or null when it has none of them: then the placed picture, the
## flash and the fade stay as they are.
func _enemy_motion(enemy: Dictionary) -> CharacterMotion:
	if not enemy.sprite is Sprite2D:
		return null
	var pictures := CharacterMotion.new()
	pictures.setup(enemy.sprite, enemy.asset_path, {"side": room.view == "side", "walks": true, "enemy": true,
		"baseMotion": enemy.base_motion, "roomFeet": enemy.room_feet, "legacyFall": true,
		"motions": enemy.settings.get("motions", {})})
	pictures.status = enemy.status
	if not pictures.has_reactions():
		pictures.free()
		return null
	add_child(pictures)
	return pictures

## Shows the attack motion's frame from its sheet (<motion>.png beside asset.json), so the weapon tip effects find it.
func _show(fighter: Dictionary, motion: String, frame: int, way := Vector2.ZERO) -> void:
	var state_motion := _character_motion(fighter)
	if state_motion != null:
		if not is_same(fighter, player) or not _down():
			if way == Vector2.ZERO:
				way = Vector2.LEFT if _facing_left(fighter) else Vector2.RIGHT
			state_motion.report_state("attack", way, motion, frame)
		return
	var sprite: Variant = fighter.sprite
	if not sprite is Sprite2D:
		return
	var picture := _attack_picture(fighter, motion, way)
	if picture.is_empty():
		return
	if fighter.sheet != picture.motion or sprite.flip_h != picture.flip:
		if is_same(fighter, player) and _body() != null:
			_body().set("animate", false) # side_body.gd leaves the picture to the swing.
		sprite.texture = picture.texture
		sprite.region_enabled = false
		sprite.hframes = picture.columns
		sprite.vframes = picture.rows
		fighter.sheet = picture.motion
		sprite.flip_h = picture.flip
		sprite.offset = Vector2(_picture_x(fighter, picture.width, picture.flip), -_picture_ground(fighter, picture))
	var cut := clampi(frame, 0, picture.columns * picture.rows - 1)
	if picture.cuts.is_empty():
		sprite.frame = cut
	else:
		sprite.hframes = 1
		sprite.vframes = 1
		sprite.texture = picture.cuts[mini(cut, picture.cuts.size() - 1)]
	sprite.set_meta(&"workbench_motion", picture.motion)
	sprite.set_meta(&"workbench_cut", cut)

func _attack_picture(fighter: Dictionary, motion: String, way: Vector2) -> Dictionary:
	var left: bool = fighter.left if way == Vector2.ZERO else way.x < 0.0
	var base := Directions.choice(fighter.motions, motion, left)
	var choice := base if way == Vector2.ZERO else Directions.pick(fighter.asset, motion, way, false,
		func(candidate: String) -> bool: return not _motion_picture(fighter, {"motion": candidate}).is_empty())
	var picture := _motion_picture(fighter, choice)
	if not picture.is_empty():
		return picture
	for variant: String in fighter.motions:
		var entry: Variant = fighter.motions[variant]
		if not entry is Dictionary or entry.get("of") != motion or not entry.get("dir") in Directions.TOP_DOWN + Directions.QUARTER:
			continue
		picture = _motion_picture(fighter, Directions.choice(fighter.motions, variant, left))
		if not picture.is_empty():
			return picture
	return {}

func _motion_picture(fighter: Dictionary, choice: Dictionary) -> Dictionary:
	var name: String = choice.motion
	if not fighter.pictures.has(name):
		var entry: Variant = fighter.motions.get(name)
		var sheet := {}
		if entry is Dictionary:
			var width := int(entry.get("frameWidth", 0))
			var height := int(entry.get("frameHeight", 0))
			if width > 0 and height > 0:
				var texture := _texture(fighter.folder.path_join(name + ".png"))
				if texture != null:
					var smooth: bool = fighter.asset.get("display") == "smooth"
					sheet = {"cuts": Assets.smooth_sheet(fighter.folder.path_join(name + ".png"), Vector2i(width, height), int(entry.get("frameCount", 0))) if smooth else [],
						"texture": texture, "width": width, "height": height,
						"columns": maxi(1, texture.get_width() / width), "rows": maxi(1, texture.get_height() / height)}
		fighter.pictures[name] = sheet
	var picture: Dictionary = fighter.pictures[name]
	return picture.merged(choice) if not picture.is_empty() else {}

## The picture's left edge from the feet; a canvas wider than the placed picture's grew on both sides.
func _picture_x(fighter: Dictionary, width: float, flip: bool) -> float:
	var x := Directions.widened_x(fighter.anchor.x, fighter.anchor_width, width)
	return x - width if flip else -x

func _picture_ground(fighter: Dictionary, picture: Dictionary) -> float:
	return fighter.anchor.y if fighter.room_feet else float(picture.get("groundY", fighter.anchor.y))

## An enemy stands again as soon as its attack has been shown, not held on the last cut while it rests.
func _settle_enemy(enemy: Dictionary) -> void:
	if not enemy.plays.any(func(entry: Dictionary) -> bool: return _swinging(entry.play, false)):
		_settle(enemy, [])

## Back to the placed picture once the swing and its cooldown are over.
func _settle(fighter: Dictionary, plays: Array) -> void:
	if plays.any(func(play: Node2D) -> bool: return not play.can_act()):
		return
	var state_motion := _character_motion(fighter)
	if state_motion != null:
		state_motion.finish_attack()
		return
	if fighter.sheet.is_empty():
		return
	var sprite: Sprite2D = fighter.sprite
	sprite.frame = 0
	sprite.hframes = 1
	sprite.vframes = 1
	sprite.texture = fighter.base.texture
	sprite.region_enabled = fighter.base.region
	sprite.region_rect = fighter.base.rect
	sprite.offset.y = -fighter.anchor.y
	fighter.sheet = ""
	sprite.remove_meta(&"workbench_motion")
	sprite.remove_meta(&"workbench_cut")
	_face(fighter, fighter.left)
	if is_same(fighter, player) and _body() != null:
		_body().set("motion", "") # side_body.gd puts its motion sheet back on the next frame.
		_body().set("animate", true)

func _texture(path: String) -> Texture2D:
	if ResourceLoader.exists(path, "Texture2D"):
		return load(path) as Texture2D
	var image := Image.load_from_file(path)
	return null if image.is_empty() else ImageTexture.create_from_image(image)

func _draw_shots() -> void:
	for play in player_plays:
		_draw_shots_for(play)
	for enemy in _with_parts():
		for entry: Dictionary in enemy.plays:
			_draw_shots_for(entry.play)

func _draw_shots_for(play: Node2D) -> void:
	if not is_instance_valid(play) or play.delivery.get("kind") != "projectile":
		return
	for shot: Dictionary in play.state.get("shots", []):
		if _has_projectile_picture(play, shot.id):
			continue
		var center := to_local(_shot_position(Vector2(shot.x, shot.y)))
		if room.view != "side":
			center.y -= float(play.combat.get("shotHeight", 0))
		draw_circle(center, float(play.delivery.radius), Color("d4d4d5"))

func _shot_position(position: Vector2) -> Vector2:
	# Quarter-room collision stays in the room plane. Only the drawing follows the floor height.
	if room.view != "quarter":
		return position
	var point: Vector2 = room.to_local(position)
	point.y -= room.height_at(point)
	return room.to_global(point)

func _has_projectile_picture(play: Node2D, shot_id: int) -> bool:
	# The preview also runs with the game's installed addon. Check the live layers it actually drew.
	var baked: Variant = play.get("_baked") if "_baked" in play else null
	if baked == null or not "_layers" in baked:
		return false
	for layer: Dictionary in baked.get("_layers"):
		var sprite: Variant = layer.get("sprite")
		if layer.get("attach") == "projectile" and layer.get("shot", layer.cast).id == shot_id and is_instance_valid(sprite) \
			and sprite.texture != null and sprite.is_visible_in_tree():
			return true
	return false

func _bar_units(enemy: Dictionary) -> int:
	if enemy.asset.get("display") != "smooth":
		return 1
	# As the hearts do (player_life.gd).
	var pixel: Variant = _host.get("pixel_screen") if is_instance_valid(_host) else null
	return PixelScreen.world_ui_units(get_viewport_rect().size.y) if pixel != null else PixelScreen.hud_units(get_viewport())

## How far over the feet the health bar is: over the body, not over the canvas it is drawn on.
func _bar_height(enemy: Dictionary) -> float:
	if not enemy.has("body_height"):
		enemy.body_height = _body_height(enemy)
	return enemy.body_height + BAR_GAP * _bar_units(enemy)

func _body_height(enemy: Dictionary) -> float:
	if enemy.asset.get("display") == "smooth":
		# Enemies of one kind share the measured head.
		var key := [enemy.asset_path, enemy.base_motion, enemy.anchor.y]
		if not _smooth_heads.has(key):
			_smooth_heads[key] = _smooth_head(enemy)
		var head: float = _smooth_heads[key]
		return head * float(enemy.mark.get("scale", 1.0)) if head > 0.0 else _painted_height(enemy)
	var painted := _painted_height(enemy)
	if enemy.height - painted <= BAR_GAP:
		return enemy.height # The picture fills its canvas, so the bar was over it already.
	# From above the boxes lie on the floor under the body, so only a side room's say how tall it is.
	var hurt := _hurt_height(enemy) if room.view == "side" else 0.0
	return hurt if hurt > 0.0 else painted

## The higher head of the placed cut and the base picture, in picture px over the feet. 0 without either.
func _smooth_head(enemy: Dictionary) -> float:
	var head := 0.0
	if enemy.has("base"):
		var placed := _visible_rect(enemy.base.texture.get_image(), Rect2i(enemy.base.rect))
		if placed.has_area():
			head = enemy.anchor.y - placed.position.y
	var basis: Variant = enemy.motions.get("기준그림")
	if not basis is Dictionary or enemy.base_motion == "기준그림":
		return head
	var size := Vector2i(int(basis.get("frameWidth", 0)), int(basis.get("frameHeight", 0)))
	var cuts := Assets.smooth_sheet(enemy.folder.path_join("기준그림.png"), size, 1)
	if cuts.is_empty():
		return head
	var bounds := _visible_rect(cuts[0].get_image(), Rect2i(Vector2i.ZERO, size))
	var feet := Directions.picture_anchor(basis, basis, Vector2(0, size.y))
	return maxf(head, feet.y - bounds.position.y) if bounds.has_area() else head

## A smooth picture can have nearly transparent specks over the head. Four bits of alpha drop them.
func _visible_rect(image: Image, cut: Rect2i) -> Rect2i:
	if image == null or image.is_empty() or image.is_compressed() and image.decompress() != OK:
		return Rect2i()
	var seen := image.get_region(cut)
	seen.convert(Image.FORMAT_RGBA4444)
	return seen.get_used_rect()

func _painted_bounds(enemy: Dictionary) -> Rect2i:
	if enemy.has("painted_bounds"):
		return enemy.painted_bounds
	var image: Image = enemy.base.texture.get_image() if enemy.has("base") else null
	if image == null or image.is_empty() or image.is_compressed() and image.decompress() != OK:
		return Rect2i()
	enemy.painted_bounds = image.get_region(Rect2i(enemy.base.rect)).get_used_rect()
	return enemy.painted_bounds

func _painted_height(enemy: Dictionary) -> float:
	var used := _painted_bounds(enemy)
	return (enemy.anchor.y - used.position.y) * float(enemy.mark.get("scale", 1.0)) if used.has_area() else enemy.height

## The top of the boxes the standing enemy can be hit in, 0 without any. They are saved at the character's own game scale.
func _hurt_height(enemy: Dictionary) -> float:
	var own: Variant = enemy.asset.get("gameScale")
	var ratio: float = float(enemy.mark.get("scale", 1.0)) / (float(own) if (own is int or own is float) and own > 0 else 1.0)
	var motions := Directions.available_motions(enemy.motions, enemy.folder)
	for name: String in [Directions.idle_name(motions), "기준그림"]:
		var entry: Variant = motions.get(name)
		if not entry is Dictionary or not entry.get("hurtboxes") is Array:
			continue
		var top := 0.0
		for hurt: Dictionary in entry.hurtboxes:
			top = maxf(top, -float(hurt.box.y) * ratio - _box_delta_y(enemy, hurt.box, enemy.anchor.y))
		return top
	return 0.0

## A small health bar over each enemy.
func _draw() -> void:
	_draw_shots()
	var hud := _screen_hud()
	for enemy in enemies:
		if (enemy.has("standin") and player_plays.is_empty()) or not is_instance_valid(enemy.node) or (hud != null and hud.shows_boss(enemy)):
			continue
		var units := _bar_units(enemy)
		var top: Vector2 = to_local(enemy.node.global_position) - Vector2(8 * units, _bar_height(enemy))
		if not UiLook.enemy_bar.is_empty():
			UiLook.draw_enemy(self, top, units, float(enemy.hp) / enemy.max_hp)
			continue
		draw_rect(Rect2(top, Vector2(16, 2) * units), Color(0, 0, 0, 0.6))
		draw_rect(Rect2(top, Vector2(16.0 * enemy.hp / enemy.max_hp, 2) * units), Color("d94b4b"))
