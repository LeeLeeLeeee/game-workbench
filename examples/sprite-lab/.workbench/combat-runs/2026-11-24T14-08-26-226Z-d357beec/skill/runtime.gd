extends Node2D
# Persistent game-side Gym runtime. Interactive play and native input replay use the same step().
const STEP = 8
var payload: Dictionary
var scene: Dictionary
var skill: Dictionary
var combat: Dictionary
var delivery: Dictionary
var durations: Array
var state: Dictionary
var budget = 0.0
var textures: Dictionary = {}
var checking = false
var snapshot_path = "res://gym/workbench_arena/default.json"
var replaying = false
var modern = null
var judgment = null

func _ready():
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--arena-input="): snapshot_path = arg.trim_prefix("--arena-input=")
		if arg == "--arena-check": checking = true
	payload = JSON.parse_string(FileAccess.get_file_as_string(snapshot_path))
	if checking:
		check_cases()
		return
	reset(payload)
	var drawing_path = get_script().resource_path.get_base_dir().path_join("judgment_draw.gd")
	if ResourceLoader.exists(drawing_path): judgment = load(drawing_path)
	get_window().title = "Sprite Lab · 원거리 스킬 Gym · WASD 이동 / 마우스 조준 / Space 발사 / R 초기화 / P 기록 재생 / Esc 종료"
	get_window().size = Vector2i(1120, 810)
	get_viewport().canvas_item_default_texture_filter = Viewport.DEFAULT_CANVAS_ITEM_TEXTURE_FILTER_NEAREST
	for key in payload.get("art", {}):
		var art: Dictionary = payload.art[key]
		var image = Image.load_from_file(art.path)
		if image: textures[key] = ImageTexture.create_from_image(image)

func reset(p: Dictionary):
	scene = p.scene.duplicate(true)
	skill = p.skill.duplicate(true)
	combat = skill.combat
	delivery = combat.delivery
	modern = null
	if p.get("rules"):
		modern = load(get_script().resource_path.get_base_dir().path_join("arena_combat.gd")).new(self, p.rules)
	durations = p.durations
	state = {"time":0,"x":scene.attacker.x,"y":scene.attacker.y,"aimX":scene.aim.x,"aimY":scene.aim.y,"castAt":-10000,"readyAt":0,"stopUntil":0,"shots":[],"targets":[],"events":[],"serial":0}
	for t in scene.targets:
		var v: Dictionary = t.duplicate(true)
		v.merge({"stunUntil":0,"stopUntil":0,"hits":0,"lastHit":-10000,"vx":0.0,"vy":0.0})
		if modern:
			if v.has("facing"):
				v.initialFacing = v.facing
				v.erase("facing")
			v.clock = 0
			v.age = 0
		state.targets.append(v)
	if modern:
		state.casts = []
		state.facing = Vector2.RIGHT
		state.clock = 0
	budget = 0.0

func blocked(x: float, y: float, radius: float) -> bool:
	if x < radius or y < radius or x > 320 - radius or y > 208 - radius: return true
	for b in scene.obstacles:
		if x + radius > b.x and x - radius < b.x + b.width and y + radius > b.y and y - radius < b.y + b.height: return true
	return false

func move_body(p: Dictionary, dx: float, dy: float, radius: float):
	var steps = maxi(1, ceili(maxf(absf(dx), absf(dy)) / 2.0))
	for i in steps:
		if not blocked(p.x + dx / steps, p.y, radius): p.x += dx / steps
		if not blocked(p.x, p.y + dy / steps, radius): p.y += dy / steps

func unit(x: float, y: float) -> Vector2:
	var v = Vector2(x, y)
	return v.normalized() if v.length() else Vector2.RIGHT

func event(kind: String, label: String, x: float, y: float, target = "", damage = -1):
	state.events.append({"time":state.time,"kind":kind,"label":label,"x":x,"y":y,"target":target,"damage":damage})

func step(input: Dictionary):
	if modern:
		modern.step(input)
		return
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

func recorded_input(time: int) -> Dictionary:
	var input = {"time":0,"dx":0,"dy":0,"fire":false,"aimX":scene.aim.x,"aimY":scene.aim.y}
	for row in scene.inputs:
		if row.time > time: break
		input = row
	return input

func check_cases():
	var checks: Array = []
	for entry in payload.cases:
		reset(entry)
		while state.time < scene.durationMs: step(recorded_input(state.time))
		if modern:
			checks.append({"caseId":entry.caseId,"actual":{"x":state.x,"y":state.y,"events":state.events,
				"targets":state.targets.map(func(t): return {"id":t.id,"hp":t.hp,"x":t.x,"y":t.y,"hits":t.hits})}})
			continue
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
		checks.append({"name":entry.name,"passed":matches,"detail":"HP·타수·접촉 시점·위치 비교", "actual":{"x":state.x,"y":state.y,"targets":state.targets,"events":actual_events}})
	var out = FileAccess.open(payload.resultPath, FileAccess.WRITE)
	out.store_string(JSON.stringify({"checks":checks}, "  ")); out.close()
	get_tree().quit()

func _process(delta):
	if checking: return
	budget += minf(delta * 1000, 80)
	var tick = 1 if modern else STEP
	while budget >= tick:
		var input: Dictionary
		if replaying:
			if state.time >= scene.durationMs: replaying = false
			input = recorded_input(state.time)
		else:
			var aim = (get_global_mouse_position() - Vector2(20, 48)) / 3.0
			input = {"time":state.time,"dx":int(Input.is_physical_key_pressed(KEY_D) or Input.is_physical_key_pressed(KEY_RIGHT)) - int(Input.is_physical_key_pressed(KEY_A) or Input.is_physical_key_pressed(KEY_LEFT)),"dy":int(Input.is_physical_key_pressed(KEY_S) or Input.is_physical_key_pressed(KEY_DOWN)) - int(Input.is_physical_key_pressed(KEY_W) or Input.is_physical_key_pressed(KEY_UP)),"fire":Input.is_physical_key_pressed(KEY_SPACE),"aimX":clampf(aim.x,6,314),"aimY":clampf(aim.y,6,202)}
		step(input); budget -= tick
	queue_redraw()

func _unhandled_key_input(event_key):
	if not event_key.is_pressed() or event_key.echo: return
	if event_key.keycode == KEY_ESCAPE: get_tree().quit()
	if event_key.keycode == KEY_R:
		replaying = false
		reset(payload)
	if event_key.keycode == KEY_P:
		reset(payload)
		replaying = true

func anim_frame(time: float, times: Array) -> int:
	var edge = 0.0
	for i in times.size():
		edge += times[i]
		if time < edge: return i
	return times.size() - 1

func draw_actor(key: String, x: float, y: float, time: float, flip: bool, alpha = 1.0):
	if not textures.has(key): return
	var art: Dictionary = payload.art[key]
	var total = 0.0
	for ms in art.durations: total += ms
	var f = anim_frame(fmod(time, total), art.durations)
	# Mirror around the actor's ground point; negative destination rectangles shift the sprite.
	draw_set_transform(Vector2(20 + x * 3, 48 + y * 3), 0, Vector2(-3 if flip else 3, 3))
	var rect = Rect2(-art.width * 0.25, -art.height * 0.5, art.width * 0.5, art.height * 0.5)
	draw_texture_rect_region(textures[key], rect, Rect2(f * art.width, 0, art.width, art.height), Color(1,1,1,alpha))
	draw_set_transform(Vector2(20,48), 0, Vector2(3,3))

func _draw():
	if checking or state.is_empty(): return
	draw_set_transform(Vector2.ZERO, 0, Vector2.ONE)
	draw_string(ThemeDB.fallback_font, Vector2(20,28), str(payload.skill.name) + " · WASD 이동 / 마우스 조준 / Space 발사 / R 초기화 / P 기록 재생", HORIZONTAL_ALIGNMENT_LEFT, -1, 15)
	draw_set_transform(Vector2(20,48), 0, Vector2(3,3))
	draw_rect(Rect2(0,0,320,208),Color("17212c"))
	if payload.get("map",null):
		var m: Dictionary = payload.map
		for y in int(m.size[1]):
			for x in int(m.size[0]):
				var color = Color("34434d")
				for terrain in m.terrains:
					if terrain.id == m.terrain[y][x]: color = Color(terrain.color).lerp(Color("17212c"),0.6)
				draw_rect(Rect2(x * 320.0 / m.size[0], y * 208.0 / m.size[1], 320.0 / m.size[0], 208.0 / m.size[1]),color)
	for x in range(0,321,16): draw_line(Vector2(x,0),Vector2(x,208),Color("ffffff0c"),0.4)
	for y in range(0,209,16): draw_line(Vector2(0,y),Vector2(320,y),Color("ffffff0c"),0.4)
	for b in scene.obstacles:
		draw_rect(Rect2(b.x,b.y,b.width,b.height),Color("4e5862"))
		if b.kind == "prop" and textures.has("prop"):
			draw_texture_rect(textures.prop,Rect2(b.x-6,b.y-15,b.width+12,b.height+15),false)
		draw_rect(Rect2(b.x,b.y,b.width,b.height),Color("b8b8ba"),false,0.5)
	for t in state.targets:
		draw_actor("target",t.x,t.y,0 if state.time < t.stunUntil else state.time,true,1.0 if t.hp > 0 else 0.2)
		draw_string(ThemeDB.fallback_font,Vector2(t.x-12,t.y+12),t.id+" · "+str(t.hp),HORIZONTAL_ALIGNMENT_LEFT,-1,6,Color("d4d4d5"))
	var total = 0.0
	for ms in durations: total += ms
	var clock = state.clock if modern else state.time - state.castAt
	var casting = state.castAt >= 0 and clock < total
	draw_actor("attack" if casting else "idle",state.x,state.y,clock if casting else state.time,state.facing.x < 0 if modern else state.aimX < state.x)
	if modern and judgment:
		for t in state.targets:
			if t.has("facing") and t.hp > 0:
				for hurt in modern.hurt_shapes(t): judgment.shape(self, hurt.shape, t.id + " 몸통", Color("d4d4d5"), 0.5, 6)
		for shape in state.get("attackShapes", []): judgment.shape(self, shape, "공격" if shape.kind == "rect" else "공격 물체", Color.WHITE, 0.6, 6)
		for i in range(state.events.size()-1, -1, -1):
			var event: Dictionary = state.events[i]
			if state.time - event.time > 120: break
			if event.get("contact") and event.get("attackShape") and event.get("hurtShape"):
				judgment.shape(self, event.hurtShape, event.targetId + " 몸통", Color("d4d4d5"), 0.6, 6)
				judgment.shape(self, event.attackShape, "공격", Color.WHITE, 0.7, 6)
				judgment.cross_at(self, modern.vec(event.contact), 2, 0.6)
				judgment.cross_at(self, modern.vec(event.anchors.ground), 2, 0.6)
				break
	else:
		for shot in state.shots:
			var y = shot.y if modern or shot.kind == "area" else shot.y-12
			draw_arc(Vector2(shot.x,y),delivery.radius,0,TAU,48,Color.WHITE,0.6)
	draw_line(Vector2(state.aimX-4,state.aimY),Vector2(state.aimX+4,state.aimY),Color("d4e5ed"),0.5)
	draw_line(Vector2(state.aimX,state.aimY-4),Vector2(state.aimX,state.aimY+4),Color("d4e5ed"),0.5)
	var line = 0
	for e in state.events.slice(maxi(0,state.events.size()-5)):
		draw_string(ThemeDB.fallback_font,Vector2(3,220+line*8),str(e.time)+"ms · "+e.label,HORIZONTAL_ALIGNMENT_LEFT,-1,6,Color("b6c7d9"))
		line += 1
