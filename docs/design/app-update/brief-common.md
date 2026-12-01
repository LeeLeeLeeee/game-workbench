# 앱 업데이트 공통 지시 (리드 claude-b)

지금 묶음: Wave 11(`plan-wave11.md`). 지난 묶음의 계획은 `plan.md`, `plan-wave2.md`부터 `plan-wave10.md`까지입니다.

계획: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/plan-wave11.md`
비교 자료: `docs/design/research/compare-25d.md`(특히 "검은 바탕 줄이기")
조사: `docs/design/research/tools-and-non-pixel.md`, 매뉴얼: `docs/manual/index.md`
먹물 서고를 로더로 옮긴 기록(Wave 7): `notes/W7-B0.md`…`W7-B5.md`, `notes/W7-B-original.md`
높이와 빛 설계: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/light-height/design.md`, 높이를 게임에 넣기 조사: `notes/next-height.md`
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
- **커밋은 직접 합니다(Wave 5부터).** 팀 창은 샌드박스 없이 돌아 `.git`에 쓸 수 있습니다. 받은 브랜치에만, 작업(단계)마다 따로 커밋합니다. 한 작업을 끝내면 다음 작업으로 넘어가기 전에 노트를 먼저 완성합니다. 샌드박스가 없으니 받은 범위 밖의 파일과 되돌리기 어려운 명령은 더 조심합니다.
- 확인용 앱을 띄울 때 앱 설정(user-data)에는 게임 복사본만 넣습니다. 앱은 설정에 있는 모든 게임 폴더에 파일을 씁니다(Wave 5 끝에 원본의 `host.json`이 바뀐 일).

## 테스트

- 작업마다 관련 단위 테스트(`cd app && npx vitest run <파일>`)와 `npm run typecheck`를 돌립니다. 전체 시험은 `cd app && npm run test:all`(Wave 8)입니다.
- 화면 흐름을 바꿨으면 관련 E2E만 돌립니다(`cd app && npx electron-vite build && npx playwright test <spec> --grep-invert "gym:"`).
- 전체 테스트는 모두 병합한 뒤 리드가 `cd app && npm run test:all`로 돌립니다. 단위·Godot·E2E·Python 시험을 차례로 실행하고, 마지막 표에 통과·실패·건너뜀 수와 제외한 gym 시험을 표시합니다.
- 버그를 고칠 때는 먼저 실패하는 테스트를 만들고, 고친 뒤 통과를 확인합니다.
- Godot: `/Applications/Godot_mono.app/Contents/MacOS/Godot` (4.7).

## 남길 것

- 단계마다 `docs/design/app-update/notes/W11-<단계>.md`(예: `W11-M0.md`, `W11-M1-app.md`)를 worktree에 씁니다. 한국어로, 짧게: 문제(G-번호), 원인(파일:줄), 바꾼 것, 테스트(명령과 결과), 남은 것, 손댄 파일 목록.
- 맡은 작업을 모두 끝내면 마지막 답으로 작업별 커밋 해시, 테스트 결과, 남은 문제를 한국어로 짧게 적습니다.

## 무엇까지 대비하나 (Wave 3에서 정함)

- 대비하는 것: 앱이 도중에 꺼지는 경우, Workbench 창 두 개가 같은 게임을 다루는 경우, 사용자·편집기·에이전트가 같은 파일(제작 파일, 맵 파일, 게임 파일)을 다른 곳에서 바꾸는 경우. 이때 사용자가 칠하거나 고친 것을 잃지 않고, 막히면 앱 안에서 빠져나갈 길이 있어야 합니다.
- 후속 문서에 적기만 하는 것: 외부 프로그램이 앱 전용 폴더(`.workbench/` 아래)를 바꾸는 경우, 두 시스템 호출 사이의 아주 짧은 순간에 끼어드는 경우.

## 시험이 건너뛰어지지 않았는지 보기

샌드박스에서는 일부 시험(게임 복사, Electron, Godot 창)이 건너뛰어지거나 멈춥니다. 결과를 적을 때 **통과, 실패, 건너뜀 수를 모두** 적고, 건너뛴 시험은 리드가 밖에서 돌리도록 노트에 명령과 함께 남깁니다. Wave 3에서 건너뛴 시험을 통과로 읽어 회귀를 늦게 잡았습니다.

## 다른 자리의 범위 (겹치지 않게)

- 설계 팀원(Claude, worktree `game-workbench-w6-b`, 브랜치 `app/w11-g`, 게임 복사본 `~/agent-lab/games/.wb-overnight/w11/`): 설계 노트, 애드온 `godot/addons/workbench_play/*.gd`, 게임 복사본.
- 구현 팀원(Codex, worktree `game-workbench-w6-c`, 브랜치 `app/w11-a`): 앱(`app/src/**`), 제작 도구(`tools/make/**`), 시험.
- 데이터 형식은 M0 노트가 정합니다. 바꿔야 하면 고치지 말고 리드에게 알립니다. 같은 파일을 고쳐야 하면 리드에게 알립니다.
