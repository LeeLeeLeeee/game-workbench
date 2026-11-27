P1 0건, P2 0건, P3 0건

리뷰 1(claude-a-2, Opus) · E2 재확인 · 브랜치 `app/w4-e2c`, E2 변경은 `git diff 9e91b98 e95210f`, 반영 커밋은 0acb5b4와 e95210f. 범위는 셋입니다. (1) 제 두 건과 astra 열 건이 고쳐졌는지, (2) 새로 생긴 칠한 것 손실, 게임 파일 덮어쓰기, 막힘, (3) `any`. 리드 결정(이미 넣은 방은 방 편집과 등록 경로 양쪽에서 쓰기 전에 멈춤)은 다시 문제 삼지 않습니다.

## (1) 앞 발견

**제 두 건: 모두 고쳐짐**

| 건 | 확인 |
|---|---|
| P2-1 옛 방을 열면 목록이 "문제 있음"으로 바뀜 | `room-editor.spec.ts`의 `keeps the registered v1 card, preview and registration block after moving a prop and restarting`이 통과합니다. 재시작 뒤에도 게임에 들어간 카드가 남고, 카드, 방 편집, 할 일 모두 "이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다"를 보입니다. "기존 에셋의 이름을 바꾸거나 옮기라"는 안내는 더는 나오지 않습니다 |
| P3-1 E2E가 "타일셋" 선택 상자를 못 찾음 | 세 선택 상자를 `htmlFor`/`id`로 이었습니다. 1번 E2E(`creates a blank room…`)가 끝까지 통과합니다 |

**astra 열 건: 처리 표대로 확인**

| 건 | 확인 |
|---|---|
| P1-1 할 일에서 다시 넣으면 게임 파일이 지워짐 | 공용 등록 경로 `registerMake`가 맵이면 `hasRoomRegistration`(게임 목적지가 있거나 제작 쪽 `registered.json`이 있음)을 보고 파일을 쓰기 전에 거절합니다. 시험 `blocks the todo registration path without writing over any game files`가 게임 폴더 전체 파일의 SHA-256을 전후로 비교하고, 할 일 항목이 `stopped`와 그 이유를 갖는지 봅니다(통과) |
| P1-2 게임의 `map.json`을 옮기면 재등록이 풀림 | 같은 판정을 방 편집(`publishRoom`)과 등록 경로가 함께 씁니다. 시험 `never registers again when %s`(폴더 안에서 `map.json` 이동, 폴더째 이동해 `registered.json`만 남음)가 두 경로 모두 거절되고 게임 파일 해시가 그대로인지 봅니다(통과) |
| P1-3 연속으로 칠하다 앱을 닫으면 뒤 붓질이 사라짐 | E2E `finishes queued strokes on window close while the first save reply is pending` 통과 |
| P1-4 옛 대표 방에서 칠한 칸을 색상표 재확정이 덮음 | E1의 공용 함수로 이전 칠한 칸을 읽고 이번 좌표를 `terrainEdits`에 합칩니다. 관련 단위 시험 통과 |
| P2-5 두 창의 저장 충돌 뒤 이어 칠할 수 없음 | E2E `recovers a refused stroke on top of a concurrent room edit and continues painting` 통과 |
| P2-6 1판 방으로 만든 새 방이 통행 확인을 잃음 | 새 방이 `passCheck`를 물려받음. 단위 시험 통과 |
| P2-7 새 방에서 원본 타일셋을 연결할 수 없음 | 연결을 기다리는 후보도 물려받음. 단위 시험 통과 |
| P2-8 다시 연 방에서 기존 타일셋 연결을 고칠 수 없음 | 연결한 타일셋도 목록에 나오고 바꾸거나 해제할 수 있음. 단위 시험 통과 |
| P3-9 TS와 Python이 다른 타일 그림을 읽음 | TS도 제작 쪽 확정본을 먼저 읽음. `room-ground` 시험 통과 |
| P3-10 타일셋 연결 전에 프롭을 옮기면 바닥 그림이 사라짐 | E2E 2번이 재시작 뒤 미리보기를 봅니다(통과) |

노트의 "회귀 수정"에 남아 있던 한 단계 방의 `KeyError`(`status.py`의 색상표 복구 검사)는 e95210f에서 `status["steps"].get("02-pixel")`로 막혔습니다.

## (2) 새 손실, 덮어쓰기, 막힘: 없음

- **게임 파일.** 두 경로 모두 쓰기 전에 거절하고, 시험이 게임 폴더 전체의 바이트를 고정합니다. 새 방의 첫 등록은 E2E 1번에서 그대로 됩니다.
- **칠한 것.** 붓질은 화면에 보이기 전에 창별 초안으로 디스크에 남고, 창을 닫을 때 남은 저장을 내보냅니다. 충돌하면 반영되지 않은 변경만 최신 방 위에 다시 얹습니다. 이 셋을 E2E 3·4번과 단위 시험이 봅니다.
- **막힘.** 위 경로들에서 앱 안에서 빠져나갈 수 없는 상태는 보지 못했습니다. 하나만 적어 둡니다. 등록한 방의 게임 폴더를 사용자가 지운 경우에도 제작 쪽 `registered.json` 때문에 다시 넣기가 막힙니다. 리드 결정(이미 넣은 방의 다시 넣기는 멈춤)의 결과이고, 이유 문장이 할 일과 화면에 나오므로 세지 않았습니다. D1의 `removed`(다시 넣기)와 맞출지는 다음 단계에서 정할 일입니다.

## (3) `any`

`git diff 9e91b98 e95210f`에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- `python3 -m pytest -q tools/make/tests/test_map.py tools/make/tests/test_status.py tools/make/tests/test_tileset.py tools/make/tests/test_item.py` 299개 통과.
- vitest `room-ground`, `room-editor`, `map-v2`, `maker-maps`, `maker-files`, `maker-requests`, `asset-transfer`, `assets-overview-list`, `codex-final-management`, `codex-recheck-management`, `architecture-cycles`, `preload-api`, `cross-language-rules` 214개 통과.
- `npx electron-vite build` 뒤 `room-editor.spec.ts` 4개 모두 통과(전에는 2개 모두 실패).
- worktree는 고치지 않았고, `git status`는 깨끗했습니다.
