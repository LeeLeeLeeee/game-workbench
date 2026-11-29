P1 0건, P2 0건, P3 0건

리뷰 1(claude-a-2, Opus) · Wave 5 구현 A 6단계 다시 리뷰 · 브랜치 `app/w5-a`, `git diff 60f6c20..826bef5`(커밋 39a8d33, 826bef5). 지난 리뷰([W5-A6-review.md](W5-A6-review.md))의 다섯 건은 모두 고쳐졌고, 고치면서 생긴 문제는 찾지 못했습니다.

## 지난 발견

| 지난 발견 | 결과 | 확인한 방법 |
|---|---|---|
| P2-1 출구 그림 노드 이름이 바뀌어 Godot 맵 검사 둘이 깨짐 | 고침. [map.gd:86](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/godot/addons/workbench_play/map.gd)이 다시 `sprite.name = exit.id`를 씁니다 | `test_wall.sh --layout` 종료 0(`wall room: 0 failures`), `test_rooms.sh` 종료 0(먹물 서고, 불씨 광부 둘 다 `0 parity failures`) |
| P2-2 "등록 캐릭터" 목록에 프롭, 맵, 재질, 타일셋이 함께 나옴 | 고침. [roomResources.ts:114](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomResources.ts)가 `kind`를 보고, `kind`가 없으면 `prop.json`이 있는 폴더를 프롭으로 봅니다 | 예시 두 게임과 두 실제 게임의 등록 `asset.json` 가운데 `motions`가 있는 것을 모두 봤습니다. 캐릭터가 아닌 것(프롭, 맵, 재질, 타일셋, 아이템)은 모두 `kind`가 적혀 있어 빠집니다. `kind`가 없는 것은 예시 게임의 `knight`(두 게임), `bat`, `slime` 넷뿐이고 모두 캐릭터입니다 |
| P2-3 다른 창이 캐릭터를 빼고 새로 놓으면, 초안 복구에서 "내 값"을 고를 때 그 캐릭터가 사라짐 | 고침. 방 작업 파일에 `nextOrder`를 남겨 지운 번호를 다시 쓰지 않고([room.ts:101-110](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/shared/maker/room.ts)), 복구는 번호와 에셋 이름이 둘 다 같아야 같은 캐릭터로 봅니다([roomEditor.ts:397](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomEditor.ts)) | 지난 재현(창 A가 기사를 빼고 박쥐를 놓음, 창 B가 기사를 옮김)이 새 단위 시험 `keeps a replacement bat_cave …`와 같습니다. "내 값"을 고르면 박쥐와 기사가 둘 다 남습니다. 편집 창(`edit()`), 저장(`saveRoom`), 복구가 모두 `keepRoomOrder`로 이전 판의 다음 번호를 이어받으므로 되돌리기 뒤에도 번호가 줄지 않습니다. `nextOrder`는 편집용 칸이라 게임에 넣기와 장면 만들기는 이것을 빼고 쓰고, 게임 맵 파일 형식은 그대로입니다 |
| P3-1 놓기 충돌의 두 값이 JSON 그대로 보임 | 고침. 이름, 위치, 달라진 칸만 글자로 보이고 없는 값은 "빠짐"으로 씁니다 | 단위 시험 `describes prop, foot and exit conflicts …`가 프롭 배율, 발밑, 출구 문틀 충돌의 문장을 봅니다 |
| P3-2 128×96칸 맵의 속도를 재지 않음 | 고침. 노트에 128×96칸 쿼터뷰 방에 프롭 301개를 두고 2.02초 끈 프레임 간격(중앙값 8.3ms, 최대 10.3ms)이 있습니다 | 노트로 확인. 다시 재지 않았습니다 |

## 새 시험이 고치기 전 코드에서 실패하는지

60f6c20의 앱 코드에 826bef5의 단위 시험 파일만 얹어 돌리면 4개가 단언에서 실패합니다. P2-2를 보는 `recovers placements and exports two numbered scenes …`(캐릭터 목록이 `['knight']`가 아님), P2-3을 보는 `keeps a replacement bat_cave …`와 `keeps a replacement knight …`, P3-1을 보는 `describes prop, foot and exit conflicts …`입니다. P2-1은 위 두 Godot 검사가 60f6c20에서 실패하고 826bef5에서 통과합니다.

## 참고(세지 않음)

- 에이전트가 05 단계(배치 초안)를 다시 돌리면 `nextOrder`가 사라집니다. [map.py:313-327](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/tools/make/map.py)이 같은 `05-map/placement.json`을 다시 쓰는데, 칸을 하나씩 골라 새로 만들기 때문입니다. 그 뒤 편집 창은 가장 큰 번호의 캐릭터를 지우고 새로 놓을 때 그 번호를 다시 줍니다. 이번 수정으로 복구가 에셋 이름까지 보므로, 문제가 되는 것은 같은 에셋을 지우고 다시 놓은 경우뿐입니다. 지난 P2-3의 장면에서 창 A가 기사를 빼고 기사를 다시 놓으면, 창 B의 초안 복구는 두 기사를 충돌 하나로 묶고 사용자가 고른 하나만 남깁니다. 코드로만 확인했고 돌려 보지 않았습니다. 같은 05가 `unusedTilesets`도 빼는데, 이것은 이번 변경 전부터입니다.

## 확인한 동작

826bef5를 임시 폴더에 풀어(`node_modules`만 worktree에 연결) 돌렸습니다. worktree는 고치지 않았습니다. 게임 원본은 시험 도구가 임시 폴더로 복사해서만 썼습니다.

- vitest `room-editor`, `room-ground`, `map-v2`, `maker-maps`, `map-registration-notice` 67개 통과. `npm run typecheck` 오류 0. `any` 0개.
- `npx electron-vite build` 뒤 `room-editor.spec.ts` 7개 통과.
- `bash tools/make/tests/map_wall/test_wall.sh --layout`, `bash tools/make/tests/map_wall/test_rooms.sh` 둘 다 종료 0.
