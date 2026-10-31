class_name GymItem
extends Node2D
## Root script of every gym item scene (gym/<item>.tscn).

## 기대 결과 문장. 앱의 항목 머리와 Godot 창 오버레이에 보입니다.
@export var expect: String = ""
## false면 입력 없이 돌립니다 (판정되거나 max_frames까지).
@export var uses_input: bool = true
## 창 없는 실행의 최대 프레임 수.
@export var max_frames: int = 600


## Override to register expectations with g.expect_within(...). Called once when the scene is ready.
func judge(_g: GymJudge) -> void:
	pass
