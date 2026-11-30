P1 0건, P2 0건, P3 4건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · 브랜치 `app/w5-a`, 머리 2226ac1. 범위는 셋입니다: (1) A10 다시 리뷰(abf3eb4), (2) S2 첫 리뷰(fe0b9d3), (3) 흐름 확인 넷째 판 수정과 그림자 연결(55df6dd, 2226ac1). 줄 번호는 2226ac1 기준입니다.

A10의 지난 발견 여덟 건([Astra 판](W5-A10-review-astra.md)의 P1 2건과 P2 5건, [제 지난 판](W5-A10-review.md)의 P3 1건)은 모두 고쳐졌습니다. [흐름 확인 넷째 판](W5-flow4.md)에서 A가 맡은 여섯 건(#2, 4, 5, 6, 8, 9)도 모두 고쳐졌습니다. 55df6dd는 방 편집 무대와 저장 미리보기에 그림자를 그리게 했습니다. 실제 방 하나(프롭 6개, 캐릭터 1개, 벽 52칸)에서 앱 무대, 저장 미리보기, Godot 캡처를 비교했고, 그림이 있는 칸 69,952개가 모두 같았습니다.

새 발견은 P3 네 건입니다. 그중 P3-1은 55df6dd부터 실패하는 단위 시험(`maker-imports`)이고, 55e9e48에서는 통과합니다.

## (1) A10 지난 발견

| 지난 발견 | 결과 | 확인한 방법 |
|---|---|---|
| Astra P1-1 · 다시 넣기가 중단되면 새 바닥과 예전 배치를 한 방으로 등록할 수 있음 | 고침. 바꿀 파일 셋을 임시 폴더에 먼저 쓰고, 파일을 바꾸기 전에 `status.json`의 출력 목록을 비웁니다([roomEditor.ts:801](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts)). 중간에 멈추면 등록은 막히고, 방을 다시 넣으면 회복됩니다 | 흐름 확인 일곱째 판 복사본에서 배치를 바꾸고, 출력 목록을 비운 채 `map.json`만 바뀐 상태를 손으로 만들었습니다. 등록 미리보기는 "확정한 출력 목록이 없습니다: 05-map"으로 막혔고 승인 버튼이 없었습니다. 방은 그대로 열렸고, 다시 넣자 게임의 `map.json`과 `map-preview.png`가 새 배치로 바뀌었습니다. 단위 시험 `requires a new room render when a tileset changes while output replacement awaits approval` 통과 |
| Astra P1-2 · 방 편집과 할 일에서 확정 전 재료를 쓴 방을 등록할 수 있음 | 고침. 방 편집은 등록 직전(`beforeWrite`)에 재료를 다시 확인합니다(roomEditor.ts:732). 할 일과 마무리 경로도 쓰기 전에 같은 확인을 합니다([ipc.ts:101](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/ipc.ts), [finish.ts:29](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/finish.ts)) | E2E `refuses republishing from an open Todo decision when a material returns to review`, 단위 `blocks a pending wall set added to the room with the wall tool` 통과 |
| Astra P2-1 · 방 그림에 쓰지 않은 재료 버전을 반영했다고 기록함 | 고침. 재료 해시를 그림을 그린 바로 그 바이트로 계산하고, 등록 폴더를 먼저 씁니다([roomResources.ts:94](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomResources.ts)) | `renders registered pixels when maker and registered tilesets differ`, `redraws the ground from the changed installed tileset even when an older finished maker copy exists` 통과 |
| Astra P2-2 · 벽 세트를 10조각에서 6조각으로 바꾸면 보이지 않는 벽이 남음 | 고침. 다시 넣을 때 모든 벽 조각과 높이를 지금 벽 세트로 다시 계산합니다([roomWalls.ts:65](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/roomWalls.ts)) | `draws every wall and updates its height when the installed wall set loses a piece` 통과 |
| Astra P2-3 · 예전에 등록한 방은 다시 넣어도 재료 변경을 추적하지 못함 | 고침. "그대로라 넣을 것 없음"으로 건너뛰려면 이제 등록 기록에 재료 해시(`roomMaterials`)가 있어야 합니다(roomEditor.ts:771). 기록이 없으면 실제로 다시 그리고 기록을 남깁니다 | `establishes a material baseline when manually republishing an older v2 room with the same layout` 통과 |
| Astra P2-4 · 할 일의 "재료가 바뀜" 항목에서 기본 버튼이 방을 열지 않음 | 고침. 주 버튼이 "방 편집에서 다시 넣기"가 되고, 옆에 "재료가 바뀌어 방을 다시 그려야 합니다"가 나옵니다([Progress.tsx:571](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/Progress.tsx)) | 코드로 확인. 바로 아래 지난 판 Opus P3-1과 같은 수정 |
| Astra P2-5 · 다른 창이 방을 저장하면 다시 읽으라는 안내만 뜨고 버튼이 없음 | 고침. 충돌이면 "최신 방 다시 읽기" 버튼이 나옵니다([RoomEditor.tsx:890](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx)) | E2E `opens the latest layout from a republish conflict` 통과 |
| Opus P3-1 · 할 일에서 "재료가 바뀜" 항목을 열면 다시 넣는 길이 보이지 않음 | 고침. Astra P2-4와 같은 버튼이고, "이 에셋 전체 보기"는 이때 숨깁니다 | 코드로 확인 |

## (2) S2 · 방 편집의 캐릭터 기준 키

plan-wave5.md의 S2 기준 세 가지(기준 키 선, 1.5배가 넘으면 글자 안내, 놓기 배율 ½배·1배·2배)를 모두 지킵니다.

- 기준 키 선은 놓기 도구에서만 그립니다. 고른 캐릭터나 놓을 캐릭터 옆에 그리고, 캐릭터를 고르지 않았을 때는 가리킨 칸에 그립니다. 높이는 게임 설정의 "캐릭터 기준 키"를 한 칸 크기에 곱한 값입니다.
- 안내 글은 캐릭터를 놓은 뒤에 나옵니다. 놓으면 그 캐릭터가 선택되므로, 놓자마자 "knight · 52px로 기준 키의 1.5배를 넘습니다. 배치 배율을 낮출 수 있습니다."가 주황 글자로 뜹니다. 높이는 그림의 투명 여백을 뺀 값에 배율을 곱해 셉니다.
- 배율 목록은 ½배, 1배, 2배뿐입니다. 예전에 다른 배율로 저장한 배치는 "(저장된 값)"으로 남고, 다시 고를 수는 없습니다.
- 기준 키가 없는 게임에는 선도 안내도 나오지 않습니다.

처음 보는 사람이 선의 뜻을 알 수 있는지는 P3-2에 적었습니다.

## (3) 흐름 확인 넷째 판의 A 담당

| # | 흐름 확인에서 본 문제 | 결과 | 확인한 방법 |
|---|---|---|---|
| 2 | 이미 넣은 옛 방을 열면 옛 제작 화면과 "등록 기록 이전"만 보임 | 고침. 옛 형식(v1)으로 등록한 방은 방 편집 화면으로 열립니다. 머리에 "등록 기록 옮기고 편집하기" 버튼이 있고, 본문에 "이 방을 고치려면 등록 기록을 새 형식으로 옮겨야 합니다. 게임 파일은 그대로입니다."가 나옵니다(RoomEditor.tsx:136). 옮긴 뒤에는 "등록 기록을 옮겼습니다. 방을 고쳐 다시 넣을 수 있습니다."가 뜹니다 | 실제 먹물 서고(`~/agent-lab/games/ink-archive`) 복사본의 `archive_room`(v1)으로 확인했습니다. 등록 에셋 목록에서 열면 방 탭으로 가고, 옮기기 화면은 `map.json`과 `map-preview.png` 두 파일을 보였습니다. 옮긴 뒤에는 방 편집이 열렸습니다. E2E `opens and migrates a legacy map in the room editor without changing the game files` 통과 |
| 4 | 닫힌 문틀과 열린 문틀이 모두 "archive_do"로 잘림 | 고침. 목록이 도구 칸 너비를 다 쓰고, 항목은 "서고 문 닫힘 · archive_door"처럼 화면 이름을 먼저 보입니다. 고른 항목의 화면 이름은 목록 아래에 한 번 더 나옵니다. 벽 세트 목록도 같습니다 | E2E `shows the full display names of wall sets and both exit frames` 통과 |
| 5 | "새 프롭 만들기"가 일반 프롭 양식만 열고 방으로 돌아갈 길이 없음 | 고침. 버튼 이름이 "문틀 프롭 만들기"가 됐습니다. 누르면 제목 "문틀용 프롭 만들기"와 "닫힌 모습과 열린 모습을 따로 만듭니다."가 나옵니다. 종류는 프롭만, 크기는 1×1, 한 칸 크기는 방에 맞춰 열리고, 설명은 "닫힌 나무 문틀"로 미리 채웁니다. 뒤로 버튼은 "방 편집으로 돌아가기"이고 출구 도구로 돌아갑니다. 다만 만든 문틀이 출구 목록에서 어느 묶음에 들어가는지는 P3-3 | E2E `starts a 1×1 frame request and returns to the original exit tool` 통과 |
| 6 | 둘레 벽을 이어받은 새 방에 원래 방의 문 자리가 구멍으로 남음 | 고침. 출구 칸의 빈 벽은 둘레를 따라 가장 가까운 벽으로 메웁니다. 출구가 아닌 빈칸(일부러 비운 곳)은 그대로 둡니다([roomWalls.ts:134](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/roomWalls.ts)) | 흐름 확인 일곱째 판 복사본의 "서고 첫 방 2"(출구 [15, 2])에서 둘레 벽을 이어받아 16×12와 20×14 새 방을 만들었습니다. 두 방 모두 둘레에 빈칸이 0이었습니다 |
| 8 | 새 방 이름에 번호가 쌓임("서고 첫 방 2 2 2") | 고침. 끝의 번호를 떼고 비어 있는 번호를 붙입니다(roomEditor.ts:261) | 같은 복사본에서 "서고 첫 방 2"로 새 방을 두 번 만들자 "서고 첫 방 3", "서고 첫 방 4"가 됐습니다 |
| 9 | "벽은 비워 둡니다"와 "둘레 벽도 이어받기"가 나란히 있음 | 고침. 문장이 "놓은 캐릭터, 프롭, 출구는 비워 둡니다. 아래 상자를 켜면 둘레 벽만 이어받습니다."로 바뀌었습니다. 이 문장은 한 줄을 다 차지해 상자가 실제로 그 아래 줄에 놓입니다 | 코드와 CSS(`.room-create p { flex-basis: 100% }`)로 확인 |

### 그림자: 앱 무대, 저장 미리보기, Godot

A가 "픽셀 차이 0"의 근거로 낸 `room-shadow.spec.ts`는 합성 함수와 Godot를 벽 없는 작은 합성 장면 하나로 비교합니다. 그래서 실제 방으로 한 번 더 확인했습니다.

흐름 확인 일곱째 판 복사본의 `archive_room`을 2226ac1로 열었습니다. 쿼터뷰 16×12칸에 프롭 6개, 캐릭터 1개, 벽 52칸이 있는 방입니다. 이 방을 다시 넣은 뒤 Godot 장면을 만들어 캡처했습니다. 앱 무대는 바닥에 그림자를 입힌 뒤 그림을 차례로 얹는데, 같은 계산을 그대로 해서 무대 그림을 만들었습니다. 결과는 다음과 같습니다.

| 비교 | 다른 칸 |
|---|---|
| 앱 무대 그림 ↔ 제작 폴더의 `map-preview.png` | 0 |
| 앱 무대 그림 ↔ 게임 폴더의 `map-preview.png` | 0 |
| 앱 무대 그림(바닥 영역 448×224 = 100,352칸) ↔ Godot 캡처, 그 가운데 그림이 있는(불투명한) 69,952칸 | 0 |

나머지 30,400칸은 쿼터뷰 마름모 바깥이라 무대 그림에서 투명하고, Godot에서는 배경색(`#0f1319`)으로 나오므로 비교에서 뺐습니다. 무대와 Godot 모두 벽과 출구에는 그림자를 그리지 않고, 프롭과 캐릭터에만 그립니다. E2E `room-shadow`와 `matches wall occlusion in the app and Godot…`도 통과했습니다.

남는 것은 이미 넣은 방의 팔레트 하나입니다(P3-4).

## P3-1 · `maker-imports` 단위 시험이 55df6dd부터 실패함

[shared/maker/room.ts:1](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/room.ts) · 시험으로 확인

`tests/unit/maker-imports.test.ts`는 `shared/maker/*.ts`가 같은 폴더 파일과 정해진 두 파일만 가져오는지 봅니다. 55df6dd가 `room.ts`에 `import type { MaterialRegistrationPreview } from '../contracts/maker'`를 넣어 이 시험이 실패합니다("room.ts: expected '../contracts/maker' to match /^\.\/[^/]+$/"). 타입만 가져오므로 실행에는 영향이 없지만, 전체 단위 시험이 빨간색이 됩니다. 55e9e48에서는 통과합니다.

**고칠 방향.** `RoomSnapshot.registrationMigration`에 필요한 필드만 담은 타입을 `shared/maker` 안에 두기를 권합니다. 시험의 허용 목록을 넓히면 `shared/maker`가 다른 폴더에 기대지 않게 하려던 규칙이 약해집니다.

## P3-2 · 기준 키 선이 무엇인지 선 옆에서는 알 수 없음

[RoomEditor.tsx:1095](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomEditor.tsx), `room.css`의 `.room-height-guide` · `notes/W5-S2/after.png`로 확인

선은 너비 8px의 하늘색 "[" 모양입니다. 선 옆에는 글자도 숫자도 없습니다. 뜻은 무대 아래 셋째 줄의 회색 글 "캐릭터 옆이나 고른 칸의 세로선은 게임 설정의 캐릭터 기준 키(32px)입니다."에만 있습니다. 그 위 줄은 옮기기와 단축키 안내라, 처음 보는 사람은 무대에서 선을 보고 무대 아래까지 읽어야 뜻을 압니다. 글을 읽으면 이해할 수 있으므로 P3로 둡니다. 안내 글도 기준 키가 얼마인지만 말하고, 무엇을 하라는지(캐릭터 머리가 선 끝과 비슷하면 알맞다)는 말하지 않습니다.

**고칠 방향.** 선 위쪽 끝에 작은 글자 "기준 키 32px"를 붙이세요. 안내 글은 "세로선은 게임 설정의 캐릭터 기준 키(32px)입니다. 캐릭터 키를 이 선과 비교하세요."처럼 할 일까지 적으세요.

## P3-3 · "문틀 프롭 만들기"로 만든 문틀이 "문틀용인지 확인하세요" 묶음에 들어감

[RoomPlacementPanel.tsx:157](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/RoomPlacementPanel.tsx), [roomResources.ts:123](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomResources.ts) · 코드로 확인

출구 목록은 `prop.json`에 `exitFrame: true`가 있는 프롭을 "문틀 프롭" 묶음에, 나머지 1×1 프롭을 "일반 1×1 프롭 · 문틀용인지 확인하세요" 묶음에 넣습니다. 앱 코드에는 `exitFrame`을 쓰는 곳이 없고, 파이썬 시험 준비 파일 하나에만 있습니다. 그래서 사용자가 방금 "문틀 프롭 만들기"로 만든 문틀도 "문틀용인지 확인하세요" 아래에 나옵니다. 또 문틀 양식은 크기를 1×1로 열지만 바꿀 수는 있습니다. 2×1로 바꾸면 그 프롭은 출구 목록에 아예 나오지 않는데, 양식에는 그 말이 없습니다.

**고칠 방향.** 문틀 양식으로 만든 프롭은 `exitFrame: true`를 기록하세요. 크기는 1×1로 고정하거나, 바꾸면 "1×1이 아니면 출구 목록에 나오지 않습니다"를 보이세요.

## P3-4 · 이미 넣은 방은 앱 무대와 게임이 서로 다른 팔레트로 그림자를 칠할 수 있음

[roomEditor.ts:178](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts), roomEditor.ts:771, [map.gd:192](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/godot/addons/workbench_play/map.gd) · 실제 상태 복사본으로 확인

앱 무대는 방을 열 때 제작 요청 팔레트(`spec.json`)를 그림자 팔레트로 씁니다. 요청 팔레트가 없을 때만 게임 팔레트를 씁니다. 새로 넣는 방은 이 팔레트를 `map.json`의 `shadowPalette`에 적으므로 Godot도 같은 색을 씁니다. 하지만 55df6dd 전에 넣은 방의 게임 쪽 `map.json`에는 `shadowPalette`가 없습니다. 그러면 Godot는 게임 팔레트(`palettes/game.gpl`)로 그림자를 칠합니다. 배치를 바꾸지 않고 "게임에 다시 넣기"를 누르면, 등록이 "그대로"여서 다시 쓰지 않고 끝납니다(771줄). 그래서 이 차이는 배치를 바꿀 때까지 남습니다. "Godot 장면 만들기"는 앱의 팔레트를 넣어 장면을 만들므로, 그 장면으로 확인해도 차이가 보이지 않습니다.

흐름 확인 일곱째 판의 `archive_room`이 여기에 듭니다. 요청 팔레트는 26색이고 게임 팔레트는 24색이라, 요청 팔레트에만 `#191e2f`와 `#7c5132`가 있습니다. 다시 넣기를 눌러도 게임의 `map.json`에 `shadowPalette`가 생기지 않았습니다. 이 방 바닥의 13색 가운데 3색은 두 팔레트에서 그림자 색이 다릅니다. 예를 들어 `#b98252` 바닥의 그림자는 요청 팔레트로 `#7c5132`, 게임 팔레트로 `#7d6544`입니다. 지금 놓인 프롭과 캐릭터의 그림자는 이 세 색에 닿지 않아, 고정된 그림은 Godot에서도 0칸 차이였습니다. 게임에서 캐릭터가 그 바닥으로 걸어가면 앱에서 본 그림자와 다른 색이 됩니다.

**고칠 방향.** "그대로라 넣을 것 없음"으로 건너뛰는 조건에 "게임의 `map.json` 그림자 팔레트가 지금 팔레트와 같음"을 더하세요. Astra P2-3을 고친 방식과 같습니다. 아니면 게임 쪽 기록에 팔레트가 없을 때는 무대도 Godot처럼 게임 팔레트를 쓰세요.

## 참고(세지 않음)

- 옮기기 화면의 파일 설명이 "표준 루트와 확정 원본 일치"입니다. 처음 보는 사람에게는 낯선 말이라, "게임 파일이 제작 결과와 같음"처럼 바꾸면 덜 헷갈립니다.
- 옮긴 직후에도 방 편집 머리에는 "게임에 넣은 것과 다름"이 뜹니다(실제 먹물 서고 복사본에서 옮긴 뒤 `inGame: false`). 흐름 확인 #3이 적은 문제이고 이번 범위(#2, 4, 5, 6, 8, 9) 밖이라 세지 않았습니다. 먹물 서고의 옛 방은 옮긴 뒤 "지형의 통행을 먼저 확인하세요"에서 멈추는데, 옛 방은 통행 확인을 해야 하므로 맞는 동작입니다.
- 옛 형식 방의 등록 미리보기가 "옮기기"가 아닌 다른 상태(예: 막힘)면, 방 편집은 그 이유와 "다시 읽기"만 보입니다(roomEditor.ts:253). 등록 에셋 화면이 이런 방도 방 탭으로 여므로, 사용자는 "그림" 탭이나 제작 화면으로 직접 가야 합니다. 코드로만 읽었고 실제 상태로 만들어 보지는 않았습니다.
- 새 방 이름은 끝의 번호를 모두 뗍니다. 그래서 원래 이름이 "지하 3"처럼 번호로 끝나면 새 방은 "지하 2"가 됩니다.

## 확인한 동작

2226ac1과 55e9e48을 `git archive`로 임시 폴더에 풀었습니다(`node_modules`만 worktree에 연결). `game-workbench-w5-a` worktree는 고치지 않았습니다. 실제 게임(`~/agent-lab/games/ink-archive`)과 흐름 확인 일곱째 판(`.wb-overnight/w5f7/ink-archive`)은 임시 폴더로 복사해서만 썼습니다.

- 단위 시험 전체(`gym-*` 제외): 2226ac1은 2,091개 중 5개 실패, 55e9e48은 2,055개 중 3개 실패.
  - 두 커밋 모두 실패한 3개: `agent-launch`(이 컴퓨터에 `/opt/homebrew/bin/codex`가 있어 "찾지 못함"을 기대한 시험이 실패), `codex-agent-output`의 30000줄 부하 시험, `codex-assets-overview`에서 모든 조합을 도는 시험(약 170초가 걸려 60초 제한 초과). 환경과 시간 문제로, 이번 변경과 관계없습니다.
  - 2226ac1에서만 실패한 2개: `maker-imports`는 P3-1이고, 따로 돌려도 실패합니다. `agent-runner`의 `stops the whole process group…`은 따로 돌리면 통과해, 전체 실행의 부하로 봅니다.
- `npm run typecheck` 오류 0. a03dd9f..2226ac1과 fe0b9d3에서 새로 쓴 `any` 0개.
- `npx electron-vite build` 뒤 E2E `room-editor`, `room-shadow`, `map-registration-notice` 34개 통과.
- E2E `maker.spec.ts`(2226ac1이 고친 시험 포함) 43개 통과.
- 실제 상태 복사본으로 한 확인: 옛 방 옮기기(#2), 둘레 벽 이어받기(#6), 새 방 이름(#8), 다시 넣기 중단과 회복(Astra P1-1), 그림자 전체 비교와 팔레트 차이(P3-4).
