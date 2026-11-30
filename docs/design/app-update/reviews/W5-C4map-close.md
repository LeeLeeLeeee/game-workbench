P1 0건, P2 0건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할). 줄 번호는 모두 27eb9cd 기준이고, 링크는 같은 저장소의 worktree 경로입니다(지금 그 worktree는 다른 브랜치라 줄이 다를 수 있습니다) · 맵 다시 넣기를 닫는 확인 · 브랜치 `app/w5-c-map-review2`, `git diff 0ed3667..27eb9cd`. Astra 셋째 판([W5-C4map-review3-astra.md](W5-C4map-review3-astra.md)) 가운데 고치기로 한 넷은 모두 고쳐졌고, 이번 수정이 만든 새 문제는 찾지 못했습니다. 유보한 셋은 노트에 재현 순서가 있습니다. 병합 때 조심할 점 하나를 참고에 적었습니다.

## 고치기로 한 넷

| Astra 셋째 판 | 결과 | 확인한 방법 |
|---|---|---|
| P1 · 작업 배치가 없는 옛 방이 첫 05 재요청에서 소품을 이어받지 못함 | 고침. 작업 배치가 없으면 방금 보관한 확정 `map.json`(`_attempt-N/_attempt-outputs/map.json`)을 다음 실행의 배치 원본으로 읽습니다([map_terrain.py:162](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/map_terrain.py)). 앱에서 배치를 버린 시도는 새 표식 `_attempt-placement-discarded`로 표시해 다음 실행의 배치 원본 후보에서 계속 제외합니다 | pytest `test_first_redo_of_legacy_room_carries_props_without_working_placement` |
| P1 · 05 보관 파일 이름이 사용자 작업 파일과 겹쳐 덮어씀 | 고침. 확정 출력은 `_attempt-outputs/`, 보관 기록은 `_attempt-map-archive.json`에 둡니다. 단계 폴더의 `_attempt-`로 시작하는 항목은 원래 옮기지 않으므로 사용자 파일과 겹치지 않습니다. 어떤 파일이든 옮기기 전에 모든 목적지가 비었는지 먼저 확인하고, 하나라도 차 있으면 아무것도 옮기지 않고 멈춥니다([status.py:179-224](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/status.py)). 예전 이름(`outputs/`, `map-archive.json`)으로 보관된 시도는 앱이 계속 읽습니다. 예전 `placement-discarded` 표식은 보관 기록이 없는 옛 시도에서만 인정하므로, 사용자가 그 이름의 파일을 둬도 버린 시도로 오인하지 않습니다 | pytest `test_redo_preserves_user_files_named_like_legacy_archive_internals`, `test_redo_checks_all_archive_destinations_before_moving` |
| P2 · 보관 기록이 없는 옛 05 보관본을 근거로 v1 기록을 v2로 이전하면 미리보기 프레임이 448에 고정됨(449px은 448의 배수가 아니라 막히는 경우, 896px은 등록은 되지만 프레임이 반만 잡히는 경우) | 고침. 미리보기 PNG를 사용자 파일로 보존해도, 게임 `asset.json`의 프레임이 지금 그림 전체를 한 프레임으로 쓰는 기본값이면 등록기가 정한 칸으로 기록합니다([registrationState.ts:407](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts)). 449px과 896px 모두 다시 넣을 때 프레임 폭이 새 그림에 맞춰지고, 승인 화면의 `asset.json` 줄에 "자동 프레임 설정 갱신 · map-preview 448×224 → 896×224"처럼 전후 크기가 나옵니다([staticRegistration.ts:370](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | 단위 시험 `updates the default frame after unproven archive migration to %s pixels`(449, 896) |
| P2 · "보관하고 다시 넣기" 뒤 보관본을 찾을 수 없음 | 고침. 성공 응답과 등록 기록(`preservedBackups`)에 원래 파일명과 보관 경로가 남습니다. 할 일에서는 "게임에 다시 넣었습니다" 화면에, 제작 화면에서는 등록 미리보기에 "게임 원본 보관본" 칸이 생기고 "<파일> 보관본 열기"로 Finder에서 엽니다. 다시 연 등록 화면에도 남습니다 | E2E `map-registration-notice.spec.ts`. 단위 시험은 보관본 항목이 있는지만 보므로, 복사본에서 응답의 보관 경로(`…/originals/0`)를 읽어 이전 게임 `map.json`과 바이트가 같은지 따로 확인했습니다(아래 27eb9cd 복사본) |

## 유보한 셋

[notes/W5-C4.md](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/docs/design/app-update/notes/W5-C4.md) 69줄 "후속 재현"에 세 건 모두 재현 순서가 있습니다.

- Astra P1 · 등록 후 양쪽에서 같게 고친 `map.json`을 등록 당시 원본으로 v2 기록에 올림(설계의 "인수"): 게임과 제작 루트에서 같은 소품을 같은 칸으로 옮김 → 두 `placement.json`은 그대로 → 05 재요청 → 기록 이전 → 일반 재등록.
- Astra P2 · 손상된 작업 배치를 열 수 없는 방 편집으로 안내: 통행을 확인한 v2 방의 `05-map/placement.json`을 `{`로 바꿈 → 할 일에서 방 편집을 엶. 제작 화면의 05 다시 요청에서는 배치 복구를 시작할 수 있다는 것도 적혀 있습니다.
- Astra P2 · 보관 후 교체가 자세 그림으로 쓰는 PNG까지 바꿈: 게임 `asset.json`의 `motions.map-preview.keyPoses.file`을 게임에서 고친 `map-ground.png`로 지정 → v1 기록 이전 → 보관 후 교체 승인.

## 참고(세지 않음)

- **병합 때 조심할 점.** 이 브랜치는 `app/w5-c`의 종류 리뷰 수정(db18d3f)을 포함하지 않습니다. 두 브랜치를 시험 병합(`git merge-tree`)하면 `staticRegistration.ts`, `registrationState.ts`, `status.py` 등 9개 파일이 충돌합니다. 충돌을 풀 때 의미가 어긋나기 쉬운 곳이 있습니다. 이 브랜치는 "보관 후 교체"할 때마다 `preservedBackups`에 기록하는데([staticRegistration.ts:345](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)), 기록을 읽는 `parseV2`는 맵이 아니거나 맵 세 파일(`map.json`, `map-ground.png`, `map-preview.png`) 밖의 경로이면 "게임 원본 보관 위치를 읽을 수 없습니다"로 거절합니다([registrationState.ts:114](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts)). db18d3f는 타일셋, 아이템, 소품의 편집본 "보관 후 교체"를 같은 교체 목록으로 처리합니다. 그래서 병합 뒤 그대로 두면 소품 편집본을 보관 후 교체한 직후 그 에셋의 v2 기록을 읽지 못하게 됩니다. 시험 병합은 충돌 목록만 봤고, 이 결과는 두 커밋의 코드를 읽고 판단한 것입니다. 병합할 때 `preservedBackups` 검사를 종류별 계약 파일로 넓히고, 종류 편집본 "보관 후 교체" 뒤 미리보기를 다시 읽는 시험을 같이 돌리세요. 이 일은 종류 리뷰 둘째 판(`W5-C4kinds-review2.md`) P3-2의 보관 위치 표시를 타일셋, 아이템, 소품에도 적용하는 일과 함께 하면 됩니다.
- 보관본 목록은 등록 기록에 계속 쌓이고, 이후 모든 등록 미리보기에 나옵니다. 지금은 맵 세 파일만 대상이라 길어질 일은 드뭅니다.

## 확인한 동작

27eb9cd와, 고치기 전 비교용으로 0ed3667 코드에 27eb9cd 시험(`app/tests`, `tools/make/tests`)을 얹은 복사본을 임시 폴더에 만들었습니다(`node_modules`만 worktree에 연결). `game-workbench-w5-c` worktree는 다른 브랜치(`app/w5-c`)에 커밋하지 않은 시험 변경이 있어, 건드리지 않고 `git archive`로 커밋만 임시 폴더에 풀었습니다. 게임 원본은 시험 도구가 임시 폴더로 복사해서만 썼습니다.

- 27eb9cd: 등록 단위 시험 15개 파일 256개 통과. `npm run typecheck` 오류 0, `any` 0개. Python `test_status.py`, `test_map.py` 154개 통과. `npx electron-vite build` 뒤 `asset-registration`, `map-registration-notice`, `room-editor`, `todo` E2E 25개 통과.
- 0ed3667 코드 + 27eb9cd 시험: 단위 시험 256개 중 3개(프레임 449, 896, 보관본 표시), Python 154개 중 3개(소품 이어받기, 사용자 파일 이름, 목적지 사전 확인)가 모두 단언에서 실패했습니다.
