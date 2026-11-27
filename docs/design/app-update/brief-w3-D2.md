# 구현 D2 지시: 맵 2판 1, 2, 3단계

당신은 구현 D2입니다. worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w1-files`, 브랜치 `app/w3-d2`(main에서 시작). 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md`와 `plan-wave3.md`를 읽고 따릅니다. 한국어로 기록합니다.

설계는 사용자가 승인한 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md`입니다(끝에 승인 기록). 7절 표의 **1단계(맵 2판), 2단계(맵 로더), 3단계(벽 가림 시험 방)**만 차례로 합니다. 각 단계의 통과 조건 칸이 끝 기준입니다. 4단계 이후는 하지 않습니다. 설계와 코드가 맞지 않는 곳은 노트에 적고 리드에게 알립니다.

- 앱이 게임에 넣는 애드온 원본은 `godot/addons/workbench_play/`입니다.
- 2단계의 "두 게임의 첫 방을 옮긴 복사본"은 임시 폴더에 복사한 게임으로만 합니다. 두 게임 원본은 읽기만 합니다.
- 3단계는 그림 AI 없이 회색 블록으로 만든 작은 쿼터뷰 방입니다. Godot 캡처(창 모드가 안 되면 헤드리스 뷰포트 캡처)로 인물이 뒷벽에는 가려지고 앞쪽 낮은 벽 앞에서는 보이는지를 남깁니다. Godot: `/Applications/Godot_mono.app/Contents/MacOS/Godot`.
- 단계마다 먼저 실패하는 테스트, 고친 뒤 통과. 단계마다 노트 `docs/design/app-update/notes/D2-<단계>.md`(한 일, 통과 조건별 결과와 재현 명령, 캡처, 남은 것, 손댄 파일 목록).
- 세 단계를 다 끝내면 마지막 답으로 단계별 결과와 노트 경로를 알려 줍니다.
