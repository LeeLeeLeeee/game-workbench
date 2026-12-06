# W44-2 새 기능 시험 리뷰

- 리뷰: claude-a, 2026-12-06. 만든 사람은 codex-a-2입니다.
- 대상: `w44-2-new-tests`의 시험 7개 커밋(`1465a45b`–`9df192b6`)과 보고서 `3edc7817`.
- 돌린 것: 새 시험 파일만 돌렸습니다. pytest 1건, Vitest 4개 파일 9건(`--sequence.shuffle`로 두 번), Playwright 2건(`--repeat-each=2`로 4번)이 모두 통과했습니다. Playwright는 이 폴더의 `app/out`(14:31 빌드)을 썼습니다.
- 일부러 깨 보기: 앱 코드를 세 번 잠깐 틀리게 바꿨고, 세 번 모두 해당 시험이 실패했습니다. 매번 `git checkout`으로 되돌렸고, 끝난 뒤 `git status`에는 이 리뷰 파일 말고 아무것도 없습니다.

## 결론

합치기 전에 고칠 것은 없습니다. 시험은 대체로 사용자가 보는 결과(화면 글, `map.json`, 미리보기 픽셀, 코드 AI 글, 대기 순번)를 확인합니다. W43의 `placements` 오류도 실제로 잡습니다. 아래 '넘길 것'은 시험이 덜 덮는 곳과 리팩터링에 약한 곳입니다.

## 합치기 전 고칠 것

없음.

## 넘길 것

1. **방 편집기에서 저장하는 아이템은 시험하지 않음.** `room-items-and-foot.test.ts`의 「writes item positions and drawing order to map.json and reads them back」은 `writeMapOutput`으로 쓴 것을 `readRoomMapOutput`으로 다시 읽는 변환 왕복만 봅니다. 방 편집기가 저장하면서 아이템을 합치는 부분(`src/main/maker/roomEditor.ts:878`–`887`)은 거치지 않습니다. 그래서 저장할 때 아이템이 빠지는 버그가 생겨도 이 시험은 통과합니다. 맵 도구(`map.py`)가 아이템을 내보내는 쪽은 pytest가 덮습니다. 방 편집기의 저장 함수로 아이템을 놓고 저장한 뒤 `map.json`을 읽는 시험을 따로 두거나, 지금 시험의 이름을 「변환 왕복」으로 바꾸기를 권합니다.
2. **보고서가 재현한 버그는 시험이 없음.** 검토 화면을 열어 둔 채 처음 모델 목록을 받으면 「센 모델로 한 번 더 (opus)」가 화면을 다시 열기 전까지 나오지 않습니다. 6번 시험은 모델 목록을 먼저 채우고 시작하므로 이 경우를 덮지 않습니다. 버그와 시험을 followups로 넘깁니다.
3. **대기열 시험은 모듈 구조에 매여 있음.** `agent-queue-priority.test.ts`는 `electron`, `main/config`, `main/agents/executable`, `main/agents/runner` 네 모듈을 경로로 가짜로 바꾸고 `createAgentOrchestrator`의 인자 모양(`ctx`, `targets`, `assetOverview`)에 맞춥니다. 동작은 그대로인데 파일을 옮기거나 인자를 바꾸면 깨집니다. 확인하는 것 자체(동시 3건, 확정한 작업이 맨 앞, 게임 안 순번과 전체 순번)는 사용자가 보는 순번이라 맞습니다. 지금은 두되, 실행기 구조를 바꿀 때 같이 손볼 시험으로 적어 둡니다.
4. **실패 화면 시험의 선택자 일부가 CSS 클래스.** `maker-failure-display.spec.ts`는 `.screen-head-status`, `.handoff-result`로 글을 찾습니다. `.screen-head-status`는 기존 E2E 16개 파일이 쓰는 관례라 문제 삼지 않습니다. `.handoff-result`는 2개 파일만 쓰므로, 화면에 이름(접근성 이름)이 생기면 그것으로 바꾸기를 권합니다.

## 항목별로 본 것

### (1) 사용자가 보는 동작인가

| 시험 | 판단 |
| --- | --- |
| `test_map_placed_assets.py` | 맞음. `map.py`를 명령으로 실행하고 `status.json`의 단계 상태, `map.json`의 `actors`와 `items`, `map-preview.png`의 픽셀 색을 봅니다. |
| `room-linked-ground.test.ts` | 맞음. 옆모습과 쿼터뷰에서 편집기(TypeScript)와 맵 도구(Python)가 그린 바닥의 RGBA를 한 바이트씩 비교하고, 재질 색(파랑 180)이 실제로 그려졌는지도 봅니다. 칸 크기가 다른 재질은 두 쪽 모두 화면에 나오는 경고 글로 거절하는지 봅니다. |
| `room-items-and-foot.test.ts` | 발 붙이기와 옛 방 열기는 맞음. 아이템 저장은 '넘길 것' 1. |
| `game-code-handoff.test.ts` | 맞음. 사용자가 복사하는 글의 줄(역할, `gameScale`은 캐릭터에만, 아이템 배치, 배율 규칙, 게임 화면 줄)을 그대로 봅니다. |
| `agent-queue-priority.test.ts` | 확인하는 값은 맞음. 구조에 매인 점은 '넘길 것' 3. |
| `maker-failure-display.spec.ts` | 맞음. 앱을 띄워 머리줄 글, 지난 실행 칸, 「센 모델로 한 번 더 (opus)」 단추가 있는지 없는지를 봅니다. 모델 목록은 가짜 에이전트의 `--help`에서 오므로 늘 같습니다. 단계 실패를 `status.json`에 직접 써서 만드는 것은 에이전트와 맺은 파일 형식을 따르는 것이라 괜찮습니다. |
| `genre-and-asset-id.spec.ts` | 맞음. 장르 3종의 칸 값과 「게임 화면 … · N배」 글, 이름 → 파일 ID 변환, 다른 종류는 「이미 쓰는 파일 ID입니다」로 막고 같은 종류는 같은 ID로 다시 만들 수 있는지 봅니다. 같은 종류 허용은 W43-2 보고서의 의도와 같습니다. |

### (2) 동작이 깨지면 실패하는가

| 바꾼 곳 | 결과 |
| --- | --- |
| `tools/make/map.py:771`, `:773`의 `placed_sprites`를 W43 때 이름 `placements`로 되돌림 | `test_map_placed_assets.py` 실패. `UnboundLocalError: cannot access local variable 'placements'`가 그대로 나옵니다. |
| `app/src/main/assets/gameCodeHandoff.ts:53`의 `kind === 'character'`를 `kind !== 'map'`으로 바꿔 프롭과 아이템에도 `gameScale`이 붙게 함 | `game-code-handoff.test.ts` 실패(`gameScale` 줄 3개, 기대 1개). |
| `app/src/main/agents/orchestrator.ts:307`–`308`(확정한 작업을 대기열 맨 앞으로 옮기는 두 줄)을 주석 처리 | `agent-queue-priority.test.ts` 실패(`{ game: 2, total: 3 }`, 기대 `{ game: 1, total: 1 }`). |

E2E 두 개는 깨 보지 않았습니다.

### (3) 시간이나 순서에 따라 바뀌는가

찾지 못했습니다. 모든 시험이 임시 폴더를 만들고 끝나면 지웁니다. 대기열 시험의 시각은 고정 문자열입니다. 실패 화면 시험은 실행이 시작된 것을 `expect.poll`로 확인한 뒤 실패를 쓰고 신호 파일로 실행을 끝내므로, 앱이 실패를 읽기 전에 실행이 끝나는 경쟁이 없습니다. Vitest를 순서를 섞어 두 번, Playwright를 두 번씩 돌려 모두 통과했습니다.

### (4) W43 `placements` 오류를 잡는가

잡습니다. 시험은 `map.py`를 실제 명령으로 실행하고 종료 코드 0과 `needs_review`를 요구합니다. 오류를 되살리면 파이썬이 잡히지 않은 예외로 끝나 종료 코드가 0이 아니고, 시험의 실패 글에 `UnboundLocalError`가 보입니다(위 (2)의 첫 줄).
