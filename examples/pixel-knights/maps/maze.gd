extends Node2D
## Small walled maze. "#" = wall cell (solid, drawn); the enemy builds its AStarGrid2D from walls().

const CELL := 16
const LAYOUT := [
	"####################",
	"#.....#............#",
	"#.###.#.#####.####.#",
	"#.#...#.....#....#.#",
	"#.#.#######.####.#.#",
	"#...#.....#....#...#",
	"###.#.###.####.###.#",
	"#...#...#....#.....#",
	"#.#####.####.#####.#",
	"#..................#",
	"####################",
]


func _ready() -> void:
	var body := StaticBody2D.new()
	add_child(body)
	for cell in walls():
		var rect := RectangleShape2D.new()
		rect.size = Vector2.ONE * CELL
		var shape := CollisionShape2D.new()
		shape.shape = rect
		shape.position = (Vector2(cell) + Vector2(0.5, 0.5)) * CELL
		body.add_child(shape)


func grid_size() -> Vector2i:
	return Vector2i(LAYOUT[0].length(), LAYOUT.size())


func walls() -> Array[Vector2i]:
	var out: Array[Vector2i] = []
	for y in LAYOUT.size():
		for x in LAYOUT[y].length():
			if LAYOUT[y][x] == "#":
				out.append(Vector2i(x, y))
	return out


func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, Vector2(grid_size() * CELL)), Color("#1a1c2c"))
	for cell in walls():
		draw_rect(Rect2(Vector2(cell) * CELL, Vector2.ONE * CELL), Color("#333c57"))
