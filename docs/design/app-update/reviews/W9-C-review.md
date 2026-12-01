P1 0건, P2 0건, P3 3건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 9 C 줄 · 브랜치 `app/w9-c` 1d403607(C1), 26a1940c(C2), 1fe08b84(C3), e4e813d5(C4), f8bd7b30(C5), c82e5188(C6), 기준 b0d6c349 · 노트 `notes/W9-C1.md`–`W9-C6.md`. 목표는 `plan-wave9.md`의 "C 줄"과, 리드가 더한 C5(옆모습 방에 발 디딜 곳이 없다는 알림)와 C6(옆모습 지형 "그리지 않음")입니다.

여섯 항목 모두 목표대로 됐습니다. 리드가 특히 물은 둘의 답은 이렇습니다.
- **C1 시간 제한:** 정상 실행을 느리게 하지 않고, 지금 시험 가운데 제한에 걸리는 것도 없습니다. 단계 제한은 Wave 8에서 잰 실행 시간의 2.4–17배입니다(제한/Wave 8 시간: 단위 10분/138초, Godot 10분/36초, E2E 30분/736초, Python 10분/231초), 시험 안 하위 프로세스 제한은 10–60초입니다. 단위 시험 전체(gym 제외)를 돌리자 2,322개 통과, 5개 건너뜀이었고, 걸린 시간 137초도 Wave 8(138초)과 같았습니다. 시간 초과는 0건이었습니다.
- **C6 "그리지 않음":** 그리지 않은 칸은 편집 화면, Godot 확인 장면의 바닥 그림, 게임에 넣은 바닥 그림(`map-ground.png`)에서 모두 투명합니다(E2E가 알파 0과 255를 읽음). 애드온 로더는 옆모습 방의 바닥을 이 PNG 한 장으로 그리므로, 게임에서도 그 칸은 게임 배경이 보입니다. 옛 방, 곧 이 설정을 켠 적이 없는 방은 바뀌지 않습니다. 전처럼 저장된 바닥 그림을 그대로 씁니다. 불씨 광부 W9 복사본의 갱도 첫 방(`mine_room`)도 "게임에 넣은 에셋"에서 열어 방 편집 탭을 보기만 해서는 방 파일이 바뀌지 않았습니다(아래 "확인한 동작").

남은 것은 작은 것 셋입니다. 둘은 C1의 실행기가 드문 조건에서 하는 일이고(P3-1, P3-2), 하나는 C5의 맞춤법입니다(P3-3).

## P3

### P3-1. 심볼릭 링크 경로로 `run-all.mjs`를 부르면 시험을 하나도 돌리지 않고 통과로 끝납니다

[run-all.mjs](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/run-all.mjs) 마지막 줄(`if (process.argv[1] === fileURLToPath(import.meta.url))`)

C1은 시험에서 `runSuite`를 불러 쓰려고, 파일을 직접 실행했을 때만 `main()`을 부르게 바꿨습니다. 그 판단에 쓰는 두 값이 경로 표기에서 갈립니다. `process.argv[1]`은 부른 경로 그대로이고, `import.meta.url`은 심볼릭 링크를 푼 실제 경로입니다. 그래서 `node /tmp/…/app/tests/run-all.mjs`처럼 링크가 낀 절대 경로로 부르면 `main()`이 돌지 않습니다. 아무 출력 없이 종료 코드 0으로 끝납니다. macOS에서는 `/tmp`와 `os.tmpdir()`(`/var/folders/…`)가 모두 링크라, 임시 worktree에서 이렇게 부르기 쉽습니다.

같은 조건을 작은 파일로 재현했습니다. `/tmp/…`로 부를 때와 링크 폴더로 부를 때 모두 판단이 거짓이었습니다. `brief-common.md`의 명령 `cd app && npm run test:all`과 `node tests/run-all.mjs`(상대 경로)는 작업 폴더가 실제 경로라 문제없이 돕니다.

**고칠 방향.** `realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)`로 비교합니다.

### P3-2. E2E 단계가 시간 제한에 걸려 끊기면 Electron 창이 남습니다

[run-all.mjs](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/run-all.mjs) `stopStage`(`process.kill(-child.pid, 'SIGKILL')`)

단계가 시간 제한을 넘으면 실행기는 그 단계의 프로세스 그룹 전체에 곧바로 `SIGKILL`을 보냅니다. 그런데 Playwright는 Electron을 띄울 때 따로 된 프로세스 그룹으로 띄웁니다(`playwright-core`의 `spawnOptions`, `detached: process.platform !== "win32"`). Playwright는 원래 자기가 끝날 때 그 그룹을 정리하지만, `SIGKILL`을 받으면 정리할 틈이 없습니다. 그래서 E2E가 멈춰 30분 제한에 걸리면, 멈춰 있던 앱 창과 그 앱이 띄운 프로세스가 실행기가 끝난 뒤에도 남습니다. Wave 8 T3에서 남는 프로세스를 0으로 맞춘 것과 어긋납니다. 시간 제한에 걸릴 때만 생기는 일이라 직접 재현하지는 않았고, 코드와 Playwright 소스로 확인했습니다.

**고칠 방향.** 먼저 그룹에 `SIGTERM`을 보내고, 몇 초 기다린 뒤에도 남아 있으면 `SIGKILL`을 보냅니다. Playwright는 `SIGTERM`을 받으면 띄운 브라우저와 Electron을 닫습니다.

### P3-3. C5 안내의 "발 딛을 곳"은 "발 디딜 곳"이 맞습니다

[RoomEditor.tsx](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/RoomEditor.tsx) `footingWarning`

"딛다"는 "디디다"의 준말이라 모음으로 시작하는 어미(-을)와는 어울리지 않습니다. 화면 문구 "발 딛을 곳이 없습니다: …"는 "발 디딜 곳이 없습니다: …"가 맞습니다. 노트 제목은 "발 디딜 곳"이라 둘이 다르기도 합니다. E2E "warns about missing footing"도 같은 문자열을 찾으므로 함께 바꿉니다.

## 항목별 확인

| 항목 | 목표 | 결과 |
|---|---|---|
| C1 전체 시험 시간 제한 | 단계마다 시간 제한, 하위 프로세스를 띄우는 시험에도 시간 제한. 멈추면 어느 시험인지 보이며 실패로 끝남 | 됨. 단계가 멈추면 "<단계> 시험 시간 제한 초과"를 보이고 다음 단계도 돌린 뒤 종료 코드 1로 끝납니다(새 단위 시험). 시험 안의 `execFileSync`, `spawnSync` 예순여 곳에 10–60초 제한과 `SIGKILL`이 붙어, 멈춘 Python이 그 시험 이름과 `ETIMEDOUT`으로 실패합니다. 단계 전체가 멈출 때는 단계 이름만 보이지만, 시험 하나가 멈추는 경우는 Vitest와 Playwright의 시험별 제한이 이미 이름을 보이므로 문제로 세지 않았습니다 |
| C2 닿지 않는 칸을 방 그림 위에 | 좌표 목록만이 아니라 방 그림에도 | 됨. 쿼터뷰 방에서 도구와 상관없이(기본 "놓기"에서도) 닿지 않는 칸을 음영으로 칠하고, 높이가 있는 칸은 그 윗면에 칠합니다. E2E가 "놓기"에서 닿지 않는 칸에만 음영이 있는지 봅니다 |
| C3 맞음 줄의 거리 | 몇 px의 답인지 적고, 반복표에서 고른 거리를 따름 | 됨. 고른 거리가 있으면 그 거리로 그리고 판정하며, 맞음 줄에 "(N px)"나 "피격자 거리 N px"를 붙입니다. E2E가 노트의 네 경우(옆모습 "바닥에 깔림" 스킬을 0px에 고르면 빗나감, 32px이면 명중, 쿼터뷰 "직접 때림" 스킬은 자동 거리 26px 명중, 96px 빗나감)를 봅니다 |
| C4 표시 파일이 없는 3판 방 | 파일이 없으면 "벽·빛·통행이 나오지 않습니다"를 앞세움 | 됨. 표시 파일 `workbench-map.json`이 없을 때(`missing`)와 파일은 있고 `maps`가 비어 있을 때를 나눕니다. 없을 때는 "벽·빛·통행이 나오지 않습니다. 게임 폴더에 workbench-map.json이 없습니다…"를 먼저 보입니다. E2E가 등록 확인창을 연 채로 파일을 지우면 확인 단추가 꺼지고 그 문구가 단추 설명이 되며, 게임 파일은 그대로인지 봅니다 |
| C5 옆모습 발 디딜 곳 | 통행이 모두 걸음인 옆모습 방에 알림 | 됨. 불씨 광부 W9 복사본의 갱도 첫 방(E0 사례)을 방 편집으로 열자 "발 딛을 곳이 없습니다: 바닥 지형의 통행을 막힘이나 발판으로 바꾸세요"가 떴습니다(맞춤법은 P3-3). 막지 않고 알리기만 해서 등록은 됩니다 |
| C6 옆모습 지형 "그리지 않음" | 지형마다 끄고 켬, 확인 장면과 게임 바닥 그림에 적용 | 됨(위). 쿼터뷰 방과 옛 방(1판)에는 이 칸이 나오지 않습니다(E2E). 같은 방을 두 창에서 고친 뒤 작업 초안을 복구할 때, 한 창의 "그리지 않음"과 다른 창의 통행 바꿈을 둘 다 지킵니다(단위 시험) |

프로젝트 규칙의 `any`는 쓰지 않았습니다.

## 확인한 동작

c82e5188을 main 저장소의 `git clone --shared` 임시 복제본에서 꺼냈습니다. `node_modules`만 C 줄을 만든 worktree `game-workbench-w6-c`(Wave 6 때 만든 이름을 계속 씀)의 것을 연결했고, 리뷰 worktree(`game-workbench-rev2`, 위 링크 기준)와 게임 복사본은 고치지 않았습니다.

- vitest 전체(gym 제외): 2,322 통과, 5 건너뜀, 137초. 시간 초과 0. `npm run typecheck` 오류 0.
- E2E `room-editor`의 "paints room height and stairs", "publishes changed height", "keeps the stage in place", "warns about missing footing", "hides a side terrain": 5 통과.
- E2E `skill-range-top`, `skills`의 노트 C3 다섯: 5 통과.
- 불씨 광부 W9 복사본(`~/agent-lab/games/.wb-overnight/w9/ember-miner`)을 임시 폴더로 복사해 앱으로 열기(임시 E2E 시험 파일, 저장소에는 넣지 않음):
  - "게임에 넣은 에셋"의 갱도 첫 방을 열고 방 편집 탭으로 감: 바뀐 파일은 앱이 늘 쓰는 관리 파일(`.gitignore` 셋, `art/make/.aseprite-bridge/host.json`)뿐이고 방 파일은 그대로.
  - "방 편집 열기"를 누름: 작업 배치 `05-map/placement.json`이 1판에서 2판으로 바뀜. 누를 때 바뀐다는 안내대로라 문제가 아님. 지형 둘 모두에 "그리지 않음" 칸이 있고, C5 안내가 뜸.
- `run-all.mjs`의 실행 판단: 같은 조건의 작은 파일로 `/tmp` 경로, 링크 폴더 경로, 상대 경로, `npm run`을 비교(P3-1).
- 하지 않음: `npm run test:all` 전체 실행(리드가 돌림), Godot 창으로 숨긴 칸을 실제로 그려 보기(바닥 PNG의 알파로 대신함).
