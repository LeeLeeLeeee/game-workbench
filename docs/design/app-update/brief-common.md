# 앱 업데이트 공통 지시 (리드 claude-a-5)

지금 묶음: Wave 3(`plan-wave3.md`). 지난 묶음(Wave 1·2a)의 계획은 `plan.md`입니다.

계획: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/plan-wave3.md`
기능 목록과 배경: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/game-cycles/features.md`
빈 곳 원문(G-번호): `/Users/iyeonghyeon/agent-lab/game-workbench/docs/game-cycles/gaps.md`

이 문서들은 본 저장소(`/Users/iyeonghyeon/agent-lab/game-workbench`)에서 읽기만 합니다. 코드는 받은 worktree에서만 고칩니다.

## 지킬 것

- 받은 worktree와 브랜치에서만 일합니다. 다른 worktree, 본 저장소의 코드, 두 게임 폴더(`~/agent-lab/games/*`)는 고치지 않습니다. 게임으로 시험해야 하면 임시 폴더에 복사해서 씁니다.
- `examples/`는 사용자의 실제 데이터라 고치지 않습니다.
- TypeScript에 `any`를 쓰지 않습니다. 불가피하면 `unknown`과 주석을 씁니다. 중첩 if 대신 early return을 씁니다.
- 받은 일만 합니다. 손대야 할 파일이 다른 작업의 범위(아래 "다른 자리의 범위")와 겹치면 고치지 말고 보고에 적습니다.
- push, 브랜치 삭제, 파일 대량 삭제를 하지 않습니다. 권한이나 샌드박스에 막히면 돌아가지 말고, 무엇이 막혔는지 보고하고 멈춥니다.
- **git add와 commit은 하지 않습니다.** 샌드박스가 `.git` 쓰기를 막습니다. 작업(T번호)마다 노트 끝에 손댄 파일 목록을 정확히 적으면 리드가 그 파일만 골라 작업마다 커밋합니다. 한 작업을 끝내면 다음 작업으로 넘어가기 전에 노트를 먼저 완성합니다.

## 테스트

- 작업마다 관련 단위 테스트(`cd app && npx vitest run <파일>`)와 `npm run typecheck`를 돌립니다.
- 화면 흐름을 바꿨으면 관련 E2E만 돌립니다(`cd app && npx electron-vite build && npx playwright test <spec> --grep-invert "gym:"`).
- gym 테스트는 돌리지 않습니다. 전체 테스트는 모두 병합한 뒤 리드가 한 번 돌립니다.
- 버그를 고칠 때는 먼저 실패하는 테스트를 만들고, 고친 뒤 통과를 확인합니다.
- Godot: `/Applications/Godot_mono.app/Contents/MacOS/Godot` (4.7).

## 남길 것

- 작업마다 `docs/design/app-update/notes/T<번호>.md`를 worktree에 쓰고 그 작업 커밋에 넣습니다. 한국어로, 짧게: 문제(G-번호), 원인(파일:줄), 바꾼 것, 테스트(명령과 결과), 남은 것, 손댄 파일 목록.
- 맡은 작업을 모두 끝내면 마지막 답으로 작업별 커밋 해시, 테스트 결과, 남은 문제를 한국어로 짧게 적습니다.

## 다른 자리의 범위 (겹치지 않게)

- 구현 D1(worktree `game-workbench-w1-bugs`, 브랜치 `app/w3-d1`): 등록(`app/src/main/assets/` transfer와 등록 판독, 동작 제작과 효과 재료의 판독), 설계 `docs/design/registration/ownership.md`
- 구현 D2(worktree `game-workbench-w1-files`, 브랜치 `app/w3-d2`): 맵 형식(`tools/make/map*.py`, `tools/make/tileset.py`의 materials, 앱의 맵 형식 코드), `godot/addons/workbench_play/`의 맵 로더(앱이 게임에 넣는 애드온 원본), 설계 `docs/design/map-wall/design.md`
- 같은 파일을 고쳐야 하면 고치지 말고 리드에게 알립니다.
