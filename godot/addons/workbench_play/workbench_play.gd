extends Node2D
## Add one runtime per attacker. Positions are global floor points in source pixels.
signal combat_event(event: Dictionary)
signal hit_received(target: Node2D, event: Dictionary)
signal attack_frame(motion: String, frame: int, facing: Vector2)
signal effect_requested(effect: String, position: Vector2, event: Dictionary)
signal sound_played(sound: String)

const Core = preload("combat.gd")
const Assets = preload("assets.gd")
const BakedEffects = preload("baked_effects.gd")
const Judgment = preload("judgment_draw.gd")
const PROJECTILE_PICTURE_API := 1
# M38: baked_effects.gd plays layers/ sheets with lasts and blend (m38-effect-layers.md 6-4); the app reads this marker.
const EFFECT_LAYER_API := 1
const DEFAULT_HURTBOX := {"x":-12,"y":-30,"width":24,"height":30}
# The idle motion by name: aixel keeps the name the person typed (대기). Same list as app/src/shared/motionUse.ts.
const IDLE_NAMES := ["idle", "대기", "서 있기", "서있기"]

@export_enum("side", "top") var view := "side"
@export_flags_2d_physics var terrain_mask := 1
@export var draw_judgment := false
var skill: Dictionary
var combat: Dictionary
var delivery: Dictionary
var durations: Array
var scene: Dictionary
var state: Dictionary

var _core
var _attacker: Node2D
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
var _debug_contact = null
var _debug_time := -1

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
	var data := Assets.read(skill_path)
	var definition: Dictionary = data.get("combat", {})
	var method: Dictionary = definition.get("delivery", {})
	if data.get("version") != 2 or not method.get("kind", "") in ["melee", "dash", "projectile", "area"]:
		push_error("Workbench Play에는 공격 방식이 지정된 v2 skill.json이 필요합니다.")
		return false
	var actor := Assets.read(character_asset)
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
	var rules := {"view":view,"hurtbox":options.get("hurtbox", DEFAULT_HURTBOX)}
	if options.has("floorY"): rules.floorY = options.floorY
	var item_damage := _item_damage(options.get("item"))
	if not item_damage.is_empty(): rules.itemDamage = item_damage
	if not Core.validate_host(self): return false
	_core = Core.new(self, rules)
	_attacker = attacker
	_targets.clear()
	_assets.clear()
	_positions = {attacker: position}
	_pending_aim = position + Vector2.RIGHT
	_pending_fire = false
	_budget = 0
	_debug_contact = null
	_baked.clear()
	_reported_effects.clear()
	_sync_areas([])
	return true

func add_target(id: String, actor: Node2D, character_asset: String, hp: int, options := {}) -> bool:
	if not _core or id.is_empty() or _targets.has(id) or actor == _attacker: return false
	var asset := Assets.read(character_asset)
	if asset.is_empty():
		push_error("맞는 범위를 읽을 캐릭터 asset.json이 없습니다: " + character_asset)
		return false
	var fps: float = options.get("fps", 10.0)
	var motion_fps: Dictionary = options.get("motionFps", {})
	var motions: Dictionary = asset.get("motions", {})
	var idle: String = options.get("motion", idle_motion(motions))
	_assets[id] = {"asset":asset,"fps":fps,"motionFps":motion_fps}
	var position := actor.global_position
	_positions[actor] = position
	var target := {"id":id,"x":position.x,"y":position.y,"hp":hp,"resistance":options.get("resistance", 0),
		"defense":options.get("defense", "normal"),"blockPercent":options.get("blockPercent", 0),
		"invincibleMs":options.get("invincibleMs", 0),"stunUntil":0,"stopUntil":0,"hits":0,"lastHit":-10000,
		"clock":0,"age":0,"motion":Assets.motion(asset, idle, motion_fps.get(idle, fps)),"reactions":{}}
	if options.has("facing"): target.initialFacing = options.facing
	var defaults: Variant = asset.get("reactions")
	var reactions: Dictionary = defaults.duplicate() if defaults is Dictionary else {}
	var overrides: Variant = options.get("reactions")
	if overrides is Dictionary: reactions.merge(overrides, true)
	for kind in reactions:
		var name = reactions[kind]
		if name is String:
			var motion := Assets.motion(asset, name, motion_fps.get(name, fps))
			if not motion.is_empty(): target.reactions[kind] = motion
	_targets[id] = {"node":actor,"data":target,"motion":idle}
	state.targets.append(target)
	return true

static func idle_motion(motions: Dictionary) -> String:
	for name in motions:
		if String(name).strip_edges().to_lower() in IDLE_NAMES: return name
	return "" if motions.is_empty() else motions.keys()[0]

func remove_target(id: String):
	if not _targets.has(id): return
	var link: Dictionary = _targets[id]
	state.targets.erase(link.data)
	_positions.erase(link.node)
	_assets.erase(id)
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

func can_act(id := "") -> bool:
	if not _core: return false
	if id.is_empty():
		return state.time >= state.stopUntil and (state.casts.is_empty() or state.casts.back().ready)
	if not _targets.has(id): return false
	var target: Dictionary = _targets[id].data
	return target.hp > 0 and state.time >= maxi(target.stunUntil, target.stopUntil)

func cast(aim: Vector2) -> bool:
	if _pending_fire or not can_act(): return false
	_pending_aim = aim
	_pending_fire = true
	return true

func _physics_process(delta: float):
	if not _core or not is_instance_valid(_attacker): return
	_budget += delta * 1000.0
	var steps := int(_budget)
	_budget -= steps
	for i in steps:
		_step({"aimX":_pending_aim.x,"aimY":_pending_aim.y,"dx":0,"dy":0,"fire":_pending_fire})
		_pending_fire = false
	_sync_areas(state.get("attackShapes", []))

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
	for entry in state.get("pendingFeedback", []):
		if entry.at == state.time and casts.all(func(c): return c.id != entry.cast.id): casts.append(entry.cast)
	var active_casts := casts.filter(func(cast): return not cast.done)
	_core.step(input)
	var current = state.casts.back() if not state.casts.is_empty() else null
	if current and not is_same(last, current): casts.append(current)
	var events: Array = state.events
	state.events = []
	for event in events:
		if event.contact and event.kind != "feedback":
			_debug_contact = event
			_debug_time = state.time + 180
		var id = event.targetId
		if event.kind in ["hit", "block", "invincible"] and _targets.has(id):
			hit_received.emit(_targets[id].node, event)
		combat_event.emit(event)
	for cast_state in casts:
		var related := events.filter(func(event): return event.castId == cast_state.id)
		if not cast_state.done or not related.is_empty() or is_same(cast_state, current):
			_feedback(cast_state, related)
		if cast_state.done and (active_casts.any(func(cast): return is_same(cast, cast_state)) or is_same(cast_state, current) and not is_same(last, current)):
			var end_effect: String = delivery.get("endEffect", "")
			if not end_effect.is_empty():
				var point := _cue_point(cast_state)
				point.contact = point.anchors.projectile if cast_state.shot else cast_state.get("lastContact", {}).get("contact", point.anchors.attacker)
				_request_effect(end_effect, "contact", Vector2.ZERO, point, cast_state)
	if current and (not is_same(last, current) or old_frame != current.animFrame):
		attack_frame.emit(skill.motion, current.animFrame, current.facing)
	_baked.step(self, _core, state.time - 1, events)
	if draw_judgment: queue_redraw()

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
						_request_effect(ref.effect, ref.attach, Vector2(ref.offsetX, ref.offsetY), event, current, ref.get("scale", 1.0), ref.get("flip", true))
				continue
			if fired.has(key): continue
			var trigger = null
			if ref.at == "hit":
				trigger = contact
			elif current.animFrame >= (0 if ref.at == "start" else ref.frame):
				if ref.when == "hit":
					trigger = current.get("lastContact")
				else:
					trigger = contact if contact else _cue_point(current)
			if trigger == null: continue
			fired[key] = true
			if field == "effects":
				_request_effect(ref.effect, ref.attach, Vector2(ref.offsetX, ref.offsetY), trigger, current, ref.get("scale", 1.0), ref.get("flip", true))
			else:
				_play_sound(ref.sound, ref.volume)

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

func get_baked_anchor(attach: String, event: Dictionary, current: Dictionary):
	if attach == "contact": return _core.vec(event.contact) if event.contact else null
	if event.time == state.time - 1 and event.anchors.get(attach): return _core.vec(event.anchors[attach])
	if attach == "attacker": return _core.vec(state)
	if attach == "projectile": return _core.vec(current.shot) if current.shot else null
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
	var anchor = event.contact if attach == "contact" else event.anchors.get(attach)
	if not anchor:
		if not has_bake: _log_effect(id + ":" + attach, "이펙트 건너뜀 · %s · %s 기준점 없음" % [id, attach])
		return
	var position: Vector2 = _core.placed(_core.vec(anchor), offset, _core.vec(event.direction))
	if not has_bake: _log_effect(id, "구운 이펙트 없음 · " + id)
	effect_requested.emit(id, position, event)

func _log_effect(key: String, message: String):
	if _reported_effects.has(key): return
	_reported_effects[key] = true
	print(message)

func _play_sound(id: String, volume: float):
	var stream := Assets.sound(id)
	if not stream:
		push_warning("소리 없음 · " + id)
		return
	var player := AudioStreamPlayer2D.new()
	add_child(player)
	player.global_position = _attacker.global_position
	player.stream = stream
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

func move_body(body: Dictionary, dx: float, dy: float, radius: float):
	var actor: Node2D = _targets[body.id].node if body.has("id") else _attacker
	if not actor is CharacterBody2D:
		var steps := maxi(1, ceili(maxf(absf(dx), absf(dy)) / 2.0))
		for i in steps:
			if dx and not blocked(body.x + dx / steps, body.y, radius): body.x += dx / steps
			if dy and not blocked(body.x, body.y + dy / steps, radius): body.y += dy / steps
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
