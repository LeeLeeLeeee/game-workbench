extends RefCounted
## Playback of the latest bake whose original effect and sheet still match.
const Assets = preload("assets.gd")
var _bakes := {}
var _waiting: Array[Dictionary] = []
var _layers: Array[Dictionary] = []
## Layer sheets live at layers/<id>.png beside effect.json (m38-effect-layers.md 6-4).
const LAYER_FILE := "^layers/[a-z][a-z0-9-]{0,31}\\.png$"
static var _add_material: CanvasItemMaterial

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
	# Every layers/ sheet must still match; an exported game (.pck) has only the imported texture, not the PNG.
	var layer_hashes = pointer.get("layerFileHashes")
	if layer_hashes != null:
		if not layer_hashes is Dictionary or layer_hashes.is_empty(): return result
		var rule := RegEx.create_from_string(LAYER_FILE)
		for key in layer_hashes:
			if not key is String or rule.search(key) == null: return result
			var path := base.path_join(key)
			if FileAccess.file_exists(path):
				if FileAccess.get_sha256(path) != layer_hashes[key]: return result
			elif not ResourceLoader.exists(path, "Texture2D"): return result
	var baked := base.path_join("baked").path_join(hash)
	var manifest_path := baked.path_join("manifest.json")
	if not FileAccess.file_exists(manifest_path): return result
	var manifest := Assets.read(manifest_path)
	if manifest.get("sourceHash") != hash or manifest.get("effectId") != id: return result
	# Version 2 bakes have at least one smooth layer; version 1 bakes are pixel only.
	var version = manifest.get("rendererVersion")
	if not (version == 1 or version == 2): return result
	var effect := Assets.read(effect_path)
	var definitions: Array = effect.layers if effect.get("version") == 2 else [{"id":"layer-1","order":-1 if effect.get("style") == "trail" else 0}]
	for layer in definitions:
		var layer_id: String = layer.id
		if layer_id.get_file() != layer_id or layer_id in ["", ".", ".."] or layer_id.contains("\\"): continue
		for cells in manifest.get("layers", []):
			if cells.id != layer_id: continue
			var display := display_of(cells)
			if display.is_empty() or (display.smooth and version != 2): break
			var textures := _textures(baked, layer_id, cells)
			if display.smooth: textures = _smooth_frames(textures)
			# A layer effect always plays its own layers, also in a projectile slot (6-2: nativeValues is fixed true).
			var native: bool = pointer.get("nativeValues") == true or layer_hashes != null
			if not textures.is_empty(): result[layer_id] = {"layer":layer,"cells":cells,"textures":textures,"native_values":native}
			break
	return result

## The layers of an effect from the hindmost to the foremost, for one who plays them itself (status_look.gd).
func layers_of(id: String) -> Array:
	var layers := _read_bake(id).values()
	if layers.is_empty() and not id.is_empty():
		push_warning("이펙트의 구운 그림을 읽을 수 없습니다: " + id)
	var places := range(layers.size())
	places.sort_custom(func(a: int, b: int) -> bool:
		var orders := [int(layers[a].layer.get("order", 0)), int(layers[b].layer.get("order", 0))]
		return a < b if orders[0] == orders[1] else orders[0] < orders[1])
	return places.map(func(i: int) -> Dictionary: return layers[i])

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

## Each frame of a smooth layer becomes its own texture with mipmaps, so shrinking it never blends in the next cell.
func _smooth_frames(textures: Array[Texture2D]) -> Array[Texture2D]:
	var frames: Array[Texture2D] = []
	var atlases := {}
	for texture in textures:
		var atlas := texture as AtlasTexture
		if atlas == null or atlas.atlas == null: return [] as Array[Texture2D]
		if not atlases.has(atlas.atlas):
			var image := atlas.atlas.get_image()
			if image == null or image.is_empty() or (image.is_compressed() and image.decompress() != OK): return [] as Array[Texture2D]
			atlases[atlas.atlas] = image
		frames.append(display_texture(ImageTexture.create_from_image(atlases[atlas.atlas].get_region(Rect2i(atlas.region))), true))
	return frames

func request(id: String, attach: String, offset: Vector2, event: Dictionary, cast: Dictionary, scale: float, flip: bool, projectile_picture := false) -> bool:
	var baked := _read_bake(id)
	for data in baked.values():
		var legacy_picture: bool = projectile_picture and not data.native_values
		var layer_attach: String = data.layer.get("attach", attach)
		if attach == "weapon" and layer_attach == "attacker": layer_attach = "weapon"
		var invocation := {"id":id,"data":data,"attach":layer_attach,"offset":offset,
			"event":event,"cast":cast,"scale":scale,"flip":flip,"body":attach == "projectile",
			"projectile_picture":projectile_picture,"legacy_picture":legacy_picture}
		if invocation.body: invocation.shot = _shot_of(cast, event)
		var trigger = data.layer.get("trigger")
		if not legacy_picture and trigger is Dictionary:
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
	entry.start = int(event.time) + (0 if entry.legacy_picture else int(entry.data.layer.get("delayMs", 0)))
	entry.frame = 0
	entry.edge = entry.start + int(entry.data.cells.durations[0])
	# Lasts (2절): {ms} ends after the loop it is in, start + ceil(ms ÷ loop) × loop. The body never reads it.
	var lasts = _lasts(entry)
	if lasts is Dictionary:
		var loop_ms := 0
		for ms in entry.data.cells.durations: loop_ms += int(ms)
		entry.end = entry.start + ceili(float(lasts.ms) / loop_ms) * loop_ms
	_layers.append(entry)

## The shot whose body this is. A cast can let several go, and each one's picture follows and ends with its own.
static func _shot_of(cast: Dictionary, event: Dictionary):
	for shot in cast.get("shots", []):
		if shot.id == event.get("attackId"): return shot
	return cast.shot

## The layer's lasts ("once", "cast" or {"ms"}), or null for an old layer, the projectile body and a legacy picture.
static func _lasts(entry: Dictionary) -> Variant:
	if entry.body or entry.legacy_picture: return null
	var lasts = entry.data.layer.get("lasts")
	if lasts is String and lasts in ["once", "cast"]: return lasts
	if lasts is Dictionary and (lasts.get("ms") is float or lasts.get("ms") is int) and float(lasts.ms) > 0: return lasts
	return null

## One shared additive, unshaded material, so an "add" layer stays bright in a dimmed room (same as map.gd prop layers).
static func add_material() -> CanvasItemMaterial:
	if _add_material == null:
		_add_material = CanvasItemMaterial.new()
		_add_material.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
		_add_material.light_mode = CanvasItemMaterial.LIGHT_MODE_UNSHADED
	return _add_material

## Whether an effect still plays or waits to start.
func busy() -> bool:
	return not _waiting.is_empty() or not _layers.is_empty()

func step(owner: Node2D, core, now: int, events: Array) -> void:
	for invocation in _waiting:
		var trigger: Dictionary = invocation.data.layer.trigger
		for event in events:
			if event.castId != invocation.cast.id or event.kind != trigger.kind: continue
			if event.time < invocation.event.time or event.get("seq", 0) < invocation.event.get("seq", 0): continue
			if invocation.body and event.kind in ["hit", "block", "kill"] and event.attackId != invocation.event.attackId: continue
			if trigger.kind == "motion" and event.get("motionId") != trigger.id: continue
			_schedule(invocation, event)
	_waiting = _waiting.filter(func(entry): return not entry.cast.done or not entry.cast.ready)

	var live: Array[Dictionary] = []
	for entry in _layers:
		if now < entry.start:
			live.append(entry)
			continue
		var cells: Dictionary = entry.data.cells
		# Comparing a Dictionary ({ms}) with a String stops the script, so the type comes first.
		var once: bool = _lasts(entry) is String and _lasts(entry) == "once"
		var timed: bool = entry.has("end")
		# "once" plays one loop; {ms} loops until its end whatever the cast does; "cast" and old layers finish the loop the cast ends in.
		var ended: bool = false if timed else (entry.shot.done if entry.body else entry.cast.ready)
		while now >= entry.edge:
			entry.frame += 1
			if entry.frame == cells.frameCount:
				if once or ended or not (cells.loop or entry.legacy_picture or timed): break
				entry.frame = 0
			entry.edge += int(cells.durations[entry.frame])
		if entry.frame == cells.frameCount or (entry.body and ended) or (timed and now >= entry.end):
			if entry.has("sprite"): entry.sprite.queue_free()
			continue
		var layer: Dictionary = entry.data.layer
		if not entry.has("sprite") or entry.projectile_picture or entry.attach == "weapon" or layer.get("follow", "anchor" if entry.body else "world") == "anchor":
			# Use the live shot every frame and project it onto the room floor for drawing.
			var anchor = core.vec(entry.shot) if entry.projectile_picture else owner.get_baked_anchor(entry.attach, entry.event, entry.cast)
			if entry.projectile_picture and owner.has_method("projectile_display_position"):
				anchor = owner.projectile_display_position(anchor)
			elif entry.body and entry.attach == "projectile" and anchor != null:
				anchor.y -= owner.shot_height()
			if anchor == null:
				if not entry.has("sprite"): continue
			else:
				var facing: Vector2 = core.vec(entry.event.direction)
				if not entry.has("sprite"):
					var sprite := Sprite2D.new()
					sprite.top_level = true
					place_display(sprite, display_of(cells), Vector2(cells.anchor.x, cells.anchor.y), entry.scale, entry.flip and facing.x < 0)
					sprite.z_index = clampi(owner.get_attacker_z_index() + int(layer.get("order", 0)), -4096, 4096)
					if layer.get("blend") == "add" or cells.get("blend") == "add": sprite.material = add_material()
					owner.add_child(sprite)
					entry.sprite = sprite
				var offsets := Vector2(layer.get("offsetX", 0), layer.get("offsetY", 0))
				entry.sprite.global_position = core.placed(anchor, entry.offset + offsets, facing)
				if entry.body and owner.turns_shots():
					var way := Vector2(entry.shot.vx, entry.shot.vy)
					var back: bool = entry.flip and way.x < 0
					entry.sprite.scale.x = absf(entry.sprite.scale.x) * (-1.0 if back else 1.0)
					entry.sprite.rotation = (-way).angle() if back else way.angle()
		entry.sprite.texture = entry.data.textures[entry.frame]
		live.append(entry)
	_layers = live

## Display rule shared with app/src/shared/display.ts: "pixel" draws 1 picture px = 1 game px with the nearest
## filter; "smooth" draws picture px ÷ resolution with the linear filter and mipmaps. Missing fields mean pixel, 1.
## Returns {} for a value the app would refuse, so the caller skips the picture instead of drawing it at the wrong size.
static func display_of(entry: Dictionary) -> Dictionary:
	var display = entry.get("display", "pixel")
	var resolution = entry.get("resolution", 1)
	# Comparing a number with a String stops the script, so the type comes first.
	if not display is String or not (resolution is int or resolution is float) or not is_finite(float(resolution)):
		return {}
	if display == "pixel":
		return {"smooth": false, "resolution": 1.0} if float(resolution) == 1.0 else {}
	if display == "smooth" and float(resolution) >= 1.0 and float(resolution) <= 16.0:
		return {"smooth": true, "resolution": float(resolution)}
	return {}

## Places a picture whose anchor (picture px) sits on the node's position: scale is the game's scale (skill or prop),
## flip mirrors x around the anchor. Same rectangle as displayRect() in the app.
static func place_display(sprite: Sprite2D, display: Dictionary, anchor: Vector2, scale: float, flip: bool) -> void:
	var k := scale / float(display.resolution)
	sprite.centered = false
	sprite.offset = -anchor
	sprite.scale = Vector2(-k if flip else k, k)
	sprite.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS if display.smooth else CanvasItem.TEXTURE_FILTER_NEAREST

## A smooth picture shrinks by averaging, so it needs mipmaps; imported PNGs have none. Pixel pictures stay as they are.
static func display_texture(texture: Texture2D, smooth: bool) -> Texture2D:
	if not smooth or texture == null or texture.has_mipmaps():
		return texture
	var image := texture.get_image()
	if image == null or image.is_empty() or (image.is_compressed() and image.decompress() != OK):
		return texture
	image.generate_mipmaps()
	return ImageTexture.create_from_image(image)
