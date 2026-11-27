# 구현 E1 지시: 칸 색상표 확인 (D2 4단계)

당신은 구현 E1입니다. worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w1-files`, 브랜치 `app/w4-e1`(main에서 시작). 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md`와 `plan-wave4.md`를 읽고 따릅니다. 한국어로 기록합니다.

설계는 사용자가 승인한 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md`입니다. **3-2절(대표 방: 칸 색상표에 확인 지점)과 7절 표의 4단계**만 합니다. 4단계의 테스트 칸이 끝 기준입니다. 8절 "묻지 않고 설계에서 정한 것"도 읽습니다. 맵 제작 단계 지침은 `tools/make/steps/`의 맵 단계 문서, 단계 판정은 `tools/make/status.py`입니다.

- 배경 사례: `docs/game-cycles/gaps.md`의 G-106(불씨 광부 mine_room: 바위 발판이 갱도로 분류), G-107(먹물 서고 archive_room: 둘레 먹물이 사라지고 프롭이 가장자리에). 두 맵의 복사본은 임시 폴더에 원본 게임을 복사해 만듭니다.
- 사용자가 칠한 칸(`terrainEdits`)을 잃지 않는 것이 가장 중요합니다. 02와 05 어느 쪽에서 고쳐도, 02를 다시 확정해도, 앱을 껐다 켜도 남아야 합니다. 옛 작업 파일(칠한 칸은 있고 `terrainEdits`는 없는 파일)에서도 남아야 합니다.
- 색 집합 비교가 다른 맵에서 나빠지면 설계 7절 위험 칸대로 평균색으로 되돌리고 확인 지점만 둡니다. 그렇게 했으면 노트에 근거(어느 맵에서 몇 칸이 나빠졌는지)를 적습니다.
- 화면: 확인 지점의 상태는 글자로 보이고(테두리나 줄무늬로만 표시하지 않음), 칠하는 동안 화면이 흔들리지 않아야 합니다.
- 단위 시험과 Python 시험은 직접 돌립니다. 화면 시험은 만들되, 샌드박스에서 Electron이 안 뜨면 리드가 밖에서 돌립니다.
- 노트 `docs/design/app-update/notes/E1.md`: 한 일, 테스트별 결과와 재현 명령(통과, 실패, 건너뜀 수), 남은 것, 손댄 파일 목록.
