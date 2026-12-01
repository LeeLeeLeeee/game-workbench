P1 0건, P2 0건, P3 1건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 C2 높이 있는 방(맵 3판) 넣기 열기와 C1 리뷰 반영 · 브랜치 `app/w7-c` 3e1fdafd(dec2d63d 다음) · 노트 `notes/W7-C2.md`. 기준은 `plan-wave7.md`와 `brief-w7-C.md`의 C2, 그리고 [C1 리뷰](W7-C1-review.md)입니다.

아래 "2판", "3판"은 방 맵 형식(`map.json`의 `version`)이고, 3판은 높이 칸과 계단이 있는 방입니다. "방 편집"은 사용자가 방 편집 화면에서 "게임에 넣기"를 누르는 경로, "일반 등록"은 제작 단계 끝의 "확정하고 게임에 넣기"나 등록 단추로 넣는 경로입니다.

C2는 목표대로 됐습니다. 게임의 표시 파일 `workbench-map.json`의 `maps`에 3이 있으면, 방 편집과 일반 등록 두 경로 모두 3판 방을 게임에 넣습니다. 3이 없으면 지금처럼 막고 이유를 버튼 옆에 보입니다. 등록 직전에도 표시 파일을 다시 확인합니다. C1 리뷰의 P3-1(앱이 열린 동안 표시 파일을 고쳐도 안내가 남음)도 풀렸습니다. 창에 포커스가 돌아오면 제작 화면, 할 일, 방 편집이 표시 파일을 다시 읽습니다.

남은 것은 드문 경우 하나입니다. 3판으로 넣은 방은, 표시 파일에서 3이 빠지면 높이를 지운 2판으로도 다시 넣을 수 없습니다(P3-1).

## P3

### P3-1. 3판으로 넣은 방은 표시 파일에서 3이 빠지면 평평하게 바꿔도 다시 넣을 수 없습니다

[roomEditor.ts](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts) (`requireRegistrableRoom`) · [staticRegistration.ts](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/assets/staticRegistration.ts) (`readMapRegistrationVersions`)

`requireRegistrableRoom`은 작업 파일, 제작본 `map.json`, 게임에 들어간 `map.json` 셋을 모두 `mapRegistrationVersionProblem`으로 봅니다. 그래서 게임에 들어간 파일이 3판이면 사용자가 넣으려는 작업 파일이 2판이어도 막힙니다. 일반 등록의 `readMapRegistrationVersions`도 등록 폴더의 `map.json`까지 봅니다. C2 전에는 3판이 게임에 들어갈 수 없어 생기지 않던 경우입니다.

재현(임시 복제본의 단위 시험): 표시 파일이 `[2, 3]`인 게임에서 3판 방을 넣습니다. 표시 파일을 `[2]`로 바꾼 뒤, 방 편집에서 높이를 모두 지운 2판 작업 파일을 저장하고 넣습니다. `publishRoom`이 다음 문장으로 거절했고, 게임에는 3판 `map.json`이 그대로 남았습니다.

> 이 게임은 높이가 있는 방(맵 3판)을 지원한다고 표시하지 않았습니다. 게임에서 3판을 읽을 수 있다면 workbench-map.json의 maps에 3을 추가하세요.

그런데 방 편집 화면의 넣기 단추는 이 판정과 달리 작업 파일(2판)만 보고 켜집니다(`RoomEditor.tsx`의 `heightRegistrationProblem`). 그래서 사용자는 누른 뒤에야 거절을 봅니다. 거절 문구도 높이를 되살리라는 쪽으로만 안내합니다. 3판 방을 넣었던 게임이 표시 파일에서 3을 빼는 드문 경우입니다.

**고칠 방향.** 넣기를 막는 판정은 넣으려는 쪽(작업 파일과 제작본)만 봅니다. 게임에 있는 3판 파일은 2판으로 덮어도 되게 합니다.

## C1 리뷰 반영

| C1 리뷰 | 결과 |
|---|---|
| P3-1 · 앱이 열린 동안 표시 파일을 더해도 안내가 남음 | 풀림. 제작 화면(`AssetPage.tsx`)과 할 일(`TodoTab.tsx`)은 창 포커스 때 화면 전체를 다시 읽고, 방 편집(`RoomEditor.tsx`)은 새 IPC `makerMapCompatibility`로 표시 파일만 다시 읽습니다. 방 편집의 요청에는 순번이 붙어 있어, 늦게 온 옛 답은 버립니다. E2E 둘이 이를 봅니다. "refreshes the map format notice in an open Todo decision when the window regains focus"는 표시 파일을 더하고 깨뜨립니다. "publishes changed height when the game opts into map version 3"은 표시 파일을 더한 뒤 포커스만으로 넣기 단추가 켜지는지 봅니다 |

## C2 목표 대조

| C2 지시 | 결과 |
|---|---|
| 표시 파일에 3이 있을 때만 3판 넣기를 엶 | 됨. `mapRegistrationVersionProblem`이 표시 파일을 받아, 3판이고 목록에 3이 없을 때만 막습니다. 막힌 이유는 "maps에 3을 추가하세요"로 바뀌었습니다 |
| 방 편집과 일반 등록 두 경로 | 됨. 방 편집은 `publishRoom`이 시작과 쓰기 직전에 두 번 확인합니다. 일반 등록은 화면(`makerGet`의 `mapRegistrationProblem`), 확정 단추(`confirm`의 마지막 단계), `finishMake`, 등록 직전(`readMapRegistrationVersions`)에서 확인합니다. 단위 시험은 쓰기 직전에 표시 파일을 지우면 거절되고 게임 파일이 바뀌지 않는 것까지 봅니다 |
| 다시 열었을 때 같은 방으로 봄(`sameRoom`) | 됨. 판이 같아야 하고, 3판이면 `heightStep`, `heights`, `stairs`, `heightFaces`까지 비교합니다. 넣은 뒤 다시 열면 "게임에 넣음"으로 보입니다(E2E) |
| 높이 재료 해시(`light-height/design.md` 7-9 P2-3, P2-4) | 됨. 재료 해시는 방을 그린 뒤 타일셋이나 벽 세트가 바뀌었으면 옛 그림을 넣지 않게 하는 장치입니다. 이제 단 옆면에 쓰는 벽 세트(`heightFaces`)도 쓰인 벽 세트 목록에 들어가, 해시와 바뀐 재료 알림에 잡힙니다. Python `map.py`도 3판 결과에 `materialRevisions`를 적습니다. 두 구현이 같은 해시를 내는지 따로 확인했습니다(아래) |
| 표시 없는 게임에는 지금처럼 막고 이유를 버튼 옆에 | 됨. 깨진 표시 파일이면 두 이유(높이 방, JSON 오류)가 버튼 옆에 함께 보이고 버튼이 그 문장을 설명으로 가리킵니다(E2E) |

**Python과 앱의 재료 해시.** 일반 등록은 Python `map.py`가 만든 3판 결과의 `materialRevisions`를, 등록할 때 앱이 다시 잰 해시와 `isDeepStrictEqual`로 비교합니다. 두 구현이 같은 파일을 같은 순서로 해시하지 않으면, 에이전트가 만든 3판 방은 늘 "재료가 다시 바뀌었습니다"로 막힙니다. 결론은 두 구현이 맞는다는 것이고, 확인한 범위는 이렇습니다.
- 타일셋: `examples/sprite-lab`의 `draft_cave_arena` 제작 폴더로 두 구현을 돌렸습니다. `draft_cave_tiles`의 해시가 Python과 앱에서 같았습니다.
- 벽 세트: 두 구현 모두 등록 폴더의 `wall.json`, `walls.png`, `walls-low.png`를 이 순서로 해시합니다. 옆면 세트도 두 쪽 목록에 들어갑니다. 이것은 코드로만 확인했습니다.

`any`는 없습니다.

## 확인한 동작

3e1fdafd를 main 저장소의 `git clone --shared` 임시 복제본에서 꺼냈습니다. `node_modules`만 `game-workbench-w6-c` worktree의 것을 연결했고, worktree는 고치지 않았습니다.

- vitest `room-editor`, `map-compatibility`, `map-registration`, `map-registration-notice`, `map-materials`: 109개 통과, 35개 건너뜀(노트와 같음).
  - 같은 묶음을 `WB_REGISTRATION_GAMES=1`로 돌리면 19개가 실패합니다. C 줄의 바탕 커밋 c3571e9b에서도 같은 19개가 실패하고, C2에서만 실패하는 것은 이 묶음에 없습니다. 리드가 codex-a에게 넘긴 둘은 이 다섯 파일 밖에 있는 것으로 보입니다.
- `npm run typecheck` 오류 0. Python `test_map`, `test_wall`, `test_map_height` 178개 통과.
- E2E `map-registration-notice.spec.ts`, `room-editor.spec.ts`(`--grep '맵|map|marker|paints room height'`) 14개 통과.
- 재료 해시 비교와 P3-1 재현은 임시 복제본에 시험 파일로 넣어 돌렸고, 저장소에는 넣지 않았습니다.
