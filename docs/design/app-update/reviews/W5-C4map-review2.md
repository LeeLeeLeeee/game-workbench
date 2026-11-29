P1 0건, P2 0건, P3 1건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 5 구현 C의 3b 둘째 수정(9de5208)과 C4 맵 수정(4053e5a) 다시 리뷰 · 브랜치 `app/w5-c`, `git diff 2592a94..4053e5a`. 그 사이의 f6c1fa7은 지난번에 리뷰한 C4 맵 첫 커밋입니다. 맡긴 지난 발견은 모두 고쳐졌습니다. 구현 A에게 넘긴 두 건(방 편집 연결)은 그대로이고, 그중 문구 하나는 이번 수정으로 사용자가 더 자주 보게 되어 P3-1로 다시 적었습니다.

## 지난 발견

| 지난 발견 | 결과 | 확인한 방법 |
|---|---|---|
| 3b Astra P2-1 · 두 번째 중단 중 다른 파일이 바뀌면 그 충돌을 건너뛰고 일지를 닫음 | 고침. 사용자가 고른 파일의 해시를 `registered-v2.json`에 올리는 일(일지의 `adoption`)이 이미 적혀 있어도, 일지를 닫기 전에 모든 게시 파일을 다시 확인하고, 다른 충돌이 있으면 선택을 받습니다. 기록 교체는 그 확인 뒤에 마칩니다([registrationTransaction.ts:978](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts)) | `checks other published files on restart before record install / journal close` |
| 3b Astra P2-2 · 최초 등록 기록을 쓰기 전에 편집한 게임 PNG로는 복구를 끝낼 수 없음 | 고침. "편집본 보관하고 등록 취소"가 생겼습니다. 편집본을 일지의 `originals/selected-…`에 남기고 이번 등록을 되돌린 뒤, 다시 등록할 수 있습니다([registrationTransaction.ts:850](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts)) | `resumes cancellation after archiving an editor replacement…`, E2E `archives an edited publication and lets the user retry the first registration` |
| 3b Opus P3-1 · 게임 경로가 빈 충돌에서 "현재 파일"이 보관소의 파일을 가리킴 | 고침. "게임 경로가 비어 있습니다. `<게임 경로>`", "편집기가 늦게 저장한 파일 `<보관 경로>`", 버튼 "편집본을 게임에 놓기"로 나뉩니다([Progress.tsx:592](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx)) | E2E `explains that the game path is empty before restoring a late edit` |
| 맵 Opus P2-1 · 제작본을 먼저 다시 만든 v1 방은 이전할 수 없음 | 고침. v1 기록의 배치 해시와 같은 `map.json`이 지난 시도 보관본(`05-map/_attempt-N/`)에 하나만 있으면, 그 보관본을 근거로 "지난 시도 보관본과 일치"를 내고 이전 승인을 받습니다([registrationState.ts:282](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts)) | 시험은 보관을 손으로 흉내 냅니다. 그래서 먹물 서고 전체 복사본에서 실제 `status.archive`로 05를 보관하고 `map.py`로 05를 다시 만든 뒤 앱 함수를 불렀습니다. 미리보기 상태는 이렇게 이어졌습니다. 이전 대기(`migrate`, 근거 `_attempt-2`) → 이전 승인 → 통행 확인 요청(`blocked`) → 통행 확인 → 다시 넣기 대기(`update`) → 다시 넣기 → 같음(`current`). 게임에서 바뀐 파일은 `map.json`과 새 `map-ground.png` 둘뿐이고, 미리보기 PNG는 같은 바이트라 그대로였습니다 |
| 맵 Opus P3-1 · 방 편집 화면이 "다시 넣는 것은 아직 안 됩니다"라고 함 | 남음. 아래 P3-1 | |
| 맵 Astra P1-1 · v1이 설치하지 않은 사용자 `map.json`을 인수함 | 고침. v1 마지막 출력 목록에 없던 파일은 "사용자 파일 보존"으로 남깁니다([registrationState.ts:311](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts)) | `does not adopt an identical user map.json absent from the v1 output list` |
| 맵 Astra P1-2 · 할 일에서 통행 확인을 건너뛰고 게시할 수 있음 | 고침. `passCheck: "needed"`이면 최초 등록과 재등록 모두 막히고, 할 일과 등록 미리보기가 방 편집의 통행 확인으로 보냅니다. 확인한 통행이 내보낸 `map.json`과 다르면 05를 다시 돌리라고 멈춥니다([staticRegistration.ts:383](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | 단위 시험 셋, E2E `opens the passage review from Todo before publishing` |
| 맵 Astra P1-3 · 이미 등록한 방은 편집기에서 고쳐도 앱 안에서 다시 넣을 수 없음 | 남음. 노트대로 구현 A의 방 편집 연결을 기다립니다. 지금은 05를 다시 돌려 할 일에서 다시 넣는 길만 있습니다 | 코드로 확인 |
| 맵 Astra P2-4 · 세 파일 밖의 PNG도 게임에 씀 | 고침. 제작 `asset.json`의 동작이 가리키는 그림(`keyPoses.file`, 예: `terrain-ref.png`)을 맵에서는 등록 대상에 넣지 않습니다 | `keeps producer-only animation references outside the map registration contract` |
| 맵 Astra P2-5 · `generated/rooms` 아래에 쓸 수 있음 | 고침([staticRegistration.ts:72](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `rejects the generated scene path %s…` 두 경우 |
| 맵 Astra P2-6 · 다시 만든 방은 보관본 후보를 찾아도 이전할 수 없음 | 고침. 맵 Opus P2-1과 같은 수정. 이름과 바이트만 같고 v1 시도의 근거가 없는 보관본은 인수하지 않습니다 | `migrates a v1 room from a proven archived attempt in %s`(두 게임), `keeps archived files that match in name and bytes without evidence…` |
| 맵 Astra P2-7 · 게임에 새 제작본을 먼저 반영하면 나머지도 막힘 | 고침. 관리 파일이 새 제작본과 같으면 승인 뒤 다시 쓰지 않고 기록에 인수합니다. 버튼은 "인수하고 게임에 다시 넣기"([staticRegistration.ts:275](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `requires approval to adopt an already applied map output…` |
| 맵 Astra P2-8 · 미리보기 PNG가 그대로면 수동 프레임 폭을 검사하지 않음 | 고침. 맵을 게시할 때 그대로 남는 미리보기도 수동 설정으로 읽히는지 봅니다([staticRegistration.ts:334](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)). 오류에 `motions.map-preview.frameWidth`처럼 칸 이름까지 나옵니다 | `blocks publication when the unchanged preview has an incompatible manual frame` |

3b Astra P3 셋(검사와 쓰기 사이에 외부 프로그램이 끼어드는 경우)은 구현 C의 노트에 후속으로 적혀 있고, 이번 범위에서 고치지 않았습니다.

## P3-1 · 할 일이 통행 확인을 하라고 방 편집으로 보내는데, 그 화면은 "다시 넣는 것은 아직 안 됩니다"라고 함

[room.ts:5](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/shared/maker/room.ts), [RoomEditor.tsx:382](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/RoomEditor.tsx), [AssetPage.tsx:55](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/home/AssetPage.tsx) · 지난 맵 리뷰 P3-1이 남음, 이번 수정으로 거치는 사용자가 늘어남 · 통행 확인으로 막히고 방 편집으로 보내는 것은 위 실제 흐름으로, 방 편집 화면의 문구와 꺼진 버튼은 코드로 확인

지난 리뷰의 P3-1은 C4만 먼저 병합되면 할 일과 방 편집이 반대 말을 한다는 것이었습니다. 이번 수정은 그 방 편집 화면으로 사용자를 직접 보냅니다. 위 실제 흐름에서 v1 방을 다시 만든 뒤 이전하면, `map.py`가 옛 형식 배치에 `passCheck: "needed"`를 남기므로 다시 넣기가 "방 편집에서 지형의 통행 확인을 먼저 마치세요."로 막힙니다. 그러면 할 일은 "방 편집 화면을 여세요"를, 에셋 화면은 제작 화면 대신 방 편집을 엽니다. 사용자가 거기서 통행 확인을 누르면 화면에는 꺼진 "게임에 넣기"와 "이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다"가 남습니다. 실제로는 할 일로 돌아가 "게임에 다시 넣기"를 누르면 되는데, 화면은 그 반대를 말합니다. 두 실제 게임(먹물 서고, 불씨 광부)의 방은 모두 v1이므로, 고친 방을 다시 넣으려는 사용자는 모두 이 화면을 거칩니다.

**고칠 방향.** 구현 A의 방 편집 연결과 C4를 함께 병합하는 것이 가장 낫습니다. 따로 병합한다면 등록된 방의 문구를 "통행을 확인한 뒤 할 일의 '게임에 다시 넣기'로 넣으세요"처럼 지금 되는 길로 바꾸세요. 이 문구는 구현 A 범위라 리드가 정할 일입니다.

## 참고(세지 않음)

- "편집본 보관하고 등록 취소"는 사용자의 게임 쪽 편집을 게임에서 빼서 보관합니다. 편집본을 게임에 둔 채 등록을 마치는 선택은 없습니다. 화면이 보관 경로를 알려 주므로 잃지는 않습니다.
- 다시 만든 v1 방을 끝까지 넣으려면 05 다시 하기 → 확정 → 등록 기록 이전 → 방 편집에서 통행 확인 → (통행이 바뀌었으면 05를 한 번 더) → 할 일에서 다시 넣기를 거칩니다. 막히는 곳은 없지만 길고, 각 단계의 안내는 다음 한 단계만 알려 줍니다.

## 확인한 동작

4053e5a를 임시 폴더에 풀고, 고치기 전 비교용으로 9de5208 코드에 4053e5a 시험을, f6c1fa7 코드에 9de5208 시험을 얹은 복사본을 만들었습니다(`node_modules`만 worktree에 연결). f6c1fa7 비교본은 9de5208이 고친 3b 시험이 그 직전 코드에서 실패하는지 보려는 것입니다. `game-workbench-w5-c` worktree는 고치지 않았습니다. 게임 원본은 시험 도구와 제가 임시 폴더로 복사해서만 썼습니다.

- 4053e5a: 구현 노트의 등록 단위 시험 11개 파일(`WB_REGISTRATION_GAMES=1`은 실제 게임 복사본을 쓰는 시험을 켜고, `WB_D1_OLD_TRANSFER`는 옛 등록기와 함께 쓰는지 보는 시험이 755ecff의 `transfer.ts` 복사본을 읽게 함) 199개 통과. `npm run typecheck` 오류 0, `any` 0개. `npx electron-vite build` 뒤 `asset-registration`, `map-registration-notice`, `room-editor` E2E 14개 통과.
- 9de5208 코드 + 4053e5a 시험: 199개 중 11개 실패, 모두 단언 실패(맵 수정의 새 시험 11개).
- f6c1fa7 코드 + 9de5208 시험: 187개 중 5개 실패, 모두 단언 실패(3b 둘째 수정의 새 시험과 바뀐 시험).
- 실제 05 다시 하기 흐름은 먹물 서고 전체 복사본에서 `status.archive`와 `map.py`를 직접 부르고, 통행 확인은 작업 배치의 `passCheck`를 지워 흉내 냈습니다.
