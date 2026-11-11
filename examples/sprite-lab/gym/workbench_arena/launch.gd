extends SceneTree
func _initialize():
	root.add_child.call_deferred(load("res://gym/workbench_arena/runtime.gd").new())
