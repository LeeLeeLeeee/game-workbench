extends SceneTree
func _initialize():
	root.add_child.call_deferred(load("res://runtime.gd").new())
