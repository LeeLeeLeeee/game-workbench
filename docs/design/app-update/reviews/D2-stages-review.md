P1 0건, P2 2건, P3 3건

리뷰 1(claude-a-2, Opus) · D2 1·2·3단계 · 브랜치 `app/w3-d2`, 커밋 43c469c(기준 df0b8d5) · 끝 기준은 `docs/design/map-wall/design.md` 7절 1–3단계 통과 조건입니다. 이 커밋의 코드는 모두 새로 들어온 것이라, 아래 발견은 모두 이번 변경에서 생긴 것입니다.

## 리드가 물은 두 가지

**1. 'feet visible in front of low wall' 실패는 검사 기준이 틀린 것입니다. 로더는 맞습니다.** 다만 "캡처로는 발이 보인다"는 판독은 맞지 않습니다. 커밋된 `wall-low-front.png`에서 인물의 왼다리와 오른다리 대부분은 낮은 벽 윗면(#a8a8a8)에 가려져 있습니다. 인물이 벽 앞이 아니라 다른 벽 칸 안에 서 있기 때문입니다(아래 P2-1).

**2. 불씨 광부 9px 발판은 설계 4-3절 글과 다릅니다. 그래도 지금 값으로는 9px가 맞습니다.** 4-3절은 발판 충돌을 "같은 모양(칸 전체)에 한쪽 통과"로 적었습니다. 그런데 2단계 통과 조건은 옮기기 전과 결과가 같은 것이고, 옛 게임의 발판은 윗면부터 9px입니다. 칸 전체(32px) 한쪽 통과로 하면 뛰어서 발판 중간까지만 오른 몸체가 떨어질 때 걸리지 않고 빠집니다. 문제는 숫자 9가 공용 애드온에 박힌 것입니다(아래 P3-1).

## P2-1 · 벽 앞 검사가 인물을 낮은 벽 칸 안에 세웁니다

[wall_check.gd:192-195](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tests/map_wall/wall_check.gd:192) · 이번 변경(검사 코드)

**재현.** `bash tools/make/tests/map_wall/test_wall.sh`(창 모드)를 직접 돌려 `wall room: 1 failures`를 재현했습니다.
- 시험 방의 낮은 벽은 (6,2)–(6,5) 줄과 (2,6), (3,6), (5,6), (6,6)입니다(`wall_fixture.py:86-90`).
- 검사가 "벽 앞"으로 쓰는 자리 `cell_center(6,4) + (-8, 7)` = (152, 95)는 `cell_at`으로 (6,5)입니다. 이 칸은 바로 옆 낮은 벽 칸이고, `pass_at`은 `block`입니다.
- (6,5) 벽의 정렬 기준은 칸 가운데(y = 96)입니다. 인물 발(y = 95)보다 1px 아래라서 벽이 인물 위에 그려지고, 발이 가려집니다. 설계 2-6절 규칙대로의 결과입니다.
- 검사를 고친 사본을 임시 프로젝트에서 돌렸습니다(worktree는 고치지 않음). 인물을 진짜 앞 칸인 (7,4) 가운데 + (-10, -1)에 세우면 두 다리가 모두 벽 위에 보였고(다리 열의 픽셀이 #44dbc5), 다른 검사도 모두 통과했습니다.
- 뒤 칸 (5,4)에서는 낮은 벽 윗면이 발을 가렸습니다.

**고칠 방향.** "낮은 벽 앞" 자리를 걸을 수 있는 앞 칸(예: (7,4))에 두세요. 캡처 자리마다 `room.pass_at(room.cell_at(hero.position)) == "walk"`를 확인하는 검사를 넣으세요. 같은 y 검사(`wall-equal-y`)처럼 일부러 벽 칸에 세우는 자리는 예외로 적습니다. 고친 뒤 3단계 통과 조건의 "낮은 앞벽이 발만 가리는지"를 앞과 뒤 두 캡처로 다시 확인해야 합니다.

## P2-2 · 옮긴 두 첫 방이 2판 형식에 맞지 않습니다. 앱과 Python 도구 모두 못 읽습니다

[migrate_rooms.py:24](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tests/map_wall/migrate_rooms.py:24), [:69-72](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tests/map_wall/migrate_rooms.py:69), [:84-85](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tests/map_wall/migrate_rooms.py:84) · 이번 변경

**재현.** `test_rooms.sh`가 만든 복사본(`/tmp/workbench-d2-rooms.*`)의 두 `map.json`을 TS `readMapOutput`과 Python `valid_layout`에 넣었습니다. 둘 다 거절했습니다. 원인은 셋입니다.
1. `walls=[]`, `wallPieces=[]`입니다. 두 읽기 모두 h×w 격자를 요구합니다.
2. `preview.origin`이 `["size", "origin"]`입니다. `render_preview`는 `(그림, {"size", "origin"})`를 돌려주는데, `list(offset)`이 사전의 키 이름을 적었습니다.
3. `actors[].at`이 `128.0`처럼 실수로 적힙니다(`/` 나눗셈). Python의 `pair()`는 `int`만 받습니다. TS는 `128.0`을 정수로 읽어 통과합니다.

1과 3을 고친 사본은 Python에서 통과했습니다. TS는 2 때문에 여전히 거절합니다.

**왜 테스트가 못 잡았나.** Godot 로더는 이 칸들을 느슨하게 읽어 `0 parity failures`가 나옵니다. 통과 조건의 "2-9절 표대로 옮긴 복사본"이 앱이 쓰는 형식인지는 아무 검사도 보지 않습니다. 이 방이 5단계(방 편집)나 실제 게임 옮기기의 본보기가 되므로, 지금 형식 검사를 넣어 두는 것이 좋습니다.

**고칠 방향.**
- 격자를 h×w로 채우세요.
- `preview`에는 `render_preview`가 돌려준 사전을 그대로 넣으세요.
- `at`을 정수로 적으세요.
- `test_rooms.sh`에서 옮긴 `map.json`을 `valid_layout`(가능하면 TS `readMapOutput`도)로 확인하세요.

## P3-1 · 발판 두께 9px가 공용 로더에 박혀 있고 설계 4-3절과 다릅니다

[map.gd:171](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/godot/addons/workbench_play/map.gd:171), [:233](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/godot/addons/workbench_play/map.gd:233) · 이번 변경

`mini(tile_size, 9)`는 불씨 광부 한 게임의 숫자입니다. 다른 게임과 다른 칸 크기에도 그대로 쓰입니다. `ledges()`의 높이도 같은 값입니다.

**고칠 방향.** `open()` 옵션(예: `platform_thickness`)으로 받으세요. 기본값은 설계대로 칸 전체로 두고, 불씨 광부는 9를 넘기세요. 설계 4-3절에는 "한쪽 통과 발판은 두께를 옵션으로 받는다(옛 불씨 광부 9px)"를 더하세요. 리드가 9px를 기본값으로 정해도 되지만, 설계 문서는 실제와 맞춰야 합니다.

## P3-2 · 벽 높이가 홀수면 조각이 칸 아래보다 0.5px 내려갑니다

[map.gd:196-202](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/godot/addons/workbench_play/map.gd:196) · 이번 변경

그림의 아래 끝은 `(tile/2 + h)/2 - floor(h/2)`입니다. 짝수 높이(64, 8)는 칸 아래(tile/4)에 정확히 맞습니다. 홀수 높이에서는 0.5px 어긋납니다. `wall.json` 높이는 정수일 뿐 짝수라는 약속이 없습니다.

**고칠 방향.** 벽 세트의 높이를 짝수로 제한하거나(만드는 쪽 8단계와 `wall.json` 검사), 그림 영역을 짝수로 맞추세요.

## P3-3 · 2판 검사가 TS와 Python에서 조금 다릅니다

[map.ts:107-117](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/shared/maker/map.ts:107) 대 [map_geometry.py:56-87](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/map_geometry.py:56) · 이번 변경

TS는 `tilesets[].name`, `exits[].frame`과 `openFrame`, `feet`의 키에 에셋 이름 규칙(`name()`)을 적용합니다. Python은 문자열이면 받습니다. 그래서 Python 도구가 쓴 맵을 앱이 못 읽는 경우가 생길 수 있습니다. 반대로 실수 `at`은 Python만 거절합니다(P2-2의 3).

**고칠 방향.** 두 검사의 규칙을 하나로 맞추세요. 테스트에는 같은 잘못된 맵을 두 쪽에 넣는 경우를 더하세요.

## 통과 조건별 판정

| 단계 · 조건 | 판정 | 근거 |
|---|---|---|
| 1 · TS와 Python의 `pass`가 같음 | 통과 | 아래 "확인한 동작"의 무작위 3000개 |
| 1 · 1판이 그대로 읽힘 | 통과 | 무작위 1판 781개에서도 `pass`가 같음. 1판은 모두 걸음으로 열림(2-8절) |
| 1 · 바닥 + 프롭 = `map-preview.png`, 광부 바닥이 바위 층과 투명도까지 같음 | 통과 | pytest, `test_rooms.sh`의 바닥 RGBA 비교 |
| 2 · 바닥, 통행, 출구, 출현점, 문 그림, 발판, 순찰, 좌우 경계 | 통과(형식 문제는 P2-2) | `test_rooms.sh` 두 게임 0 실패. 출구 검사는 옛 거리식과 옛 문 자리로 따로 계산해 비교함 |
| 3 · 뒷벽 뒤는 가림, 앞은 보임, 네 이웃 칸, 같은 번호 높은·낮은 조각, 출구, 같은 y 순서 | 통과 | 창 모드 재현과 캡처 |
| 3 · 낮은 앞벽이 발만 가림 | 검사를 고친 뒤 다시 확인 필요 | P2-1. 고친 사본에서는 맞게 그려짐 |

같은 y의 벽과 인물은 인물이 앞에 그려졌습니다(`equal Y, high wall in front: false`). 설계 2-6절이 3단계에서 정하기로 한 것이므로, 9단계 앱 미리보기가 이 순서를 따라야 합니다.

## 확인한 동작

- `python3 -m pytest -q tools/make/tests/test_map.py tools/make/tests/test_tileset.py` 202개 통과. `npm run typecheck` 오류 0. vitest `map-v2`, `maker-maps`, `map-backdrop-reads` 22개 통과.
- `map.ts`를 `tsc`로 scratchpad에 옮겨 `writeMapOutput`과 Python `pass_rows`를 무작위 맵 3000개(세 시점, 1판과 2판, 프롭의 `pass` 덮어쓰기, 모르는 프롭, `passEdits`, 벽, 출구)로 비교했습니다. 다른 결과는 0개였습니다.
- `bash tools/make/tests/map_wall/test_rooms.sh`: 먹물 서고와 불씨 광부 모두 `0 parity failures`. 경고는 1판 비교용 방의 안내 한 줄뿐입니다.
- `bash tools/make/tests/map_wall/test_wall.sh`(창 모드): `wall room: 1 failures`를 재현했습니다. 실패 자리의 칸과 통행, 캡처 픽셀을 읽어 원인을 확인했고, 고친 사본으로 다시 돌렸습니다(P2-1).
- 옮긴 두 `map.json`을 TS와 Python 읽기에 넣어 거절 원인 셋을 하나씩 확인했습니다(P2-2).
- 파일은 리뷰 문서 말고는 고치지 않았습니다. 게임은 `test_rooms.sh`가 만든 임시 복사본만 썼습니다.

## 재확인 (커밋 0c96118)

P1 0건, P2 0건, P3 0건 · 다섯 건 모두 고쳐졌습니다.

| 앞 발견 | 판정 | 확인 |
|---|---|---|
| P2-1 벽 앞 검사가 인물을 벽 칸 안에 세움 | 고쳐짐 | 앞 자리를 (7,4)로, 뒤 자리를 (5,4)로 옮기고 두 칸이 `walk`인지 확인합니다. 두 발(x = ±5)을 각각 봅니다. 모든 캡처 자리에 "걸을 수 있는 칸" 검사가 붙었습니다. 일부러 벽 칸에 세우는 같은 y 검사만 예외입니다. 창 모드로 직접 돌려 `wall room: 0 failures`를 확인했습니다 |
| P2-2 옮긴 두 첫 방이 2판 형식 위반 | 고쳐짐 | 벽 격자를 h×w로 채우고, `preview`는 `render_preview`의 사전을 그대로, `at`은 정수로 적습니다. `test_rooms.sh`가 두 방을 Python `valid_layout`과 TS `readMapOutput`(`tsc --strict`로 옮겨서)에 넣습니다. 직접 돌려 네 줄 모두 accepted, 두 게임 `0 parity failures`를 확인했습니다 |
| P3-1 발판 9px가 로더에 박힘 | 고쳐짐 | `open()`의 `platform_thickness` 옵션이 생겼습니다. 기본값은 칸 전체이고 1px부터 칸 높이까지로 제한합니다. 충돌 다각형과 `ledges()`가 같은 값을 씁니다. 광부 검사는 9를 넘기고, 기본값으로 연 방이 한 칸 두께인지도 확인합니다. 설계 4-3절에 문장이 들어갔습니다 |
| P3-2 홀수 벽 높이에서 0.5px 어긋남 | 고쳐짐 | 홀수 높이면 아틀라스 각 줄 위에 투명한 한 줄을 더해 짝수로 만듭니다. 시험 방의 높은 벽을 65px로 바꿔 이 경로를 실제로 지납니다. "두 조각의 아래가 칸 아래에 닿음" 검사가 소수 나눗셈으로 바뀌었고 통과합니다 |
| P3-3 TS와 Python 검사 차이 | 고쳐짐 | Python도 `tilesets[].name`, `wallSets[].name`, `exits[].frame`과 `openFrame`, `actors[].asset`, `feet`의 키에 에셋 이름 규칙을 적용합니다. `at`의 정수 값 실수(`128.0`)는 JSON 왕복에서 TS와 같게 받아들입니다 |

**확인한 동작.** `test_wall.sh`(창 모드) 0 failures, `test_rooms.sh` 두 게임 0 parity failures와 두 검사기 accepted, `pytest tools/make/tests/test_map.py` 84개 통과. worktree는 깨끗했습니다.
