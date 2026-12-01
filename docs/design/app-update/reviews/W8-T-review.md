P1 0건, P2 0건, P3 2건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 8 T 줄 · 브랜치 `app/w8-t` 9b641fdc(T1), eace4493(T2), db0b9415(T3), cc0fe214(T4), 기준 ec0a76f8 · 노트 `notes/W8-T1.md`–`W8-T4.md`, 지시서 `brief-w8-T.md`.

T 줄은 환경에 따라 실패하거나 건너뛰던 시험을 고치고(T1–T3), 전체 시험을 한 명령(`npm run test:all`)으로 모았습니다(T4). T1–T3는 실패의 원인을 고쳤고, 건너뛰기, 시간 늘리기, 기대값 완화로 덮은 곳은 찾지 못했습니다. 시험 시간 제한은 하나도 바뀌지 않았습니다. 건너뛰기는 오히려 줄었습니다. 전에는 환경 변수(`WB_REGISTRATION_GAMES`)를 켜야만 실행되던 등록 게임 시험과, 예제가 없으면 건너뛰던 부위 시험이 이제 기본으로 실행됩니다. 고정 자료는 지키려던 것을 그대로 지킵니다. Python 고정 자료로 잰 부위 측정값이 사용자의 예제 폴더로 잰 값과 완전히 같았고, 등록 시험은 원본 게임(먹물 서고, 불씨 광부)의 정해진 커밋만 읽어 원본 작업 폴더를 건드리지 않았습니다.

다만 시험이 덜 지키게 된 곳이 둘 있습니다. 하나는 에이전트 실행 파일을 찾는 순서 중 "Homebrew 폴더가 nvm보다 먼저"를 보던 확인이 빠진 것입니다(P3-1). 다른 하나는 등록 시험 두 파일에서 게임 복사 범위가 좁아져, "다른 에셋 파일을 건드리지 않음" 확인이 덜 넓어진 것입니다(P3-2). 둘 다 노트에 적혀 있지 않습니다.

## P3

### P3-1. "Homebrew 폴더가 nvm보다 먼저" 찾는 순서를 더는 시험하지 않습니다

[agent-launch.test.ts](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/agent-launch.test.ts) 10–21행(`statSync` 가리기), 105–118행 · [executable.ts](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/agents/executable.ts) `usualDirs`

T2는 이 기기에 실제로 설치된 Codex가 시험의 가짜 실행 파일보다 먼저 잡히던 실패를 고쳤습니다. 고친 방법은 `/opt/homebrew/bin`과 `/usr/local/bin`의 `claude`, `codex`를 시험 안에서 없는 것으로 보이게 하는 것입니다. 이 방법은 맞습니다. 그런데 옛 시험에 있던 줄도 함께 빠졌습니다. 그 줄은 "보통 설치 폴더(Homebrew)가 nvm 폴더보다 먼저"를 확인했습니다. 실제 Homebrew 설치에 기대던 줄이라 가리기와 함께 둘 수 없었고, 대신할 확인은 들어가지 않았습니다. 앱을 Dock에서 열면 PATH가 짧아서, 이 순서가 어떤 `claude`를 실행할지 정합니다.

임시 복제본에서 `usualDirs`의 순서를 nvm이 먼저 오게 바꾸고 `agent-launch`, `agent-runner` 시험을 돌렸습니다. 28개 모두 통과했습니다. 이 순서가 깨져도 잡는 시험이 없다는 뜻입니다.

**고칠 방향.** 순서 자체를 보는 한 줄을 더합니다. 가짜 홈 폴더로 `usualDirs('/h')`를 부르고, `/opt/homebrew/bin`의 자리가 `/h/.nvm/...`보다 앞인지 확인하면 실제 설치 여부와 상관없이 확인됩니다.

### P3-2. 등록 시험 두 파일에서 게임 복사 범위가 좁아져 "다른 파일을 건드리지 않음" 확인이 덜 넓습니다

- [material-registration.test.ts](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/material-registration.test.ts) 82–89행(`fixture`), 170–198행
- [map-registration.test.ts](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/map-registration.test.ts) 27–33행(`fixture`)

T1이 원본 게임의 작업 폴더 대신 정해진 커밋에서 꺼내도록 바꾸면서, 두 시험이 꺼내는 범위도 줄었습니다.
- 재질 시험 "migrates %s/%s without copying and publishes the changed root PNG only": 전에는 게임 전체(`full`, `['.']`)를 복사했습니다. 지금은 그 에셋의 제작 폴더와 등록 폴더, `.workbench/settings.json`, 팔레트만 꺼냅니다. 이 시험은 두 번째 등록이 아무 파일도 바꾸지 않는지 게임 전체의 스냅숏으로 봅니다(185–187행). 그런데 이제 그 게임 안에 다른 에셋이 없습니다.
- 맵 등록 시험(`map-registration`)의 `fixture`: 전에는 `art/make` 전체(여덟 에셋의 제작 폴더)를 복사했습니다. 지금은 그 방과 타일셋의 제작 폴더만 꺼냅니다. 승인 없이 등록할 때와 생성 폴더 경로를 거절할 때 게임 전체 스냅숏이 그대로인지 보는 확인(`snapshot(game)`)이 이제 다른 에셋의 제작 폴더를 담지 않습니다.

그래서 등록이 실수로 옆 에셋의 제작 폴더나 등록 기록을 건드리는 고장이 생겨도 이 두 시험은 잡지 못합니다. 지금 코드에 그런 고장이 있다는 뜻은 아닙니다. 노트에는 범위를 줄였다는 말이 없습니다.

**고칠 방향.** 재질 시험은 `copyV1RegistrationGame(name, game, asset, ['.'])`로 전처럼 게임 전체를 꺼냅니다. Godot 등록 시험은 이미 이렇게 하고 있고, 커밋에서 꺼내므로 원본 작업 폴더의 변경에 흔들리지 않습니다. 맵 등록 시험은 `'art/make'` 전체를 꺼냅니다. 속도 때문에 줄였다면 그 이유를 T1 노트에 적습니다.

## 단계별 확인

| 단계 | 지킬 것 | 결과 |
|---|---|---|
| T1 고정 게임 상태 | 원본 작업 폴더의 변경과 이후 커밋에 흔들리지 않음, 원본은 읽기만 | 됨. 먹물 서고 `45b0e2be`, 불씨 광부 `3db87fe1`을 `git archive`로 꺼냅니다. 두 커밋에는 1판 등록 기록만 있고 2판 기록(`registered-v2.json`, `.workbench-registration`)이 없습니다. 그래서 "1판을 2판으로 옮기는" 시험의 전제가 맞습니다. 커밋에 빠진 것은 `archive_tiles`의 제작 폴더 파일뿐이라, 1판 기록은 저장소의 고정 자료로, 제작 출력 8개는 같은 커밋의 `assets/characters/archive_tiles`(게임에 들어간 파일)에서 채웁니다. 관련 시험을 돌리기 전과 뒤에 두 원본의 `git status`가 같았습니다 |
| T1 원본이 없는 컴퓨터 | 이유를 보이며 건너뜀 | 됨. `HOME`을 빈 폴더로 두고 돌리자 "Requires …/agent-lab/games/ink-archive with Git commit 45b0e2be…"를 보이고 건너뛰었습니다 |
| T2 `agent-launch` | PATH 격리 | 됨. 다만 찾는 순서 확인 하나가 빠짐(P3-1) |
| T2 `asset-intents` | 시간 초과를 늘리지 않고 원인을 고침 | 됨. 원래 실패는 창 크기를 바꾼 직후 옛 배율 목록의 단추를 누르는 경합이었습니다. 이제 창 크기를 바꾼 뒤 배율 단추가 새 목록으로 바뀔 때까지 기다리고 누릅니다. 창 폭마다 나와야 할 배율(1440px 1–3배, 1100px 1–2배, 1920px 2–4배)을 적어 확인하므로 전보다 엄격합니다 |
| T2 동시 실행 시간 초과 | 시간 늘리기로 덮지 않음 | 됨. 단위 시험 작업자를 기본값(CPU 수에 따름)에서 3개로 줄였고(`vitest.config.ts`), 시간 제한은 그대로입니다. 지시서가 원인으로 든 "동시 실행 수"를 고친 것입니다 |
| T2 `test_bench_parts.py`, 애니메이션 시험 `test_clip.py`, `test_outline_rules.py`, `test_rigmotion.py` | `examples/`를 고치지 않고 자기 고정 자료 | 됨. 고정 자료 파일은 사양(`spec.json`, 판정에 쓰는 필드만 남김)을 빼고 사용자의 `examples/` 작업 폴더와 바이트까지 같습니다. 여섯 캐릭터의 부위 측정 결과 전체가 고정 자료와 `examples/`에서 같았고, 기준 숫자(`BASELINE`)는 바뀌지 않았습니다. 예제가 없으면 건너뛰던 것이 이제 늘 실행됩니다 |
| T3 남는 가짜 에이전트 | 찾아 정리, 남는 프로세스 0 | 됨. 가짜 에이전트가 부모가 사라지면 자식을 끄고 끝납니다. 이 감시를 지우면 새 시험 "reaps a fake agent …"가 실패했습니다. 시험 뒤 `ps`에 남은 가짜 에이전트와 그 자식(`sleep 600`)은 0개였습니다 |
| T4 한 명령 | `npm run test:all`이 단위, Godot, E2E, Python의 통과·실패·건너뜀과 gym 제외를 표로 보이고, 실패면 실패로 끝남 | 코드로 확인. 실행기가 0이 아닌 값으로 끝나거나 결과 파일을 못 읽으면 종료 코드가 1입니다. E2E는 `test:e2e`가 먼저 빌드하고, Playwright 재시도가 꺼져 있어 `flaky`를 통과에 더해도 숨는 실패가 없습니다. 전체 실행은 리드가 돌리는 중이라 하지 않았습니다 |

프로젝트 규칙의 `any`는 쓰지 않았습니다. `agent-launch`의 `vi.mock`도 `typeof import('node:fs')`로 타입을 둡니다.

## 확인한 동작

cc0fe214를 main 저장소의 `git clone --shared` 임시 복제본에서 꺼냈습니다. `node_modules`만 T 줄을 만든 worktree `game-workbench-w6-c`의 것을 연결했고, 리뷰 worktree, 원본 게임, `examples/`는 고치지 않았습니다.

- vitest 등록 6파일(`static-registration`, `map-registration`, `registration-output`, `character-registration`, `registration-state`, `material-registration`), `agent-launch`, `agent-runner`, 가짜 에이전트를 쓰는 `todo-review`: 302 통과, 1 건너뜀(옛 등록기 비교, `WB_D1_OLD_TRANSFER`가 있어야 돎). `npm run typecheck` 오류 0.
- Godot `registration-export`: 2 통과.
- E2E `asset-registration`, `asset-intents`: 17 통과. `room-editor`의 "makes three walled rooms", "scatters real Ink Archive": 2 통과.
- Python `test_bench_parts.py`, `test_clip.py`, `test_outline_rules.py`, `test_rigmotion.py`: 54 통과, 하위 사례 2 통과. 커밋된 `examples/`만 있는 복제본이라, 고치기 전에 3건이 실패하던 "깨끗한 작업 폴더"에서 실행한 셈입니다.
- 원본 없는 컴퓨터 흉내(`HOME`을 빈 폴더로): `static-registration`, `registration-state`에서 5 통과, 76 건너뜀, 이유 출력.
- 변이 둘(확인 뒤 되돌림): `usualDirs` 순서 바꿈 → 28 모두 통과(P3-1). 가짜 에이전트의 부모 감시 지움 → "reaps a fake agent" 실패.
- 두 원본 게임의 `git status --porcelain` 해시가 시험 전과 뒤에 같았습니다.
- 하지 않음: `npm run test:all` 전체 실행(리드가 따로 돌림).
