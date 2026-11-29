# 앱 업데이트 공통 지시 (리드 claude-b)

지금 묶음: Wave 5(`plan-wave5.md`). 지난 묶음의 계획은 `plan.md`, `plan-wave2.md`, `plan-wave3.md`, `plan-wave4.md`입니다.

계획: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/plan-wave5.md`
맵·벽·배치 설계: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md` (7절이 단계표)
등록 소유권 설계: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/registration/ownership.md` (7절이 단계표)
남은 일 목록: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/followups.md`

이 문서들은 본 저장소(`/Users/iyeonghyeon/agent-lab/game-workbench`)에서 읽기만 합니다. 코드는 받은 worktree에서만 고칩니다.

## 지킬 것

- 받은 worktree와 브랜치에서만 일합니다. 다른 worktree, 본 저장소의 코드, 두 게임 폴더(`~/agent-lab/games/*`)는 고치지 않습니다. 게임으로 시험해야 하면 임시 폴더에 복사해서 씁니다.
- `examples/`는 사용자의 실제 데이터라 고치지 않습니다.
- TypeScript에 `any`를 쓰지 않습니다. 불가피하면 `unknown`과 주석을 씁니다. 중첩 if 대신 early return을 씁니다.
- 받은 일만 합니다. 손대야 할 파일이 다른 작업의 범위(아래 "다른 자리의 범위")와 겹치면 고치지 말고 보고에 적습니다.
- push, 브랜치 삭제, 파일 대량 삭제를 하지 않습니다. 권한이나 샌드박스에 막히면 돌아가지 말고, 무엇이 막혔는지 보고하고 멈춥니다.
- **git add와 commit은 하지 않습니다.** 샌드박스가 `.git` 쓰기를 막습니다. 작업(단계)마다 노트 끝에 손댄 파일 목록을 정확히 적으면 리드가 그 파일만 골라 작업마다 커밋합니다. 한 작업을 끝내면 다음 작업으로 넘어가기 전에 노트를 먼저 완성합니다.

## 테스트

- 작업마다 관련 단위 테스트(`cd app && npx vitest run <파일>`)와 `npm run typecheck`를 돌립니다.
- 화면 흐름을 바꿨으면 관련 E2E만 돌립니다(`cd app && npx electron-vite build && npx playwright test <spec> --grep-invert "gym:"`).
- gym 테스트는 돌리지 않습니다. 전체 테스트는 모두 병합한 뒤 리드가 한 번 돌립니다.
- 버그를 고칠 때는 먼저 실패하는 테스트를 만들고, 고친 뒤 통과를 확인합니다.
- Godot: `/Applications/Godot_mono.app/Contents/MacOS/Godot` (4.7).

## 남길 것

- 단계마다 `docs/design/app-update/notes/W5-<줄><단계>.md`(예: `W5-A6.md`, `W5-C3b.md`)를 worktree에 씁니다. 한국어로, 짧게: 문제(G-번호), 원인(파일:줄), 바꾼 것, 테스트(명령과 결과), 남은 것, 손댄 파일 목록.
- 맡은 작업을 모두 끝내면 마지막 답으로 작업별 커밋 해시, 테스트 결과, 남은 문제를 한국어로 짧게 적습니다.

## 무엇까지 대비하나 (Wave 3에서 정함)

- 대비하는 것: 앱이 도중에 꺼지는 경우, Workbench 창 두 개가 같은 게임을 다루는 경우, 사용자·편집기·에이전트가 같은 파일(제작 파일, 맵 파일, 게임 파일)을 다른 곳에서 바꾸는 경우. 이때 사용자가 칠하거나 고친 것을 잃지 않고, 막히면 앱 안에서 빠져나갈 길이 있어야 합니다.
- 후속 문서에 적기만 하는 것: 외부 프로그램이 앱 전용 폴더(`.workbench/` 아래)를 바꾸는 경우, 두 시스템 호출 사이의 아주 짧은 순간에 끼어드는 경우.

## 시험이 건너뛰어지지 않았는지 보기

샌드박스에서는 일부 시험(게임 복사, Electron, Godot 창)이 건너뛰어지거나 멈춥니다. 결과를 적을 때 **통과, 실패, 건너뜀 수를 모두** 적고, 건너뛴 시험은 리드가 밖에서 돌리도록 노트에 명령과 함께 남깁니다. Wave 3에서 건너뛴 시험을 통과로 읽어 회귀를 늦게 잡았습니다.

## 다른 자리의 범위 (겹치지 않게)

- 구현 A(worktree `game-workbench-w5-a`, 브랜치 `app/w5-a`): 방 편집의 놓기(6단계), 맵의 벽(9단계), 재료 고르기와 여러 방(10단계). 주로 `app/src/shared/maker/room*.ts`, `map.ts`, `app/src/main/maker/roomEditor.ts`, `roomResources.ts`, `app/src/renderer/assets/maker/RoomEditor.tsx`, `tools/make/map.py`, `godot/addons/workbench_play/map.gd`.
- 구현 B(worktree `game-workbench-w5-b`, 브랜치 `app/w5-b`): 벽 세트 새 에셋 종류 `wall`(8단계). 새 파일 위주: `tools/make/kinds/` 아래 벽 처리, 종류 등록, 제작 화면의 벽 단계. 벽 조각 파일 형식(`wall.json`)은 설계 2-6절과 3단계 시험 방(`tools/make/tests/map_wall/wall_fixture.py`)을 따릅니다. 맵 파일과 방 편집 코드는 고치지 않습니다.
- 구현 C(worktree `game-workbench-w5-c`, 브랜치 `app/w5-c`): 등록 자동 복구(3b), 나머지 정적 에셋의 v2 등록(4단계), 맵 다시 넣기 거절 풀기. 주로 `app/src/main/assets/registration*.ts`, `transfer.ts`, `materialRegistration.ts`, 할 일 판정.
- A와 B는 `wall.json`을 함께 씁니다. 형식을 바꿔야 하면 고치지 말고 리드에게 알립니다. A와 C는 맵 등록에서 만납니다. A는 "게임에 넣기"가 부르는 등록 함수를 고치지 않고, C는 방 편집 화면을 고치지 않습니다.
- 같은 파일을 고쳐야 하면 고치지 말고 리드에게 알립니다.
