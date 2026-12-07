extends SceneTree
# Independent single-lane probe: native body collisions and active-frame Rect2 overlaps.
# Runs in an isolated project, without changing or executing the user's game scripts.

func _initialize():
	call_deferred("run_probe")

func body_at(x, y, width, height, moving):
	var body = CharacterBody2D.new() if moving else StaticBody2D.new()
	var shape = CollisionShape2D.new()
	var rect = RectangleShape2D.new()
	rect.size = Vector2(width, height)
	shape.shape = rect
	body.add_child(shape)
	body.position = Vector2(x, y)
	body.collision_layer = 2 if moving else 1
	body.collision_mask = 1 if moving else 0
	if moving:
		body.safe_margin = 0.001
	root.add_child(body)
	return body

func frame_at(t, durations):
	var edge = 0
	for i in range(durations.size()):
		edge += durations[i]
		if t < edge:
			return i
	return durations.size() - 1

func run_probe():
	var input = JSON.parse_string(FileAccess.get_file_as_string("res://input.json"))
	var checks = []
	for c in input.cases:
		checks.append(await run_case(c))
	var file = FileAccess.open("res://result.json", FileAccess.WRITE)
	file.store_string(JSON.stringify({"checks": checks}, "  "))
	file.close()
	quit(0)

func run_case(c):
	var skill = c.skill
	var scene = c.scene
	var cfg = skill.get("combat", {"dashDistance":48,"dashMs":180,"hitstopTarget":"both","stunMs":320,"recoveryMs":180,"knockMs":220,"knockEase":"out","knockDirection":"away"})
	var half = maxf(2, scene.hurtbox.width / 2.0)
	var bodies = [body_at(-1.5, 0, 3, 100, false), body_at(scene.wallX + 1.5, 0, 3, 100, false)]
	if c.obstacle != null:
		var box = c.obstacle
		bodies.append(body_at(box.x + box.width / 2.0, box.y - 146 + box.height / 2.0, box.width, box.height, false))
	var attacker = body_at(scene.attackerX, 0, 14, 8, true)
	var target = body_at(scene.targetX, 0, half * 2, 8, true)
	bodies.append(attacker)
	bodies.append(target)
	await physics_frame
	await physics_frame
	var start = 0
	var motion_end = 0
	for i in range(c.durations.size()):
		if i < skill.activeStart:
			start += c.durations[i]
		motion_end += c.durations[i]
	var at = 0
	var tt = 0
	var hp = scene.targetHp
	var hit_at = -1
	var origin = scene.targetX
	var contact_clock = 0
	var wall = false
	var blocked_action = false
	var state = "idle"
	for t in range(int(c.total) + 1):
		var elapsed = t - hit_at if hit_at >= 0 else -1
		var stopped = elapsed >= 0 and elapsed < skill.staging.hitstop
		if t > 0 and not (stopped and cfg.hitstopTarget != "target"):
			at += 1
		if t > 0 and not (stopped and cfg.hitstopTarget != "attacker"):
			tt += 1
		var wanted = scene.attackerX + cfg.dashDistance * clampf((at - start) / float(cfg.dashMs), 0, 1)
		attacker.move_and_collide(Vector2(wanted - attacker.position.x, 0))
		var frame = frame_at(at, c.durations)
		var hitbox = Rect2(attacker.position.x + skill.hitbox.x, skill.hitbox.y, skill.hitbox.width, skill.hitbox.height)
		var hurtbox = Rect2(target.position.x + scene.hurtbox.x, scene.hurtbox.y, scene.hurtbox.width, scene.hurtbox.height)
		if hit_at < 0 and hp > 0 and at < motion_end and frame >= skill.activeStart and frame <= skill.activeEnd and hitbox.intersects(hurtbox):
			hit_at = t
			contact_clock = tt
			origin = target.position.x
			hp = maxf(0, hp - skill.damage)
		var reaction = tt - contact_clock if hit_at >= 0 else 0
		if hit_at >= 0:
			var p = minf(1, reaction / float(cfg.knockMs))
			var eased = 1 - pow(1 - p, 3) if cfg.knockEase == "out" else p
			var distance = skill.staging.knockback * (1 - scene.resistance / 100.0) * (1 if cfg.knockDirection == "away" else -1)
			var next = origin + distance * eased
			var collision = target.move_and_collide(Vector2(next - target.position.x, 0))
			if collision != null and absf(target.position.x - next) > 0.01:
				wall = true
		state = "dead" if hp == 0 else ("stunned" if hit_at >= 0 and reaction < cfg.stunMs else "idle")
		if state == "stunned":
			blocked_action = true
	var e = c.expected
	var hits = int(hit_at >= 0)
	var x = target.position.x
	var passed = hits == e.hits and hp == e.hp and absf(x - e.x) <= 0.15 and state == e.state and wall == e.wall
	if e.get("blockedAction", false):
		passed = passed and blocked_action and state == "idle"
	var detail = "명중 %s · HP %s · 대상 %.2fpx · %s · 충돌 %s" % [str(hit_at >= 0), str(hp), target.position.x, state, str(wall)]
	for body in bodies:
		body.queue_free()
	await process_frame
	return {"name":c.name,"caseId":c.caseId,"scope":"common","skillId":"probe-dash","view":"side",
		"passed":passed,"detail":detail,"expected":e,"actual":{"hits":hits,"hp":hp,"x":x,"state":state,"wall":wall,"blockedAction":blocked_action}}
