extends SceneTree

const Play = preload("workbench_play.gd")

func _initialize():
	run.call_deferred()

func fail(message: String):
	printerr("WORKBENCH_PLAY: " + message)
	quit(1)

func run():
	var args := {}
	for arg in OS.get_cmdline_user_args():
		var pair := arg.split("=", true, 1)
		args[pair[0]] = pair[1] if pair.size() > 1 else true
	var path: String = args.get("--scene", "")
	var packed := load(path) as PackedScene
	if not packed:
		fail("전투 장면을 열 수 없습니다: " + path)
		return
	var battle := packed.instantiate()
	if not battle.has_method("workbench_combat_case") or battle.get_method_argument_count("workbench_combat_case") != 4:
		battle.free()
		fail("전투 장면 루트에 workbench_combat_case(case, skill_path, attacker_asset, target_asset) 함수가 필요합니다. 03 잇기 안내를 확인하세요.")
		return
	if args.has("--validate"):
		battle.free()
		quit()
		return
	var data = JSON.parse_string(FileAccess.get_file_as_string(args.get("--input", "")))
	if not data is Dictionary or data.cases.size() != 1:
		battle.free()
		fail("검사 상황을 읽을 수 없습니다.")
		return
	var entry: Dictionary = data.cases[0]
	root.add_child(battle)
	var play = battle.call("workbench_combat_case", entry, data.skillPath, data.attackerAsset, entry.targetAssetPath)
	if not play is Play or not play.is_inside_tree() or not battle.is_ancestor_of(play) or play.state.is_empty():
		fail("연결 함수가 설정된 Workbench Play 노드를 반환해야 합니다.")
		return
	if play.skill != entry.skillFile or play.view != entry.view or play.durations != entry.durations:
		fail("전투 장면의 스킬, 시점 또는 공격 동작 시간이 검사에 쓴 파일과 다릅니다.")
		return
	play.set_physics_process(false)
	play.use_bare_hands_for_check()
	var events := []
	play.combat_event.connect(func(event): events.append(event))
	await physics_frame
	await physics_frame
	var inputs: Array = entry.scene.inputs
	var aim: Dictionary = entry.scene.aim
	var input := {"aimX":aim.x,"aimY":aim.y,"dx":0,"dy":0,"fire":false}
	var index := 0
	for time in int(entry.scene.durationMs):
		while index < inputs.size() and inputs[index].time <= time:
			input = inputs[index]
			index += 1
		play.step_check(input)
	var actual: Dictionary = play.snapshot()
	actual.events = events
	var file := FileAccess.open(data.resultPath, FileAccess.WRITE)
	if not file:
		fail("검사 결과 파일을 쓸 수 없습니다.")
		return
	file.store_string(JSON.stringify({"checks":[{"caseId":entry.caseId,"actual":actual}]}, "  "))
	file.close()
	battle.free()
	await process_frame
	quit()
