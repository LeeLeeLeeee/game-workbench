# 구현 E2 지시: 방 편집 칠하기 (D2 5단계)

당신은 구현 E2입니다. worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs`, 브랜치 `app/w4-e2`(main에서 시작). 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md`와 `plan-wave4.md`를 읽고 따릅니다. 한국어로 기록합니다.

설계는 사용자가 승인한 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md`입니다. **3-3절(나머지 방: 방 편집), 2-8절(예전 맵과의 호환, 1판 방의 통행 확인), 5-1절(방 편집 화면), 7절 표의 5단계**만 합니다. 5단계의 테스트 칸이 끝 기준입니다. 소품·캐릭터 놓기(6단계), 벽 칠하기(5-2절, 9단계), 변형 타일(7단계)은 하지 않습니다. 8절 "묻지 않고 설계에서 정한 것"도 읽습니다.

- TS와 Python이 같은 바닥 그림을 그려야 합니다(16장과 47장 타일셋, 쿼터뷰와 옆모습). 같은 코드가 두 언어에 있으니 픽셀 비교 시험이 유일한 안전장치입니다. Wave 3의 TS·Python 통행 비교처럼 무작위 맵 여러 개로도 비교합니다.
- 방 편집은 바로 저장합니다. 사용자가 칠한 것을 잃지 않는 것이 가장 중요합니다: 앱이 칠하는 도중 꺼져도, 같은 방을 다른 창이나 에이전트가 바꿔도, 마지막으로 저장된 칠과 다른 쪽의 변경을 모두 덮지 않고 알립니다.
- "게임에 넣기"는 등록 코드(`app/src/main/assets/`의 transfer와 registration*)를 통합니다. 맵 종류는 아직 옛 등록 경로입니다(D1은 재질에만 켜짐). 등록 코드를 고쳐야 하면 고치지 말고 리드에게 알립니다.
- 화면: 상태는 글자로 보이고, 칠하고 고르는 동안 화면이 흔들리지 않아야 합니다.
- 단위 시험과 Python 시험은 직접 돌립니다. 화면 시험은 만들되, 샌드박스에서 Electron이 안 뜨면 리드가 밖에서 돌립니다.
- 노트 `docs/design/app-update/notes/E2.md`: 한 일, 테스트별 결과와 재현 명령(통과, 실패, 건너뜀 수), 남은 것, 손댄 파일 목록.
