extends RefCounted
# The 1 ms combat clock. The scene owns movement and calls this from both play and checks.
const HIT_MS_API := 1
const LAUNCH_API := 2
const NEAR_MISS_API := 1 # Tests near misses against the player hurt shape.
## A cast's first shot has the cast's own number; the others are this much apart, so no two share one.
const SHOT_IDS := 1000000
const Status = preload("status.gd")
var runtime
var rules: Dictionary

## A combat host holds the active skill, scene and mutable simulation state.
## It resolves animation frames and applies movement/collision in its own coordinate system.
static func validate_host(host: Object) -> bool:
	if not is_instance_valid(host):
		push_error("Combat requires a host.")
		return false
	for field in ["skill", "combat", "delivery", "scene", "state"]:
		if not host.get(field) is Dictionary:
			push_error("Combat host requires a Dictionary field: " + field)
			return false
	if not host.get("durations") is Array:
		push_error("Combat host requires an Array field: durations")
		return false
	for method in ["anim_frame", "blocked", "move_body"]:
		if not host.has_method(method):
			push_error("Combat host requires a method: " + method)
			return false
	return true

func _init(owner, config: Dictionary):
	runtime = owner
	rules = config

func vec(p: Dictionary) -> Vector2:
	return Vector2(p.x, p.y)

func point(p: Vector2) -> Dictionary:
	return {"x":p.x,"y":p.y}

static func flight(launch: Dictionary, velocity: Vector2, id: String, chain := {}) -> Dictionary:
	if chain.is_empty():
		chain = {"count": 0, "seen": {id: true}}
	return {"velocity": velocity, "left": float(launch.ms), "launch": launch, "chain": chain}

## The whole chain shares its count. Two bodies that travel together cannot keep hitting each other.
## old: the flight this one replaces. The last direct hit still returns after another body bumps it.
static func transfer(f: Dictionary, id: String, old := {}) -> Dictionary:
	var hit: Dictionary = f.launch.hit
	f.chain.count += 1
	f.chain.seen[id] = true
	var next := flight(f.launch, f.velocity * (hit["pass"] / 100.0), id, f.chain)
	if old.has("primary") and f.launch.get("again", {}).get("returning") == "last":
		next.primary = true
	return next

## The last direct hit takes over even if the previous one is already on its way back.
## A transferred flight shares the chain, not the right to return.
static func select_return(f: Dictionary, targets: Array) -> void:
	if f.launch.get("wall") != "return" or f.launch.get("again", {}).get("returning") != "last" or f.chain.count > 0:
		return
	for target in targets:
		var old: Dictionary = target.get("flight", {})
		if old.erase("primary"):
			old.erase("miss")
	f.primary = true

static func rebound(f: Dictionary, to_hero: Vector2, wall_x: bool, wall_y: bool) -> void:
	if f.launch.wall == "stop":
		f.left = 0
		return
	if f.launch.wall == "return" and to_hero != Vector2.ZERO and (f.has("primary") or f.launch.get("again", {}).get("returning") != "last"):
		f.miss = f.launch.get("again", {}).get("missHurts", 0)
		f.velocity = to_hero.normalized() * f.velocity.length()
		return
	# At a diagonal corner neither axis alone may be blocked.
	if wall_x or not wall_y: f.velocity.x *= -1
	if wall_y or not wall_x: f.velocity.y *= -1

func direction(x: float, y: float, fallback := Vector2.RIGHT) -> Vector2:
	return Vector2(x, y).normalized() if x or y else fallback

func placed(origin: Vector2, local: Vector2, facing: Vector2) -> Vector2:
	if rules.view == "side": return origin + Vector2(local.x * facing.x, local.y)
	return origin + facing * local.x + Vector2(-facing.y, facing.x) * local.y

func rect(box: Dictionary, origin: Vector2, facing: Vector2, center_y = false) -> Dictionary:
	var x: float = box.x
	var y: float = -box.height / 2.0 if center_y else box.y
	var corners: Array = []
	# From above a box with `turn: false` lies as it is on the screen, whichever way its owner looks.
	if rules.view != "side" and box.get("turn") == false: facing = Vector2.RIGHT
	for offset in [Vector2(x,y), Vector2(x+box.width,y), Vector2(x+box.width,y+box.height), Vector2(x,y+box.height)]:
		corners.append(point(placed(origin, offset, facing)))
	return {"kind":"rect","corners":corners}

func contact(a: Dictionary, b: Dictionary):
	var bc: Array = b.corners.map(vec)
	if a.kind == "circle":
		var base: Vector2 = bc[0]
		var px: Vector2 = bc[1] - base
		var py: Vector2 = bc[3] - base
		var delta: Vector2 = vec(a) - base
		var closest := base + px * clampf(delta.dot(px) / px.length_squared(), 0, 1) + py * clampf(delta.dot(py) / py.length_squared(), 0, 1)
		return point(closest) if closest.distance_squared_to(vec(a)) < a.radius * a.radius - 0.00000001 else null
	var ac: Array = a.corners.map(vec)
	for corners in [ac, bc]:
		for i in 4:
			var edge: Vector2 = corners[(i + 1) % 4] - corners[i]
			var axis := Vector2(-edge.y, edge.x)
			var ap := ac.map(func(p): return axis.dot(p))
			var bp := bc.map(func(p): return axis.dot(p))
			if minf(ap.max(), bp.max()) - maxf(ap.min(), bp.min()) <= 0.00000001: return null
	var polygon := ac
	var winding := signf((bc[1] - bc[0]).cross(bc[3] - bc[0]))
	for i in 4:
		var base: Vector2 = bc[i]
		var edge: Vector2 = bc[(i + 1) % 4] - base
		var clipped: Array = []
		for j in polygon.size():
			var p: Vector2 = polygon[j]
			var q: Vector2 = polygon[(j + 1) % polygon.size()]
			var dp := edge.cross(p - base) * winding
			var dq := edge.cross(q - base) * winding
			if dp >= 0: clipped.append(p)
			if (dp >= 0) != (dq >= 0): clipped.append(p.lerp(q, dp / (dp - dq)))
		polygon = clipped
	if polygon.is_empty(): return null
	var origin: Vector2 = polygon[0]
	var sum := Vector2.ZERO
	var area := 0.0
	for i in polygon.size():
		var p: Vector2 = polygon[i] - origin
		var q: Vector2 = polygon[(i + 1) % polygon.size()] - origin
		var weight := p.cross(q)
		area += weight
		sum += (p + q) * weight
	return point(origin + sum / (3 * area)) if absf(area) > 0.00000001 else null

func anchor_at(keys: Array, frame: int) -> Vector2:
	var result := Vector2.ZERO
	for key in keys:
		if key.frame > frame: break
		result = vec(key)
	return result

func log_event(cast: Dictionary, kind: String, label: String, extra := {}, target = null, anchor := "", from = null):
	var s: Dictionary = runtime.state
	var skill: Dictionary = runtime.skill
	var attacker := vec(s)
	var shot = from if from else cast.shot
	var projectile = point(vec(shot)) if shot else null
	var hit = extra.get("contact")
	var position = hit if hit else point(vec(target)) if target else projectile if projectile else point(attacker)
	var names: Dictionary = skill.get("anchors", {})
	var anchors := {}
	for name in names:
		anchors[name] = point(placed(attacker, anchor_at(names[name], cast.animFrame), cast.facing))
	var ground: Dictionary = anchors.get(anchor, anchors.get("ground", hit if hit else point(attacker)))
	anchors.merge({"attacker":point(attacker),"target":point(vec(target)) if target else null,"projectile":projectile}, true)
	anchors.ground = {"x":ground.x,"y":rules.get("floorY", attacker.y)} if rules.view == "side" else ground
	s.eventSeq = s.get("eventSeq", 0) + 1
	var e := {"time":s.time,"timeMs":s.time,"seq":s.eventSeq,"frame":null,"animFrame":cast.animFrame,"kind":kind,"label":label,
		"castId":cast.id,"attackerId":"attacker","attackId":from.id if from else cast.id,"skillId":skill.id,"group":null,"targetId":target.id if target else null,
		"x":position.x,"y":position.y,"view":rules.view,"direction":point(cast.facing),"anchors":anchors,"contact":null,
		"attackShape":null,"hurtShape":null,"attackShapeId":null,"hurtShapeId":null,"hpBefore":null,"hpAfter":null}
	if target: e.target = target.id
	e.merge(extra, true)
	s.events.append(e)
	if skill.version != 2: return
	for piece in skill.get("feedbacks", []):
		if piece.trigger.kind != kind or (kind == "motion" and piece.trigger.id != e.motionId): continue
		s.get_or_add("pendingFeedback", []).append({"at":s.time + int(piece.delayMs),"source":e,"piece":piece,"cast":cast})

func execute_feedback(targets: Array, before_clocks: bool):
	var s: Dictionary = runtime.state
	if not s.has("pendingFeedback"): return
	var waiting := []
	for entry in s.pendingFeedback:
		if entry.at > s.time:
			waiting.append(entry)
			continue
		var piece: Dictionary = entry.piece
		var source: Dictionary = entry.source
		if piece.kind == "hitstop" and piece.ms > 0:
			var start: int = s.time - (1 if before_clocks else 0)
			var end: int = start + int(piece.ms)
			if piece.target != "target": s.stopUntil = maxi(s.stopUntil, end)
			if piece.target != "attacker":
				for t in targets:
					if t.id != source.targetId: continue
					var previous := maxi(start, t.stopUntil)
					t.stopUntil = maxi(t.stopUntil, end)
					if t.stunUntil > s.time: t.stunUntil += t.stopUntil - previous
					break
		var e := source.duplicate()
		s.eventSeq += 1
		e.merge({"seq":s.eventSeq,"time":s.time,"timeMs":s.time,"kind":"feedback","label":piece.id,"feedback":piece,"causeSeq":source.seq,
			"hpBefore":null,"hpAfter":null,"attackShape":null,"hurtShape":null,"attackShapeId":null,"hurtShapeId":null}, true)
		for key in ["damage", "replaces", "motionId"]: e.erase(key)
		s.events.append(e)
	s.pendingFeedback = waiting

func _drop_status(t: Dictionary):
	if Status.current(t.statusBody).is_empty(): return
	Status.end(t.statusBody, t.statusBody.clock)
	log_event(t.statusCast, "status-end", t.id + " · 상태 끝", {}, t)

## The status of a target no fight looks after (add_target's `status`): its time, its damage and its end.
func _step_status(t: Dictionary):
	var body: Dictionary = t.statusBody
	body.clock = runtime.state.time
	if not body.has("status"): return
	var done := Status.step(body, body.clock)
	if done.damage > 0 and t.hp > 0:
		var before: int = t.hp
		t.hp = maxi(0, before - done.damage)
		log_event(t.statusCast, "status-damage", "%s · 상태 피해 −%d" % [t.id, before - t.hp], {"hpBefore":before,"hpAfter":t.hp,"damage":before - t.hp}, t)
		if t.hp == 0 and not t.has("flight"):
			t.reaction = "death"
			t.age = 0
			log_event(t.statusCast, "kill", t.id + " · 사망", {"hpBefore":0,"hpAfter":0,"damage":0,"causeSeq":runtime.state.eventSeq}, t)
	if done.ends or t.hp == 0: _drop_status(t)

## The shot an event tells about; the cast's last one for the rest.
func shot_of(cast: Dictionary, event: Dictionary):
	for shot in cast.shots:
		if shot.id == event.get("attackId"): return shot
	return cast.shot

func finish(cast: Dictionary):
	cast.done = true
	if not cast.hit and not is_roll(runtime.skill, runtime.delivery): log_event(cast, "miss", "빗나감")

## A dash with no hit box only moves, so it has nobody to miss.
static func is_roll(skill: Dictionary, delivery: Dictionary) -> bool:
	return delivery.kind == "dash" and skill.get("hitboxes", [1] if skill.has("hitbox") else []).is_empty()

## Whether an attack comes from the side this target looks to: a shot from where it flies in, the rest from the attacker.
func from_front(shot, t: Dictionary) -> bool:
	var from := vec(runtime.state) - vec(t)
	if shot and shot.kind == "projectile": from = -Vector2(shot.vx, shot.vy)
	return (from.x * t.facing.x if rules.view == "side" else from.dot(t.facing)) >= 0.0

## How long the attacker stands on its first frame before the motion begins (a warning that starts below 0).
static func lead_ms(definition: Dictionary) -> int:
	return maxi(0, -int(definition.get("warn", {}).get("fromMs", 0)))

## The shots of one cast; anything but a projectile makes one.
static func shots_of(definition: Dictionary, delivery: Dictionary) -> Dictionary:
	var shots: Dictionary = definition.get("shots", {}) if delivery.kind == "projectile" else {}
	return {"count":int(shots.get("count", 1)),"spreadDeg":float(shots.get("spreadDeg", 0)),"gapMs":int(shots.get("gapMs", 0))}

## How far shot `index` turns from where the cast aims, in degrees. A full circle keeps the first and last apart.
static func shot_angle(index: int, shots: Dictionary) -> float:
	if shots.count < 2: return 0.0
	if shots.spreadDeg == 360.0: return index * 360.0 / shots.count - 180.0
	return (index / float(shots.count - 1) - 0.5) * shots.spreadDeg

func _until(frame: int) -> int:
	return runtime.durations.slice(0, frame).reduce(func(sum, ms): return sum + ms, 0)

## Where shot `index` of a cast starts and which way it goes, in the frame it leaves in.
func shot_start(cast: Dictionary, frame: int, index: int) -> Dictionary:
	var s := vec(runtime.state)
	var d: Dictionary = runtime.delivery
	var side: bool = rules.view == "side"
	var mouse: bool = runtime.combat.get("aim") == "mouse"
	var at: Vector2 = vec(cast.aim) if d.kind == "area" else s
	var name = d.get("origin")
	var keys: Dictionary = runtime.skill.get("anchors", {})
	if name and keys.has(name): at = placed(s, anchor_at(keys[name], frame), cast.facing)
	var first = cast.get("way")
	if first == null:
		var to := Vector2(cast.aim.x - at.x, 0.0 if side and not mouse else cast.aim.y - at.y)
		# An aim between the body and the place shots leave from must not turn the shot back.
		first = cast.facing if to.dot(vec(cast.aim) - s) <= 0.0 else direction(to.x, to.y, cast.facing)
	var turn := deg_to_rad(shot_angle(index, shots_of(runtime.combat, d))) * (-1.0 if side and cast.facing.x < 0 else 1.0)
	return {"at":at,"way":first.rotated(turn) if turn else first,"first":first}

## What the attack on show will reach, while its warning lasts: the boxes, the way each shot flies, or the ground it covers.
func warn_shapes() -> Array:
	var s: Dictionary = runtime.state
	var c: Dictionary = runtime.combat
	var d: Dictionary = runtime.delivery
	var skill: Dictionary = runtime.skill
	var warn = c.get("warn")
	if not warn or s.casts.is_empty(): return []
	var cast: Dictionary = s.casts.back()
	if cast.clock < warn.fromMs or cast.clock >= mini(int(warn.toMs), _until(runtime.durations.size())): return []
	var start := _until(skill.activeStart)
	var shapes := []
	if d.kind in ["dash", "melee"]:
		var moved := func(at: int) -> float: return c.dashDistance * clampf((at - start) / float(c.dashMs), 0.0, 1.0) if d.kind == "dash" else 0.0
		for entry in skill.get("hitboxes", []):
			var near: float = moved.call(maxi(start, _until(entry.from))) - moved.call(cast.clock)
			var end := mini(_until(skill.activeEnd + 1), _until(entry.to + 1))
			if entry.has("hitMs"): end = mini(end, _until(entry.from) + int(entry.hitMs))
			var far: float = moved.call(end - 1) - moved.call(cast.clock)
			var box: Dictionary = entry.box
			var origin := vec(s)
			if rules.has("attackBoxY"): origin.y += rules.attackBoxY.call(skill.get("motion", ""), box)
			shapes.append(rect({"x":box.x + near,"y":box.y,"width":box.width + far - near,"height":box.height}, origin, cast.facing))
		return shapes
	var shots := shots_of(c, d)
	var reach: float = d.speed * d.lifetimeMs / 1000.0
	var step := maxf(4.0, d.radius)
	for i in shots.count:
		var shot := shot_start(cast, runtime.anim_frame(start + i * shots.gapMs, runtime.durations), i)
		var at: Vector2 = shot.at
		var way: Vector2 = shot.way
		if d.kind == "area":
			shapes.append({"kind":"circle","x":at.x,"y":at.y,"radius":d.radius})
			continue
		var length := 0.0
		while length < reach and not runtime.blocked(at.x + way.x * length, at.y + way.y * length, d.radius): length += step
		var across: Vector2 = way.orthogonal() * d.radius
		var from: Vector2 = at - way * d.radius
		var to: Vector2 = at + way * (minf(length, reach) + d.radius)
		shapes.append({"kind":"rect","corners":[from + across, to + across, to - across, from - across].map(point)})
	return shapes

func hurt_shapes(t: Dictionary) -> Array:
	if t.has("hurtboxes"): return t.hurtboxes.map(func(b): return {"id":b.id,"shape":rect(b.box, vec(t), t.facing)})
	var reaction = t.get("reactions", rules.get("reactions", {})).get(t.get("reaction", ""))
	var motion = reaction if reaction else t.get("motion", rules.get("idle"))
	var source: Array
	var registered: bool = motion and motion.has("hurtboxes")
	if registered:
		var duration: float = motion.durations.reduce(func(sum, ms): return sum + ms, 0)
		var age: float = t.age if reaction else t.clock
		var frame: int = t.get("motionFrame", -1) if not reaction else -1
		if frame < 0:
			frame = runtime.anim_frame(fmod(age, duration) if motion.get("loop", not reaction) else age, motion.durations)
		source = motion.hurtboxes.filter(func(b): return b.from <= frame and frame <= b.to)
	else:
		source = [{"id":"default-side","box":rules.hurtbox}] if rules.view == "side" else [{"id":"default-top","box":{"x":-8,"y":-8,"width":16,"height":16}}]
	var offset: Callable = rules.get("hurtBoxY", {}).get(t.get("id"), Callable())
	return source.map(func(b):
		var origin := vec(t)
		if registered and offset.is_valid(): origin.y += offset.call(b.box)
		return {"id":b.id,"shape":rect(b.box, origin, t.facing)})

func object_hit_groups(skill: Dictionary, age: int, lifetime: int) -> Array:
	if skill.version != 2 or not skill.has("hits"): return [1]
	var groups := []
	for hit in skill.hits:
		if age >= hit.get("fromAgeMs", 0) and age < hit.get("toAgeMs", lifetime): groups.append(hit.group)
	groups.sort()
	return groups

func apply_group(cast: Dictionary, group: int, attacks: Array, victims: Array, shot = null) -> bool:
	var s: Dictionary = runtime.state
	var c: Dictionary = runtime.combat
	var d: Dictionary = runtime.delivery
	var skill: Dictionary = runtime.skill
	var contacts: Dictionary = shot.contacts if shot else cast.contacts
	var amount: float = skill.damage
	if skill.version == 2:
		for hit in skill.get("hits", []):
			if hit.group != group: continue
			amount = hit.get("damage", amount)
			break
	if rules.has("itemDamage"):
		var modifier: Dictionary = rules.itemDamage
		amount = maxf(0, roundf(amount * modifier.multiply + modifier.add))
	for attack in attacks:
		for victim in victims:
			var t: Dictionary = victim.target
			if t.hp <= 0: continue
			var whole: String = t.get("body", t.id) # One hit counts once for a body and the hands on it.
			var key: String = str(group) + ":" + whole
			var prior = shot.hits.get(whole, 0) if shot else 0
			var legacy_multi = shot and skill.version == 1 and d.maxHits > 1
			if contacts.has(key) and (not legacy_multi or prior >= d.maxHits or s.time - contacts[key] < d.intervalMs): continue
			for hurt in victim.shapes:
				var hit = contact(attack.shape, hurt.shape)
				if rules.has("nearMiss") and t.id == "player":
					rules.nearMiss.call(shot.id if shot else cast.id, attack.shape, hurt.shape, hit != null)
				if not hit: continue
				contacts[key] = s.time
				if shot: shot.hits[whole] = prior + 1
				var invincible = t.defense == "invincible" and s.time < t.invincibleMs
				var block: bool = t.defense == "block" and from_front(shot, t)
				var hp: int = t.hp
				var kind: String = "invincible" if invincible else "block" if block else "hit"
				var rate: float = 1.0 - t.blockPercent / 100.0 if block else 1.0
				var damage := 0 if invincible or rate == 0.0 else roundi(minf(hp, amount * rate))
				t.hp = maxi(0, hp - damage)
				var replaces: Array = []
				if not invincible and skill.version == 2:
					for piece in skill.get("feedbacks", []):
						if piece.kind == "effect" or replaces.has(piece.kind): continue
						if piece.trigger.kind == kind or (t.hp == 0 and piece.trigger.kind == "kill"): replaces.append(piece.kind)
					replaces.sort()
				var info := {"contact":hit,"group":group,"attackShape":attack.shape,"hurtShape":hurt.shape,
					"attackShapeId":attack.id,"hurtShapeId":hurt.id,"hpBefore":hp,"hpAfter":t.hp,"damage":hp-t.hp}
				var launches: bool = kind == "hit" and c.has("launch") and t.resistance < 100
				var contact_info := info.duplicate()
				var way := Vector2.ZERO
				if launches:
					way = direction(t.x - s.x, 0 if rules.view == "side" else t.y - s.y, cast.facing)
					if c.launch.to == "up": way = Vector2.UP
					if c.launch.to == "keys" and cast.launch_keys != Vector2.ZERO: way = cast.launch_keys
					if t.has("roomLaunch"): contact_info.launchWay = point(way)
				if not replaces.is_empty(): contact_info.replaces = replaces
				log_event(cast, kind, "%s · %s −%s" % [t.id, "무적" if invincible else "방어" if block else "명중", info.damage], contact_info, t, "", shot)
				var contact_seq: int = s.eventSeq
				t.hits += 1
				t.lastHit = s.time
				if not invincible:
					cast.hit = true
					if not replaces.has("hitstop"):
						if c.hitstopTarget != "attacker": t.stopUntil = maxi(t.stopUntil, s.time + skill.staging.hitstop)
						if c.hitstopTarget != "target": s.stopUntil = maxi(s.stopUntil, s.time + skill.staging.hitstop)
					var stun_start: int = maxi(s.time, t.stopUntil) if skill.version == 2 else t.stopUntil
					t.stunUntil = maxi(t.stunUntil, stun_start + c.stunMs)
					if t.hp > 0 and kind == "hit" and rules.has("status") and (not t.has("takesStatus") or t.takesStatus.call()):
						t.statusCast = cast
						Status.put(t.statusBody, rules.status, t.statusBody.clock)
						log_event(cast, "status", t.id + " · 상태 걸림", {}, t, "", shot)
					# A body that stands still keeps the cut it is in.
					if t.hp == 0 or not Status.stops(t.statusBody):
						t.reaction = "death" if t.hp == 0 and not launches else c.reaction
						t.age = 0
					var away := direction(t.x - s.x, 0 if rules.view == "side" else t.y - s.y, cast.facing)
					var force: float = skill.staging.knockback * (1 - t.resistance / 100.0) * (1 if c.knockDirection == "away" else -1)
					if launches:
						t.erase("knock")
						if not t.has("roomLaunch"):
							var floor_y: float = t.get("flight", {}).get("floor", t.y)
							t.flight = flight(c.launch, way * c.launch.speed, t.id)
							select_return(t.flight, s.targets)
							t.flight.merge({"cast":cast,"cause":contact_seq,"floor":floor_y})
					else:
						t.knock = {"age":0,"wall":false,"delta":away*force,"cast":cast}
					if t.hp == 0 and not t.has("flight"):
						info = info.duplicate()
						info.merge({"hpBefore":0,"damage":0,"causeSeq":contact_seq}, true)
						log_event(cast, "kill", t.id + " · 사망", info, t, "", shot)
						_drop_status(t)
				if d.kind == "projectile" and not d.pierce: return true
				break
	return false

## The practice arena uses 8 px bodies and the default 16 px side room gravity.
## In a room the fight moves a single body shared by all skills instead.
func _step_flight(t: Dictionary, targets: Array) -> void:
	var f: Dictionary = t.flight
	var hit: Dictionary = f.launch.hit
	var side: bool = rules.view == "side"
	f.left -= 1
	if side:
		f.velocity.y += 0.65
	var dx: float = f.velocity.x / 1000.0
	var dy: float = f.velocity.y / 1000.0
	if side and t.y + dy >= f.floor:
		dy = f.floor - t.y
		f.velocity.y = 0
		if f.launch.to == "up" or f.velocity.x == 0: f.left = 0
	var x: float = t.x + dx
	var y: float = t.y + dy
	runtime.move_body(t, dx, dy, 8)
	var wall_x := absf(t.x - x) > 0.0000001
	var wall_y := absf(t.y - y) > 0.0000001
	if wall_x or wall_y:
		rebound(f, vec(runtime.state) - vec(t), wall_x, wall_y)
		log_event(f.cast, "wall", "벽/소품", {}, t)
	for other in targets:
		if f.chain.count >= hit.most: break
		if other.hp <= 0 or f.chain.seen.has(other.id) or other.defense == "invincible" and runtime.state.time < other.invincibleMs: continue
		if (other.x - t.x) ** 2 + (other.y - t.y) ** 2 > 256: continue
		var next := transfer(f, other.id, other.get("flight", {}))
		var before: int = other.hp
		other.hp = maxi(0, before - int(hit.damage))
		other.hits += 1
		other.lastHit = runtime.state.time
		log_event(f.cast, "hit", other.id + " · 충돌", {"hpBefore":before,"hpAfter":other.hp,"damage":before-other.hp}, other)
		if hit["pass"] > 0 and other.resistance < 100:
			other.erase("knock")
			other.flight = next.merged({"cast":f.cast,"cause":runtime.state.eventSeq,"floor":other.y})
		if other.hp == 0 and not other.has("flight"):
			_kill(other, f.cast, runtime.state.eventSeq)
	if f.left > 0: return
	t.erase("flight")
	if t.hp == 0:
		_kill(t, f.cast, f.cause)

func _kill(t: Dictionary, cast: Dictionary, cause: int) -> void:
	t.reaction = "death"
	t.age = 0
	log_event(cast, "kill", t.id + " · 사망", {"hpBefore":0,"hpAfter":0,"damage":0,"causeSeq":cause}, t)
	_drop_status(t)

func step(input: Dictionary):
	var s: Dictionary = runtime.state
	var scene: Dictionary = runtime.scene
	var skill: Dictionary = runtime.skill
	var c: Dictionary = runtime.combat
	var d: Dictionary = runtime.delivery
	var times: Array = runtime.durations
	var time: int = s.time
	var side: bool = rules.view == "side"
	var direct: bool = d.kind in ["dash", "melee"]
	var total: int = times.reduce(func(sum, ms): return sum + ms, 0)
	var start: int = times.slice(0, skill.activeStart).reduce(func(sum, ms): return sum + ms, 0)
	var end: int = times.slice(0, skill.activeEnd+1).reduce(func(sum, ms): return sum + ms, 0)
	var shots := shots_of(c, d)
	var length := maxi(total, start + (shots.count - 1) * shots.gapMs)
	var casts: Array = s.casts
	var targets: Array = s.targets.duplicate()
	targets.sort_custom(func(a,b): return a.id < b.id)
	execute_feedback(targets, true)
	for t in targets:
		if not t.has("facing"):
			t.facing = direction(scene.attacker.x-t.x, 0 if side else scene.attacker.y-t.y) if not t.has("initialFacing") else direction(t.initialFacing.x, 0 if side else t.initialFacing.y)
		if not t.has("statusBody"): t.statusBody = Status.new_body(t.get("stopLimited", false))
		if not t.get("statusShared", false): _step_status(t)
		if time == 0 or time <= t.stopUntil: continue
		if Status.paced(t.statusBody, t):
			t.clock += 1
			if t.has("reaction"): t.age += 1
		if t.hp > 0 and time >= t.stunUntil and not Status.stops(t.statusBody): t.erase("reaction")
		if t.has("flight"):
			_step_flight(t, targets)
			continue
		var k = t.get("knock")
		if not k or k.age >= c.knockMs: continue
		var a: float = k.age / float(c.knockMs)
		var b: float = (k.age+1) / float(c.knockMs)
		var fraction: float = pow(1-a,3)-pow(1-b,3) if c.knockEase == "out" else b-a
		var x: float = t.x + k.delta.x * fraction
		var y: float = t.y + k.delta.y * fraction
		runtime.move_body(t, x-t.x, y-t.y, 8)
		k.age += 1
		if not k.wall and sqrt(pow(t.x-x,2)+pow(t.y-y,2)) > 0.0000001:
			k.wall = true
			log_event(k.cast, "wall", "벽/프롭 정지", {}, t)
	var last = casts.back() if casts.size() else null
	var frozen: bool = time <= s.stopUntil and s.stopUntil > 0
	var held: Dictionary = s.get("statusBody", {})
	var stopped: bool = Status.stops(held)
	var advance = last and time > last.time and time > s.stopUntil and last.clock < length + c.recoveryMs and Status.paced(held, s)
	if advance: last.clock += 1
	if last and not last.ready and not frozen and not stopped and time >= last.time+skill.cooldownMs and last.clock >= length+c.recoveryMs:
		last.ready = true
		log_event(last, "ready", "다시 시전 가능")
	s.aimX = input.aimX
	s.aimY = s.y if side and not (d.kind == "projectile" and c.get("aim") == "mouse") else input.aimY
	if not frozen and not stopped and (not last or last.ready):
		if input.dx or (not side and input.dy):
			var movement := direction(input.dx, 0 if side else input.dy)
			var stride: float = 0.075 * Status.rate(held)
			runtime.move_body(s, movement.x*stride, movement.y*stride, 6)
		if input.fire:
			s.serial += 1
			s.castAt = time
			s.facing = direction(s.aimX-s.x, 0 if side else s.aimY-s.y, s.facing)
			var cast := {"id":s.serial,"time":time,"clock":-lead_ms(c),"animFrame":0,"facing":s.facing,"aim":{"x":s.aimX,"y":s.aimY},
				"hit":false,"done":false,"ready":false,"begun":false,"shot":null,"shots":[],"contacts":{}}
			if c.has("launch"):
				cast.launch_keys = rules.get("launchKeys", Vector2(input.dx, input.dy).normalized())
			casts.append(cast)
			log_event(cast, "cast", "시전")
	var current = casts.back() if casts.size() else null
	if current:
		s.clock = current.clock
		if is_same(current, last) and advance and d.kind == "dash" and current.clock > start and current.clock <= start+c.dashMs:
			runtime.move_body(s, current.facing.x*c.dashDistance/c.dashMs, current.facing.y*c.dashDistance/c.dashMs, 6)
	# Only a cast that can touch someone now needs to know where everyone can be hit.
	var touching := casts.any(func(cast): return not cast.done and cast.clock >= start)
	var victims := targets.map(func(t): return {"target":t,"shapes":hurt_shapes(t)}) if touching else []
	s.shots = []
	s.attackShapes = []
	for cast in casts:
		var frame: int = runtime.anim_frame(cast.clock, times)
		var entered: bool = cast.clock >= 0 and (not cast.begun or cast.animFrame != frame)
		cast.begun = cast.begun or entered
		cast.animFrame = frame
		if entered and cast.clock < length and skill.version == 2:
			for motion in skill.get("motionEvents", []):
				if motion.frame == frame:
					log_event(cast, "motion", motion.id, {"motionId":motion.id}, null, motion.get("anchor", ""))
		if cast.done or cast.clock < start: continue
		if direct and cast.clock >= end:
			finish(cast)
			continue
		if direct and stopped: continue
		while not direct and cast.shots.size() < shots.count and cast.clock >= start + cast.shots.size() * shots.gapMs:
			var index: int = cast.shots.size()
			var shot := shot_start(cast, frame, index)
			cast.way = shot.first
			cast.shot = {"x":shot.at.x,"y":shot.at.y,"id":cast.id + index * SHOT_IDS,"kind":d.kind,"born":time,"vx":shot.way.x*d.speed/1000.0,"vy":shot.way.y*d.speed/1000.0,"hits":{},"contacts":{},"done":false}
			cast.shots.append(cast.shot)
			log_event(cast, "spawn", "장판 생성" if d.kind == "area" else "투사체 생성", {}, null, "", cast.shot)
		if direct:
			var boxes: Array = skill.get("hitboxes", [{"id":"legacy","from":skill.activeStart,"to":skill.activeEnd,"group":1,"box":skill.hitbox}] if skill.has("hitbox") else [])
			var groups := {}
			for box in boxes:
				if frame < box.from or frame > box.to: continue
				if box.has("hitMs") and cast.clock >= _until(box.from) + int(box.hitMs): continue
				if not groups.has(box.group): groups[box.group] = []
				var origin := vec(s)
				if rules.has("attackBoxY"): origin.y += rules.attackBoxY.call(skill.get("motion", ""), box.box)
				var shape := rect(box.box, origin, cast.facing, skill.version == 1 and not side)
				groups[box.group].append({"id":box.id,"shape":shape})
				s.attackShapes.append(shape)
			var order := groups.keys()
			order.sort()
			for group in order: apply_group(cast, group, groups[group], victims)
			continue
		for shot in cast.shots:
			if shot.done: continue
			if time - shot.born >= d.lifetimeMs:
				shot.done = true
				continue
			var groups := object_hit_groups(skill, time - int(shot.born), d.lifetimeMs)
			var steps: int = 0 if time == shot.born or d.kind == "area" else maxi(1, ceili(sqrt(shot.vx*shot.vx+shot.vy*shot.vy)/2))
			for i in maxi(1, steps):
				if steps:
					shot.x += shot.vx / steps
					shot.y += shot.vy / steps
				var shape := {"kind":"circle","x":shot.x,"y":shot.y,"radius":d.radius}
				if d.kind == "projectile" and runtime.blocked(shot.x, shot.y, d.radius):
					log_event(cast, "wall", "투사체 · 지형에서 소멸", {"attackShape":shape,"attackShapeId":str(shot.id)}, null, "", shot)
					shot.done = true
					break
				for group in groups:
					if apply_group(cast, group, [{"id":str(shot.id),"shape":shape}], victims, shot):
						shot.done = true
						break
				if shot.done: break
			if shot.done: continue
			s.shots.append(shot)
			if not groups.is_empty(): s.attackShapes.append({"kind":"circle","x":shot.x,"y":shot.y,"radius":d.radius})
		if cast.shots.size() == shots.count and cast.shots.all(func(shot): return shot.done): finish(cast)
	s.casts = casts.filter(func(cast): return not cast.done or is_same(cast, current))
	execute_feedback(targets, false)
	s.readyAt = maxi(current.time+skill.cooldownMs,time+maxi(0,s.stopUntil-time)+length+c.recoveryMs-current.clock) if current else time
	s.time += 1
