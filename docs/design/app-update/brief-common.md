# 앱 업데이트 공통 지시 (리드 claude-a-5)

지금 묶음: Wave 4(`plan-wave4.md`). 지난 묶음의 계획은 `plan.md`, `plan-wave2.md`, `plan-wave3.md`입니다.

계획: `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/plan-wave4.md`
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

## 무엇까지 대비하나 (Wave 3에서 정함)

- 대비하는 것: 앱이 도중에 꺼지는 경우, Workbench 창 두 개가 같은 게임을 다루는 경우, 사용자·편집기·에이전트가 같은 파일(제작 파일, 맵 파일, 게임 파일)을 다른 곳에서 바꾸는 경우. 이때 사용자가 칠하거나 고친 것을 잃지 않고, 막히면 앱 안에서 빠져나갈 길이 있어야 합니다.
- 후속 문서에 적기만 하는 것: 외부 프로그램이 앱 전용 폴더(`.workbench/` 아래)를 바꾸는 경우, 두 시스템 호출 사이의 아주 짧은 순간에 끼어드는 경우.

## 시험이 건너뛰어지지 않았는지 보기

샌드박스에서는 일부 시험(게임 복사, Electron, Godot 창)이 건너뛰어지거나 멈춥니다. 결과를 적을 때 **통과, 실패, 건너뜀 수를 모두** 적고, 건너뛴 시험은 리드가 밖에서 돌리도록 노트에 명령과 함께 남깁니다. Wave 3에서 건너뛴 시험을 통과로 읽어 회귀를 늦게 잡았습니다.

## 다른 자리의 범위 (겹치지 않게)

- 구현 E1(worktree `game-workbench-w1-files`, 브랜치 `app/w4-e1`): 맵 제작의 칸 색상표 단계(02)와 배치 단계(05)의 지형 수정(`terrainEdits`), 02 확인 지점, 그 화면. 설계 `docs/design/map-wall/design.md` 3-2절, 7절 4단계.
- 구현 E2(worktree `game-workbench-w1-bugs`, 브랜치 `app/w4-e2`): 등록 맵 화면의 방 편집(칠하기), TS 타일 고르기와 바닥 그리기, "이 방으로 새 방", 1판 방의 통행 확인. 설계 3-3절, 2-8절, 5-1절, 7절 5단계.
- 그림 실험(worktree `game-workbench-w4-art`, 브랜치 `app/w4-art`): 벽 세트 그림 실험(앱 코드 없음)과 쿼터뷰 참조 그림의 정수리(`app/src/shared/maker/stickFigure.ts`).
- E1과 E2는 둘 다 `tools/make/map.py`와 `app/src/shared/maker/map.ts`에 닿을 수 있습니다. 서로의 함수를 고치지 말고 새 함수나 새 파일로 나누고, 같은 함수를 고쳐야 하면 고치지 말고 리드에게 알립니다.
- 같은 파일을 고쳐야 하면 고치지 말고 리드에게 알립니다.
