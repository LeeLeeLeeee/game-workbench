extends "arena_view.gd"
# The 1 ms combat engine used for v2 arena play and combat checks.
const COMBAT_SCRIPT = "combat.gd"
const JUDGMENT_SCRIPT = "judgment_draw.gd"
const ADDON_SOURCE = "../../godot/addons/workbench_play"

var core
var judgment

func runtime_script(file: String):
	var folder: String = get_script().resource_path.get_base_dir()
	var staged := folder.path_join(file)
	if ResourceLoader.exists(staged): return load(staged)
	var source := folder.path_join(ADDON_SOURCE).path_join(file).simplify_path()
	return load(source) if ResourceLoader.exists(source) else null

func reset(p: Dictionary) -> bool:
	super.reset(p)
	for target in state.targets:
		if target.has("facing"):
			target.initialFacing = target.facing
			target.erase("facing")
		target.clock = 0
		target.age = 0
	state.casts = []
	state.facing = Vector2.RIGHT
	state.clock = 0
	var script = runtime_script(COMBAT_SCRIPT)
	if script == null:
		push_error("Arena requires " + COMBAT_SCRIPT)
		return false
	if not script.validate_host(self): return false
	var rules: Dictionary = p.rules.duplicate()
	if checking: rules.erase("itemDamage")
	core = script.new(self, rules)
	if not checking: judgment = runtime_script(JUDGMENT_SCRIPT)
	return true

func step(input: Dictionary):
	core.step(input)

func check_result(entry: Dictionary) -> Dictionary:
	return {"caseId":entry.caseId,"actual":{"x":state.x,"y":state.y,"events":state.events,
		"targets":state.targets.map(func(t): return {"id":t.id,"hp":t.hp,"x":t.x,"y":t.y,"hits":t.hits})}}

func draw_combat():
	if not judgment:
		for shot in state.shots:
			draw_arc(Vector2(shot.x,shot.y),delivery.radius,0,TAU,48,Color.WHITE,0.6)
		return
	for t in state.targets:
		if t.has("facing") and t.hp > 0:
			for hurt in core.hurt_shapes(t): judgment.shape(self, hurt.shape, t.id + " 몸통", Color("d4d4d5"), 0.5, 6)
	for shape in state.get("attackShapes", []): judgment.shape(self, shape, "공격" if shape.kind == "rect" else "공격 물체", Color.WHITE, 0.6, 6)
	for i in range(state.events.size()-1, -1, -1):
		var event: Dictionary = state.events[i]
		if state.time - event.time > 120: break
		if event.get("contact") and event.get("attackShape") and event.get("hurtShape"):
			judgment.shape(self, event.hurtShape, event.targetId + " 몸통", Color("d4d4d5"), 0.6, 6)
			judgment.shape(self, event.attackShape, "공격", Color.WHITE, 0.7, 6)
			judgment.cross_at(self, core.vec(event.contact), 2, 0.6)
			judgment.cross_at(self, core.vec(event.anchors.ground), 2, 0.6)
			break
