P1 0건, P2 1건, P3 1건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · A 10단계 닫는 확인 · 브랜치 `app/w5-a`, c73f719(지난 일곱 건 수정), 338f741(main 병합), 601a50c와 328e882(시험). 줄 번호는 지금 머리인 328e882 기준입니다. 비교에는 지난 판 머리 2226ac1과, 벽 조각을 모두 다시 계산하던 abf3eb4를 썼습니다.

지난 판의 일곱 건(Astra 둘째 판 P2 3건, 제 둘째 판 P3 4건)은 모두 원래 재현 순서에서 풀렸고, 제 참고 첫 줄의 문구도 바뀌었습니다. main 병합은 C의 벽 세트 동작을 잃지 않았습니다. 이번에 새로 찾은 것은 둘이고, 아래 P2-1과 P3-1입니다(표의 번호는 지난 판 번호입니다). c73f719의 CSS 한 줄 때문에 무대 아래 안내 글이 창 맨 위로 올라가 겹치고(P2-1), 손으로 고른 벽 조각을 지키는 수정 때문에, 벽 세트를 조각 6장에서 10장으로 다시 만들어도 기존 방은 새 조각을 쓰지 않습니다(P3-1).

## 지난 일곱 건과 참고

| 지난 발견 | 결과 | 확인한 방법 |
|---|---|---|
| [Astra 둘째 판](W5-A10-review2-astra.md) 1 · 할 일에서 등록을 재개하면 예전 바닥에 새 타일 해시가 기록됨 | 풀림. 공용 등록 함수 `registerMake`가 게임 파일을 쓰기 직전에, 방 출력에 적힌 재료 해시와 지금 재료 해시를 비교합니다. 다르면 "재료가 다시 바뀌었습니다. 방 편집에서 게임에 다시 넣기를 눌러 방을 다시 그리세요."로 멈추고, 같으면 그 해시를 등록 기록에 남깁니다([transfer.ts:335](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/assets/transfer.ts)). 할 일, 마무리, 방 편집이 모두 이 함수를 거칩니다 | 단위 시험 `rejects a prepared registration after its rendered tileset changes and records the redrawn hash on retry` 통과. 이 시험은 방 출력을 준비한 뒤 등록 직전에 멈추고, 게임의 `tiles.png`를 바꾼 뒤 `registerMake`를 바로 부릅니다(할 일의 "게임에 넣기"와 같은 함수). 이 등록은 "방을 다시 그리세요"로 막히고 게임 파일은 그대로입니다. 그 뒤 방 편집에서 다시 넣으면 새 바닥과 새 해시가 함께 기록됩니다 |
| Astra 둘째 판 2 · 타일 PNG가 없으면 옛 방의 기록 이전이 막힘 | 풀림. 기록 이전(`migrate`)일 때는 재료 완성 검사를 하지 않고, 새 방 출력을 설치할 때만 합니다 | E2E `migrates a legacy map after its tiles PNG disappears without changing the game files` 통과: 이전 화면을 띄운 뒤 `tiles.png`를 지우고 승인하면 기록이 옮겨지고 방 편집이 열리며, 게임 파일은 그대로입니다. 같은 조건의 다른 경우는 아래 참고 |
| Astra 둘째 판 3 · 다시 넣으면 손으로 고른 벽 조각이 바뀜 | 풀림. 다시 넣을 때 지금 벽 세트에 있는 조각 번호는 그대로 둡니다([roomWalls.ts:78](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/roomWalls.ts)). 다만 이 방식이 새로 깬 경우가 P3-1 | 단위 시험 `keeps a valid hand-picked wall piece in the working and published room` 통과(작업본과 게임 모두 조각 0 유지) |
| [제 둘째 판](W5-A10-review2.md) P3-1 · `maker-imports` 단위 시험 실패 | 풀림. 이전 화면에 필요한 필드만 담은 타입 `RoomRegistrationMigration`을 `shared/maker/room.ts` 안에 두었습니다 | 단위 시험 전체에서 `maker-imports` 통과(2226ac1에서는 실패) |
| 제 P3-2 · 기준 키 선의 뜻을 선 옆에서 알 수 없음 | 내용은 풀림. 선 위에 "기준 키 32px"가 붙고, 안내 글 끝에 "캐릭터 키를 이 선과 비교하세요."가 더해졌습니다. 그런데 같은 커밋의 CSS가 안내 글을 창 맨 위로 옮겼습니다(P2-1) | E2E가 두 문구를 확인합니다. P2-1의 화면에서도 선 위 글자를 확인했습니다 |
| 제 P3-3 · "문틀 프롭 만들기"로 만든 문틀이 "문틀용인지 확인하세요" 묶음에 들어감 | 풀림. 문틀 양식은 요청에 `exitFrame: true`를 적고 크기 칸을 1×1로 잠급니다. 마무리 단계(`prop.py`)가 `prop.json`에 `exitFrame: true`를 쓰고, 등록은 이 값이 빠진 출력을 받지 않습니다 | E2E `starts a 1×1 frame request…`(크기 칸 잠김, 요청의 `exitFrame`), 파이썬 `test_prop.py` 63개 통과 |
| 제 P3-4 · 이미 넣은 방은 앱 무대와 게임이 다른 팔레트로 그림자를 칠할 수 있음 | 풀림. "그대로라 넣을 것 없음"으로 건너뛰려면 게임의 `map.json` 그림자 팔레트가 지금 팔레트와 같아야 합니다([roomEditor.ts:765](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts)) | 단위 시험 `publishes the shadow palette to an older installed room with unchanged placement` 통과 |
| 제 참고 첫 줄 · 이전 화면의 "표준 루트와 확정 원본 일치" | 풀림. "게임 파일이 제작 결과와 같음"으로 바뀌었습니다 | E2E 두 곳에서 새 문구 확인 |

## main 병합이 C 쪽 동작을 지켰는지

지켰습니다. 병합 뒤 코드에 C의 세 동작이 모두 남아 있고, 시험으로도 확인했습니다.

- 벽 PNG를 유지할 때 게임 해시와 제작 해시를 함께 기록하는 동작(`retainedGameHashes`). C의 벽 등록 단위 시험 16개를 병합된 코드에서 돌려 모두 통과했습니다. 지난 C 닫는 확인에서 만든 원래 재현 시험(유지 → 게임 PNG만 손상 → 보관 후 교체)도 통과합니다.
- v1 이전 미리보기의 이유 줄 "옛 등록 방식은 이 파일을 확인할 기록을 남기지 않았습니다"(registrationState.ts:465).
- 등록된 벽 세트에서 `alternate.png`를 고르면 그 파일을 Aseprite로 여는 동작(aseprite.ts:42, 병합 전후로 같음). 단위 시험 `opens the selected game picture in a wall set with an old editor file` 통과.
- E2E `maker-wall`, `asset-registration`도 통과합니다.

## P2-1 · 무대 아래 안내 글이 창 맨 위로 올라가 겹침

[room.css:99](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/renderer/assets/maker/room.css) · 앱을 빌드해 화면으로 확인

c73f719는 선 위 글자(`.room-height-guide-label`)에 `position: absolute`를 주면서, 원래 색만 정하던 선택자 `.room-stage-hint span`을 같은 규칙에 묶었습니다. 그래서 무대 아래 안내 줄(`.room-stage-hint`) 안의 모든 `span`이 제자리를 떠나 창 맨 위 기준으로 놓이고 서로 겹칩니다. 놓기 도구에서 캐릭터를 놓으면 다음이 보입니다.

![주 메뉴 바로 아래에 1.5배 경고와 기준 키 안내가 겹친 화면](W5-A10-close/hint-overlap.png)

- 주 메뉴 바로 아래(창 맨 위)에 "knight · 52px로 기준 키의 1.5배를 넘습니다…"가 주황 글자로 뜨고, 그 위에 "캐릭터 옆이나 고른 칸의 세로선은 … 캐릭터 키를 이 선과 비교하세요."가 겹칩니다. 두 줄이 한 자리에 포개져 앞부분이 가려집니다.
- 무대 아래 안내 줄에는 "끌어서 옮기거나…"와 "단축키"만 남습니다. "무대에 초점을 두고 방향키와 Enter로 작업할 수 있습니다."도 같은 자리로 올라갑니다.
- 기준 키 선 위 글자 "기준 키 32px"는 의도대로 보입니다.

E2E는 글자가 있는지만 보므로 통과합니다. 화면은 `room-editor.spec.ts`의 `compares a placed character…`가 남기는 `placed-character.png`입니다.

**고칠 방향.** 선 위 글자 규칙을 `.room-height-guide-label`에만 두고, `.room-stage-hint span`에는 원래의 `color: var(--fog)`를 돌려주세요. 시험에는 안내 글이 무대 아래 줄 안에 있는지(예: 안내 줄과 경고의 위치 비교) 확인을 더하세요.

## P3-1 · 6장 벽 세트를 10장으로 바꾸면 기존 방에 새 조각이 쓰이지 않음

[roomWalls.ts:78](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/roomWalls.ts) · 단위 수준 재현

Astra 둘째 판 3을 고치면서, 다시 넣을 때 지금 벽 세트에 있는 조각 번호는 손으로 고른 것이든 자동으로 고른 것이든 그대로 둡니다. 벽 세트는 조각 6장이나 10장으로 만들고, 10장 세트는 6장에 시작 조각 둘과 모서리 둘(번호 6–9)을 더합니다. 6장 세트에는 이 네 모양이 없어서, 그 자리는 곧은 벽(0, 1)이나 앞 모서리(3)로 대신 그립니다. 0, 1, 3은 10장 세트에도 있는 번호라서, 세트를 10장으로 다시 만들어 넣은 뒤 방을 다시 넣어도 이 칸들은 대신 그린 조각으로 남습니다.

같은 벽 칸을 6장 세트로 칠한 뒤 10장 세트로 바꿔 다시 넣을 때의 조각 번호입니다(가로줄 왼쪽 끝, 세로줄 위쪽 끝, 왼쪽 모서리).

| 경우 | 가로줄 왼쪽 끝 | 세로줄 위쪽 끝 | 왼쪽 모서리 |
|---|---|---|---|
| 6장 세트로 칠한 값 | 0 (곧은 벽) | 1 (곧은 벽) | 3 (대신 그린 앞 모서리) |
| 10장 세트로 처음부터 칠한 값 | 8 (시작) | 9 (시작) | 6 (왼쪽 모서리) |
| abf3eb4에서 다시 넣은 뒤 | 8 | 9 | 6 |
| 328e882에서 다시 넣은 뒤 | 0 | 1 | 3 |

"재료가 바뀜" 안내는 방을 다시 넣으면 사라지므로, 사용자는 새 벽 세트가 반영됐다고 여깁니다. 방 편집의 "대신 그린 벽" 표시는 지금 세트에 맞는 조각이 없는 칸만 표시합니다. 10장 세트에는 맞는 조각(8, 9, 6)이 있으므로, 실제로는 다른 조각이 놓인 이 칸들을 표시하지 않습니다. 게임에서는 모서리와 줄 끝이 6장 세트 때 모양으로 남고, 그 칸을 다시 칠해야 바뀝니다. 10장→6장(Astra의 원래 P2-2)과 달리 벽이 사라지지는 않으므로 P3로 둡니다.

**고칠 방향.** 손으로 고른 칸을 작업본에 따로 기록하고(예: 조각을 고를 때 그 칸을 표시), 다시 넣을 때는 기록된 칸만 지키고 나머지는 지금 세트로 다시 계산하세요.

## 참고(세지 않음)

- 타일셋의 제작 폴더가 없고 옛 칠 기록(`02-pixel`)을 아직 방 편집이 읽지 않은 v1 방은, 에셋 목록에서 열면 이전 화면 전에 "draft_cave_tiles이 없어 이 맵을 이어 만들 수 없습니다…"와 "다시 읽기"만 보입니다. `tiles.png`를 지우기 전에도 같습니다. A의 새 E2E는 칠 기록을 이미 읽었다고 작업본을 먼저 고친 뒤 시작하므로 이 경우를 지나갑니다. 할 일의 "등록 경로와 근거를 확인하고 이전하세요"로는 기록을 옮길 수 있습니다. 이 증상은 그 E2E에서 작업본을 고치는 줄을 뺀 변형을 328e882에서 돌려 확인했습니다. 2226ac1도 같은 경로로 방을 여므로 이번 커밋이 만든 문제는 아니라고 봅니다. 이 판단은 코드로만 했고, 2226ac1에서 변형을 돌리지는 않았습니다.

## 확인한 동작

328e882, 2226ac1, abf3eb4를 `git archive`로 임시 폴더에 풀었습니다(`node_modules`만 worktree에 연결). `game-workbench-w5-a` worktree는 고치지 않았고, claude-a-4가 쓰는 게임 복사본은 건드리지 않았습니다.

- 단위 시험 전체(`gym-*` 제외): 328e882에서 3개 실패(`agent-launch`, `codex-agent-output` 부하 시험, `codex-assets-overview` 조합 시험). 2226ac1에서도 같은 3개가 실패하고, 2226ac1은 `maker-imports`까지 4개가 실패합니다.
- `npm run typecheck` 오류 0. 2226ac1..328e882에서 새로 쓴 `any` 0개. 파이썬 `tools/make/tests/test_prop.py` 63개 통과.
- `npx electron-vite build` 뒤 E2E `room-editor`, `room-shadow`, `map-registration-notice`, `asset-registration`, `maker-wall`, `maker` 87개 통과. 이 밖에 실패한 1개는 위 참고의 변형 시험으로, 제가 더한 것입니다.
- P3-1은 `refreshRoomWalls`에 6장·10장 세트를 넣어 abf3eb4와 328e882에서 같은 입력으로 비교했습니다.
