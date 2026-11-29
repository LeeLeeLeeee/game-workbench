P1 0건, P2 1건, P3 1건

리뷰 1(claude-a-2, Opus) · Wave 5 구현 C 4단계 맵 부분 · 브랜치 `app/w5-c`, `git diff 2592a94..f6c1fa7`. 리드가 짚은 일곱 가지는 이렇습니다.

| 볼 것 | 결과 |
|---|---|
| 다시 넣을 때 그 방의 세 파일만 바뀌는지 | 지킴. 먹물 서고 복사본에서 이전한 방을 고쳐 다시 넣으면 `assets/`와 `generated/` 아래에서 바뀌는 것은 `map.json`, `map-ground.png`, `map-preview.png` 셋뿐입니다. 사용자 장면, `map-preview.png.import`, 다른 방 폴더, `generated/rooms/<방>/room.tscn`은 바이트가 같습니다(`updates exactly three game files for the edited room`). 예외로 미리보기 그림 크기가 바뀌면 `asset.json`도 바뀝니다. 등록기가 PNG 크기로 정해 둔 프레임 폭과 높이(`motions.map-preview`)를 새 크기로 고치기 때문이며, 설계 7절 4단계가 정한 동작입니다. 손으로 고친 다른 칸은 그대로입니다 |
| v1 맵의 이전 승인이 무엇을 묻는지 | 할 일 "내가 확인할 것"에 "등록 경로와 근거를 확인하고 이전하세요"가 뜹니다. 제작 화면에는 "게임 파일을 그대로 두고 확인한 경로를 등록 기록에 인수합니다."와 두 줄(`map.json`, `map-preview.png` · "표준 루트와 확정 원본 일치"), 버튼 "등록 기록 이전"이 보입니다. 이전은 게임 폴더에 표식 `.workbench-registration` 하나만 더합니다. **다만 제작본을 먼저 다시 만든 방은 이전할 수 없고 빠져나갈 길도 없습니다.** 아래 P2-1 |
| 할 일의 "게임에 다시 넣기" 흐름 | 이전한 방은 자연스럽습니다. 할 일 줄 "제작본이 게임보다 새로움 · 게임에 다시 넣으세요"를 누르면 제작 화면에 "게임에 다시 넣기" 버튼이 있고, 미리보기는 파일마다 교체, 추가를 보입니다. 넣고 나면 할 일에서 빠집니다(E2E `publishes a confirmed map revision from Todo`). 방 편집 화면의 문구는 이것과 어긋납니다. 아래 P3-1 |
| v2 등록을 아직 열지 않은 종류가 옛 진입점 그대로인지 | 그대로. 새 경로는 `hasStaticRegistration`(재질, 맵)만 탑니다. 타일셋, 아이템, 소품, 캐릭터는 `registerLegacy`와 기존 할 일 판정을 그대로 씁니다. 맵은 이제 `registerLegacy`에 들어가지 않습니다. 그래서 브리프의 끝 기준대로, v2 맵의 등록이 실패해도 옛 방식(v1 폴더 통째 교체)으로 넘어가는 길이 없습니다 |
| 3b 자동 복구가 맵에도 맞는지 | 맞음. 여섯 중단 지점(`before-originals`, `after-originals`, `before-publish`, `after-publish`, `before-commit`, `after-commit`) 모두 직전 세대로 돌아가거나 확정 세대를 지킵니다(`recovers the complete map generation after interruption at %s`). 임시 시험으로 `after-publish`와 `after-commit`에서 끊은 뒤 게임의 `map.json`과 `map-preview.png`를 둘 다 고쳐 봤습니다. 충돌이 파일마다 하나씩 나오고, 둘 다 "현재 파일 유지"를 고르면 두 편집본이 남고 미리보기는 `update`가 됩니다. 사용자가 고른 대로이고 제작본을 다시 넣을 수 있으므로 맞는 동작입니다 |
| 시험이 고치기 전 코드에서 실패하는지 | 실패함. 아래 "확인한 동작" |
| `any` | 0개. `npm run typecheck` 오류 0 |

## P2-1 · 제작본을 먼저 다시 만든 v1 방은 이전도 다시 넣기도 못 하고 "막힘"에 머묾

[registrationState.ts:298](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts), [staticRegistration.ts:235](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts), [agentTarget.ts:107](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/maker/agentTarget.ts) · 이번 변경 · 직접 돌려 확인

v1 맵 이전은 게임의 `map.json`과 `map-preview.png`가 제작 폴더 루트의 같은 파일과 바이트가 같을 때만 인수합니다. 먹물 서고의 v1 기록(`registered.json`)에는 `placement.json` 해시만 있어서 다른 근거가 없습니다. 그런데 앱은 등록된 방에도 02 다시 하기와 05 실행을 그대로 열어 둡니다(`maker-maps.test.ts`의 `offers the registered room's 02 redo, 02 confirmation and 05 run …`). 사용자가 이전을 누르기 전에 에이전트가 05를 다시 돌리면, `status.py`가 옛 루트 출력을 `05-map/_attempt-N/`으로 옮기고 새 출력을 루트에 씁니다. 그 뒤 이 방은 이렇게 됩니다.

- 미리보기 `blocked`: "기존 파일을 인수할 수 없습니다 (unproven): assets/characters/archive_room/map.json"과 같은 줄이 `map-preview.png`에도 하나 더 나옵니다.
- 파일 줄: "인수 근거 없음 · 후보 05-map/_attempt-2/map.json". 후보는 게임 파일과 바이트가 같은데도 보여 주기만 하고, 승인 토큰(`approval`)이 없어 고를 수 없습니다.
- 할 일: "멈춘 것"에 위 문장과 "등록 미리보기에서 경로를 확인하세요". 미리보기에는 누를 버튼이 없습니다.
- 05를 확정하면 "확정하고 게임에 넣기"가 같은 문장으로 실패합니다.

앱 안에서 빠져나갈 길은 없습니다. 제작 루트의 두 파일을 게임 것과 같은 바이트로 되돌린 뒤 이전하고, 다시 새 출력을 놓아야 합니다. 2592a94에서는 같은 방이 "알림"의 "제작본이 게임보다 새로움 · 다시 넣기는 아직 지원하지 않음"이었습니다. 이번 변경으로 "다시 넣기 가능"을 연 대신, 사용자가 가장 먼저 해 볼 순서(고치고 나서 넣기)에서 막힙니다. 두 실제 게임(먹물 서고, 불씨 광부)의 방이 모두 v1이라 지금 사용자 모두가 이 길에 들 수 있습니다.

**재현**(먹물 서고 복사본, 단위 시험 코드로 함).
1. `archive_room`의 루트 `map.json`과 `map-preview.png`를 `05-map/_attempt-2/`에 복사합니다(05 다시 하기가 하는 보관).
2. `map-registration.test.ts`의 도우미 `revise()`로 루트에 새 `map.json`, `map-preview.png`, `map-ground.png`를 쓰고 `status.json`의 출력에 바닥 그림을 더합니다.
3. `registrationPreview`는 위의 `blocked`이고 `approval`이 없습니다. `makeEntries`의 할 일은 `group: 'stopped'`, `short: '막힘'`입니다. `registerMake(…, { approval })`도 같은 문장으로 거절합니다.

**고칠 방향.** 설계 3.2절 4항은 이 경우를 위해 `_attempt-N` 후보를 사용자가 인수하는 길을 둡니다. 맵에서는 후보의 해시가 게임 파일과 같으면 근거 "지난 시도 보관본과 일치"로 `migrate`를 내고, 지금의 "등록 기록 이전" 승인을 그대로 받으세요. 그러면 이전 뒤 바로 `update`가 됩니다. 그 보관본이 실제로 게임에 넣었던 시도인지 확인하기 어렵다면, 적어도 v1 방에서는 이전 전에 05 다시 하기와 확정을 막고 "먼저 등록 기록을 이전하세요"를 보이세요. 위 재현을 시험으로 더하세요.

## P3-1 · 방 편집 화면은 여전히 "다시 넣는 것은 아직 안 됩니다"라고 함

[room.ts:5](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/shared/maker/room.ts), [RoomEditor.tsx:382](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/RoomEditor.tsx) · 이번 변경이 만든 어긋남 · 코드로 확인

할 일과 제작 화면은 이제 "게임에 다시 넣으세요"를 보입니다. 같은 방을 방 편집에서 열면 "게임에 넣기"가 막혀 있고 "이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다"가 보입니다. 방 편집에서 고친 배치는 05를 다시 돌리면 새 출력에 들어가 다시 넣을 수 있으므로, 이 문장은 이제 사실과 다릅니다. 구현 C의 노트(`notes/W5-C4.md`의 "남은 연결")대로 구현 A가 방 편집에 등록을 연결하면 풀리지만, C4만 먼저 병합되면 사용자는 두 화면에서 반대 말을 듣습니다.

**고칠 방향.** C4 맵과 구현 A의 방 편집 연결을 함께 병합하세요. 따로 병합한다면 그 사이 문구를 "고친 배치는 제작 화면에서 05를 다시 돌린 뒤 게임에 다시 넣을 수 있습니다"처럼 지금 되는 길로 바꾸세요. 이 문구 파일은 구현 A 범위라 리드가 정할 일입니다.

## 참고(세지 않음)

- 충돌 파일이 둘이면 첫 선택의 응답이 `{ ok: false, message: "현재 파일과 보관 위치를 확인하세요: …map-preview.png, …" }`입니다. 첫 선택은 적용됐고 다음 충돌을 알리는 것인데, 화면에는 실패처럼 보일 수 있습니다. 3b의 동작이 그대로 온 것이고, 맵은 파일이 셋이라 더 자주 볼 수 있습니다.
- 게임의 맵 파일을 앱 밖에서 고친 뒤 새 제작본이 있으면 "게임에서 변경"으로 막히고 앱 안에서 받아들일 길이 없습니다. 재질과 같은 3a의 판정입니다.
- worktree에는 커밋하지 않은 변경(`registrationTransaction.ts`, `Progress.tsx`, `contracts/maker.ts`)이 있습니다. 이 리뷰는 f6c1fa7만 봤습니다.

## 확인한 동작

f6c1fa7과 2592a94를 각각 임시 폴더에 풀어(`node_modules`만 worktree에 연결) 돌렸습니다. worktree는 고치지 않았습니다. 게임 원본은 시험 도구가 임시 폴더로 복사해서만 썼습니다. D1 비교 시험이 읽는 `d1-old-transfer.ts`는 구현 C의 노트대로 755ecff의 `transfer.ts`를 임시 복사본에만 뒀습니다.

- f6c1fa7: 노트의 단위 시험 11개 파일(`WB_REGISTRATION_GAMES=1 WB_D1_OLD_TRANSFER=d1-old-transfer.ts npx vitest run --testTimeout 15000 …`) 184개 통과. `npm run typecheck` 오류 0. `npx electron-vite build` 뒤 `asset-registration`, `map-registration-notice`, `room-editor` E2E 11개 통과.
- 2592a94 코드에 f6c1fa7의 시험만 얹으면 단위 시험 20개가 실패합니다. 8개는 처음부터 단언 실패입니다. 나머지 12개(`map-registration` 10개, `room-editor` 2개)는 새 함수 이름(`registrationPreview`, `recoverAssetRegistrations`)이 없어서 생긴 `TypeError`라, 옛 함수에 새 이름만 붙여 두 파일을 다시 돌렸습니다. 두 파일에서 실패한 15개(그 12개와 처음부터 단언 실패였던 3개)가 모두 단언에서 실패했습니다. 옛 코드는 맵에 미리보기를 주지 않고 이미 넣은 방을 거절하기 때문입니다. 그래서 20개 모두 고치기 전 동작에서 실패합니다.
- P2-1과 위 두 파일 충돌은 복사본의 `map-registration.test.ts`에 임시 시험을 더해 돌렸습니다.
