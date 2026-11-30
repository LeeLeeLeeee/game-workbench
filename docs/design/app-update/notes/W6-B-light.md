# W6-B · 높이와 빛 (할 일 1: 설계 초안과 실험)

**문제.** 일반 쿼터뷰 게임과 다른 점 가운데 "높이와 빛 없음"(`plan-wave6.md`). Wave 5 끝 확인 6절과 다듬기 4: 둘레 앞 낮은 벽이 낭떠러지처럼 보이고, 벽 뒤 인물이 거의 다 가려져 위치를 놓치기 쉬움. 정해 둔 설계가 없음.

**원인.** 애드온 `godot/addons/workbench_play/map.gd`는 바닥, 그림자, 벽, 프롭, 출구만 그리고 빛(`CanvasModulate`, `PointLight2D`)과 가림 표시가 없음. 방 밖은 Godot 기본 배경색(`project.godot` `default_clear_color`)이라, 낮은 벽의 어두운 아래쪽이 배경과 이어져 끝이 안 보임.

**한 것.**
- 설계 초안 `docs/design/light-height/design.md`. 권함: 벽 뒤 인물 실루엣(4표 중 4), 빛 내는 소품과 방 밝기(3). 고르시면: 바깥 바닥(2). 빼기: 단과 계단(2, 큼). 진 것: 방 전체 색만(1), 벽 밑단(1), 통째로 가려졌을 때 앞 벽 옅게(1).
- Godot 실험: 복사본 `~/agent-lab/games/.wb-w6b/ink-archive`(Wave 5 끝 확인 복사본을 `.git` 없이 다시 복사), 서고 첫 방 3, 2배 따라가기 카메라, 480×270 화면 17장.
- 판정: Codex(codex-b, gpt-6.1-terra medium)와 Claude Sonnet 하위 에이전트, 쌍마다 좌우를 바꿔 두 번씩. Codex는 첫 판정 24번 중 20번 오른쪽을 골라 순서에 끌림.

**테스트.** 코드 변경 없음(설계와 실험만). 단위 테스트, typecheck, E2E는 돌리지 않음. Godot 실행 17번 모두 오류 0줄(첫 촛대 그림 불러오기 오류 3줄은 `Image.load_from_file`로 고친 뒤 다시 찍음).

**남은 것.**
- 실루엣을 빛과 함께 쓰는 방법(마스크)은 Godot에서 확인하지 않음. 실험 셰이더는 빛을 켜면 몸 전체를 덮음(`exp/raw/sil-lit-behind2.png`).
- Codex에게 준 판정 그림 파일 이름이 방식 이름을 담고 있었음. Claude에게는 중립 이름으로 줌.
- 빛을 팔레트로 맞춘 화면, 불씨 광부 게임은 찍지 않음.
- 바깥 바닥과 실루엣·빛의 애드온 변경은 `map.gd`를 고치므로 구현 A와 순서를 맞춰야 함.

**손댄 파일.**
- `docs/design/light-height/design.md`
- `docs/design/light-height/exp/` (`godot/` 실험 스크립트와 촛대 그림, `raw/` 화면, `judge/` 판정 쌍과 답, 비교 그림 4장, `sheets.py`)
- `docs/design/app-update/notes/W6-B-light.md`

# W6-B (가) · 높은 단과 계단 자세한 설계

**문제.** 사용자가 높이와 빛 네 방식을 모두 고름(2026-11-30). 높은 단과 계단은 설계가 3-4절 모형뿐이었음.

**한 것.** `docs/design/light-height/design.md` 7절. 칸 높이 0–3단(`heights`, `heightStep`, `stairs`, `heightFaces`, 높이 있는 방만 3판), 계단은 칸에 칠하는 표시(계단 표시 프롭과 비교), 통행은 칸 사이 경계에서 판정, 단 조각은 칸 가운데 기준 정렬, 인물과 프롭은 `c + 4 + (y − c) ÷ 4`, 단 위 그림자, 방 편집 높이 도구, `heightRules.json`으로 앱·Python·Godot 일치 시험, 게임 API(`height_at`, `can_move`, `place`, `ground_of`), 나누기(A: 형식·방 편집·미리보기, B: Godot 그리기·이동).

**확인.** Godot 4.7에서 `y_sort_origin`은 `TileData`에만 있고 `Node2D`, `CanvasItem`, `Sprite2D`에는 없음(`ClassDB.class_get_property_list`로 확인). 그래서 인물은 정렬 자리에 두고 그림만 올리는 `place`로 정함. 정렬 식과 계단 그림은 Godot 화면으로 아직 확인하지 않음.

**테스트.** 문서만. 시험 없음.

**손댄 파일.** `docs/design/light-height/design.md`, `docs/design/app-update/notes/W6-B-light.md`

# W6-B (나) 1 · 벽 뒤 인물 실루엣

**문제.** Wave 5 끝 확인 6절: 벽 뒤 인물이 거의 다 가려져 위치를 놓치기 쉬움. 사용자 선택(2026-11-30): 실루엣, 반쯤 가려져도 보임, 빛과 함께 써도 몸 전체를 덮지 않게.

**원인.** `godot/addons/workbench_play/map.gd`가 가림 표시를 하지 않음(맵·벽 설계 4-2절이 게임의 일로 둠).

**바꾼 것.**
- `map.gd`: `add_actor`로 넣은 인물마다 실루엣 노드(`Sprite2D`, z 100)를 붙이고 `_process`에서 그림, 프레임, 뒤집기, `modulate`를 따라감. 셰이더는 화면 색이 "로더가 만든 빛을 받은 인물 색"과 다르면 가려진 것으로 보고 하늘색 60%를 칠함. 빛 값은 `_set_light_parameters`가 넘기며, 지금은 빛이 없어 주변광 1, 빛 0개(B3에서 채움). 셰이더 코드는 `map.gd` 안의 문자열(확인 장면이 `map.gd`와 `room_preview.gd`만 복사하므로). 옵션 `silhouettes`(기본 true), 인물별 메타 `workbench_silhouette`.
- `room_preview.gd`: `@export var silhouettes`를 `open` 옵션으로 넘김.
- `README.md`: 맵 로더 절에 실루엣과 끄는 법.

**테스트.**
- `cd app && npx playwright test room-silhouette.spec.ts` → 2 통과, 0 실패, 0 건너뜀. 상자 뒤 인물의 가려진 칸이 상자 색과 하늘색의 60% 섞임, 상자 옆으로 나온 두 열과 상자 위와 바닥은 그대로, `silhouettes = false`면 상자 색 그대로.
- `npx playwright test room-shadow.spec.ts` → 1 통과. `npx vitest run tests/unit/maker-shadow.test.ts` → 3 통과. `npm run typecheck` 통과.
- 먹물 서고 복사본 Wave 5 방 (8, 7)에서 반쯤 가려진 인물의 실루엣을 눈으로 확인.

**남은 것.** 빛과 함께 쓰는 경우의 시험은 B3에서 더함. 게임이 따로 단 빛이나 색 셰이더는 로더가 모름(README에 적음).

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `room_preview.gd`, `README.md`, `app/tests/e2e/room-silhouette.spec.ts`, `docs/design/app-update/notes/W6-B-light.md`.

**덧붙임(B1).** 실루엣 때문에 `room-editor.spec.ts`의 Godot 캡처 기대값 세 곳(바위 뒤 기사, 벽 뒤 인물 북·서, 닫힌 문틀 뒤 인물)이 바뀜. 가려진 자리는 이제 "하늘색 60% + 가린 것의 색"이라 기대값을 `silhouetteOver(색)`으로 고침(커밋 따로). 앱 무대 쪽 기대값은 그대로.

# W6-B (나) 2 · 방 밖 바닥

**문제.** 둘레 앞 낮은 벽이 빈 어둠 위 낭떠러지처럼 보임(Wave 5 끝 확인 다듬기 4). 사용자 선택: 방 밖 바닥.

**원인.** 방 밖은 Godot 배경색, 앱 무대는 투명이라 낮은 벽 아래가 끊겨 보임.

**바꾼 것.**
- `map.gd` `_build_outside_floor`: 쿼터뷰 방의 바닥 그림을 CPU에서 42%로 어둡게 만든 텍스처를 둘레 여덟 방향에 z −4로 놓음. 옵션 `outside_floor`(기본 true). 카메라 범위 계산에서 뺌(`workbench_outside_floor` 메타).
- GPU `modulate`로 어둡게 하면 앱과 1씩 어긋남: 0–255 회색에 `modulate 0.42`를 곱해 찍어 보니 55개 값이 `round(v × 0.42)`와 1 다름(대략 `floor(v × 0.4212 + 0.13)`). 그래서 Godot도 CPU에서 `roundi(v × 0.42)`로 만듦.
- `app/src/shared/maker/roomLight.ts`(새 파일) `roomOutsideFloor`, `roomLightRules.json`(새 파일, `outsideFloor: 0.42`). `RoomEditor.tsx`는 무대 바닥 한 줄(`stageGround`)만 바꿈.
- 애드온 README.

**테스트.**
- `npx playwright test room-light.spec.ts` → 1 통과(앱 계산과 Godot 캡처 224×112 픽셀 전부 같음).
- `npx vitest run tests/unit/room-light.test.ts` → 2 통과(상수 일치, 빈 모서리만 채움).
- `npx electron-vite build && npx playwright test room-editor.spec.ts room-shadow.spec.ts room-light.spec.ts room-silhouette.spec.ts --grep-invert "gym:"` → 처음 29 통과, 2 실패(B1 실루엣 기대값, 위 덧붙임에서 고침), 1 건너뜀. 고친 뒤 두 시험 다시 돌려 통과.
- `npx vitest run tests/unit/room-editor.test.ts tests/unit/room-ground.test.ts` → 58 통과. `npm run typecheck` 통과.

**남은 것.** `map.py`의 `map-preview.png`(목록 그림)에는 방 밖 바닥을 넣지 않음(A 범위, 목록 그림이라 일치 대상 아님).

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `README.md`, `app/src/shared/maker/roomLight.ts`, `roomLightRules.json`, `app/src/renderer/assets/maker/RoomEditor.tsx`, `app/tests/e2e/room-light.spec.ts`, `app/tests/unit/room-light.test.ts`, `docs/design/app-update/notes/W6-B-light.md`.
