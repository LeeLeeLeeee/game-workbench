extends RefCounted

const RoomLinks = preload("room_links.gd")
const UiLook = preload("ui_look.gd")
const FILE := "res://workbench-rooms.json"
# In HUD pixels. Matches the room size limit in the game screen editor.
const MAX_ROOM_SIZE := Vector2(24.0, 16.0)

var rooms := {}
var bounds := Rect2()
var largest_room := Vector2.ZERO
var current := ""

func setup(id: String, data: Dictionary) -> void:
	current = id
	var saved: Variant = JSON.parse_string(FileAccess.get_file_as_string(FILE)) if FileAccess.file_exists(FILE) else null
	var positions: Dictionary = saved.rooms if saved is Dictionary and saved.get("version") == 1 and saved.get("rooms") is Dictionary else {}
	var sources := {}
	for name: String in DirAccess.get_directories_at(RoomLinks.PUBLISHED_ROOMS):
		var path := RoomLinks.PUBLISHED_ROOMS.path_join(name).path_join("published.tscn")
		if not ResourceLoader.exists(path, "PackedScene"):
			continue
		var scene := (load(path) as PackedScene).instantiate()
		var raw: Variant = JSON.parse_string(str(scene.get("map_json")))
		scene.free()
		if raw is Dictionary:
			sources[name] = raw
	sources[id] = data
	var names := sources.keys()
	names.sort()
	for name: String in names:
		var at: Variant = positions.get(name)
		if at is Array and at.size() == 2 and at.all(func(v: Variant) -> bool: return (v is int or v is float) and v == floor(v)):
			_add_room(name, sources[name], Vector2(at[0], at[1]))
	var tail := (bounds.end.x if not rooms.is_empty() else -24.0) + 24.0
	for name: String in names:
		if not rooms.has(name):
			_add_room(name, sources[name], Vector2(tail, bounds.position.y))
			if rooms.has(name):
				tail = bounds.end.x + 24.0

func _add_room(id: String, data: Dictionary, at: Vector2) -> void:
	var size: Variant = data.get("ground", {}).get("size")
	if not size is Array or size.size() != 2 or not size.all(func(v: Variant) -> bool: return (v is int or v is float) and v > 0):
		return
	var rect := Rect2(at, Vector2(size[0], size[1]))
	bounds = rect if rooms.is_empty() else bounds.merge(rect)
	largest_room = largest_room.max(rect.size)
	rooms[id] = {"rect": rect, "doors": data.get("exits", [])}

func draw(canvas: Control, area: Rect2, visited: Dictionary, routes: Dictionary, units: int) -> void:
	if rooms.is_empty() or area.size.x <= 0 or area.size.y <= 0:
		return
	var padding := minf(4.0 * units, minf(area.size.x, area.size.y) / 4.0)
	if UiLook.has("minimap"):
		UiLook.draw_box(canvas, "minimap", area, units)
		padding = minf((UiLook.edge("minimap") + 1.0) * units, minf(area.size.x, area.size.y) / 3.0)
	else:
		canvas.draw_rect(area, Color("#171621da"))
	var usable := area.size - Vector2.ONE * padding * 2.0
	var scale_down := minf(usable.x / bounds.size.x, usable.y / bounds.size.y)
	scale_down = minf(scale_down, minf(MAX_ROOM_SIZE.x / largest_room.x, MAX_ROOM_SIZE.y / largest_room.y) * units)
	var origin := area.get_center() - bounds.get_center() * scale_down
	for id: String in visited:
		if not rooms.has(id):
			continue
		for door: Dictionary in rooms[id].doors:
			var ways := RoomLinks._ways(door)
			var chosen: Dictionary = routes.get(id, {}).get(door.id, ways[0] if ways.size() == 1 else {})
			var other: String = chosen.get("room", "")
			if visited.has(other) and rooms.has(other):
				canvas.draw_line(origin + rooms[id].rect.get_center() * scale_down,
					origin + rooms[other].rect.get_center() * scale_down, Color("#ac99c3"), units)
	for id: String in visited:
		if not rooms.has(id):
			continue
		var rect: Rect2 = rooms[id].rect
		var box := Rect2(origin + rect.position * scale_down, (rect.size * scale_down).max(Vector2.ONE * units))
		canvas.draw_rect(box, Color("#ffd078") if id == current else Color("#765e88"))
		canvas.draw_rect(box, Color("#bfabce"), false, units)
