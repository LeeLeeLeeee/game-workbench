extends GymItem


func judge(g: GymJudge) -> void:
	g.expect_within(
		func(): return g.pressed("jump") and g.value("frames_since_floor") <= 5,  # 언제
		3,                                                                       # 몇 프레임 안에
		func(): return g.value("velocity_y") < 0)                                # 무엇이 참
