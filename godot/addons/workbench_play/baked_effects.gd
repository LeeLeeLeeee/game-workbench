extends RefCounted
## Playback of the latest bake whose original effect and sheet still match.
const Assets = preload("assets.gd")
var _bakes := {}
var _waiting: Array[Dictionary] = []
var _layers: Array[Dictionary] = []

func clear() -> void:
	for entry in _layers:
		if entry.has("sprite"): entry.sprite.queue_free()
	_bakes.clear()
	_waiting.clear()
	_layers.clear()

func _read_bake(id: String) -> Dictionary:
	if _bakes.has(id): return _bakes[id]
	var result := {}
	_bakes[id] = result
	if id.is_empty() or id.contains("/") or id.contains("\\") or id in [".", ".."]: return result
	var base := "res://assets/effects".path_join(id)
	var pointer_path := base.path_join("baked/latest.json")
	if not FileAccess.file_exists(pointer_path): return result
	var pointer := Assets.read(pointer_path)
	var hash: String = pointer.get("sourceHash", "")
	if hash.length() != 64 or not hash.is_valid_hex_number(false): return result
	var effect_path := base.path_join("effect.json")
	if not FileAccess.file_exists(effect_path) or FileAccess.get_sha256(effect_path) != pointer.get("effectFileHash"): return result
	var sheet_path := base.path_join("sheet.png")
	if pointer.get("sheetFileHash") != null:
		if FileAccess.file_exists(sheet_path):
			if FileAccess.get_sha256(sheet_path) != pointer.sheetFileHash: return result
		elif not ResourceLoader.exists(sheet_path, "Texture2D"): return result
	var baked := base.path_join("baked").path_join(hash)
	var manifest_path := baked.path_join("manifest.json")
	if not FileAccess.file_exists(manifest_path): return result
	var manifest := Assets.read(manifest_path)
	if manifest.get("sourceHash") != hash or manifest.get("effectId") != id or manifest.get("rendererVersion") != 1: return result
	var effect := Assets.read(effect_path)
	var definitions: Array = effect.layers if effect.get("version") == 2 else [{"id":"layer-1","order":-1 if effect.get("style") == "trail" else 0}]
	for layer in definitions:
		var layer_id: String = layer.id
		if layer_id.get_file() != layer_id or layer_id in ["", ".", ".."] or layer_id.contains("\\"): continue
		for cells in manifest.get("layers", []):
			if cells.id != layer_id: continue
			var textures := _textures(baked, layer_id, cells)
			if not textures.is_empty(): result[layer_id] = {"layer":layer,"cells":cells,"textures":textures}
			break
	return result

func _textures(base: String, id: String, cells: Dictionary) -> Array[Texture2D]:
	var textures: Array[Texture2D] = []
	var png := base.path_join(id + ".png")
	var count: int = cells.frameCount
	if count <= 0 or cells.durations.size() != count or cells.durations.any(func(ms): return ms <= 0): return textures
	var frames_path := base.path_join(id + ".tres")
	if ResourceLoader.exists(png, "Texture2D") and ResourceLoader.exists(frames_path, "SpriteFrames"):
		var frames := load(frames_path) as SpriteFrames
		if frames and frames.has_animation(&"default") and frames.get_frame_count(&"default") == count:
			for i in count: textures.append(frames.get_frame_texture(&"default", i))
			return textures
	# The headless checker can run against a project whose textures have not been imported yet.
	if not FileAccess.file_exists(png): return textures
	var image := Image.load_from_file(png)
	if image == null or image.is_empty(): return textures
	var atlas := ImageTexture.create_from_image(image)
	var size := Vector2i(cells.cellWidth, cells.cellHeight)
	var columns: int = cells.columns
	if size.x <= 0 or size.y <= 0 or columns <= 0: return textures
	for i in count:
		var texture := AtlasTexture.new()
		texture.atlas = atlas
		texture.region = Rect2(Vector2i(i % columns * size.x, floori(float(i) / columns) * size.y), size)
		texture.filter_clip = true
		textures.append(texture)
	return textures

func request(id: String, attach: String, offset: Vector2, event: Dictionary, cast: Dictionary, scale: float, flip: bool) -> bool:
	var baked := _read_bake(id)
	for data in baked.values():
		var invocation := {"id":id,"data":data,"attach":data.layer.get("attach", attach),"offset":offset,
			"event":event,"cast":cast,"scale":scale,"flip":flip,"body":attach == "projectile"}
		var trigger = data.layer.get("trigger")
		if trigger is Dictionary:
			_waiting.append(invocation)
			if event.get("kind") == "feedback" and trigger == event.feedback.trigger: _schedule(invocation, event)
		else: _schedule(invocation, event)
	return not baked.is_empty()

func _schedule(invocation: Dictionary, event: Dictionary) -> void:
	var seen: Dictionary = invocation.cast.get_or_add("baked_cues", {})
	var key := "%s/%s/%d/%d" % [invocation.id, invocation.data.layer.id, event.time, event.get("seq", 0)]
	if seen.has(key): return
	seen[key] = true
	var entry := invocation.duplicate()
	entry.event = event
	entry.start = int(event.time) + int(entry.data.layer.get("delayMs", 0))
	entry.frame = 0
	entry.edge = entry.start + int(entry.data.cells.durations[0])
	_layers.append(entry)

func step(owner: Node2D, core, now: int, events: Array) -> void:
	for invocation in _waiting:
		var trigger: Dictionary = invocation.data.layer.trigger
		for event in events:
			if event.castId != invocation.cast.id or event.kind != trigger.kind: continue
			if event.time < invocation.event.time or event.get("seq", 0) < invocation.event.get("seq", 0): continue
			if trigger.kind == "motion" and event.get("motionId") != trigger.id: continue
			_schedule(invocation, event)
	_waiting = _waiting.filter(func(entry): return not entry.cast.done or not entry.cast.ready)

	var live: Array[Dictionary] = []
	for entry in _layers:
		if now < entry.start:
			live.append(entry)
			continue
		var cells: Dictionary = entry.data.cells
		var ended: bool = entry.cast.done if entry.body else entry.cast.ready
		while now >= entry.edge:
			entry.frame += 1
			if entry.frame == cells.frameCount:
				if not cells.loop or ended: break
				entry.frame = 0
			entry.edge += int(cells.durations[entry.frame])
		if entry.frame == cells.frameCount or (entry.body and ended):
			if entry.has("sprite"): entry.sprite.queue_free()
			continue
		var layer: Dictionary = entry.data.layer
		if not entry.has("sprite") or layer.get("follow", "anchor" if entry.body else "world") == "anchor":
			var anchor = owner.get_baked_anchor(entry.attach, entry.event, entry.cast)
			if anchor == null:
				if not entry.has("sprite"): continue
			else:
				var facing: Vector2 = core.vec(entry.event.direction)
				if not entry.has("sprite"):
					var sprite := Sprite2D.new()
					sprite.top_level = true
					sprite.centered = false
					sprite.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
					sprite.offset = -Vector2(cells.anchor.x, cells.anchor.y)
					sprite.scale = Vector2(-entry.scale if entry.flip and facing.x < 0 else entry.scale, entry.scale)
					sprite.z_index = clampi(owner.get_attacker_z_index() + int(layer.get("order", 0)), -4096, 4096)
					owner.add_child(sprite)
					entry.sprite = sprite
				var offsets := Vector2(layer.get("offsetX", 0), layer.get("offsetY", 0))
				entry.sprite.global_position = core.placed(anchor, entry.offset + offsets, facing)
		entry.sprite.texture = entry.data.textures[entry.frame]
		live.append(entry)
	_layers = live
