extends Node
## A placement plays one cycle of the whole bake, including the delays between layers.
const Baked = preload("baked_effects.gd")
const MapLoader = preload("map.gd")
var _room: MapLoader
var _hero: Node2D
var _entries: Array[Dictionary] = []

func setup(room: MapLoader, placements: Array, hero: Node2D) -> void:
	_room = room
	_hero = hero
	var baked := Baked.new()
	for effect: Dictionary in placements:
		var layers := baked.layers_of(effect.asset)
		if layers.is_empty(): continue
		var point := Node2D.new()
		point.position = Vector2(effect.at[0], effect.at[1])
		var raised_floor := not bool(effect.front) and room.height_at(point.position) > 0
		if effect.front:
			point.z_index = 1 if room.view == "side" else 0
		elif not raised_floor:
			point.z_index = -2
		var picture := Sprite2D.new()
		point.add_child(picture)
		room.add_actor(point, -1 if raised_floor else int(effect.order), picture)
		# At equal depth, draw after the floor tiles and before ordered actors.
		if raised_floor:
			for sibling in room.get_children():
				if not sibling.has_meta("map_order"): continue
				room.move_child(point, sibling.get_index())
				break
		var entry := _make(picture, layers)
		entry.merge({"effect": effect, "point": point, "inside": false, "ms": -1.0})
		_entries.append(entry)
	_process(0.0)

## Re-entering a room restores a running loop, never the one-shot that accompanied the change.
func prop_changed(order: int, restored: bool) -> void:
	for entry: Dictionary in _entries:
		var effect: Dictionary = entry.effect
		if effect.when != "prop" or int(effect.prop) != order: continue
		if restored and not effect.repeat: continue
		entry.inside = true
		entry.ms = 0.0
	_process(0.0)

func _near(entry: Dictionary) -> bool:
	if not is_instance_valid(_hero): return false
	var distance: Vector2 = _room.to_local(_hero.global_position) - entry.point.position
	if _room.view == "side": return absf(distance.x) <= entry.effect.radius
	if _room.view == "quarter": distance.y *= 2.0
	return distance.length() <= entry.effect.radius

func _process(delta: float) -> void:
	for entry: Dictionary in _entries:
		var effect: Dictionary = entry.effect
		var inside: bool = effect.when == "always" or (effect.when == "near" and _near(entry)) or (effect.when == "prop" and entry.inside)
		if inside and not entry.inside:
			entry.ms = 0.0
		elif not inside and effect.repeat:
			entry.ms = -1.0
		elif entry.ms >= 0.0:
			entry.ms += delta * 1000.0
			if entry.ms >= entry.cycle:
				entry.ms = fmod(entry.ms, entry.cycle) if effect.repeat else -1.0
		entry.inside = inside
		entry.point.visible = entry.ms >= 0.0
		if not entry.point.visible: continue
		_show(entry, entry.ms)

static func once(host: Node2D, id: String, at: Vector2) -> Tween:
	# Reading a bake takes most of a frame, and landings and pickups come often.
	if not host.has_meta(&"baked_effects"): host.set_meta(&"baked_effects", Baked.new())
	var layers: Array = host.get_meta(&"baked_effects").layers_of(id)
	if layers.is_empty(): return null
	var point := Node2D.new()
	host.add_child(point)
	point.global_position = at
	point.z_index = 2
	var entry := _make(point, layers)
	var tween := point.create_tween()
	tween.tween_method(func(ms: float): _show(entry, ms), 0.0, float(entry.cycle), entry.cycle / 1000.0)
	tween.tween_callback(point.queue_free)
	return tween

static func _make(picture: Node2D, layers: Array) -> Dictionary:
	var cycle := 0
	var cuts := []
	for data: Dictionary in layers:
		var cells: Dictionary = data.cells
		var layer: Dictionary = data.layer
		var sprite := Sprite2D.new()
		Baked.place_display(sprite, Baked.display_of(cells), Vector2(cells.anchor.x, cells.anchor.y), 1.0, false)
		sprite.position = Vector2(layer.get("offsetX", 0), layer.get("offsetY", 0))
		if cells.get("blend") == "add": sprite.material = Baked.add_material()
		picture.add_child(sprite)
		var end := int(layer.get("delayMs", 0))
		var edges := PackedInt32Array([end])
		for duration in cells.durations:
			end += int(duration)
			edges.append(end)
		cycle = maxi(cycle, end)
		cuts.append({"sprite": sprite, "textures": data.textures, "edges": edges})
	return {"cuts": cuts, "cycle": cycle}

static func _show(entry: Dictionary, ms: float) -> void:
	for cut: Dictionary in entry.cuts:
		var frame: int = cut.edges.bsearch(int(ms), false) - 1
		cut.sprite.texture = cut.textures[frame] if frame >= 0 and frame < cut.textures.size() else null
