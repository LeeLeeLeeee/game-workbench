P1 0건, P2 0건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 C3 리뷰 반영 닫는 확인 · 브랜치 `app/w7-c`(worktree `game-workbench-w6-c`). 커밋은 둘입니다.
- c84e9c18: astra C3 리뷰의 P2 셋과 P3 "판 번호가 생략된 1판"
- 47859675: 실제 확인의 헷갈림 1, 다듬기 1, 그리고 [C2 닫는 확인](W7-C2-close.md) P3-1의 시험

노트는 `notes/W7-C3-review.md`, `notes/W7-C3-check.md`입니다. 기준은 [astra C3 리뷰](W7-C3-review-astra.md)의 P2-1, P2-2, P2-3과 P3 "(8) 판 번호가 생략된 정상 1판 배치를 손상으로 판정", [C3 실제 확인](W7-C3-check.md)의 헷갈림 1과 다듬기 1, C2 닫는 확인 P3-1입니다.

모두 풀렸고 새로 깬 것은 찾지 못했으므로 C3는 닫아도 됩니다. 아래 "1판", "2판"은 방 맵 형식(`map.json`의 `version`)입니다.

원본 두 게임의 옮겨진 방(`archive_room`, `mine_room`)에도 이 고침이 적용됩니다. [B0 리뷰](W7-B0-review.md) P2-1의 책 더미 문제는 1판 방을 2판으로 옮길 때 앱이 프롭을 "걸음"으로 적어, 로더로 연 게임에서 책 더미를 지나가던 것입니다. 두 방은 지형 이전 표식이 있고 아직 "통행 확인" 전(`passCheck: "needed"`)이라, 다음에 방 편집에서 처음 열 때 프롭이 막힘으로 바로잡힙니다. 지금 파일은 아직 그대로이고, 저는 읽기만 했습니다.

## 항목

| 기준 | 항목 | 결과 |
|---|---|---|
| astra P2-1 | 방을 다시 열면 사용자가 프롭에 지정한 "걸음"이 사라짐 | 풀림. 옮긴 방의 프롭 통행을 막힘으로 바로잡는 일을 한 번만 하고, 작업 배치에 `propPassageMigrated: true`를 남깁니다. 그 뒤 사용자가 프롭에 "걸음"을 지정하면 다시 열어도 남습니다(단위 시험 "restores default prop passage …"). `propPassageMigrated`는 게임에 넣는 `map.json`과 확인 장면에서 빠집니다 |
| astra P2-2 | 제작 도구(Python)로 1판 방을 옮기면 쿼터뷰 프롭을 지나감 | 풀림. `map.py`가 1판을 옮길 때 프롭에 `pass: "walk"`를 붙이지 않고 시점의 기본값(쿼터뷰는 막힘)을 따르며, `propPassageMigrated`도 남깁니다. `test_map.py`가 프롭 칸이 `#`인지, 사용자가 뒤에 바꾼 "걸음"이 다시 준비(`prepare`)해도 남는지 봅니다 |
| astra P2-3 | 실행 애드온을 넣은 직후 Godot 가져오기 안내가 없음 | 풀림. "실행 애드온 넣기"에 성공하면 02 줄에 "Godot 편집기에서 이 게임을 열고 새 애드온과 소리 가져오기를 마치세요"와 "Godot 편집기 열기" 단추가 나옵니다(E2E "with no scene the connection steps keep their own buttons"). 장면 검사 실패 문구에는 로그에 가져오기 오류(`.godot/imported`, 그림·소리 `Failed loading resource`)가 있을 때만 가져오기 안내가 붙습니다. 그래서 게임 코드 연결 오류에는 붙지 않습니다 |
| astra P3 (8) | 판 번호가 생략된 정상 1판 배치를 손상으로 판정 | 풀림. 등록 검사가 방 편집과 같은 보완 규칙(`withV1MapDefaults`)으로 옛 작업 배치를 원본과 합쳐 읽은 뒤에만 손상으로 판정합니다(`map-registration.test.ts`의 새 시험) |
| 실제 확인 헷갈림 1 | "이 방으로 새 방"으로 만든 방이 할 일에 "막힘"으로 올라옴 | 풀림. 아직 게임에 넣지 않은 새 방은 "내가 확인할 것"에 "아직 게임에 넣지 않음 · 방 편집에서 게임에 넣으세요"로 오르고, 누르면 "방 편집 열기" 단추가 나옵니다. 파일 이름이 든 막힘 문구는 나오지 않습니다(E2E "creates a blank room …") |
| 실제 확인 다듬기 1 | 기본 팔레트를 만들면 "게임 폴더 밖 파일이라 … 복사했습니다" | 풀림. "기본 팔레트 24색을 palettes/workbench-24.gpl로 만들었습니다."로 바뀌었습니다(E2E "… prefilled, editable new asset form") |
| C2 닫는 확인 | P3-1 일반 등록이 작업 배치와 제작본의 높이·밝기 차이를 잡는 갈래에 시험이 없음 | 풀림. 단위 시험이 통행은 그대로 두고 높이 한 칸만 바꾼 방과 밝기만 바꾼 방에서 각각 일반 등록이 "05를 다시 실행해 방의 높이와 밝기…"로 멈추고 이전 제작본을 넣지 않는지 봅니다 |

**함께 볼 것(세지 않음).** astra P2-1의 재현에는 다른 절반도 있었습니다. 지형 이전 표식(`terrainMigratedFrom`) 없이 옮겨진 방에서는 자동으로 붙은 "걸음"이 남는다는 것입니다. 고침은 표식이 있고 통행 확인 전인 방만 바로잡습니다. 원본 두 방은 표식이 있어 해당하지 않습니다. 표식 없이 옮겨진 방이 실제로 있는지는 확인하지 않았습니다. 그런 방이 있으면 로더로 연 게임에서 그 방의 프롭을 지나갈 수 있고, 사용자가 방 편집의 통행 붓으로 막힘을 칠하면 고쳐집니다.

## 확인한 동작

47859675를 main 저장소의 `git clone --shared` 임시 복제본에서 꺼냈습니다. `node_modules`만 `game-workbench-w6-c` worktree의 것을 연결했고, worktree는 고치지 않았습니다.

- vitest `room-editor`, `map-registration`, `map-compatibility`, `map-registration-notice`, `map-materials`, `codex-todo-continuation`, `codex-assets-page`를 `WB_REGISTRATION_GAMES=1`로 돌렸고 165개 모두 통과. `npm run typecheck` 오류 0.
- Python `test_map`, `test_wall`, `test_map_height` 178개 통과.
- E2E `logic-setup`, `map-registration-notice`, `room-editor`, `static-assets`에서 바뀐 시험과 맵·높이 시험 21개 통과.
- 원본 두 게임의 작업 배치는 읽기만 했습니다. 두 방 모두 `terrainMigratedFrom`이 있고 `passCheck: "needed"`이며 `propPassageMigrated`가 아직 없어, 처음 열 때 바로잡는 조건에 맞습니다.
