# 실제 확인 2차: T8 쿼터뷰 캐릭터만 (claude-a-4)

첫 실제 확인(`docs/game-cycles/verify-app-update.md`)에서 T8 주인공이 실패해, T8을 두 번 더 고쳤습니다. 이미지 실험 8장과 블라인드 판정을 거쳐 45° 카메라, 윗면을 강조한 참조 그림, 보이는 면을 구체적으로 적은 지시, 쿼터뷰 몸 방향 기본 3/4를 넣었습니다(`notes/T8.md`, `notes/T8-exp/README.md`). main에 들어갔고 `app/out`도 다시 빌드했습니다. 이번에는 T8만 실제 앱으로 다시 봅니다.

1. 지난번과 같은 분리 환경으로 앱을 띄웁니다(`~/agent-lab/games/.wb-overnight/README.md`, 잠금, nohup 운전대). 다시 빌드하지 않습니다. 확정 버튼은 누르지 않습니다.
2. 먹물 서고에서 새 캐릭터 `archive_hero_q2`를 밤의 `archive_hero`와 같은 SUBJECT와 소인 뼈대로 요청합니다. 몸 방향은 기본값 그대로 둡니다(3/4로 나와야 함). 새 에셋 화면의 참조 그림을 캡처합니다.
3. 앱에서 디자인 단계를 실행해 후보가 나오면 멈춥니다.
4. 판정: 계획을 모르는 서브 에이전트에게 이름표 없는 시트 셋을 보여 줍니다. 밤의 `archive_hero` 디자인, 지난 확인의 `archive_hero_q` 후보, 이번 `archive_hero_q2` 후보입니다. 순서를 섞고 이름을 바꿔서 보여 주고, 지난번과 같은 질문을 합니다(세로 각도, 정수리와 어깨 윗면, 다리 원근, 든 물건, 깨진 곳, 쿼터뷰 바닥에 어울리는 순서). 답을 그대로 적습니다.
5. 결과를 `docs/game-cycles/verify-app-update.md` 끝에 '2차 확인(T8)' 절로 적고, 캡처는 `caps/verify2-T8-*.png`. 앱을 닫고 잠금을 풉니다. 끝나면 `agent-team send claude-a-5`로 보고합니다.
