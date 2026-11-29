P1 0건, P2 3건, P3 2건

리뷰 1(claude-a-2, Opus) · Wave 5 구현 A 6단계(방 편집에서 놓기) · 브랜치 `app/w5-a`, `git diff acc994b..60f6c20`. 리드가 짚은 다섯 가지는 이렇습니다.

| 볼 것 | 결과 |
|---|---|
| 놓은 것의 즉시 저장, 앱 종료 | 지킴. 놓기, 옮기기, 칸 입력이 칠하기와 같은 `edit()`를 지납니다. 그래서 화면에 보이기 전에 창별 초안(`makerRoomDraft`, 동기 호출)이 디스크에 남고, 저장 줄에 들어갑니다. 단위 시험이 캐릭터, 출구, 발밑이 든 초안을 다시 열어 그대로 되살리는지 봅니다 |
| 번호 장면 폴더와 손수정 | 지킴. `makeRoomScene`은 언제나 가장 큰 번호 + 1의 새 폴더를 임시 폴더에서 만든 뒤 이름만 바꿉니다. 옛 폴더는 건드리지 않습니다. E2E가 장면 3의 손수정이 장면 4를 만든 뒤에도 남는지 봅니다 |
| '게임에 넣기' 전 게임 맵 파일 | 그대로. 장면 만들기는 `generated/rooms/<방>/<번호>/`만 씁니다. 단위 시험과 E2E가 등록된 `map.json`(단위 시험은 `map-preview.png`까지)을 전후로 비교합니다 |
| 시험이 고치기 전 코드에서 실패하는지 | 실패함. 새 시험이 부르는 `makeRoomScene`, "놓기" 버튼, 장면 버튼이 기준 커밋에 없습니다. 다만 아래 P2-1처럼 기존 Godot 검사가 이번 변경으로 깨졌는데, 노트의 시험 표에 그 검사가 없습니다 |
| `any` | 0개. `npm run typecheck` 오류 0 |

## P2-1 · 출구 그림 노드 이름이 바뀌어 기존 Godot 맵 검사 둘이 깨짐

[map.gd:86](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/godot/addons/workbench_play/map.gd) · 이번 변경 · 직접 돌려 확인

로더가 출구 그림 노드 이름을 출구 id(`"door"`)에서 `"ExitFrame"`으로 바꿨습니다. 그런데 2·3단계의 Godot 검사는 출구 그림을 `room.get_node("door")`로 찾습니다(`room_check.gd:116`, `wall_check.gd:132`). 두 게임의 스크립트는 확인하지 않았지만, 게임 스크립트도 같은 방법으로 문 그림을 찾을 수 있으니 노드 이름은 로더를 쓰는 쪽과의 약속입니다.

**재현.** 두 검사를 기준 커밋과 이번 커밋에서 각각 돌렸습니다. `test_rooms.sh`는 두 게임(먹물 서고, 불씨 광부)을 임시 폴더에 복사해서 씁니다.

| 명령 | 기준 acc994b | 이번 60f6c20 |
|---|---|---|
| `bash tools/make/tests/map_wall/test_wall.sh --layout` | 종료 0, `wall room: 0 failures` | 종료 1, `ERROR: Node not found: "door"` 뒤 `SCRIPT ERROR` |
| `bash tools/make/tests/map_wall/test_rooms.sh` | 종료 0, 두 게임 `0 parity failures` | 종료 1, 불씨 광부 문 그림 확인에서 같은 오류 2번 |

**고칠 방향.** `sprite.name = exit.id`를 되살리세요. 출구 id가 다른 노드 이름(`Ground`, `Prop0` 등)과 겹치더라도 `_add_room_node`의 `add_child(node, true)`가 이름을 바꿔 붙이므로 오류는 나지 않습니다. 겹친 출구만 이름으로 못 찾게 되는데, 이것은 기준 커밋과 같습니다. 이름을 꼭 바꿔야 한다면 `exit_sprite(id)` 같은 함수를 로더에 더하고 두 검사를 그 함수로 고치세요. 병합 전 시험에 위 두 스크립트를 넣으세요.

## P2-2 · "등록 캐릭터" 목록에 프롭, 맵, 재질, 타일셋이 함께 나옴

[roomResources.ts:110-113](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomResources.ts) · 이번 변경 · 직접 돌려 확인

캐릭터 목록은 등록 폴더 가운데 `asset.json`에 `motions`가 있고 그 동작의 PNG가 있는 것을 모두 고릅니다. 그런데 등록된 프롭, 맵, 재질, 타일셋도 `asset.json`과 `motions`를 가집니다. 예시 게임에서는 `draft_cave_rock`(프롭, 동작 `draft_cave_rock`), `draft_cave_arena`(맵, `map-preview`), `draft_cave_stone`(재질, `tiles`), `draft_cave_tiles`(타일셋, `lower`)가 "등록 캐릭터"에 나옵니다. 이 중 하나를 놓으면 맵 미리보기나 타일 아틀라스를 캐릭터 그림으로 씁니다. 장면을 만들면 `actorAssets`에도 그렇게 들어갑니다.

지금 구현 A가 고치는 E2E 실패(`draft_cave_rock` 버튼이 두 목록에 다 나옴)의 원인이 이것입니다. **시험의 버튼 찾기만 고치면 화면 문제가 남습니다.**

**재현.** 이번 커밋을 임시 폴더에 풀고 worktree에서 고치던 시험 파일을 얹어 돌리면, `place('draft_cave_rock')`이 `strict mode violation ... resolved to 2 elements`로 멈춥니다. 같은 복사본에서 `roomResources`의 캐릭터 읽기 조건을 아래 한 줄로 고치자 E2E가 끝까지 통과했습니다.

```ts
if (!isRecord(meta) || !isRecord(meta.motions) || (meta.kind !== undefined && meta.kind !== 'character')) throw new Error()
```

**고칠 방향.** 캐릭터는 `kind`가 없거나 `'character'`인 것만 고르세요. 프롭 목록은 이미 `prop.json`이 있는 폴더만 고르므로 고칠 필요가 없습니다. 등록된 맵 하나를 캐릭터 목록에 넣지 않는지 보는 단위 시험을 더하세요.

## P2-3 · 다른 창이 캐릭터를 빼고 새로 놓으면, 이 창의 초안 복구에서 "내 값"을 고를 때 그 캐릭터가 사라짐

[roomEditor.ts:384-397](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts), [room.ts:101](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/room.ts) · 이번 변경 · 직접 돌려 확인

초안 복구는 캐릭터를 `order` 번호로 짝짓습니다. 그런데 새 번호는 `roomNextOrder`(지금 가장 큰 번호 + 1)라서, 가장 큰 번호의 캐릭터를 빼고 새로 놓으면 같은 번호를 다시 받습니다. 그러면 복구는 다른 캐릭터 둘을 같은 것으로 보고 충돌 하나로 묶습니다. 두 창은 브리프가 대비하라고 한 경우입니다.

**재현**(임시 복사본의 단위 시험, 예시 방).
1. 기사(`knight`)를 놓고 저장합니다. 예시 방에 프롭이 넷(order 0–3) 있어 기사는 order 4를 받습니다. 창 A와 창 B가 이 상태에서 엽니다.
2. 창 A가 기사를 빼고 `bat_cave`를 놓습니다. 박쥐도 order 4를 받습니다.
3. 창 B가 기사를 옮깁니다. 창 B가 읽은 판은 이미 낡아 저장이 거절되고, 초안 복구로 들어갑니다.
4. 충돌 하나(`actor:4`, 이름 "knight")가 나옵니다. "내 값"을 고르면 저장된 캐릭터는 `[knight (120, 60)]` 하나만 남고, 창 A가 놓은 박쥐는 사라집니다.

화면의 충돌 줄은 이름이 "knight"뿐이라, 사용자는 박쥐가 지워진다는 것을 알기 어렵습니다(아래 P3-1).

**고칠 방향.** 지운 번호를 다시 쓰지 않게 하세요. 예를 들어 방 파일에 다음 번호를 따로 적어 두거나, 놓을 때마다 바뀌지 않는 id를 주고 복구는 그 id로 짝지으세요. 적어도 `asset`이 다르면 같은 캐릭터로 보지 말고 둘 다 남기세요. 프롭은 이름까지 같아야 짝지으므로 영향이 작습니다.

## P3-1 · 놓기 충돌의 두 값이 JSON 그대로 보임

[RoomEditor.tsx:710](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx) · 이번 변경 · 코드로 확인

새 충돌 종류 `placement`는 저장값과 내 값을 `JSON.stringify` 결과로 보입니다. 예: `{"asset":"bat_cave","at":[40,40],"scale":1,"tag":"enemy","order":4}`. 지형과 프롭 위치 충돌은 사람이 읽는 문장으로 보이는데, 캐릭터, 발밑, 출구, 프롭 속성 충돌만 이렇게 보입니다.

**고칠 방향.** "박쥐 · 40, 40 · 꼬리표 enemy"처럼 이름, 위치, 바뀐 칸만 글자로 보이세요. 값이 없으면 "빠짐"으로 쓰세요.

## P3-2 · 128×96칸 맵의 속도를 재지 않음

노트 · 이번 변경

지시서는 "128×96칸 큰 맵이 느리면 재 보고 노트에 숫자로 남깁니다"라고 했는데, 노트에는 "확인이 필요하다"만 있습니다. 이번 변경으로 무대는 프롭과 캐릭터마다 캔버스를 하나씩 두고, 끌기 중에는 포인터가 움직일 때마다 `roomSprites`를 다시 계산합니다.

**고칠 방향.** 큰 방에 프롭 수백 개를 둔 복사본에서 끌기 한 번의 프레임 시간을 재어 노트에 숫자로 남기세요.

## 참고(세지 않음)

- 앱 미리보기(`publishRoom`의 `map-preview.png`)는 이제 캐릭터와 출구 문틀까지 그립니다. Python `map.py`의 미리보기는 여전히 프롭만 그리므로, 에이전트가 05를 다시 돌리면 두 미리보기가 달라집니다. 등록 판정에 쓰이지 않아 세지 않았습니다.
- 숫자와 꼬리표 칸은 입력을 마치고 빠져나가거나 Enter를 눌러야 반영됩니다. 입력 중에 앱을 끄면 그 칸의 입력만 사라집니다.
- 구현 A가 worktree에서 고치고 있는 시험 변경(앱 캡처의 색을 채널마다 ±3까지 허용)은 원인에 맞습니다. 커밋된 시험은 `[20,18,26]`을 기대했는데 앱 캡처가 화면 색 프로필을 거쳐 `[20,18,25]`를 줘서 실패했습니다.

## 확인한 동작

구현 A가 같은 worktree에서 빌드하고 있어, 커밋 60f6c20을 임시 폴더에 풀어(`node_modules`만 worktree에 연결) 돌렸습니다. worktree는 고치지 않았습니다.
- vitest `room-editor`, `room-ground`, `map-v2`, `maker-maps`, `map-registration-notice` 64개 통과. `npm run typecheck` 오류 0.
- `pytest tools/make/tests/test_map.py` 119개 통과.
- `npx electron-vite build` 뒤 `room-editor.spec.ts` 7개 중 6개 통과. 새 시험 `keeps foot depth and placement order in the app, reopened room and numbered Godot scenes`는 위 색 차이로 실패했습니다. 고치던 시험 파일을 얹으면 P2-2로 실패하고, P2-2를 복사본에서 고치면 통과합니다(장면 1–4의 Godot 캡처, 장면 3 손수정 보존, 등록 `map.json` 그대로).
- Godot 검사 `test_wall.sh --layout`, `test_rooms.sh`는 기준 커밋에서 통과하고 이번 커밋에서 실패합니다(P2-1).
- P2-3은 복사본에 넣은 임시 단위 시험으로 재현했습니다.
