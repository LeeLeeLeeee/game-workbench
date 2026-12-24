extends SceneTree
## Plays the presses of jump-cases.json on side_body.gd, one step at a time (tests/godot/jump.test.ts).

const MapLoader = preload("res://map.gd")
const SideBody = preload("res://side_body.gd")
const EMPTY := "."

func _initialize() -> void:
	var cases: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	var result := {"jumps": cases.jumps.map(_jump), "rooms": cases.rooms.map(_run.bind(cases.pass))}
	print("JUMP " + JSON.stringify(result))
	quit()

func _body(pass_rows: Array, tile: int, at: Vector2, jump: Dictionary, speed: float) -> Node:
	var room := MapLoader.new()
	room.size = Vector2i(pass_rows[0].length(), pass_rows.size())
	room.tile_size = tile
	room.view = "side"
	room._pass = pass_rows
	var mover := Node2D.new()
	mover.position = at
	var body := SideBody.new()
	body.player_input = false
	body.speed = speed
	body.set_jump(jump)
	body.setup(room, mover)
	return body

static func _down(spans: Array, frame: int, fps: float) -> bool:
	return spans.any(func(span: Array) -> bool: return frame >= roundi(span[0] * fps / 1000.0) and frame < roundi(span[1] * fps / 1000.0))

## A flat floor, gone after `gone` ms: the frames it left the floor and landed on, and the highest it was, in cells.
func _jump(one: Dictionary) -> Dictionary:
	var rows := range(40).map(func(y: int) -> String: return ("#" if y == 39 else EMPTY).repeat(8))
	var body := _body(rows, 32, Vector2(128, 39 * 32), one.jump, 80.0)
	var result := {"jumps": [], "lands": []}
	var top := 39.0 * 32
	var was := false
	for frame in int(one.fps * 1.6):
		if one.has("gone") and frame == roundi(one.gone * one.fps / 1000.0):
			body.room._pass = rows.map(func(_row: String) -> String: return EMPTY.repeat(8))
		var down := _down(one.space, frame, one.fps)
		var before: Vector2 = body.velocity
		var stood: bool = body.on_floor
		body.step(1.0 / one.fps, 0, down and not was, down)
		was = down
		if body.velocity.y < 0.0 and before.y >= 0.0:
			result.jumps.append(frame)
		if frame > 0 and body.on_floor and not stood:
			result.lands.append(frame)
		top = minf(top, body.body.position.y)
	result.top = snappedf((39.0 * 32 - top) / 32.0, 0.001)
	body.body.free()
	body.room.free()
	body.free()
	return result

## Through the room: where the feet are every 50 ms.
func _run(one: Dictionary, pass_rows: Array) -> Array:
	var body := _body(pass_rows, 32, Vector2(one.from[0], one.from[1]), one.jump, one.speed)
	var result := []
	var was := false
	for frame in int(one.ms * one.fps / 1000.0):
		var down := _down(one.space, frame, one.fps)
		body.step(1.0 / one.fps, int(_down(one.right, frame, one.fps)) - int(_down(one.left, frame, one.fps)), down and not was, down)
		was = down
		if (frame + 1) % int(one.fps / 20.0) == 0:
			result.append([snappedf(body.body.position.x, 0.01), snappedf(body.body.position.y, 0.01)])
	body.body.free()
	body.room.free()
	body.free()
	return result
