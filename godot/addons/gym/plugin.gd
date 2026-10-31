@tool
extends EditorPlugin


func _enable_plugin() -> void:
	add_autoload_singleton("Gym", "res://addons/gym/gym.gd")


func _disable_plugin() -> void:
	remove_autoload_singleton("Gym")
