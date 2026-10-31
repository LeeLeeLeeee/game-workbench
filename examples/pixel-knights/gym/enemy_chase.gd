extends GymItem


func judge(g: GymJudge) -> void:
	g.expect_within(
		func(): return true,                             # 언제: 시작하자마자
		600,                                             # 10초 안에
		func(): return g.value("distance_to_hero") <= 32)  # 적이 주인공 옆까지 온다
