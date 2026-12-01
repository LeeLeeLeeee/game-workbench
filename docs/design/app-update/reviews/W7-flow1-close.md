P1 0건, P2 0건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 흐름 확인 1 반영과 C5 닫는 확인 P3-1의 닫는 확인 · 브랜치 `app/w7-c` ad7ef20f(worktree `game-workbench-w6-c`) · 노트 `notes/W7-flow1.md`. 기준은 [흐름 확인 1](W7-flow1.md)의 막힘 1과 헷갈림 1, [C5 닫는 확인](W7-C5-close.md) P3-1입니다.
- 막힘 1: 게임의 `map.json`이 앱 밖에서 바뀐 방은 다시 넣을 수 없고 다음 길이 없음
- 헷갈림 1: 높이를 칠하면 머리 줄이 커져 무대를 밂
- C5 P3-1: 동작 작업의 도구 실패가 할 일에서 일반 실패와 같게 보이고, 고칠 점 없이는 다시 요청할 수 없음

셋 모두 풀렸으므로 닫아도 됩니다. 리드가 물은 두 가지(보관하고 다시 넣기가 게임 파일을 정말 보관하는지, 유지를 고르면 아무 파일도 바뀌지 않는지)를 직접 돌려 확인했습니다. "게임 파일을 보관하고 다시 넣기"는 게임에서 고친 `map.json`을 바이트까지 그대로 보관합니다. "게임 파일 유지"를 고르면 게임 쪽 파일은 하나도 바뀌지 않습니다. 다만 앱의 제작본은 바뀝니다. 사용자가 "게임에 다시 넣기"를 누르면 방 편집은 먼저 지금 배치로 제작 폴더(`art/make/<방>/`)의 `map.json`과 `status.json`을 새로 쓰고, 그다음에 등록 미리보기(유지와 보관 고르기)를 보입니다. 그래서 유지를 골라도 이 두 파일은 이미 바뀐 뒤입니다. 게임이 읽는 파일은 아닙니다(아래 절).

## 막힘 1: 유지와 보관하고 다시 넣기

등록 계획(`staticRegistration.ts`)은 이제 게임의 `map.json`이 앱이 넣은 파일과 다를 때, 그 파일을 보관한 뒤 교체할 목록에 넣습니다. 이 교체에는 승인이 필요하므로 바로 쓰지 않고 등록 미리보기를 보입니다. 방 편집의 미리보기에는 두 단추가 있습니다.
- "게임 파일을 보관하고 다시 넣기": 그 승인으로 등록합니다.
- "게임 파일 유지": 미리보기를 닫고 넣기 단추로 초점을 돌립니다.

| 확인 | 한 일 | 결과 |
|---|---|---|
| 보관하고 다시 넣기 | 게임의 `map.json`에 출구 하나를 손으로 더한 방에서, 통행 한 칸을 바꿔 다시 넣고 이 단추를 누름(E2E "keeps or backs up a room map edited in the game …") | 게임 `map.json`은 앱의 새 방(통행 바뀜, 손으로 더한 출구 없음)이 됐습니다. 화면의 "게임 원본 보관본"에 적힌 `.workbench/…` 파일이 손으로 고친 `map.json`과 바이트까지 같았습니다 |
| 유지: 정해 둔 파일 | 같은 상태에서 "게임 파일 유지"(저장소의 E2E 시험) | 게임의 `map.json`, `map-ground.png`, `map-preview.png`, 등록 기록 `registered-v2.json`, 작업 배치 `05-map/placement.json`이 바이트까지 그대로였습니다(E2E). 유지를 누르기 직전과 1.5초 뒤의 게임 폴더 전체 해시도 같았습니다(제가 임시 복제본에 따로 넣은 시험) |
| 유지: 다시 넣기를 누르기 전부터 | 다시 넣기를 누르기 전부터 유지 뒤까지 게임 폴더 전체 해시를 비교(제가 따로 넣은 시험) | 바뀐 파일은 제작 폴더의 `art/make/<방>/map.json`과 `status.json` 둘뿐입니다. 다시 넣기를 누를 때 방 편집이 지금 배치로 제작본을 새로 쓰기 때문이고, 게임이 읽는 등록 폴더(`assets/characters/<방>/`)와 `.workbench`는 그대로였습니다 |

제작본이 바뀌는 것은 이번 커밋 전부터 있던, 다시 넣기의 첫 단계입니다. 유지를 고른 뒤에는 제작본이 게임보다 새로운 상태로 남습니다. 사용자가 고친 방을 아직 넣지 않았다는 뜻이라 맞는 상태로 봤고, 문제로 세지 않았습니다. 사용자는 언제든 다시 넣기로 같은 고르기에 돌아올 수 있습니다. 그때 에셋 목록이 어떤 안내를 보이는지는 확인하지 않았습니다.

## 헷갈림 1: 머리 줄이 무대를 밀지 않음

방 형식 안내, 3판 제한, "걸을 수 있는 칸을 확인하세요", 재료 안내를 머리 줄 안의 한 칸(`room-publish-notes`)에 모았습니다. 머리 줄은 72px로 고정하고, 긴 안내는 그 칸 안에서 스크롤합니다. E2E "keeps the stage in place while painting height in a game without map version 3 support"는 1100×780 창에서 높이를 한 칸 칠하기 전후의 머리 줄과 무대 위치가 같은지 봅니다. 같은 좌표로 둘째 칸이 칠해지는지와, 넣기 단추의 설명에 3판 제한과 통행 확인이 모두 담기는지도 봅니다. 통과합니다.

## C5 P3-1: 동작 작업의 도구 실패

동작 작업의 `status.json`이 `failed`와 `cause: "tool"`이면, 할 일은 "Aseprite 저장 또는 내보내기에 실패했습니다"와 "Aseprite를 확인한 뒤 다시 요청하세요"를 보입니다. 작업 화면의 단추도 고칠 점 없이 눌리는 "현재 작업으로 재시도"가 됩니다. 고칠 점 없는 재시도는 도구 실패일 때만 서버(`retryAnimation`)가 받아 주며, 그 밖에는 지금처럼 "수정할 점을 적어 주세요"로 거절합니다. 기준 그림이 같으면 옛 작업의 `draft.aseprite`를 새 작업으로 복사하므로 손수정이 이어집니다. E2E "할 일 retries an Aseprite failure without a correction and keeps the working draft"가 통과합니다.

## 확인한 동작

ad7ef20f를 main 저장소의 `git clone --shared` 임시 복제본에서 꺼냈습니다. `node_modules`만 `game-workbench-w6-c` worktree의 것을 연결했고, worktree는 고치지 않았습니다.

- vitest `animation`, `room-editor`, `map-registration`, `codex-todo-list`(`WB_REGISTRATION_GAMES=1`) 197개 통과, `npm run typecheck` 오류 0.
- E2E `animation.spec.ts` 4개 통과.
- E2E `room-editor.spec.ts`, `map-registration-notice.spec.ts`(`WB_REGISTRATION_GAMES=1`) 52개 중 51개 통과. 실패 1개는 "shows saved walls in terrain and pass tools when a v1 room has only a registered preview"로, 리드가 알린 대로 앱 작업 줄(C 줄)에서 생긴 회귀이고 codex-a가 따로 고치는 중입니다.
- 임시 탐침 둘(유지 직전부터와 다시 넣기 전부터의 게임 폴더 전체 해시)은 임시 복제본에 시험으로 넣어 돌렸고, 저장소에는 넣지 않았습니다.
