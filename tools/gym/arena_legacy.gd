extends "arena_view.gd"
# The 8 ms engine used by v1 snapshots and checks against the app's legacy replay.
const STEP = 8

func tick_ms() -> int:
	return STEP

func unit(x: float, y: float) -> Vector2:
	var v = Vector2(x, y)
	return v.normalized() if v.length() else Vector2.RIGHT

func event(kind: String, label: String, x: float, y: float, target = "", damage = -1):
	state.events.append({"time":state.time,"kind":kind,"label":label,"x":x,"y":y,"target":target,"damage":damage})

func step(input: Dictionary):
	var s = state
	var start = 0.0
	var finish = 0.0
	var total = 0.0
	for i in durations.size():
		if i < skill.activeStart: start += durations[i]
		if i <= skill.activeEnd: finish += durations[i]
		total += durations[i]
	s.aimX = input.aimX; s.aimY = input.aimY
	if s.time >= s.stopUntil:
		var dir = unit(input.dx, input.dy) if input.dx or input.dy else Vector2.ZERO
		move_body(s, dir.x * 0.6, dir.y * 0.6, 6)
		if input.fire and s.time >= s.readyAt:
			s.castAt = s.time; s.readyAt = s.time + maxf(skill.cooldownMs, total + combat.recoveryMs)
			var aim_dir = unit(s.aimX - s.x, s.aimY - s.y)
			s.serial += 1
			s.shots.append({"id":s.serial,"kind":delivery.kind,"x":s.aimX if delivery.kind == "area" else s.x,"y":s.aimY if delivery.kind == "area" else s.y,"vx":aim_dir.x * delivery.speed,"vy":aim_dir.y * delivery.speed,"born":s.time + start,"hits":{}})
			event("cast", "시전", s.x, s.y)
		if delivery.kind == "melee" and s.time >= s.castAt + start and s.time < s.castAt + start + combat.dashMs:
			var dir_dash = unit(s.aimX - s.x, s.aimY - s.y)
			move_body(s, dir_dash.x * combat.dashDistance / combat.dashMs * STEP, dir_dash.y * combat.dashDistance / combat.dashMs * STEP, 6)
	for t in s.targets:
		if s.time < t.stopUntil: continue
		move_body(t, t.vx * 0.008, t.vy * 0.008, 8)
		var fade = maxf(0, 1 - float(STEP) / combat.knockMs * 3)
		t.vx *= fade; t.vy *= fade
	var survivors: Array = []
	for shot in s.shots:
		var age = s.time - shot.born
		if age < 0:
			survivors.append(shot)
			continue
		if age >= (maxf(STEP, finish - start) if shot.kind == "melee" else delivery.lifetimeMs): continue
		if shot.kind == "melee":
			var dir = unit(s.aimX - s.x, s.aimY - s.y)
			shot.x = s.x + dir.x * (skill.hitbox.x + skill.hitbox.width / 2.0)
			shot.y = s.y + dir.y * (skill.hitbox.x + skill.hitbox.width / 2.0)
		if shot.kind == "projectile":
			var steps = maxi(1, ceili(Vector2(shot.vx, shot.vy).length() * 0.008 / 2))
			var wall = false
			for i in steps:
				shot.x += shot.vx * 0.008 / steps; shot.y += shot.vy * 0.008 / steps
				if blocked(shot.x, shot.y, delivery.radius):
					wall = true
					break
			if wall:
				event("wall", "투사체 · 지형에서 소멸", shot.x, shot.y)
				continue
		var consumed = false
		for t in s.targets:
			if t.hp <= 0 or Vector2(t.x - shot.x, t.y - shot.y).length() > delivery.radius + 8: continue
			var last: Dictionary = shot.hits.get(t.id, {})
			if not last.is_empty() and (last.count >= delivery.maxHits or s.time - last.time < delivery.intervalMs): continue
			shot.hits[t.id] = {"time":s.time,"count":last.get("count",0) + 1}
			var invincible = t.defense == "invincible" and s.time < t.invincibleMs
			var damage = 0 if invincible else roundi(skill.damage * (1 - t.blockPercent / 100.0)) if t.defense == "block" else skill.damage
			var kind = "invincible" if invincible else "block" if t.defense == "block" else "hit"
			t.hp = maxf(0, t.hp - damage); t.hits += 1; t.lastHit = s.time
			event(kind, t.id + " · " + kind + " −" + str(damage), t.x, t.y, t.id, damage)
			if not invincible:
				t.stunUntil = s.time + combat.stunMs + skill.staging.hitstop
				if combat.hitstopTarget != "attacker": t.stopUntil = s.time + skill.staging.hitstop
				if combat.hitstopTarget != "target": s.stopUntil = s.time + skill.staging.hitstop
				var dir = unit(t.x - s.x, t.y - s.y)
				var force = skill.staging.knockback * (1 - t.resistance / 100.0) * 3000.0 / combat.knockMs * (1 if combat.knockDirection == "away" else -1)
				t.vx = dir.x * force; t.vy = dir.y * force
			if shot.kind == "projectile" and not delivery.pierce:
				consumed = true
				break
		if not consumed: survivors.append(shot)
	s.shots = survivors; s.time += STEP

func check_result(entry: Dictionary) -> Dictionary:
	var expected: Dictionary = entry.expected
	var matches = absf(state.x - expected.x) < 0.05 and absf(state.y - expected.y) < 0.05
	for i in state.targets.size():
		var t: Dictionary = state.targets[i]
		var e: Dictionary = expected.targets[i]
		matches = matches and t.hp == e.hp and t.hits == e.hits and absf(t.x - e.x) < 0.05 and absf(t.y - e.y) < 0.05
	var actual_events = state.events.map(func(e): return [e.time, e.kind, e.get("target", ""), e.get("damage", -1)])
	matches = matches and actual_events.size() == expected.events.size()
	for i in mini(actual_events.size(), expected.events.size()):
		var a: Array = actual_events[i]
		var e: Array = expected.events[i]
		matches = matches and int(a[0]) == int(e[0]) and a[1] == e[1] and a[2] == e[2] and int(a[3]) == int(e[3])
	return {"name":entry.name,"passed":matches,"detail":"HP·타수·접촉 시점·위치 비교", "actual":{"x":state.x,"y":state.y,"targets":state.targets,"events":actual_events}}

func cast_clock() -> float:
	return state.time - state.castAt

func faces_left() -> bool:
	return state.aimX < state.x

func draw_combat():
	for shot in state.shots:
		var y = shot.y if shot.kind == "area" else shot.y - 12
		draw_arc(Vector2(shot.x,y),delivery.radius,0,TAU,48,Color.WHITE,0.6)
