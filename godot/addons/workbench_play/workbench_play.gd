extends Node2D
## Add one runtime per attacker. Positions are global floor points in source pixels.
signal combat_event(event: Dictionary)
signal hit_received(target: Node2D, event: Dictionary)
signal attack_frame(motion: String, frame: int, facing: Vector2)
signal effect_requested(effect: String, position: Vector2, event: Dictionary)
signal sound_played(sound: String)
signal dash_ended(cast: Dictionary, velocity: Vector2)

const Core = preload("combat.gd")
const Held = preload("held.gd")
const Directions = preload("directions.gd")
const Assets = preload("assets.gd")
const BakedEffects = preload("baked_effects.gd")
const Judgment = preload("judgment_draw.gd")
const Status = preload("status.gd")
const StatusLook = preload("status_look.gd")
const ScreenFeel = preload("screen_feel.gd")
const SoundBox = preload("sound_box.gd")
const PROJECTILE_PICTURE_API := 1
const LAUNCH_API := 1
const SLIP_API := 1
const TIMED_PROPS_API := 1
const NEAR_MISS_API := 1 # Forwards the nearMiss callback to combat rules.
const TARGET_BODY_API := 1 # add_target reads options.body.
const STATUS_API := 2 # A skill can put a status on whom it hits (combat.status, status.gd). 2: made from an effect (status.effect).
# baked_effects.gd plays layers/ sheets with lasts and blend (m38-effect-layers.md 6-4); the app reads this marker.
const EFFECT_LAYER_API := 1
const SCREEN_FEEL_API := 1 # The shakes and flashes of a skill show in the game (screen_feel.gd).
const SOUND_API := 1 # Sounds of several files, sounds on cuts and room music are heard (sound_box.gd, room_music.gd).
const LIVE_API := 1 # Values come through assets.gd text, so an open game can go on with the ones it read (live_game.gd).
## 잔상: one copy of the character this often, each gone after this long (combat.trail).
const TRAIL_EVERY_MS := 45
const TRAIL_MS := 225.0
const WARN_COLOR := Color("f2784b")
const DEFAULT_HURTBOX := {"x":-12,"y":-30,"width":24,"height":30}
const IDLE_NAMES := Directions.IDLE_NAMES

@export_enum("side", "top") var view := "side"
@export_flags_2d_physics var terrain_mask := 1
## With terrain_mask 0: an optional (x, y, radius) -> bool test that ends a flying shot, such as a side room's block
## cells (side_fight.gd). Pushes and dashes stay free.
var shot_test: Callable
var body_test: Callable
@export var draw_judgment := false
## Off for a game that shakes and flashes by itself on combat_event.
@export var plays_feel := true
var skill: Dictionary
var combat: Dictionary
var delivery: Dictionary
var durations: Array
var scene: Dictionary
var state: Dictionary

var _core
var _attacker: Node2D
var _sprite: Node2D
var _attack_pose: Callable
var _projectile_position: Callable
var _motion := {}
var _motion_ms := 0
const QUIET_FOREVER := 1 << 30
## Clock of the swing at which its hit begins, and every clock at which something changes, the end of its recovery last.
var _hit_from := 0
var _marks: Array[int] = []
var _uses_weapon := false
var _targets := {}
var _assets := {}
var _positions := {}
var _areas: Array[Area2D] = []
var _terrain := PhysicsShapeQueryParameters2D.new()
var _terrain_shape := RectangleShape2D.new()
var _pending_aim := Vector2.ZERO
var _pending_fire := false
var _budget := 0.0
var _reported_effects := {}
var _projectile_picture := ""
var _baked := BakedEffects.new()
var _delayed_effects: Array[Dictionary] = []
var _debug_contact = null
var _debug_time := -1
var _warn: Array = []
var _ghosts: Array[Dictionary] = []
var _felt: Array[Dictionary] = [] # Touches, shakes and flashes screen_feel.gd has not heard of yet.

## The key that turns shakes and flashes down works before anything is hit.
func _enter_tree():
	if plays_feel: ScreenFeel.of(get_viewport())

func _item_damage(path: Variant) -> Dictionary:
	if not path is String or path.is_empty(): return {}
	var combat_data: Variant = Assets.read(path).get("combat")
	if not combat_data is Dictionary: return {}
	var damage: Variant = combat_data.get("damage")
	if not damage is Dictionary: return {}
	var add: Variant = damage.get("add")
	var multiply: Variant = damage.get("multiply")
	if not (add is float or add is int) or not (multiply is float or multiply is int): return {}
	if not is_finite(add) or not is_finite(multiply) or multiply < 0: return {}
	return {"add":add,"multiply":multiply}

func configure(attacker: Node2D, skill_path: String, character_asset: String, options := {}) -> bool:
	return configure_data(attacker, Assets.read(skill_path), Assets.read(character_asset), options, skill_path)

func configure_data(attacker: Node2D, data: Dictionary, actor: Dictionary, options: Dictionary, skill_path := "") -> bool:
	var definition: Dictionary = data.get("combat", {})
	var method: Dictionary = definition.get("delivery", {})
	if data.get("version") != 2 or not method.get("kind", "") in ["melee", "dash", "projectile", "area"]:
		push_error("Workbench Play에는 공격 방식이 지정된 v2 skill.json이 필요합니다.")
		return false
	var motion := Assets.motion(actor, data.get("motion", ""), options.get("fps", 10.0))
	var active_start := int(data.get("activeStart", -1))
	var active_end := int(data.get("activeEnd", -1))
	if motion.is_empty() or active_start < 0 or active_end < active_start or active_end >= motion.durations.size():
		push_error("공격 동작의 프레임과 시간을 asset.json에서 읽을 수 없습니다.")
		return false
	skill = data
	combat = definition
	delivery = {"speed":160,"radius":6,"lifetimeMs":1600,"pierce":false}
	delivery.merge(method, true)
	_projectile_picture = Assets.projectile_effect(skill_path, data.get("id")) if delivery.kind == "projectile" else ""
	if delivery.kind == "area":
		delivery.speed = 0
		delivery.pierce = true
	durations = motion.durations
	view = options.get("view", view)
	var position := attacker.global_position
	scene = {"attacker":{"x":position.x,"y":position.y}}
	state = {"time":0,"x":position.x,"y":position.y,"aimX":position.x+1,"aimY":position.y,"castAt":-10000,
		"readyAt":0,"stopUntil":0,"shots":[],"targets":[],"events":[],"serial":0,"casts":[],"facing":Vector2.RIGHT,"clock":0}
	var rules := {"view":view,"hurtbox":options.get("hurtbox", DEFAULT_HURTBOX),"hurtBoxY":{}}
	if options.has("attackBoxY"): rules.attackBoxY = options.attackBoxY
	if options.has("nearMiss"): rules.nearMiss = options.nearMiss.bind(get_instance_id())
	if options.has("floorY"): rules.floorY = options.floorY
	var item_damage := _item_damage(options.get("item"))
	if not item_damage.is_empty(): rules.itemDamage = item_damage
	var status := Status.of_skill(combat)
	if not status.is_empty(): rules.status = status
	if not Core.validate_host(self): return false
	_core = Core.new(self, rules)
	_attacker = attacker
	var sprite: Variant = attacker if attacker is Sprite2D or attacker is AnimatedSprite2D else options.get("sprite")
	_sprite = sprite if sprite is Sprite2D or sprite is AnimatedSprite2D else null
	_attack_pose = options.get("attackPose", Callable())
	_projectile_position = options.get("projectilePosition", Callable())
	_motion = motion
	_motion_ms = durations.reduce(func(total, ms): return total + int(ms), 0)
	_hit_from = durations.slice(0, active_start).reduce(func(total, ms): return total + int(ms), 0)
	var hit_to: int = durations.slice(0, active_end + 1).reduce(func(total, ms): return total + int(ms), 0)
	var shots := Core.shots_of(combat, delivery)
	_marks = [0, _hit_from, hit_to, maxi(_motion_ms, _hit_from + (shots.count - 1) * shots.gapMs) + int(combat.recoveryMs)]
	var edge := 0
	for ms in durations:
		edge += int(ms)
		_marks.append(edge)
	_marks.sort()
	_uses_weapon = data.get("effects", []).any(func(ref): return ref.get("attach") == "weapon") \
		or data.get("feedbacks", []).any(func(ref): return ref.get("attach") == "weapon")
	_targets.clear()
	_assets.clear()
	_positions = {attacker: position}
	_pending_aim = position + Vector2.RIGHT
	_pending_fire = false
	_budget = 0
	_debug_contact = null
	_baked.clear()
	_delayed_effects.clear()
	_reported_effects.clear()
	_warn = []
	for ghost in _ghosts: ghost.sprite.queue_free()
	_ghosts.clear()
	_felt.clear()
	_sync_areas([])
	return true

func add_target(id: String, actor: Node2D, character_asset: String, hp: int, options := {}) -> bool:
	if not _core or id.is_empty() or _targets.has(id) or actor == _attacker: return false
	# A shape without files (a stand-in character) brings its own.
	var asset: Dictionary = options.asset if options.get("asset") is Dictionary else Assets.read(character_asset)
	if asset.is_empty():
		push_error("맞는 범위를 읽을 캐릭터 asset.json이 없습니다: " + character_asset)
		return false
	var fps: float = options.get("fps", 10.0)
	var motion_fps: Dictionary = options.get("motionFps", {})
	var motions: Dictionary = asset.get("motions", {})
	var available := Directions.available_motions(motions, character_asset.get_base_dir())
	var idle: String = options.get("motion", idle_motion(available))
	var resting := Assets.motion(asset, idle, motion_fps.get(idle, fps))
	if not resting.is_empty() and not resting.has("hurtboxes") and available.has("기준그림"):
		var base: Dictionary = available["기준그림"]
		if base.get("hurtboxes") is Array:
			resting.hurtboxes = base.hurtboxes.duplicate(true)
			if base.get("frameCount") == 1:
				for box: Dictionary in resting.hurtboxes:
					box.to = resting.durations.size() - 1
	_assets[id] = {"asset":asset,"fps":fps,"motionFps":motion_fps}
	var position := actor.global_position
	_positions[actor] = position
	var target := {"id":id,"x":position.x,"y":position.y,"hp":hp,"resistance":options.get("resistance", 0),
		"defense":options.get("defense", "normal"),"blockPercent":options.get("blockPercent", 0),
		"invincibleMs":options.get("invincibleMs", 0),"stunUntil":0,"stopUntil":0,"hits":0,"lastHit":-10000,
		"clock":0,"age":0,"motion":resting,"reactions":{}}
	if options.get("roomLaunch", false): target.roomLaunch = true
	if options.has("facing"): target.initialFacing = options.facing
	if options.has("body"): target.body = options.body # The target whose health this one shares.
	target.statusBody = options.get("status", Status.new_body(options.get("stopLimited", false)))
	target.statusShared = options.has("status") # Then the one who gave it counts its time, takes its damage and draws it.
	if options.has("hurtboxes"): target.hurtboxes = options.hurtboxes # In every motion, whatever asset.json says.
	if options.has("takesStatus"): target.takesStatus = options.takesStatus
	var defaults: Variant = asset.get("reactions")
	var reactions: Dictionary = defaults.duplicate() if defaults is Dictionary else {}
	var overrides: Variant = options.get("reactions")
	if overrides is Dictionary: reactions.merge(overrides, true)
	for kind in reactions:
		var name = reactions[kind]
		if name is String:
			var motion := Assets.motion(asset, name, motion_fps.get(name, fps))
			if not motion.is_empty(): target.reactions[kind] = motion
	_targets[id] = {"node":actor,"data":target,"motion":idle,"sprite":actor if actor is Sprite2D or actor is AnimatedSprite2D else options.get("sprite")}
	if options.has("tremorSprite"): _targets[id].tremorSprite = options.tremorSprite
	if options.has("hurtBoxY"): _core.rules.hurtBoxY[id] = options.hurtBoxY
	state.targets.append(target)
	return true

static func idle_motion(motions: Dictionary) -> String:
	var idle := Directions.idle_name(motions)
	if idle != "": return idle
	if motions.has("기준그림"): return "기준그림"
	return "" if motions.is_empty() else motions.keys()[0]

func remove_target(id: String):
	if not _targets.has(id): return
	var link: Dictionary = _targets[id]
	state.targets.erase(link.data)
	_positions.erase(link.node)
	_assets.erase(id)
	_core.rules.hurtBoxY.erase(id)
	_targets.erase(id)

func target_pose(id: String, motion: String, frame: int, facing: Vector2):
	if not _targets.has(id): return
	var link: Dictionary = _targets[id]
	if link.motion != motion:
		var entry: Dictionary = _assets[id]
		link.data.motion = Assets.motion(entry.asset, motion, entry.motionFps.get(motion, entry.fps))
		link.motion = motion
	link.data.motionFrame = frame
	var direction := Vector2(facing.x, 0 if view == "side" else facing.y)
	if not direction.is_zero_approx(): link.data.facing = direction.normalized()

func target_hp(id: String) -> int:
	return _targets[id].data.hp if _targets.has(id) else 0

func set_target_hp(id: String, hp: int):
	if _targets.has(id): _targets[id].data.hp = maxi(0, hp)

## The status on the attacker itself (status.gd), which stops or slows its skills.
func hold_status(body: Dictionary):
	state.statusBody = body

func can_act(id := "") -> bool:
	if not _core: return false
	if id.is_empty():
		return not Status.stops(state.get("statusBody", {})) and state.time >= state.stopUntil and (state.casts.is_empty() or state.casts.back().ready)
	if not _targets.has(id): return false
	var target: Dictionary = _targets[id].data
	return target.hp > 0 and state.time >= maxi(target.stunUntil, target.stopUntil) and not Status.stops(target.statusBody)

func cast(aim: Vector2) -> bool:
	if _pending_fire or not can_act(): return false
	if combat.has("launch") and combat.launch.to == "keys":
		_core.rules.launchKeys = Vector2(
			int(Input.is_physical_key_pressed(KEY_RIGHT)) - int(Input.is_physical_key_pressed(KEY_LEFT)),
			int(Input.is_physical_key_pressed(KEY_DOWN)) - int(Input.is_physical_key_pressed(KEY_UP))).normalized()
	_pending_aim = aim
	_pending_fire = true
	return true

func _physics_process(delta: float):
	if not _core or not is_instance_valid(_attacker): return
	_budget += delta * 1000.0
	var steps := int(_budget)
	_budget -= steps
	while steps > 0:
		var quiet := mini(_quiet_ms(), steps)
		if quiet > 0:
			_pass_quietly(quiet)
			steps -= quiet
			continue
		_step({"aimX":_pending_aim.x,"aimY":_pending_aim.y,"dx":0,"dy":0,"fire":_pending_fire})
		_pending_fire = false
		steps -= 1
	_tell_screen()
	_sync_areas(state.get("attackShapes", []))
	_show_warning()
	_fade_ghosts()

## How many of the next milliseconds only move the clocks on: until the swing's next cut, the start of its hit, the end of
## its recovery or cooldown, or the end of a target's reaction. 0 while _step has something to do: a hit box out, a shot
## in the air, a dash, a push, hitstop or a status.
func _quiet_ms() -> int:
	var now: int = state.time
	if _pending_fire or draw_judgment or now == 0 or now <= state.stopUntil or state.get("statusBody", {}).has("status") \
			or not state.get("pendingFeedback", []).is_empty() or state.casts.size() > 1: return 0
	var left := QUIET_FOREVER
	if not _delayed_effects.is_empty(): left = mini(left, _delayed_effects.front().at - now)
	for t in state.targets:
		if now <= t.stopUntil or not t.has("facing") or not t.get("statusShared", false) or t.statusBody.has("status"): return 0
		if t.has("flight"): return 0
		if t.has("knock") and t.knock.age < combat.knockMs: return 0
		if t.has("reaction") and t.hp > 0: left = mini(left, t.stunUntil - now)
	if state.casts.is_empty(): return left
	var cast: Dictionary = state.casts[0]
	var clock: int = cast.clock
	if not cast.done and clock >= _hit_from: return 0
	if delivery.kind == "dash" and clock >= _hit_from and clock < _hit_from + combat.dashMs: return 0
	if combat.has("trail") and clock < _motion_ms: return 0
	if not cast.ready and clock >= _marks.back(): return mini(left, cast.time + int(skill.cooldownMs) - now)
	for mark in _marks:
		if mark > clock: return mini(left, mark - clock - 1)
	return left

func _pass_quietly(ms: int):
	_sync_actor(_attacker, state)
	for id in _targets.keys():
		var link: Dictionary = _targets[id]
		if is_instance_valid(link.node): _sync_actor(link.node, link.data)
		else: remove_target(id)
	for t in state.targets:
		t.clock += ms
		if t.has("reaction"): t.age += ms
	state.aimX = _pending_aim.x
	state.aimY = state.y if view == "side" and not (delivery.kind == "projectile" and combat.get("aim") == "mouse") else _pending_aim.y
	state.shots = []
	state.attackShapes = []
	var cast = state.casts[0] if not state.casts.is_empty() else null
	var runs: bool = cast and cast.clock < _marks.back()
	if _baked.busy() or cast and _uses_weapon:
		# What follows the weapon or plays on its own time still goes 1 ms at a time.
		for i in ms:
			if runs: cast.clock += 1
			state.time += 1
			if cast:
				state.clock = cast.clock
				if _uses_weapon: _weapon_anchor(cast, false)
			_baked.step(self, _core, state.time - 1, [])
	else:
		if runs: cast.clock += ms
		if cast: state.clock = cast.clock
		state.time += ms
	state.readyAt = maxi(cast.time + int(skill.cooldownMs), state.time - 1 + _marks.back() - cast.clock) if cast else state.time - 1

## The weapon now in the hand (its item.json, "" for none) changes what every hit does from here on.
func hold_item(path: String) -> void:
	_core.rules.erase("itemDamage")
	var damage := _item_damage(path)
	if not damage.is_empty(): _core.rules.itemDamage = damage

## Scene checks compare saved expectations at the skill's base damage.
func use_bare_hands_for_check():
	_core.rules.erase("itemDamage")

## For the scene check runner, which owns the clock and sends recorded inputs.
func step_check(input: Dictionary):
	_step(input)

func snapshot() -> Dictionary:
	return {"x":state.x,"y":state.y,"targets":state.targets.map(func(t): return {"id":t.id,"hp":t.hp,"x":t.x,"y":t.y,"hits":t.hits})}

func _sync_actor(actor: Node2D, data: Dictionary):
	var position := actor.global_position
	if position == _positions[actor]: return
	data.x = position.x
	data.y = position.y
	_positions[actor] = position

func _step(input: Dictionary):
	if not is_instance_valid(_attacker): return
	_sync_actor(_attacker, state)
	for id in _targets.keys():
		var link: Dictionary = _targets[id]
		if is_instance_valid(link.node): _sync_actor(link.node, link.data)
		else: remove_target(id)
	var casts: Array = state.casts.duplicate()
	var last = casts.back() if not casts.is_empty() else null
	var old_frame: int = last.animFrame if last else -1
	var finishing: bool = last != null and last.clock == _marks.back() - 1
	for entry in state.get("pendingFeedback", []):
		if entry.at == state.time and casts.all(func(c): return c.id != entry.cast.id): casts.append(entry.cast)
	var active_casts := casts.filter(func(cast): return not cast.done)
	# A dash can end before its last active hit box. Keep the live cast so a later hit cancels the slide.
	var dash_end: bool = dash_ended.has_connections() and last != null and delivery.kind == "dash" and last.clock == _hit_from + combat.dashMs - 1
	var before := _attacker.global_position if dash_end else Vector2.ZERO
	_core.step(input)
	if dash_end and last.clock == _hit_from + combat.dashMs and not last.hit:
		dash_ended.emit(last, (_attacker.global_position - before) * 1000.0)
	if finishing and last.clock >= _marks.back(): state.swingEnd = state.time - 1
	var current = state.casts.back() if not state.casts.is_empty() else null
	if current and not is_same(last, current): casts.append(current)
	if not current or not is_same(last, current): _delayed_effects.clear()
	while not _delayed_effects.is_empty() and _delayed_effects.front().at <= state.time - 1:
		var pending: Dictionary = _delayed_effects.pop_front()
		var pose := _cue_point(pending.cast)
		# Keep the original contact and target, but sample the caster when the effect fires.
		pending.event.direction = pose.direction
		pending.event.animFrame = pose.animFrame
		pending.event.anchors = pending.event.anchors.merged({"attacker":pose.anchors.attacker, "ground":pose.anchors.ground}, true)
		_play_effect(pending.ref, pending.event, pending.cast)
	if _uses_weapon:
		for cast_state in casts: _weapon_anchor(cast_state, false)
	var events: Array = state.events
	state.events = []
	_feel(events)
	for event in events:
		if event.kind == "ready":
			state.lastReady = event.time
		if event.contact and event.kind != "feedback":
			_debug_contact = event
			_debug_time = state.time + 180
		var id = event.targetId
		if event.kind in ["hit", "block", "invincible"] and _targets.has(id):
			hit_received.emit(_targets[id].node, event)
		if event.kind == "status" and _targets.has(id): _show_status(_targets[id])
		combat_event.emit(event)
	for cast_state in casts:
		var related := events.filter(func(event): return event.castId == cast_state.id)
		if not cast_state.done or not related.is_empty() or is_same(cast_state, current):
			_feedback(cast_state, related)
		var end_effect: String = delivery.get("endEffect", "")
		if not end_effect.is_empty() and not cast_state.shots.is_empty():
			for shot in cast_state.shots:
				if not shot.done or shot.has("ended"): continue
				shot.ended = true
				var end_point := _cue_point(cast_state)
				end_point.contact = _core.point(_core.vec(shot) - Vector2(0, shot_height()))
				_request_effect(end_effect, "contact", Vector2.ZERO, end_point, cast_state)
		elif cast_state.done and (active_casts.any(func(cast): return is_same(cast, cast_state)) or is_same(cast_state, current) and not is_same(last, current)):
			if not end_effect.is_empty():
				var point := _cue_point(cast_state)
				point.contact = cast_state.get("lastContact", {}).get("contact", point.anchors.attacker)
				_request_effect(end_effect, "contact", Vector2.ZERO, point, cast_state)
	if current and (not is_same(last, current) or old_frame != current.animFrame):
		attack_frame.emit(skill.motion, current.animFrame, current.facing)
	_baked.step(self, _core, state.time - 1, events)
	_leave_ghost(current)
	if draw_judgment: queue_redraw()

## Keeps the picture a flash is for, as a target can be gone by the end of the step.
func _feel(events: Array):
	if not plays_feel: return
	for event in events:
		var piece: Dictionary = event.feedback if event.kind == "feedback" else {}
		if not ScreenFeel.touches(event) and piece.get("kind") not in ["shake", "flash"]: continue
		var sprite: Variant = _sprite if piece.get("target") == "attacker" else _targets[event.targetId].sprite if _targets.has(event.targetId) else null
		var entry := {"event":event,"sprite":sprite if sprite is Sprite2D or sprite is AnimatedSprite2D else null}
		_felt.append(entry)
		if event.kind != "hit" or not combat.has("tremor") or not _targets.has(event.targetId): continue
		var link: Dictionary = _targets[event.targetId]
		var victim: Dictionary = link.data
		if victim.stopUntil > event.time and not victim.reactions.has(victim.get("reaction", "")):
			entry.tremor = link.get("tremorSprite", entry.sprite)
			entry.until = victim.stopUntil

## The room may supply its own hit picture through character settings.
func reaction_shown(id: String) -> void:
	for entry in _felt:
		if entry.event.targetId == id: entry.erase("tremor")

func _tell_screen():
	if _felt.is_empty() or not is_inside_tree(): return
	ScreenFeel.of(get_viewport()).take(self, _felt)
	_felt = []

## True when the skill itself says how a body flashes as this touches it, so the game's own flash stays away.
func flashes(event: Dictionary) -> bool:
	return plays_feel and (event.get("replaces", []).has("flash") or ScreenFeel.is_flash(event, skill.staging, combat))

## The guide line's word for the key that turns shakes and flashes down, "" when this skill has none or the game uses it.
func screen_hint() -> String:
	var staging: Dictionary = skill.staging
	var any: bool = combat.has("tremor") or (staging.get("shake", 0) > 0 and staging.get("shakeMs", 0) > 0) or staging.get("screenFlash", 0) > 0 \
		or (staging.get("flash", 0) > 0 and combat.get("flashStrength", 0) > 0) \
		or skill.get("feedbacks", []).any(func(piece: Dictionary) -> bool: return piece.kind in ["shake", "flash"])
	return "F2 흔들림 줄이기" if any and plays_feel and ScreenFeel.has_key() else ""

func _show_status(link: Dictionary):
	if link.data.statusShared or link.has("look") or not (link.sprite is Sprite2D or link.sprite is AnimatedSprite2D): return
	link.look = StatusLook.new()
	add_child(link.look)
	link.look.setup(link.sprite, link.data.statusBody)

## combat.warn: where the attack on show will land. It is part of the game, unlike the judgment lines.
func _show_warning():
	var shapes: Array = _core.warn_shapes()
	if shapes.is_empty() and _warn.is_empty(): return
	_warn = shapes
	queue_redraw()

func _warn_outline(shape: Dictionary) -> PackedVector2Array:
	var points := PackedVector2Array()
	if shape.kind == "circle":
		for i in 32: points.append(_core.vec(shape) + Vector2.from_angle(TAU * i / 32) * shape.radius)
	else:
		for corner in shape.corners: points.append(_core.vec(corner))
	for i in points.size():
		points[i] = to_local(_projectile_position.call(points[i]) if _projectile_position.is_valid() else points[i])
	return points

## combat.trail: copies of the character's picture stay where it was and fade.
func _leave_ghost(current):
	var trail = combat.get("trail")
	if not trail or not current or not is_instance_valid(_sprite) or not _sprite.is_visible_in_tree(): return
	var clock: int = current.clock
	if clock == current.get("ghostAt") or clock < trail.fromMs or clock >= mini(int(trail.toMs), _motion_ms) or (clock - int(trail.fromMs)) % TRAIL_EVERY_MS: return
	current.ghostAt = clock # Hitstop holds the clock, and the copy is left once.
	var ghost := Sprite2D.new()
	var picture: Node2D = _sprite.get_meta(&"workbench_parts", [_sprite])[0] # Of a snake its head.
	ScreenFeel.copy_picture(picture, ghost)
	ghost.material = _sprite.material
	ghost.top_level = true
	ghost.z_index = clampi(get_attacker_z_index() - 1, -4096, 4096)
	add_child(ghost)
	ghost.global_transform = picture.global_transform
	_ghosts.append({"sprite":ghost,"at":state.time})

func _fade_ghosts():
	for ghost in _ghosts:
		var left: float = 1.0 - (state.time - ghost.at) / TRAIL_MS
		ghost.sprite.modulate.a = 0.6 * maxf(0.0, left)
		if left <= 0.0: ghost.sprite.queue_free()
	_ghosts = _ghosts.filter(func(ghost): return state.time - ghost.at < TRAIL_MS)

func _feedback(current: Dictionary, events: Array):
	var fired: Dictionary = current.get_or_add("cues", {})
	var contact = null
	for event in events:
		if event.kind in ["hit", "block"]:
			contact = event
			current.lastContact = event
			break
	for event in events:
		if event.kind != "feedback": continue
		var piece: Dictionary = event.feedback
		if piece.kind == "sound": _play_sound(piece.sound, piece.volume)
		if piece.kind == "effect":
			_request_effect(piece.effect, piece.attach, Vector2(piece.offsetX, piece.offsetY), event, current, piece.scale, piece.flip)
	var body: String = delivery.get("bodyEffect", "")
	var is_picture := not _projectile_picture.is_empty()
	if is_picture: body = _projectile_picture
	if not body.is_empty():
		for event in events:
			if event.kind == "spawn":
				_request_effect(body, "projectile", Vector2.ZERO, event, current, 1.0, true, is_picture)
	for field in ["effects", "sounds"]:
		var refs: Array = skill.get(field, [])
		for i in refs.size():
			var key: String = field + str(i)
			var ref: Dictionary = refs[i]
			if field == "effects" and ref.at == "hit":
				for event in events:
					if event.kind in ["hit", "block"]:
						_place_effect(ref, event, current)
				continue
			if fired.has(key): continue
			var trigger = null
			if ref.at == "hit":
				trigger = contact
			elif current.clock >= 0 and current.animFrame >= (0 if ref.at == "start" else ref.frame):
				if ref.when == "hit":
					trigger = current.get("lastContact")
				else:
					trigger = contact if contact else _cue_point(current)
			if trigger == null: continue
			fired[key] = true
			if field == "effects":
				_place_effect(ref, trigger, current)
			else:
				_play_sound(ref.sound, ref.volume)

## Placement time follows the effect clock, which keeps running through hitstop.
func _place_effect(ref: Dictionary, event: Dictionary, current: Dictionary):
	var delay := int(ref.get("delayMs", 0))
	if delay <= 0: return _play_effect(ref, event, current)
	var at: int = state.time - 1 + delay
	var invocation := event.duplicate()
	invocation.time = at
	invocation.timeMs = at
	var i := _delayed_effects.size()
	while i > 0 and _delayed_effects[i - 1].at > at: i -= 1
	_delayed_effects.insert(i, {"at":at, "ref":ref, "event":invocation, "cast":current})

func _play_effect(ref: Dictionary, event: Dictionary, current: Dictionary):
	_request_effect(ref.effect, ref.attach, Vector2(ref.offsetX, ref.offsetY), event, current, ref.get("scale", 1.0), ref.get("flip", true))

func _cue_point(current: Dictionary) -> Dictionary:
	var origin := Vector2(state.x, state.y)
	var ground := origin
	if skill.get("anchors", {}).has("ground"):
		ground = _core.placed(origin, _core.anchor_at(skill.anchors.ground, current.animFrame), current.facing)
	if view == "side": ground.y = _core.rules.get("floorY", origin.y)
	var shot = current.shot
	return {"direction":_core.point(current.facing),"contact":null,"castId":current.id,"animFrame":current.animFrame,"time":state.time-1,
		"anchors":{"ground":_core.point(ground),"attacker":_core.point(origin),"target":null,"projectile":_core.point(_core.vec(shot)) if shot else null}}

func get_attacker_z_index() -> int:
	return _attacker.z_index

## combat.shotHeight floats a shot's picture in the views from above. The hit test stays on the floor.
func shot_height() -> float:
	return float(combat.get("shotHeight", 0)) if view == "top" else 0.0

## A fan or a shot at the mouse flies at an angle, so its picture turns with it. The rest keep the picture as drawn.
func turns_shots() -> bool:
	return combat.has("shots") or combat.get("aim") == "mouse"

func projectile_display_position(point: Vector2) -> Vector2:
	return (_projectile_position.call(point) if _projectile_position.is_valid() else point) - Vector2(0, shot_height())

func get_baked_anchor(attach: String, event: Dictionary, current: Dictionary):
	if attach == "weapon": return _weapon_anchor(current, true)
	if attach == "contact": return _core.vec(event.contact) if event.contact else null
	if event.time == state.time - 1 and event.anchors.get(attach): return _core.vec(event.anchors[attach])
	if attach == "attacker": return _core.vec(state)
	if attach == "projectile":
		var shot = _core.shot_of(current, event)
		return _core.vec(shot) if shot else null
	if attach == "target":
		var id = event.get("targetId")
		if _targets.has(id): return _core.vec(_targets[id].data)
	if attach == "ground" and skill.get("anchors", {}).has("ground"):
		return _core.vec(_cue_point(current).anchors.ground)
	var anchor = event.anchors.get(attach)
	return _core.vec(anchor) if anchor else null

func _request_effect(id: String, attach: String, offset: Vector2, event: Dictionary, current: Dictionary, scale := 1.0, flip := true, projectile_picture := false):
	var invocation := event
	if int(event.time) < state.time - 1:
		invocation = event.duplicate()
		invocation.time = state.time - 1
	var has_bake := _baked.request(id, attach, offset, invocation, current, scale, flip, projectile_picture)
	var anchor = get_baked_anchor(attach, event, current) if attach == "weapon" else event.contact if attach == "contact" else event.anchors.get(attach)
	if anchor == null:
		if not has_bake: _log_effect(id + ":" + attach, "이펙트 건너뜀 · %s · %s 기준점 없음" % [id, attach])
		return
	var position: Vector2 = _core.placed(anchor if anchor is Vector2 else _core.vec(anchor), offset, _core.vec(event.direction))
	if not has_bake: _log_effect(id, "구운 이펙트 없음 · " + id)
	effect_requested.emit(id, position, event)

func _held_weapon() -> Held:
	var equipped: Held
	var count := 0
	for node in _sprite.get_meta(&"workbench_held", []):
		if not is_instance_valid(node) or not node is Held or node._target != _sprite or not node.equipped():
			continue
		if node._weapon.is_visible_in_tree():
			return node
		equipped = node
		count += 1
	# A single weapon can still be waiting for this tick's picture.
	return equipped if count == 1 else null

func _weapon_anchor(current: Dictionary, report: bool) -> Vector2:
	if report and not is_instance_valid(_sprite):
		_log_effect("weapon:sprite", "무기 끝을 따라갈 스프라이트가 없어 공격자 자리에 붙입니다.")
	if int(current.clock) >= _motion_ms and current.has("weaponPoint"): return current.weaponPoint
	var fallback := Vector2(state.x, state.y)
	if not is_instance_valid(_sprite):
		current.weaponPoint = fallback
		return fallback
	var rect: Rect2
	var frame_count: int
	var flip_h: bool
	var flip_v: bool
	var entry := _motion
	if _attack_pose.is_valid():
		var pose: Dictionary = _attack_pose.call(skill.motion, current.facing)
		if pose.is_empty():
			current.weaponPoint = fallback
			return fallback
		rect = pose.rect
		frame_count = pose.frames
		flip_h = pose.flip
		entry = pose.get("entry", _motion)
		flip_v = _sprite.flip_v
	elif _sprite is Sprite2D:
		if _sprite.texture == null:
			current.weaponPoint = fallback
			return fallback
		rect = _sprite.get_rect()
		frame_count = _sprite.hframes * _sprite.vframes
		flip_h = _sprite.flip_h
		flip_v = _sprite.flip_v
	else:
		var sprite := _sprite as AnimatedSprite2D
		if sprite.sprite_frames == null or not sprite.sprite_frames.has_animation(sprite.animation):
			current.weaponPoint = fallback
			return fallback
		var texture := sprite.sprite_frames.get_frame_texture(sprite.animation, sprite.frame)
		if texture == null:
			current.weaponPoint = fallback
			return fallback
		var size := texture.get_size()
		frame_count = sprite.sprite_frames.get_frame_count(sprite.animation)
		rect = Rect2(sprite.offset - size * 0.5 if sprite.centered else sprite.offset, size)
		flip_h = sprite.flip_h
		flip_v = sprite.flip_v
	var held := _held_weapon()
	var equipped := held != null
	var tip = held.tip(entry, current.animFrame, rect.size) if equipped else _weapon_tip(entry, current.animFrame, rect.size, frame_count)
	if tip is Vector2: # A weapon in a moving mouth already has a world transform.
		current.weaponPoint = tip
		return tip
	if equipped and tip == null and report:
		_log_effect("weapon:tip", "든 무기의 끝이나 손 자리가 없어 공격자 자리에 붙입니다.")
	if tip == null:
		current.weaponPoint = fallback
		return fallback
	var x: float = rect.size.x - tip[0] - 0.5 if flip_h else tip[0] + 0.5
	var y: float = rect.size.y - tip[1] - 0.5 if flip_v else tip[1] + 0.5
	current.weaponPoint = _sprite.to_global(rect.position + Vector2(x, y))
	return current.weaponPoint

func _weapon_tip(entry: Dictionary, frame: int, size: Vector2, frame_count: int):
	if entry.get("frameWidth") != size.x or entry.get("frameHeight") != size.y or entry.get("frameCount") != frame_count: return null
	var rig: Variant = entry.get("partRig")
	if not rig is Dictionary or rig.get("version") != 1: return null
	var weapon: Variant = rig.get("weapon")
	var frames: Variant = rig.get("frames")
	if not weapon is Dictionary or not frames is Array or frames.size() != frame_count: return null
	var part_id: Variant = weapon.get("partId")
	var tip_id: Variant = weapon.get("tipId")
	if not part_id is String or not tip_id is String: return null
	for i in range(mini(frame, frames.size() - 1), -1, -1):
		if not frames[i] is Dictionary or not frames[i].get("parts") is Array: continue
		for part in frames[i].parts:
			if not part is Dictionary or part.get("id") != part_id or not part.get("tips") is Dictionary: continue
			var point: Variant = part.tips.get(tip_id)
			if point is Array and point.size() == 2 and _pixel_number(point[0], size.x) and _pixel_number(point[1], size.y): return point
	return null

func _pixel_number(value: Variant, limit: float) -> bool:
	return (value is int or value is float) and is_finite(value) and floor(value) == value and value >= 0 and value < limit

func _log_effect(key: String, message: String):
	if _reported_effects.has(key): return
	_reported_effects[key] = true
	print(message)

func _play_sound(id: String, volume: float):
	var heard: Dictionary = SoundBox.of(get_viewport()).next(id)
	if heard.is_empty():
		push_warning("소리 없음 · " + id)
		return
	var player := AudioStreamPlayer2D.new()
	add_child(player)
	player.global_position = _attacker.global_position
	player.stream = heard.stream
	player.pitch_scale = heard.pitch
	player.volume_db = linear_to_db(clampf(volume / 100.0, 0.0, 1.0))
	player.finished.connect(player.queue_free)
	player.play()
	sound_played.emit(id)

func anim_frame(time: float, times: Array) -> int:
	var edge := 0.0
	for i in times.size():
		edge += times[i]
		if time < edge: return i
	return times.size() - 1

func blocked(x: float, y: float, radius: float) -> bool:
	if terrain_mask == 0 and shot_test.is_valid(): return bool(shot_test.call(x, y, radius))
	return _terrain_blocked(x, y, radius)

func _terrain_blocked(x: float, y: float, radius: float) -> bool:
	if terrain_mask == 0: return false
	# Physics queries include touching edges. The map check requires overlap.
	_terrain_shape.size = Vector2.ONE * maxf(0.0001, 2 * radius - 0.0002)
	_terrain.shape = _terrain_shape
	_terrain.transform = Transform2D(0.0, Vector2(x, y))
	_terrain.collision_mask = terrain_mask
	var excluded: Array[RID] = []
	if _attacker is CollisionObject2D: excluded.append(_attacker.get_rid())
	for link in _targets.values():
		if link.node is CollisionObject2D: excluded.append(link.node.get_rid())
	_terrain.exclude = excluded
	return not get_world_2d().direct_space_state.intersect_shape(_terrain, 1).is_empty()

func _body_blocked(actor: Node2D, body: Dictionary, x: float, y: float, radius: float) -> bool:
	return _terrain_blocked(x, y, radius) or (body_test.is_valid() and body_test.call(actor, Vector2(body.x, body.y), Vector2(x, y)))

func move_body(body: Dictionary, dx: float, dy: float, radius: float):
	var actor: Node2D = _targets[body.id].node if body.has("id") else _attacker
	if not actor is CharacterBody2D:
		var steps := maxi(1, ceili(maxf(absf(dx), absf(dy)) / 2.0))
		for i in steps:
			if dx and not _body_blocked(actor, body, body.x + dx / steps, body.y, radius): body.x += dx / steps
			if dy and not _body_blocked(actor, body, body.x, body.y + dy / steps, radius): body.y += dy / steps
		actor.global_position = Vector2(body.x, body.y)
		_positions[actor] = actor.global_position
		return
	for axis in 2:
		var x := dx if axis == 0 else 0.0
		var y := dy if axis == 1 else 0.0
		var delta := Vector2(x, y)
		if x == 0.0 and y == 0.0: continue
		var collision: KinematicCollision2D = actor.move_and_collide(delta, false, 0.0)
		if collision:
			var travel: Vector2 = collision.get_travel()
			body.x += travel.x
			body.y += travel.y
			continue
		body.x += x
		body.y += y
	actor.global_position = Vector2(body.x, body.y)
	_positions[actor] = actor.global_position

func _sync_areas(shapes: Array):
	while _areas.size() < shapes.size():
		var area := Area2D.new()
		area.collision_layer = 0
		area.collision_mask = 0
		area.monitoring = false
		area.monitorable = false
		area.add_child(CollisionShape2D.new())
		add_child(area)
		_areas.append(area)
	for i in _areas.size():
		var area := _areas[i]
		var collision := area.get_child(0) as CollisionShape2D
		collision.set_deferred("disabled", i >= shapes.size())
		if i >= shapes.size(): continue
		var box: Dictionary = shapes[i]
		if box.kind == "circle":
			var shape := collision.shape as CircleShape2D
			if not shape:
				shape = CircleShape2D.new()
				collision.shape = shape
			shape.radius = box.radius
			area.global_position = Vector2(box.x, box.y)
			area.global_rotation = 0
		else:
			var a := Vector2(box.corners[0].x, box.corners[0].y)
			var b := Vector2(box.corners[1].x, box.corners[1].y)
			var d := Vector2(box.corners[3].x, box.corners[3].y)
			var shape := collision.shape as RectangleShape2D
			if not shape:
				shape = RectangleShape2D.new()
				collision.shape = shape
			shape.size = Vector2(a.distance_to(b), a.distance_to(d))
			area.global_position = (b+d)*0.5
			area.global_rotation = (b-a).angle()

func _draw():
	for shape in _warn:
		var outline := _warn_outline(shape)
		var glow := 0.25 + 0.1 * sin(state.time / 60.0)
		draw_colored_polygon(outline, Color(WARN_COLOR, glow))
		outline.append(outline[0])
		draw_polyline(outline, Color(WARN_COLOR, 0.8), 1.0)
	if not draw_judgment or not _core: return
	for box in state.get("attackShapes", []):
		Judgment.shape(self, box, "공격", Color.WHITE, 0.7, 9, true)
	for target in state.targets:
		if not target.has("facing"): continue
		for hurt in _core.hurt_shapes(target):
			Judgment.shape(self, hurt.shape, target.id + " · 맞는 범위", Color("d4d4d5"), 0.7, 9, true)
	if _debug_contact and state.time < _debug_time:
		Judgment.shape(self, _debug_contact.attackShape, "공격", Color.WHITE, 0.7, 9, true)
		Judgment.shape(self, _debug_contact.hurtShape, _debug_contact.targetId + " · 맞는 범위", Color("d4d4d5"), 0.7, 9, true)
		Judgment.cross_at(self, to_local(_core.vec(_debug_contact.contact)), 3, 0.7)
		Judgment.cross_at(self, to_local(_core.vec(_debug_contact.anchors.ground)), 3, 0.7)
	Judgment.cross_at(self, to_local(Vector2(state.x, state.y)), 3, 0.7)
