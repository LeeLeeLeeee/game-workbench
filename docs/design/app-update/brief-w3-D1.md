# 구현 D1 지시: 등록 소유권 1, 2, 3a단계

당신은 구현 D1입니다. worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs`, 브랜치 `app/w3-d1`(main에서 시작). 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md`와 `plan-wave3.md`를 읽고 따릅니다. 한국어로 기록합니다.

설계는 사용자가 승인한 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/registration/ownership.md`입니다(끝에 승인 기록). 7절 표의 **1단계, 2단계, 3a단계**만 합니다. 각 단계의 "통과 조건" 칸이 끝 기준입니다. 3b 이후는 하지 않습니다. 설계와 코드가 맞지 않는 곳을 찾으면 설계대로 억지로 맞추지 말고 노트에 적고 리드에게 알립니다.

- 단계마다 먼저 실패하는 테스트, 고친 뒤 통과. 단계마다 노트 `docs/design/app-update/notes/D1-<단계>.md`(한 일, 통과 조건별 결과와 재현 명령, 남은 것, 손댄 파일 목록). 성공 수치는 다시 돌려 같은 값이 나오는 명령과 함께 적습니다.
- 두 게임(`~/agent-lab/games/ink-archive`, `ember-miner`)은 읽기만 합니다. 이전과 재등록 시험은 임시 폴더에 복사한 게임으로만 합니다.
- 한 단계를 끝내면 노트를 먼저 완성하고 다음 단계로 넘어갑니다. 세 단계를 다 끝내면 마지막 답으로 단계별 결과와 노트 경로를 알려 줍니다.
