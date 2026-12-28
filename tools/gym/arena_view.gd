extends Node2D
# Arena scene, input and drawing shared by both combat clocks.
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

func _ready():
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--arena-input="): snapshot_path = arg.trim_prefix("--arena-input=")
		if arg == "--arena-check": checking = true
	payload = JSON.parse_string(FileAccess.get_file_as_string(snapshot_path))
	if checking:
		check_cases()
		return
	if not reset(payload):
		get_tree().quit(1)
		return
	get_window().title = "Sprite Lab · 원거리 스킬 Gym · WASD 이동 / 마우스 조준 / Space 발사 / R 초기화 / P 기록 재생 / Esc 종료"
	get_window().size = Vector2i(1120, 810)
	get_viewport().canvas_item_default_texture_filter = Viewport.DEFAULT_CANVAS_ITEM_TEXTURE_FILTER_NEAREST
	for key in payload.get("art", {}):
		var art: Dictionary = payload.art[key]
		var image = Image.load_from_file(art.path)
		if image: textures[key] = ImageTexture.create_from_image(image)

func reset(p: Dictionary) -> bool:
	scene = p.scene.duplicate(true)
	skill = p.skill.duplicate(true)
	combat = skill.combat
	delivery = combat.delivery
	durations = p.durations
	state = {"time":0,"x":scene.attacker.x,"y":scene.attacker.y,"aimX":scene.aim.x,"aimY":scene.aim.y,"castAt":-10000,"readyAt":0,"stopUntil":0,"shots":[],"targets":[],"events":[],"serial":0}
	for t in scene.targets:
		var v: Dictionary = t.duplicate(true)
		v.merge({"stunUntil":0,"stopUntil":0,"hits":0,"lastHit":-10000,"vx":0.0,"vy":0.0})
		state.targets.append(v)
	budget = 0.0
	return true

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

func recorded_input(time: int) -> Dictionary:
	var input = {"time":0,"dx":0,"dy":0,"fire":false,"aimX":scene.aim.x,"aimY":scene.aim.y}
	for row in scene.inputs:
		if row.time > time: break
		input = row
	return input

func check_cases():
	var checks: Array = []
	for entry in payload.cases:
		if not reset(entry):
			get_tree().quit(1)
			return
		while state.time < scene.durationMs: step(recorded_input(state.time))
		checks.append(check_result(entry))
	var out = FileAccess.open(payload.resultPath, FileAccess.WRITE)
	out.store_string(JSON.stringify({"checks":checks}, "  ")); out.close()
	get_tree().quit()

func _process(delta):
	if checking: return
	budget += minf(delta * 1000, 80)
	var tick = tick_ms()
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
	var size := float(art.get("scale", 0.5)) # Old arena snapshots used half size.
	var rect := Rect2(-art.width * size / 2.0, -art.get("groundY", art.height) * size, art.width * size, art.height * size)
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
		draw_actor("target",t.x,t.y,0 if state.time < t.stunUntil else state.time,true,1.0 if t.hp > 0 or t.has("flight") else 0.2)
		draw_string(ThemeDB.fallback_font,Vector2(t.x-12,t.y+12),t.id+" · "+str(t.hp),HORIZONTAL_ALIGNMENT_LEFT,-1,6,Color("d4d4d5"))
	var total = 0.0
	for ms in durations: total += ms
	var clock = cast_clock()
	var casting = state.castAt >= 0 and clock < total
	draw_actor("attack" if casting else "idle",state.x,state.y,clock if casting else state.time,faces_left())
	draw_combat()
	draw_line(Vector2(state.aimX-4,state.aimY),Vector2(state.aimX+4,state.aimY),Color("d4e5ed"),0.5)
	draw_line(Vector2(state.aimX,state.aimY-4),Vector2(state.aimX,state.aimY+4),Color("d4e5ed"),0.5)
	var line = 0
	for e in state.events.slice(maxi(0,state.events.size()-5)):
		draw_string(ThemeDB.fallback_font,Vector2(3,220+line*8),str(e.time)+"ms · "+e.label,HORIZONTAL_ALIGNMENT_LEFT,-1,6,Color("b6c7d9"))
		line += 1


func tick_ms() -> int:
	return 1

func step(_input: Dictionary):
	pass

func check_result(_entry: Dictionary) -> Dictionary:
	return {}

func cast_clock() -> float:
	return state.clock

func faces_left() -> bool:
	return state.facing.x < 0

func draw_combat():
	pass
