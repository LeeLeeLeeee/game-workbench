extends GymItem

func judge(g: GymJudge) -> void:
	g.expect_within(
		func(): return g.pressed("jump") and g.value("frames_since_floor") <= 5,
		3,
		func(): return g.value("velocity_y") < 0)
