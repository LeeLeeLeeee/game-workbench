extends Node2D
## Chases the hero through the maze on an AStarGrid2D, one cell at a time.

## px per physics frame.
const SPEED := 1.5

var distance_to_hero := 0
var _grid := AStarGrid2D.new()
var _target := Vector2.ZERO
var _hero: Node2D


func _ready() -> void:
	_hero = get_tree().get_first_node_in_group("hero")
	var maze: Node = get_tree().get_first_node_in_group("maze")
	_grid.region = Rect2i(Vector2i.ZERO, maze.grid_size())
	_grid.cell_size = Vector2.ONE * maze.CELL
	_grid.offset = _grid.cell_size / 2
	_grid.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_NEVER
	_grid.update()
	for cell in maze.walls():
		_grid.set_point_solid(cell)
	_target = global_position


func _physics_process(_delta: float) -> void:
	var hero_center := _hero.global_position + Vector2(0, -8)
	if global_position.is_equal_approx(_target):
		var path := _grid.get_point_path(_cell(global_position), _cell(hero_center))
		if path.size() > 1:
			_target = path[1]
	global_position = global_position.move_toward(_target, SPEED)
	distance_to_hero = roundi(global_position.distance_to(hero_center))


func _cell(p: Vector2) -> Vector2i:
	return Vector2i((p / _grid.cell_size).floor())


func gym_state() -> Dictionary:
	return {"distance_to_hero": distance_to_hero}
