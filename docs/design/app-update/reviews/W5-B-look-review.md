P1 0건, P2 2건, P3 2건

리뷰 1(claude-a-4, Opus) · Wave 5 구현 B 쿼터뷰 그림자와 카메라 · 브랜치 `app/w5-b-look`, `git diff 76456c0..5fcfa07`. 줄 번호는 `5fcfa07` 기준입니다. 리드가 짚은 일곱 가지를 먼저 적습니다.

| 볼 것 | 결과 |
|---|---|
| 그림자가 팔레트 밖 색을 만들지 않는지 | **만듦.** 그림자 도장 자체는 팔레트의 가장 어두운 색에 불투명도 96/255를 씁니다. 하지만 바닥 위에 반투명으로 겹치면 그 자리의 색은 팔레트에 없는 섞인 색이 됩니다. Python `map-preview.png`에서는 이것이 등록 에셋 검사에 걸립니다. 아래 P2-1 |
| 벽 뒤 인물이나 벽을 덮지 않는지 | 덮지 않음. Godot 그림자 층은 `z_index -2`로 바닥(-3) 위, 벽, 프롭, 인물(0) 아래입니다. 벽 뒤 인물의 그림자도 벽에 가려집니다. `wall_check.gd`가 이 순서와, 그림자가 발밑 타원 밖 픽셀을 바꾸지 않는지 봅니다. Python 미리보기도 모든 프롭보다 먼저 그림자를 합성합니다 |
| TS, Python, Godot이 같은 값인지 | 같음. 세 곳 모두 `shadowRules.json`의 값(불투명도 96, 너비 0.75, 높이 0.5, 밝기 가중치)과 같은 타원 식, 같은 반올림(양수에서 반 올림), 같은 "가장 어두운 색 중 처음 것" 규칙을 씁니다. 단위 시험이 TS와 Python 도장의 RGBA 바이트와 기준점을 다섯 경우에서 비교하고, Godot 상수를 JSON과 비교합니다. Godot의 픽셀은 `wall_check.gd`가 한 점의 합성값으로만 확인합니다 |
| 기존 앱·Godot 비교 시험이 그대로인지 | 그대로 통과하지만, 그림자가 그려지지 않는 조건에서만 통과합니다. 아래 P3-2 |
| 카메라가 방 경계 밖을 보이지 않는지 | 보이지 않음. 따라가기 카메라는 바닥 그림의 사각형 안에서만 움직이고, 화면보다 작은 축은 가운데에 둡니다. 그런데 경계를 바닥 그림으로 잡아서 그 위로 솟은 뒤 벽을 자릅니다. 아래 P3-1 |
| 옆모습 게임이 그대로인지 | 그대로. 그림자 층은 `view == "quarter"`에서만 만들고, 따라가기 카메라도 쿼터뷰에서만 씁니다. `test_rooms.sh`가 불씨 광부(옆모습)와 먹물 서고 모두 `0 parity failures`입니다 |
| `any` | 0개. 새 TS 파일에 `any`, `as unknown as`, `@ts-` 없음. `npm run typecheck` 오류 0 |

**직접 돌려 확인.** `5fcfa07`을 worktree 밖(`~/agent-lab/games/.wb-overnight/look`)에 풀어 아래를 돌렸고, 실패와 건너뜀은 없습니다.

| 명령 | 결과 |
|---|---|
| `pytest test_shadow.py test_map.py test_wall.py` | 147개 통과 |
| `vitest maker-shadow`, `room-editor`, `maker-maps` | 49개 통과 |
| `npm run typecheck` | 오류 0 |
| `test_wall.sh --layout` | `wall room: 0 failures` |
| `test_rooms.sh` | 두 게임 모두 `0 parity failures` |

## P2-1 · 그림자를 넣은 `map-preview.png`가 등록 에셋의 팔레트 검사에 걸림

[map_geometry.py:416-433](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/tools/make/map_geometry.py), [checks.ts:139, 164](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/app/src/main/assets/checks.ts) · 이번 변경 · 직접 돌려 확인

Python 미리보기 함수(`render_preview`)는 그림자 도장(`shadow_stamp`가 만든 반투명 타원 그림, 앱의 `shadowStamp`와 같은 것)을 불투명한 바닥 위에 반투명 합성(`alpha_composite`)으로 겹칩니다. 결과 픽셀은 불투명(알파 255)이지만, 바닥 색과 가장 어두운 색이 섞인 색이라 팔레트에 없습니다. 지시는 "팔레트 밖 색을 만들지 않음"이었습니다.

맵을 등록하면 이 그림이 그대로 게임 폴더에 들어가고, 앱의 등록 에셋 화면은 `map-preview`마다 "제작 팔레트"와 "투명 배경" 검사를 합니다(`analyzeSheet`). 그래서 이 변경 뒤에 미리보기를 다시 만든 쿼터뷰 맵은 프롭이 하나라도 있으면 "팔레트 밖 N색"으로 검사 실패가 됩니다. 변경 전에 만든 먹물 서고 첫 방은 지금 두 검사를 모두 통과합니다. 또 그림자가 바닥 그림의 투명한 가장자리에 걸리면 반투명 픽셀이 생겨 "투명 배경" 검사도 실패할 수 있습니다. 아래 재현에서는 이 경우가 생기지 않았습니다.

**재현.** B가 남긴 먹물 서고 시험 맵(`notes/W5-B-look-exp/map.json`, `map-ground.png`)과 원본 게임의 `book_pile`, 게임 팔레트(24색)로 `render_preview`를 두 번 불러 픽셀을 셌습니다.

| 그림자(448×224 바닥, 책 더미 2개) | 팔레트 밖 불투명 픽셀 | 반투명 픽셀 |
|---|---:|---:|
| 없음(`palette=()`) | 0 | 0 |
| 있음(게임 팔레트) | 198 | 0 |

**고칠 방향.** 둘 중 하나를 고르세요. 하나는 미리보기 그림자를 반투명 합성 대신 팔레트 안의 색으로 그리는 것입니다. 예를 들어 바닥 색마다 팔레트에서 한 단계 어두운 색으로 바꾸는 방식이고, 그러면 결과가 늘 팔레트 안입니다. 다른 하나는 `map-preview.png`에는 그림자를 넣지 않고, Godot과 앱 미리보기에서만 그리는 것입니다. 후자라면 Python과 앱 미리보기가 같은 그림이어야 한다는 기존 비교를 다시 정해야 합니다.

## P2-2 · 내보낸 게임에서는 그림자가 조용히 사라질 가능성이 큼(직접 확인하지 못함)

[map.gd:174-218](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/godot/addons/workbench_play/map.gd) · 이번 변경 · 코드로 판단

Godot 로더는 실행할 때 `res://.workbench/settings.json`에서 팔레트 경로를 읽고, 없으면 `res://palettes/game.gpl`을 읽어 그림자 색을 정합니다. 팔레트를 못 읽으면 그림자 층을 만들지 않고 아무 경고도 남기지 않습니다(`colors.is_empty()`이면 `return`).

에디터에서 실행할 때는 두 파일이 있으니 그림자가 보입니다. 하지만 내보낸 게임에서는 다음 두 가지 때문에 팔레트를 못 읽을 가능성이 큽니다. Godot은 점으로 시작하는 폴더(`.workbench`)를 리소스로 다루지 않습니다. `.gpl`은 Godot이 아는 리소스 형식이 아니라서, 내보내기 설정에 따로 넣지 않으면 패키지에 빠집니다. 내보내기 템플릿이 없어 실제 내보내기로는 확인하지 못했습니다.

**고칠 방향.** 그림자 색을 게임에 넣을 때 정해 `map.json`에 적고(예: `"shadow": "#0d0f1a60"`), 로더는 그 값을 읽게 하세요. 그러면 실행할 때 팔레트 파일이 없어도 됩니다. 색을 못 정하면 `push_warning`으로 알리세요.

## P3-1 · 2배 따라가기 카메라가 뒤 벽의 윗부분을 자름

[room_preview.gd:55-61](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/godot/addons/workbench_play/room_preview.gd), [map.gd:450-473](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/godot/addons/workbench_play/map.gd) · 이번 변경 · 직접 돌려 확인

확인 장면은 카메라 경계를 `Rect2(room.global_position, ground_size)`, 곧 바닥 그림의 사각형으로 줍니다. 그런데 뒤쪽 벽과 키 큰 프롭은 바닥 그림의 위쪽 끝보다 높이 솟습니다. 고정 카메라 그림(`fixed-48.png`)에서는 바닥 그림의 위 끝이 화면 y=23인데, 뒤 모서리 벽의 꼭대기는 y=8 근처입니다.

2배 따라가기에서 인물이 뒤쪽으로 가면 카메라 위 끝이 바닥 그림 위 끝에 멈추고, 그 위로 솟은 벽은 화면 밖으로 잘립니다. 화면 맨 윗줄 480px 가운데 150px이 벽이라, 벽이 화면 위로 이어집니다([캡처](../../../game-cycles/caps/look-review-follow2-top.png)).

B의 캡처 여섯 장은 인물이 방 가운데(240, 112)에 있어 이 경우를 지나지 않습니다. 카메라 검사도 화면 가운데 좌표만 비교합니다.

**재현.** B의 재현 순서대로 먹물 서고 복사본에 `look/` 장면과 v4 벽을 두었습니다. 그리고 `camera_mode = 2`, `player.position = (160, 45)`로 한 장 찍었습니다. 화면 가운데는 (160, 67.5)로 위 경계에 멈춥니다.

**고칠 방향.** 카메라 경계를 바닥 그림 대신, 벽과 프롭까지 포함한 방 전체의 그림 영역으로 잡으세요. Python 미리보기의 `geometry`처럼 그려지는 것 전부를 감싼 사각형이면 됩니다. 위쪽으로 솟은 만큼 경계를 넓히면 됩니다.

## P3-2 · 앱·Godot 비교 시험은 그림자가 꺼진 조건에서만 통과함

[room-editor.spec.ts](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/app/tests/e2e/room-editor.spec.ts) · 시험 빈 곳

노트는 "기존 방 편집의 앱·Godot 비교는 기본 옵션 그대로 통과했다"고 적었습니다. 그런데 `room-editor.spec.ts`의 시험 게임에는 팔레트 파일이 없습니다. 그래서 Godot 로더가 그림자를 아예 만들지 않고, 그림자가 없는 앱 미리보기와 같은 그림이 됩니다. 팔레트가 있는 실제 게임에서는 지금 앱 방 편집(그림자 없음)과 Godot 확인 장면(그림자 있음)이 다르게 보입니다. 구현 A가 `shadowStamp`를 연결하기 전까지는 지시대로이지만, 연결한 뒤에도 이 시험은 그림자를 비교하지 않습니다.

**고칠 방향.** 구현 A가 앱 쪽에 그림자를 연결할 때, 이 시험 게임에 `palettes/game.gpl`을 넣어 그림자까지 같은지 보게 하세요. 그 전까지는 노트의 문장을 "시험 게임에 팔레트가 없어 그림자 없이 비교"로 고치는 편이 정확합니다.
