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

# W6-B (나) 3 · 빛 내는 소품과 방 밝기

**문제.** 바닥이 평평하고 빛이 고르게 깔려 밋밋함(`plan-wave6.md`). 사용자 선택: 소품을 만들 때 "빛을 냄", 방마다 밝기 하나, 빛은 팔레트 밖 색 허용.

**바꾼 것.**
- 맵 형식(구현 A 범위 파일, 리드 병합 때 맞춤, 커밋 `fa46c45`만 따로): `app/src/shared/maker/map.ts`에 `brightness`(10–100 정수, 없으면 100) 검사, `tools/make/map.py`가 placement의 `brightness`를 게임 `map.json`에 옮김. A 브랜치의 `map.ts`는 벽 검사 뒤에 `wallPieceOverrides`를 더했고, `brightness`는 그림자 팔레트 검사 뒤라 이름과 자리가 겹치지 않음.
- 소품: `prop.ts`의 `PropSettings.light`(`color` warm/white, `range` small/medium/large), `PropFix.light`(빛 자리), `propLight`. Python `prop_geometry.py`의 같은 검사와 `default_light_at`(가장 밝은 불투명 픽셀들의 가운데), `prop.py`가 `prop.json`에 `light: {color, radius, at}`를 씀(앱에서 옮긴 빛 자리 우선). 색과 범위 값은 `roomLightRules.json` 하나에서 읽음.
- 화면: 새 에셋의 소품 설정(쿼터뷰만)에 "빛을 냄 (촛대, 횃불)", 빛 색, 빛 범위. 소품 마무리 화면에 노란 "빛이 나오는 자리" 손잡이와 "빛 자리 x, y". 방 편집 보기 줄에 "방 밝기"(100–20%, 쿼터뷰만).
- 무대 계산: `roomLight.ts`의 `roomLights`(놓은 소품의 빛, 문틀 제외), `lightRoomImage`(색 × (밝기 + Σ 빛 색 × 1.1 × 감쇠), 감쇠는 `round(255 × (1 − d ÷ (반경 − 0.5))) ÷ 255`, d는 세로를 0.6으로 나눈 타원 거리). `RoomEditor.tsx`는 무대 바닥과 각 그림에 이 계산을 씌움. `roomResources.ts`가 `prop.json`의 `light`를 읽고, `room.ts`의 `RoomPropImage`에 `light` 하나를 더함.
- Godot `map.gd`: `brightness` < 100이면 `CanvasModulate`, 빛 소품마다 `PointLight2D`(반경 × 2 크기 방사형 `GradientTexture2D`, 세기 1.1, 세로 0.6배). 실루엣 셰이더에 밝기와 빛(최대 16개)을 넘겨, 빛을 받은 인물도 보이는 부분은 그대로 둠.
- 애드온 README.

**테스트.**
- `npx playwright test room-light.spec.ts` → 2 통과. 방 밝기 50%와 빛 소품 하나: 앱 계산과 Godot 캡처가 가려진 칸을 뺀 모든 픽셀에서 1/255 안, 빛 근처 바닥이 어두운 방보다 밝음, 램프 뒤 인물 자리는 Godot에서 실루엣.
- `npx vitest run tests/unit/room-light.test.ts tests/unit/room-editor.test.ts tests/unit/map-v2.test.ts` → 69 통과. `python3 -m pytest -q tools/make/tests/test_prop.py tools/make/tests/test_map.py` → 64, 139 통과. `npm run typecheck` 통과.
- `npx electron-vite build && npx playwright test room-editor.spec.ts room-light.spec.ts room-silhouette.spec.ts room-shadow.spec.ts --grep-invert "gym:"` → 32 통과, 0 실패, 1 건너뜀(`room-editor.spec.ts:205`, 실제 먹물 서고가 필요한 기존 시험: `WB_REGISTRATION_GAMES=1 npx playwright test room-editor.spec.ts -g "Ink Archive"`로 리드가 밖에서). 방 밝기 50%에서 무대 문틀 픽셀이 절반(±1).
- `python3 -m pytest -q tools/make/tests --deselect tools/make/tests/test_bench_parts.py` → 752 통과, 13 뺌. `test_bench_parts.py`는 이번 변경을 stash로 뺀 상태에서도 3 실패하는 기존 문제(부위 자르기, 범위 밖)라 뺐음.
- `npx playwright test maker.spec.ts -g "프롭" --grep-invert "gym:"` → 4 통과(빛 설정이 spec에 저장, 마무리 화면의 빛 손잡이 이동과 되돌리기).
- 먹물 서고 복사본 방 3에 밝기 50%와 빛 촛대 둘을 넣어 로더만으로 찍음: `docs/design/light-height/exp/raw/loader-all-behind2.png`(방 밖 바닥, 촛대 빛, 빛 아래 반쯤 가려진 인물의 실루엣).

**남은 것.**
- 이미 만든 소품에 빛을 켜려면 소품 요청 설정을 바꿔 마무리를 다시 돌려야 함(등록 소품만 바로 켜는 길은 없음).
- 실루엣은 게임이 따로 단 빛을 모름(README). 빛 17개째부터는 실루엣 비교에 들어가지 않음.
- `map-preview.png`(목록 그림)는 빛과 밝기를 그리지 않음.
- 배율을 바꾼 소품의 빛 반경은 배율과 관계없이 같음(앱과 Godot 모두).

**손댄 파일.** `app/src/shared/maker/map.ts`, `tools/make/map.py`(A 범위, 따로 커밋), `app/src/shared/maker/prop.ts`, `roomLight.ts`, `roomLightRules.json`, `room.ts`, `app/src/main/maker/roomResources.ts`, `app/src/renderer/assets/home/KindSettings.tsx`, `app/src/renderer/assets/maker/PropOutput.tsx`, `RoomEditor.tsx`, `tools/make/prop.py`, `prop_geometry.py`, `godot/addons/workbench_play/map.gd`, `README.md`, 시험 `app/tests/e2e/room-light.spec.ts`, `room-editor.spec.ts`, `maker.spec.ts`, `app/tests/unit/room-light.test.ts`, `map-v2.test.ts`, `tools/make/tests/test_prop.py`, `test_map.py`, `docs/design/light-height/exp/`.

# W6-B (가) 2판 · 높은 단과 계단 설계 2판

**문제.** astra 리뷰 `docs/design/app-update/reviews/W6-B-height-design-astra.md`(P1 2, P2 15, P3 2).

**실험(형식 확정 전).** `docs/design/light-height/exp/godot/height_lab.gd`(복사본 게임의 `exp/`에서 실행).
- 계단 6종(북·서·동·남향 한 칸, 동·남향 두 칸) × 인물 아래·중간·위 = 18장(`exp/stairs.png`, 원본 `exp/height/stair-*.png`). Claude Sonnet과 Codex(gpt-6.1-terra)에게 이름 없이(`exp/height/judge-map.json`) "계단이 보이는가, 인물이 어디인가"를 물음(`exp/height/judge-*.txt`). 북·서향은 두 모델 6/6 계단으로 봄. 동·남향 한 칸은 0/6. 동·남향 두 칸은 갈림. → 계단은 북향·서향만.
- 정렬 7개 검사를 8·16·32px에서(`exp/order.png`, `CHECK` 출력): 6개 통과, 큰 프롭 뒤쪽 칸 옆 인물 1개는 옛 규칙으로도 실패하는 원래 한계.
- Godot 4.7 확인: 정렬을 켠 노드의 자식은 부모의 형제들과 함께 자기 위치로 정렬됨(루트 y 30, 자식 y 45가 y 40 그림보다 나중). `Node2D`에는 `y_sort_origin`이 없음.

**바꾼 것.** `docs/design/light-height/design.md` 7절을 2판으로 다시 씀(7-1 실험 결과 ~ 7-11 리뷰 반영표). 19개 리뷰 항목마다 바꾼 곳을 7-11절 표에 적음.

**테스트.** 문서와 실험만. 코드 시험 없음.

**손댄 파일.** `docs/design/light-height/design.md`, `docs/design/light-height/exp/`(`stairs.png`, `order.png`, `height/`, `godot/height_lab.gd`), `docs/design/app-update/notes/W6-B-light.md`.

# W6-B 리뷰 고침 1 · 실루엣(P1-2, P2-12)

**문제.** astra 리뷰 `reviews/W6-B-light-review-astra.md`(a92b9c4 기준). P1-2: 실루엣이 화면 색으로 가림을 판단해, 인물과 같은 색인 벽은 놓치고 상자·다른 인물·문틀 뒤는 비췄고, 빛 17개째부터는 보이는 몸까지 덮을 수 있었음. P2-12: 코드로 나중에 붙인(소유자 없는) 그림의 인물은 실루엣이 없었음.

**원인.** `map.gd`의 실루엣 셰이더가 화면 색과 "빛 받은 인물 색"을 비교(`_set_light_parameters`, 빛 16개). `_ghost_source`의 `find_children` 기본값이 `owner` 없는 자식을 건너뛰고, `_add_ghost`가 그림이 없으면 실루엣을 만들지 않음.

**바꾼 것.** `map.gd`: `_build_walls`가 놓은 벽 조각마다 그림 영역과 정렬 y(칸 가운데)를 기록. 인물마다 `GhostMask`(z 100, `clip_children = CLIP_CHILDREN_ONLY`)가 매 프레임 "정렬 y가 인물 발밑보다 큰(인물보다 나중에 그려지는) 벽 조각 가운데 인물 그림과 겹치는 것"만 그리고, 그 픽셀에만 자식 실루엣(평평한 하늘색 60%)이 보임. 앞에 벽이 없으면 마스크를 숨김(그리는 것이 없는 clip 부모는 자르지 않음). 색 비교와 빛 넘기기는 없앰. `find_children(..., owned = false)`, 그림이 없어도 마스크를 만들고 매 프레임 다시 찾음. README.

**테스트.**
- `npx playwright test room-silhouette.spec.ts` → 5 통과: 벽 뒤 실루엣과 나머지 그대로, 인물과 같은 색 벽에서도 실루엣, 상자(프롭) 뒤에는 없음, `silhouettes = false`, 코드로 나중에 붙인 그림.
- `room-light.spec.ts` 2, `room-shadow.spec.ts` 1 통과(램프 뒤 인물은 실루엣이 없어 모든 픽셀을 1/255 안에서 비교).
- `npx electron-vite build && npx playwright test room-editor.spec.ts --grep-invert "gym:"` → 27 통과, 1 건너뜀(205줄, `WB_REGISTRATION_GAMES=1` 필요). 앞서 실루엣으로 바꾼 기대값 가운데 바위(프롭)와 닫힌 문틀은 원래 색으로 되돌리고 벽 뒤 두 경우만 실루엣.
- `npm run typecheck` 통과.

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `README.md`, `app/tests/e2e/room-silhouette.spec.ts`, `room-editor.spec.ts`, `room-light.spec.ts`, 이 노트.

# W6-B 리뷰 고침 2 · 밝기 다시 넣기, 초안 복구, 장면 최신, 애드온 버전(P1-1, P2-1, P2-4, P2-5)

**다른 줄 범위, 리드 병합 때 맞춤:** `app/src/main/maker/roomEditor.ts`(`sameRoom`, 초안 복구의 밝기 병합, `roomSceneContent`, 게임에 넣기의 애드온 확인), `app/src/shared/maker/room.ts`(`roomSceneLayout`). A가 같은 초안 복구 함수(600–650줄 근처)를 출구 문제로 고치고 있음. 내 변경은 `if (choice && !chosen)` 바로 앞에 밝기 병합 6줄, `next`를 만든 바로 뒤 2줄.

**바꾼 것.**
- P1-1: `sameRoom`이 `brightness ?? 100`을 비교. `roomSceneLayout`은 밝기가 100이 아닐 때만 `{ brightness }`를 덧붙여 기존 방의 장면 키는 그대로.
- P2-1: 초안 복구가 밝기를 원래·초안·현재 세 값으로 병합. 한쪽만 바꿨으면 그 값을 쓰고, 둘 다 다르게 바꿨으면 "방 밝기" 충돌(저장된 값과 내 값을 %로)로 고르게 함. 100이면 필드를 뺌.
- P2-4: 장면 내용 해시의 프롭 줄에 그 프롭의 `light`(있을 때만)를 넣음. 방 재료 해시(`roomMaterialRevisions.ts`)는 고치지 않음: 방 `map.json`은 프롭을 이름으로만 가리키고 게임과 번호 장면이 등록 프롭의 `prop.json`을 실행할 때 읽으므로, 프롭 빛만 바꿔 다시 등록하면 게임은 방을 다시 넣지 않아도 새 빛을 씀. 달라 보이던 것은 번호 장면의 "최신" 표시뿐이라 장면 해시만 고침.
- P2-5: `map.gd`에 `const LIGHT_API := 1`, `roomLight.ts`에 `ROOM_LIGHT_API = 1`(vitest로 같은지 확인). 밝기가 100이 아니거나 빛 내는 프롭을 쓰는 방은 "게임에 넣기"가 게임의 `addons/workbench_play/map.gd`에서 이 값을 읽어, 없으면 "게임의 Godot 애드온 … 방 밝기와 빛 내는 프롭을 모릅니다"로 막음. 밝기나 빛 프롭이 있는 방의 장면 해시에 `ROOM_LIGHT_API`를 넣어, 옛 로더로 만든 번호 장면은 최신이 아님.

**테스트.** `npx vitest run tests/unit/room-editor.test.ts` → 55 통과(새 시험 2: 밝기만 바꿔도 inGame과 장면 최신이 풀림, 옛 애드온이면 넣기 거절, 애드온을 바꾼 뒤 넣으면 `map.json`에 50, 100으로 되돌리면 필드가 빠짐, 밝기만 바꾼 초안이 지형 저장과 함께 복구되고 충돌 없음, 두 창이 다르게 바꾸면 "방 밝기" 충돌; 놓은 프롭에 빛이 생기면 번호 장면이 최신이 아님). `tests/unit/room-light.test.ts` 4 통과. `npm run typecheck` 통과.

**손댄 파일.** `app/src/main/maker/roomEditor.ts`, `app/src/shared/maker/room.ts`, `roomLight.ts`, `godot/addons/workbench_play/map.gd`, `app/tests/unit/room-editor.test.ts`, `room-light.test.ts`, 이 노트.

# W6-B 리뷰 고침 3 · 소품 빛의 이어받기와 마무리 화면(P2-3, P2-7)

P2-2(등록 검사, `staticRegistration.ts`)는 리드 조정대로 C가 함. 손대지 않음. C가 알아야 할 것: 마무리 화면에서 빛을 켜고 끄거나 바꾸면 수정 항목 `glow`(`{color, range}` 또는 `null`)로 보내고, `05-prop/placement.json`에 앱 소유로 남음. 그래서 등록 때 "설정과 출력의 발광 여부 일치"는 요청 설정(`spec.prop.light`)이 아니라 이 `glow`를 먼저 봐야 함.

**바꾼 것.**
- P2-3: `tools/make/status.py`가 다시 마무리로 넘기는 앱 소유 항목에 `light`, `glow`를 더함. 충돌 영역만 다시 요청해도 옮긴 빛 자리와 켠 빛이 남음.
- P2-7: `PropFix.glow`(TS `prop.ts`, Python `prop_geometry.valid_fix`), `prop.py`가 앱 소유 `glow`를 요청 설정보다 먼저 씀(null이면 빛 없음). 소품 마무리 화면(쿼터뷰)에 "빛을 냄", 빛 색, 빛 범위(`LightFields`). 저장된 빛의 색과 반경을 설정으로 되돌리는 `propLightSettings`.

**테스트.** `python3 -m pytest -q tools/make/tests/test_prop.py` → 65 통과(새: 요청에 빛이 없던 소품을 마무리에서 켜고 빛 자리를 옮김, 충돌 영역만 다시 고쳐도 빛과 자리가 남음, 끄면 `light`가 빠짐). `npx playwright test maker.spec.ts -g "프롭" --grep-invert "gym:"` → 4 통과. `npm run typecheck` 통과.

**손댄 파일.** `tools/make/status.py`, `prop.py`, `prop_geometry.py`, `tools/make/tests/test_prop.py`, `app/src/shared/maker/prop.ts`, `app/src/renderer/assets/maker/PropOutput.tsx`, 이 노트.

# W6-B 리뷰 고침 4 · 미리보기, 문틀 빛, 배율, 속도, 밝기 값, 방 밖 범위(P2-6, P2-8, P2-9, P2-10, P2-11, P3-1, P3-2)

**다른 줄 범위, 리드 병합 때 맞춤:** `tools/make/map.py`(프롭 정보에 `light`, `render_preview`에 밝기), `tools/make/map_geometry.py`(밝기 검사, 미리보기의 방 밖 바닥과 빛), `app/src/main/maker/roomEditor.ts`(게임에 넣기의 미리보기 PNG 한 줄).

**바꾼 것.**
- P2-6: 저장 미리보기(`map-preview.png`)가 무대와 같은 순서로 그림: 그림자 진 바닥 밑에 방 밖 바닥, 층마다 빛, 그 위에 그림. 앱 등록 경로는 `roomLitPreview`(새, `roomLight.ts`), Python은 `map_geometry.outside_floor`, `light_image`. 둘이 픽셀까지 같은지 vitest가 Python을 불러 확인. 옛 방의 "등록된 방 그림" 보기는 밝기가 100이 아니거나 빛 프롭이 있으면 쓰지 않고 무대를 보임. Python 미리보기는 출구 문틀의 빛은 그리지 않음(남은 것).
- P2-8: 앱 `roomLights`가 지금 보이는 문틀(`exit`)의 빛도 셈. `map.gd`의 `set_exit_open`이 문틀을 바꿀 때 그 문틀의 빛을 지우고 새로 만듦(`_add_light`가 만든 노드를 돌려줌).
- P2-9: 배율을 바꾼 프롭은 무대가 화면 크기로 늘린 그림의 픽셀마다 빛을 계산(`lightRoomSprite`).
- P2-10: `lightRoomImage`가 빛마다 그 타원을 감싼 상자 안만 돌고, 방 밖 바닥은 빛과 따로 기억(`outsideGround`). 1024×512 바닥, 빛 16개: 5번 가운데값 17.7ms(리뷰 측정 170ms).
- P2-11: Python `valid_v2`가 `brightness`를 10–100 정수로 검사.
- P3-1: 방 밝기 목록이 10%까지, 그리고 지금 값(예: 55%)을 함께 보임.
- P3-2: 무대 위 여백에도 방 밖 바닥(빛 포함)을 그림. Godot은 방 밖 바닥을 켜면 카메라 범위를 아래로 한 칸 × 0.75(32px 칸이면 24px) 늘림. README.

**테스트.**
- `npx playwright test room-light.spec.ts` → 3 통과(새: 2배 램프와 빛 내는 문틀이 앱과 Godot에서 1/255 안).
- `npx vitest run tests/unit/room-light.test.ts tests/unit/room-editor.test.ts tests/unit/map-v2.test.ts` → 72 통과(새: 문틀 빛, 앱·Python 미리보기 픽셀 일치).
- `npx electron-vite build && npx playwright test room-editor.spec.ts room-light.spec.ts room-silhouette.spec.ts room-shadow.spec.ts --grep-invert "gym:"` → 36 통과, 0 실패, 1 건너뜀(`room-editor.spec.ts:205`, `WB_REGISTRATION_GAMES=1`).
- `npx vitest run --exclude "**/gym-*"` → 1939 통과, 2 실패, 182 건너뜀. 실패 둘은 범위 밖: `agent-launch.test.ts`(이번 변경을 stash로 빼도 실패), `codex-agent-output.test.ts`의 3만 줄 스트레스(따로 돌리면 통과, 시간에 흔들림).
- `python3 -m pytest -q tools/make/tests --deselect tools/make/tests/test_bench_parts.py` → 752 통과, 1 실패였던 `test_shadow.py`의 미리보기 시험은 바닥을 실제 방처럼 마름모로 바꿔 통과(사각형 바닥이면 방 밖 바닥 복사본이 구멍을 메움). `test_bench_parts.py`는 기존 실패.

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `README.md`, `app/src/shared/maker/roomLight.ts`, `app/src/renderer/assets/maker/RoomEditor.tsx`, `app/src/main/maker/roomEditor.ts`, `tools/make/map.py`, `map_geometry.py`, 시험 `app/tests/unit/room-light.test.ts`, `app/tests/e2e/room-light.spec.ts`, `tools/make/tests/test_shadow.py`, 이 노트.

# W6-B (가) 3판 · 높은 단과 계단 설계 3판(마지막 판)

**문제.** 2판 astra 리뷰 `reviews/W6-B-height-design2-astra.md`(P1 2, P2 10, P3 2). 리드 지시: 범위를 "앱 방 편집 + 애드온 + Godot 확인 장면"까지로 줄여 닫음, 3판 방을 게임에 넣는 일은 막음(A의 `0cf96cd` 위에).

**실험.** `exp/godot/height_lab.gd`의 정렬을 "땅 발밑 y + 높이 ÷ 2"(조각은 놓인 높이 ÷ 2)로 바꾸고 검사 셋(평지 두 인물, 같은 단 위 두 인물, 옆 벽)을 더해 8·16·32px에서 10개 중 9개 통과(`exp/order3.png`). 남은 1개는 원래 있던 큰 프롭 한계. 같은 높이의 앞 낮은 벽은 단 위 인물 발을 가리지 않는 것이 맞아 기대값을 바꾸고, 단보다 높은 벽은 검사 5로 막음. 계단 위 인물 다시 그림 `exp/stairs3.png`.

**바꾼 것.** `docs/design/light-height/design.md` 7절을 3판으로: 범위와 등록 차단(7-3), 내려오는 길과 붓 방향, 드러난 면 구간과 `project` 공통식(7-4), 변 통행의 걸음 조건과 꼭짓점 네 변(7-5), 정렬 규칙과 남는 한계, 보이는 면마다 그림자, 실루엣 마스크에 단·계단(7-6), 한·두 인자 `add_actor` 보존과 세 인자 형식(7-7), 높은 칸 고르기의 땅 좌표(7-8), 게임에 넣기를 다음 묶음으로(7-9), 공동 기대값과 책임(7-10, 7-11). 반영표 7-13. 처음 읽기 확인 반영.

**테스트.** 문서와 실험만.

**손댄 파일.** `docs/design/light-height/design.md`, `docs/design/light-height/exp/`(`order3.png`, `stairs3.png`, `height/order3-*.png`, `height/stair3-*.png`, `godot/height_lab.gd`), 이 노트.

# W6-B 흐름 확인 1 손질(`reviews/W6-flow1.md`)

**리뷰 고침으로 이미 풀린 것.** 막힘 1(이미 만든 소품에 빛 켜기): 마무리 화면의 "빛을 냄", 색, 범위(`2c3f413`). 마무리를 다시 요청하면 그 화면에서 켤 수 있음. 에이전트 지침(`tools/make/steps/05-prop.md`)에 빛 절을 더해, 이유만 적은 요청이 오면 화면의 "빛을 냄"을 안내하게 함. 다듬기 5의 위쪽 여백(`52cb2a0`).

**이번에 고친 것.**
- 헷갈림 2(밝기 100%에서 낮은 벽 뒤 실루엣이 안 보임): 실루엣 색을 벽 픽셀의 밝기로 고름(밝은 벽은 어두운 남색 `(0.11, 0.13, 0.2)` 60%, 어두운 벽은 하늘색 60%). 마스크(`GhostMask`)가 앞 벽 조각을 실루엣 셰이더로 다시 그리고, 셰이더가 인물 그림(텍스처, 영역, 뒤집기, 변환)을 받아 그 벽 픽셀 밑에 인물이 있는지 봄. `clip_children`과 화면 텍스처는 쓰지 않음(묶음 안에서는 화면 대신 묶음 버퍼를 읽어 밝기가 틀림을 시험으로 확인).
- 헷갈림 1: 마무리 화면에 "빨간 점은 바닥 기준점, 노란 점은 빛이 나오는 자리입니다…" 한 줄. 기본 빛 자리는 불꽃 색(빨강 180 이상, 빨강 − 파랑 60 이상, 최고 밝기의 60% 이상) 픽셀의 가운데, 없으면 가장 밝은 픽셀의 가운데(`prop_geometry.default_light_at`).
- 다듬기 1: 빛 범위 선택지에 칸 수("보통 · 약 3칸", 게임 한 칸 크기로 계산), 설정 화면과 마무리 화면 모두.
- 다듬기 2: 빛을 옮기거나 바꾼 수정이면 버튼 "이 위치, 영역, 빛으로 다시 요청", 안내 "옮긴 위치, 영역, 빛을 아직 보내지 않았습니다…"(`steps.ts` `PROP_LIGHT_FIX_TEXT`, `Progress.tsx`, `RedoRequest.tsx`).
- 다듬기 3: 등록 프롭 머리 줄에 "빛 · 따뜻한 색 · 보통 · 약 3칸"(`scan.ts`), 방 편집 "놓은 것" 목록의 빛 프롭에도 같은 글.
- 다듬기 4: 빛 프롭이 있는데 밝기가 100%면 방 밝기 옆에 "빛은 방 밝기를 50% 안팎으로 낮추면 잘 보입니다".
- 다듬기 5: 무대의 방 밖 바닥을 판 둘레 여백 전체(위, 양옆, 아래)에 그림.

**테스트.** `npx playwright test room-silhouette.spec.ts` 6 통과(새: 실루엣 색과 같은 밝은 벽에는 어두운 실루엣). `room-editor.spec.ts room-light.spec.ts room-silhouette.spec.ts room-shadow.spec.ts` 묶음 37 통과, 0 실패, 1 건너뜀(205줄, `WB_REGISTRATION_GAMES=1`). `maker.spec.ts -g "프롭"` 4 통과(범위 선택지 글자 확인). `test_prop.py` 66 통과(새: 밀랍보다 불꽃). `room-light.test.ts` 6 통과. typecheck 통과.

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `tools/make/prop_geometry.py`, `tools/make/steps/05-prop.md`, `app/src/shared/maker/prop.ts`, `steps.ts`, `app/src/main/assets/scan.ts`, `app/src/renderer/assets/home/KindSettings.tsx`, `app/src/renderer/assets/maker/PropOutput.tsx`, `RoomEditor.tsx`, `Progress.tsx`, `progress/RedoRequest.tsx`, 시험 `app/tests/e2e/room-silhouette.spec.ts`, `room-editor.spec.ts`, `maker.spec.ts`, `app/tests/unit/room-light.test.ts`, `tools/make/tests/test_prop.py`, 이 노트.


# W6-B 높이 1 · 3판 읽기, height_at, can_move, 닫힌 변(design.md 7절 B 몫)

**바꾼 것.** `app/src/shared/maker/heightRules.json`(새, 커밋 `2ea3625`, A와 같은 파일). `map.gd`: `HEIGHT_API := 1`과 높이 상수(vitest로 규칙 파일과 대조), `open()`이 쿼터뷰 3판을 읽고 `heightStep = 칸 × ½`, `heights` 모양, `stairs`(북·서), `heightFaces`를 검사해 어긋나면 열지 않음. `height_at(at)`(계단은 낮은 변에서 높은 변까지 곧게), `can_move(from, to)`(선분이 지나는 칸 변을 순서대로, 두 칸 모두 걸음, 같은 높이·계단 위아래·넓은 계단 옆만 열림, 꼭짓점은 두 직교 경로의 네 변 모두), `closed_edges()`와 그 선분으로 만든 물리 충돌(`HeightEdges`). 그리기와 정렬은 다음 단계.

**테스트.** `npx playwright test room-height.spec.ts` → 2 통과(헤드리스 Godot, `tests/fixtures/height-check.gd`: 높이 0·16·8·12·12, 이동 12쌍을 양방향으로, 닫힌 변 있음, 줄 수가 틀린 3판은 열지 않음). `npx vitest run tests/unit/height-rules.test.ts` → 1 통과.

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `app/src/shared/maker/heightRules.json`, `app/tests/e2e/room-height.spec.ts`, `app/tests/fixtures/height-check.gd`, `app/tests/unit/height-rules.test.ts`, 이 노트.

# W6-B 빛 리뷰 2 · P2-1, P2-5(`reviews/W6-B-light-review2-astra.md`, 나머지는 C의 `app/w6-b-fix`)

- P2-1(`8432db6`): 실루엣이 z 100에서 그려져 벽보다 앞의 문틀이나 인물까지 덮던 것. 앞 벽 조각마다 `PieceTint`를 그 조각의 정렬 y + 0.01에 두고(마스크 노드는 정렬을 켠 묶음), 셰이더는 캔버스 좌표(`MODEL_MATRIX`)로 인물 그림을 찾음. 시험: `room-silhouette.spec.ts`에 "벽 앞 프롭이 그 벽의 실루엣을 덮음" 추가, 7 통과. `room-light.spec.ts` 3 통과.
- P2-5(이 커밋): 마무리에서 처음 켠 빛은 요청 설정에 없어서 다음 마무리의 빛 자리 수정이 거절되던 것. 앱(`usecases.ts`의 프롭 수정 검사)과 Python(`status.py`의 수정 읽기)이 저장된 `prop.json`의 빛을 요청 설정보다 앞세움(`finishedPropSettings`, `prop_geometry.finished_settings`). 마무리 화면에서 빛을 끄면 옮긴 빛 자리도 초안에서 지움. 시험: `test_prop.py` 67 통과(새: 켠 빛의 자리만 옮기기), `room-light.test.ts` 7 통과, `maker.spec.ts -g "프롭"` 4 통과, typecheck 통과.

손댄 파일: `godot/addons/workbench_play/map.gd`, `app/tests/e2e/room-silhouette.spec.ts`(P2-1); `app/src/shared/maker/prop.ts`, `app/src/main/maker/usecases.ts`, `app/src/renderer/assets/maker/PropOutput.tsx`, `tools/make/prop_geometry.py`, `tools/make/status.py`, `tools/make/tests/test_prop.py`, `app/tests/unit/room-light.test.ts`(P2-5).
# W6-B 높이 1 · 3판 읽기, height_at, can_move, 닫힌 변(design.md 7절 B 몫)

**바꾼 것.** `app/src/shared/maker/heightRules.json`(새, 커밋 `2ea3625`, A와 같은 파일). `map.gd`: `HEIGHT_API := 1`과 높이 상수(vitest로 규칙 파일과 대조), `open()`이 쿼터뷰 3판을 읽고 `heightStep = 칸 × ½`, `heights` 모양, `stairs`(북·서), `heightFaces`를 검사해 어긋나면 열지 않음. `height_at(at)`(계단은 낮은 변에서 높은 변까지 곧게), `can_move(from, to)`(선분이 지나는 칸 변을 순서대로, 두 칸 모두 걸음, 같은 높이·계단 위아래·넓은 계단 옆만 열림, 꼭짓점은 두 직교 경로의 네 변 모두), `closed_edges()`와 그 선분으로 만든 물리 충돌(`HeightEdges`). 그리기와 정렬은 다음 단계.

**테스트.** `npx playwright test room-height.spec.ts` → 2 통과(헤드리스 Godot, `tests/fixtures/height-check.gd`: 높이 0·16·8·12·12, 이동 12쌍을 양방향으로, 닫힌 변 있음, 줄 수가 틀린 3판은 열지 않음). `npx vitest run tests/unit/height-rules.test.ts` → 1 통과.

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `app/src/shared/maker/heightRules.json`, `app/tests/e2e/room-height.spec.ts`, `app/tests/fixtures/height-check.gd`, `app/tests/unit/height-rules.test.ts`, 이 노트.

# W6-B 빛 리뷰 2 · P2-1, P2-5(`reviews/W6-B-light-review2-astra.md`, 나머지는 C의 `app/w6-b-fix`)

- P2-1(`8432db6`): 실루엣이 z 100에서 그려져 벽보다 앞의 문틀이나 인물까지 덮던 것. 앞 벽 조각마다 `PieceTint`를 그 조각의 정렬 y + 0.01에 두고(마스크 노드는 정렬을 켠 묶음), 셰이더는 캔버스 좌표(`MODEL_MATRIX`)로 인물 그림을 찾음. 시험: `room-silhouette.spec.ts`에 "벽 앞 프롭이 그 벽의 실루엣을 덮음" 추가, 7 통과. `room-light.spec.ts` 3 통과.
- P2-5(이 커밋): 마무리에서 처음 켠 빛은 요청 설정에 없어서 다음 마무리의 빛 자리 수정이 거절되던 것. 앱(`usecases.ts`의 프롭 수정 검사)과 Python(`status.py`의 수정 읽기)이 저장된 `prop.json`의 빛을 요청 설정보다 앞세움(`finishedPropSettings`, `prop_geometry.finished_settings`). 마무리 화면에서 빛을 끄면 옮긴 빛 자리도 초안에서 지움. 시험: `test_prop.py` 67 통과(새: 켠 빛의 자리만 옮기기), `room-light.test.ts` 7 통과, `maker.spec.ts -g "프롭"` 4 통과, typecheck 통과.

손댄 파일: `godot/addons/workbench_play/map.gd`, `app/tests/e2e/room-silhouette.spec.ts`(P2-1); `app/src/shared/maker/prop.ts`, `app/src/main/maker/usecases.ts`, `app/src/renderer/assets/maker/PropOutput.tsx`, `tools/make/prop_geometry.py`, `tools/make/status.py`, `tools/make/tests/test_prop.py`, `app/tests/unit/room-light.test.ts`(P2-5).

# W6-B 높이 2·3 · 단과 계단 그리기, 정렬, 단 위 그림자와 실루엣, 세 인자 add_actor, 확인 장면

**바꾼 것(`map.gd`, `room_preview.gd`).**
- 높은 칸과 계단 칸마다 `HeightPiece`(정렬 y = 칸 가운데 + 놓인 높이 × ½, 단은 윗면 − 한 단, 계단은 낮은 쪽). 옆면은 `heightFaces` 벽 세트 낮은 그림의 앞 모서리 조각(fallback)에서 한 단씩 잘라 반복하고, 이웃이 더 높거나 같은 구간은 그리지 않음(계단 이웃은 이 칸과 맞닿는 쪽 높이). 윗면은 바닥 그림을 높이만큼 올리고, 이웃이 낮은 변에만 테두리(팔레트의 가장 밝은 색과 가장 어두운 색). 계단은 디딤판 4개, 경계 `floor(i × step ÷ 4 + 0.5)`, 북향은 남쪽 앞면과 동쪽 옆면, 서향은 동쪽 앞면과 남쪽 옆면.
- 높은 칸의 프롭: 노드를 정렬 자리(땅 y + 높이 ÷ 2)로 내리고 그림을 높이만큼 올림(`_raise`, 땅 발밑은 메타 `workbench_ground_foot`).
- 그림자: 높이 0인 곳은 지금의 그림자 층, 높은 곳에 선 것은 그 칸의 `HeightPiece`가 그림자 줄을 칸 마름모로 잘라 높이만큼 올려 그림(계단은 줄 가운데 높이).
- 실루엣: 인물보다 뒤에 정렬되는 단·계단 조각도 마스크에 넣음(`PieceTint`가 `HeightPiece.paint`를 다시 부름). 인물 정렬 y는 들어 올린 인물이면 땅 y + 높이 ÷ 2.
- `add_actor(actor, order, picture)`: 루트는 게임이 움직이는 땅 좌표 그대로, 매 프레임 그림 자식만 정렬 자리로 내리고 `offset`으로 높이만큼 올림(처음 위치·offset·배율 기억). 한·두 인자 호출은 노드를 건드리지 않고, 높은 칸에 서면 경고 한 번.
- 카메라 위쪽 끝에 가장 높은 단 윗면을 넣음.
- 확인 장면: 3판 방이면 인물마다 `Node2D` 루트(땅 좌표)와 `Sprite2D` 자식을 만들어 세 인자로 넣고, 시험용 인물은 `can_move`로 걸음. 2판 방은 지금과 같음(칸 통행 그대로).

**테스트.** `npx playwright test room-height.spec.ts` → 4 통과(새 둘: 높은 칸의 올린 윗면, 남쪽 옆면, 그 위 인물이 16px 위; 단 뒤 인물의 발을 동쪽 옆면이 가리고 실루엣이 생기며, 단 앞 인물은 옆면 위에 그려짐). 방 E2E 묶음(`room-editor`, `room-light`, `room-silhouette`, `room-shadow`, `room-height`) 42 통과, 0 실패, 1 건너뜀(205줄, `WB_REGISTRATION_GAMES=1`). vitest `height-rules`, `room-light` 8 통과. typecheck 통과. 먹물 서고 복사본 방 3을 3판으로 바꿔(단 x 9–11 y 4–6, 북향 계단 (10, 7), 서향 계단 (12, 5), 단 위 책 더미) 로더로 찍어 눈으로 확인.

**남은 것.** 공동 시험 파일(A의 `cf3e7e1`)의 기대값 대조는 다음 커밋. 계단 위 그림자는 줄마다 한 높이라 디딤판 경계에서 1px 어긋날 수 있음. 게임 쪽에서 `add_actor`에 그림이 아닌 노드를 넘기면 들어 올리지 않음.

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `room_preview.gd`, `app/tests/e2e/room-height.spec.ts`, 이 노트.

# W6-B 높이 4 · 공동 시험 파일 대조

A의 `cf3e7e1`(app/w6-a2)은 A 브랜치에만 있는 파일(`roomHeight.ts`, `map_height.py`, A 노트)을 함께 고쳐 이 브랜치에 체리픽하면 충돌함. 그래서 체리픽은 되돌리고 그 커밋에서 `app/tests/fixtures/height-room/{map.json,map-18.json,expected.json}` 세 파일만 꺼냄(`git checkout cf3e7e1 -- …`, 내용은 같음). 병합 때 같은 파일로 합쳐짐.

`map.gd`에 `closed_edge_cells()`(칸 쌍)와 `HeightPiece.tread_tops()`(디딤판 윗면, 높은 것부터)를 더하고, `app/tests/fixtures/height-fixture.gd`가 두 방을 로더로 열어 기대값 항목을 그대로 냄. `room-height.spec.ts`의 새 시험이 `expected.json`과 비교: 닫힌 변 12개(순서까지), 높이 표본 5개, 이동 8쌍 양방향, 인물 4명의 보이는 발·높이·그림자 원점·정렬 y, 그리는 순서 7개, 18px 계단 디딤판 4장(높이 9·7·5·2와 꼭짓점). **모두 일치, 차이 없음.**

**테스트.** `npx playwright test room-height.spec.ts` → 5 통과.

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `app/tests/fixtures/height-fixture.gd`, `app/tests/fixtures/height-room/`(A의 파일 그대로), `app/tests/e2e/room-height.spec.ts`, 이 노트.

# W6-B 높이 · 7-6절 "남는 한계" 기록

먹물 서고 복사본 방 3을 3판으로(단 x 9–11, y 4–6) 바꾸고, 단 앞쪽 칸 (9, 6)의 앞 끝(v 0.85)에 인물 하나, 바로 앞 평지 (9, 7)의 뒤쪽(u 0.35, v 0.2)에 인물 하나를 세워 로더로 찍음: `docs/design/light-height/exp/raw/height-ledge-limit.png`(스크립트 `exp/godot/still_shot.gd`). 정렬 y는 단 위 인물 130.8 + 8 = 138.8, 평지 인물 132.4라 단 위 인물이 나중에 그려져, 앞에 선 평지 인물의 머리를 단 위 인물의 다리와 머그잔이 덮음. 설계대로 한 정렬 값으로는 피할 수 없는 경우이고, 두 인물의 땅 y 차이가 단 높이 ÷ 2(8px) 안일 때만 생김. 남은 일 목록 후보로 리드에게 넘김.

# W6-B 높이 · Python 미리보기와 로더 픽셀 비교

**방법.** A의 `47803a5`(app/w6-a2)를 `git archive`로 임시 폴더에 풀어(내 worktree는 건드리지 않음), 공동 방 `map.json`(32px)과 `map-18.json`(18px)을 A의 시험과 같은 조건으로 `render_preview`로 그림: 바닥은 마름모 안 체크 무늬, 인물은 3×4 빨강(기준점 1, 3), 그림자 팔레트 `#302820 #605040 #dfcbaa`, 옆면 조각은 픽셀마다 색이 다른 무늬(면 잘라 쓰기까지 비교하려고). Python 쪽이 프롭·벽·출구 없이 그리므로 로더 쪽도 그것들을 빼고, 방 밖 바닥과 실루엣을 끈 채 같은 원점·크기(448×224, 252×126)로 찍음(`ae25203` 이후 로더, 세 인자 `add_actor`). 그림: `docs/design/light-height/exp/height-cmp/`(`py-*`, `godot-*`, 다른 픽셀을 빨강으로 표시한 `diff-*`, 확대 나란히 `side-*`, 찍은 스크립트 `capture.gd`).

**결과.** Python이 칠한 픽셀 가운데 32px 방 49,152개 중 344개, 18px 방 15,552개 중 226개가 다름. 단 윗면 바닥, 옆면 조각(반복과 잘라 쓰기), 계단 디딤판과 앞면·옆면, 평지와 단 위 인물과 그림자는 같음. 다른 곳은 두 가지:

1. **계단 위 그림자(32px 약 213개, 18px 약 78개).** 로더는 그림자 줄마다 그 줄 가운데의 `height_at`만큼 올려 가로 줄무늬로 어긋나게 그리고, Python은 디딤판마다 그 디딤판 높이(`b_i`)에 잘라 그림. 설계 7-6절("계단에서는 타원 조각마다 그 조각을 받는 디딤판의 높이(`b_i`)에 찍습니다")과 다른 쪽은 **로더**.
2. **윗면 테두리(32px 약 131개, 18px 약 148개).** (가) 계단이 닿는 변: 로더는 이웃 칸 높이만 보고 계단 쪽 변에도 밝은 선을 긋고, Python은 계단 꼭대기가 그 변에 닿으면 긋지 않음. 설계 7-4절("변마다 그 쪽 이웃이 더 낮을 때만")과 다른 쪽은 **로더**(계단은 그 변에서 단과 같은 높이). (나) 선 픽셀 자리: 로더는 `draw_line` 너비 1로 변 위에, Python은 윗면 안쪽 1px 띠에 그림. 설계 7-4절은 선 픽셀 규칙을 정하지 않아 어느 쪽도 설계와 다르지 않음. 앱 무대까지 맞추려면 한 규칙으로 정해야 함(Python 쪽이 윗면 밖으로 안 나가 단 앞 그림을 덮지 않음).

**실루엣(따로).** 같은 로더로 실루엣을 켜고 끈 두 캡처는 두 방 모두 0픽셀 다름. 공동 방에는 단·계단에 가려지는 인물이 없어서이고, 단 뒤 인물의 실루엣은 `room-height.spec.ts`의 기존 시험이 확인함.

**고치지 않음**(리드 지시). 고칠 쪽은 로더의 계단 그림자와 계단 쪽 테두리, 그리고 테두리 픽셀 규칙을 정하는 일.

# W6-B 높이 · 로더를 Python 미리보기에 맞춤

리드 지시대로 두 차이를 로더 쪽에서 고침. `HeightPiece`는 이제 A의 `map_height.py`(`tile_surfaces`, `height_images`)와 같은 방식으로 조각 그림을 처음 한 번 CPU에서 픽셀마다 만듦: 윗면은 바닥 그림을 높이만큼 아래에서 가져오고, 선은 윗면 안쪽 픽셀 중심이 변에서 1px 안이면 긋고(계단 맨 윗단이 닿는 변은 긋지 않음), 면은 낮은 벽 그림의 이웃값 65 조각에서 같은 식으로 가져옴. 그림자는 모든 물체를 바닥 발 위치에 찍고, 단 윗면과 디딤판에는 그 윗면이 보이는 픽셀에만 높이만큼 올려 다시 그림(설계 7-6절, Python과 같은 방식). 선 픽셀 규칙은 설계 7-4절에 한 줄로 적음.

**결과.** 같은 비교를 다시 돌려 Python이 칠한 픽셀 가운데 32px 방과 18px 방 모두 0픽셀 다름.

**테스트.** `room-height`, `room-silhouette`, `room-light` Playwright 15 통과, `height-rules`, `room-light` vitest 8 통과.

**손댄 파일.** `godot/addons/workbench_play/map.gd`, `docs/design/light-height/design.md`(7-4절 한 줄), 이 노트.

# W6-B 높이 · A의 앱 무대와 로더 비교

**방법.** A의 `4bcc059`(app/w6-a2)를 `git archive`로 임시 폴더에 풀어 빌드하고(내 worktree의 `node_modules`를 연결, 의존성 목록은 같음), 그 임시 사본에만 화면 시험 하나를 더해 앱을 띄움. 벽 시험 방(8×8, 32px)에 높이 도구로 1단 세 칸, 2단 한 칸, 북향 계단 (3, 3), 서향 계단 (5, 2)를 칠하고, 인물 하나를 1단 칸 (3, 2)에 놓음. 인물을 놓기 전과 뒤에 무대(`.room-board`)에서 그림 캔버스만 남기고 찍은 뒤 "Godot 장면 만들기"로 만든 장면의 `map.gd`, `room_preview.gd`를 이 브랜치 것으로 바꿔 `room-capture.gd`로 찍음(실루엣은 끔). Electron 스크린샷은 화면 색 프로필 때문에 색이 1씩 어긋나서 `--force-color-profile=srgb`로 띄움. 무대는 2배 화면이라 2×2 칸의 한 픽셀을 씀.

**결과.** 무대가 그린 픽셀 가운데 인물 없는 화면 16,768개, 인물 있는 화면 17,440개 모두 Godot과 같음(0개 다름). 무대 밖(방 칸 바깥의 어두운 바닥, 판 위로 나간 인물 머리 16줄)은 무대에 보이지 않아 비교하지 않음. 그림과 시험 스크립트, 장면 `map.json`은 `docs/design/light-height/exp/height-cmp/stage/`.

**손댄 파일.** `docs/design/light-height/exp/height-cmp/stage/`, 이 노트.

# W6-B 높이 · 리뷰 수정(Opus P3 1, astra P2 9·P3 1)

재현 시험을 먼저 커밋(`78cbae2`, 그 커밋에서 실패)하고 하나씩 고침.

| 리뷰 | 고친 것 | 커밋 |
|---|---|---|
| astra P2-2, P2-3 | `can_move`가 시작·끝이 꼭짓점이면 그 방향으로 지나가는 것으로 보고 두 L 경로를 검사. 좌표가 조금이라도 바뀌면 지나는 변을 검사 | `11a3eea` |
| astra P2-4 | 열 때 계단이 정수 칸 하나에 한 번, 기준 높이 0–2, 위쪽 한 단 높은 평지와 아래쪽 같은 높이 평지인지 검사(map_height.py와 같은 규칙), 틀린 칸 좌표를 알림 | `a837a86` |
| astra P2-5–P2-7 | 다시 열 때 세 인자 인물을 남기고 새 방 높이를 바로 적용, 높이·정렬 이동을 방 좌표에서 구해 부모와 그림 변환으로 바꿈, 실루엣은 등록된 그림을 씀 | `d9a893c` |
| astra P3-10 | 앞 모서리 조각(이웃값 65)이 없으면 세트 이름과 빠진 조각을 경고, 옆면은 어두운 색 | `53e60b4` |
| astra P2-1 | 2단 이상 칸의 옆면을 step 구간마다 c + b ÷ 2로 정렬(1단을 쌓은 것과 같음), 설계 7-6절에 적음 | `1f723c7` |
| astra P2-8, P2-9 | 바닥 Image와 앞 모서리를 한 번 준비, 그림자 드리우는 것과 인물을 목록으로, 조각을 칸별로 찾아 움직인 그림자·실루엣이 닿는 조각만 봄 | `8726fcc` |
| Opus P3-1 | 확인 장면에 "칸 (x, y) · 높이 N단", 막힌 이유(절벽, 계단 옆면, 막힌 칸), `problems`(형식 오류, 옆면 세트)를 한국어로. 설계 7-7절 | `c547030` |

**P2-1과 남는 한계.** 기록한 한계(`6a648a6`)는 단 위 인물과 바로 앞 평지 인물 둘 사이의 순서이고, P2-1은 인물 하나와 절벽 조각 사이라 다른 경우. 3단 절벽 바로 앞 (3, 4)의 인물이 1단 시험과 같은 픽셀 (116, 50)에서 보이는 것을 시험함. 앞 인물의 키가 두 단(32px)보다 크면 맨 위 구간에는 여전히 가릴 수 있음(1단을 쌓은 것과 같은 결과).

**성능(32×32칸 모두 1단, 인물 넷이 걷는 방, 그림자 켬).** 고치기 전: 방 열기 133ms, 첫 화면 888ms, 프레임 중앙값 81.5ms(90% 85.2ms). 고친 뒤: 열기 129ms, 첫 화면 664ms, 프레임 중앙값 5.3ms(90% 5.7ms). 같은 방을 평지로 두면 첫 화면 11ms, 프레임 0.6ms. 첫 화면은 조각 1,024개를 픽셀마다 한 번 만드는 시간이라 후속으로 둠.

**비교 다시 확인.** 고친 뒤 A의 Python 미리보기(공동 방 32px 49,152픽셀, 18px 15,552픽셀)와 A의 앱 무대(인물 없음 16,768픽셀, 있음 17,440픽셀) 모두 0픽셀 다름. 공동 방은 1단뿐이라 P2-1의 구간 정렬이 영향을 주지 않음. Python과 앱이 2단 이상 칸 앞 인물까지 맞추려면 같은 구간 정렬을 따라야 함(설계 7-6절).

**테스트.** `WB_REGISTRATION_GAMES=1`로 `room-editor`, `room-height`(11), `room-silhouette`, `room-light`, `room-shadow` Playwright 50 통과, vitest `height-rules`, `room-light` 8 통과, `npm run typecheck` 오류 0.

# W6-B 높이 · 닫는 확인의 P3 둘과 A의 절벽 공동 시험

| 항목 | 고친 것 | 커밋 |
|---|---|---|
| 재현 시험 | 256px 화면의 긴 안내 줄, 자기 `_process`로 계단을 오르는 인물(먼저, 실패) | `4ff9db2` |
| P3-2 · 인물이 자기 `_process`로 움직이면 단 위 그림자가 한 프레임 늦음 | 로더의 `process_priority`를 1000으로. 기본 우선순위(0) 노드가 움직인 뒤 로더가 그림자 자리와 들어올림을 계산함. 게임이 로더를 만든 뒤 다른 값으로 바꿀 수 있음 | `387c301` |
| P3-1 · 확인 장면 안내 줄이 480px 화면에서 잘림 | `info_label`에 단어 단위 줄바꿈(`AUTOWRAP_WORD_SMART`), 폭은 보이는 화면 너비 − 16px, 화면 크기가 바뀌면 다시 맞춤 | `ce59f70` |
| A의 절벽 구간 정렬(7b74039) | `height-fixture.gd`에 (3, 3) 절벽 구간을 정렬 비교에 넣는 두 줄 | `2c8376f` |

**A의 공동 시험을 Godot으로.** A의 7b74039 `map.json`과 `expected.json`(3단 (3, 3)과 절벽 앞 인물)을 worktree에 잠시 넣어 `room-height`의 공동 시험을 돌림: 통과(`cliff_56 → cliff_64 → cliff_actor → cliff_72` 포함). 같은 방을 A의 Python 미리보기(7b74039 `render_preview`, 방 밖 바닥 포함)와 로더로 찍어 비교: 100,352픽셀 중 0 다름. 두 파일은 되돌림(main에서 A 몫이 먼저 들어감). 이 브랜치의 공동 방은 (3, 3)이 평지라 두 줄은 아무것도 더하지 않음.

**시험.** `WB_REGISTRATION_GAMES=1`로 room-height(13), room-silhouette, room-light, room-shadow, room-editor 52 통과. vitest height-rules, room-light 8 통과. typecheck 0. 앱 무대 비교 그대로 0픽셀(16,768, 17,440).


# W6-B 실행 애드온 바꾸기(흐름 확인 4 막힘 2)

연결 화면 02 줄과 방 편집의 애드온 막힘 안내 옆에 "앱 것으로 바꾸기"를 둔다. 판정, 바꾸기, 되돌리기는 `app/src/main/gym/playAddon.ts`.

**판정.** 게임의 `addons/workbench_play`를 앱 것과 파일마다 비교한다.
- 옛 판: 파일이 없거나, 앱의 지난 판과 같거나, 고쳤는데 `*_API` 판 표시가 앱보다 낮은 파일.
- 게임이 고친 파일: 어느 앱 판과도 다른 파일.
- 지난 판은 빌드에 넣은 해시 목록(`playAddonVersions.json`, `npm run addon-versions`)으로 가린다. 그래서 git 없이 풀린 앱도 같게 판정한다. 애드온 파일을 바꾸면 목록을 다시 만들어야 `play-addon` 시험이 통과한다.

**바꾸기**(사용자가 누를 때만, `.workbench/addon-update.lock`을 배타적으로 만들어 잡은 동안):
1. 게임 루트와 `project.godot`을 확인한다. `addons`, `.workbench`, 보관 폴더의 모든 단계가 링크 아닌 실제 폴더인지 확인한다.
2. 화면에 보인 파일 해시(게임 전용 파일 포함)와 지금이 같은지 본다.
3. 앱 파일을 숨은 임시 폴더(`addons/.workbench_play-update-*`)에 복사한다. 해시를 다시 확인한다.
4. 일지(`.workbench/addon-update.json`: 임시 폴더, 보관 폴더, 바꾸기 전 파일 해시)를 쓴다.
5. 옛 폴더를 통째로 새 보관 폴더(`mkdtemp`)로 옮긴다. 게임 전용 파일은 그 보관본에서 임시 폴더로 복사하고, 임시 폴더를 제자리로 옮긴다.
6. 결과가 기대한 파일 목록과 해시에 정확히 맞을 때만 일지를 지운다.

**멈춘 바꾸기.** 상태 읽기는 아무것도 옮기거나 지우지 않고, 일지가 있으면 "애드온 바꾸기가 중간에 멈췄습니다"와 보관 폴더를 보인다. 일지와 그 경로를 믿을 수 있으면 "되돌리기"를 보이고, 누르면 잠금을 잡은 뒤 옛 판을 되돌린다. 일지가 깨졌거나 값이 빠졌거나 경로에 링크가 있거나 `project.godot`이 없으면 아무것도 옮기지 않고 손으로 되돌리는 법만 보인다. 임시본, 옆으로 비킨 새 판, 일지는 되돌린 애드온이 일지의 해시와 맞은 뒤에만 지운다. 방 편집이 바꾼 뒤 저절로 다시 넣을 때는 main이 애드온 파일 전체를 다시 확인한다.

**남는 한계.** 마지막 해시 확인 뒤 옛 폴더를 옮기기 직전에 게임이 앱 배포 파일을 저장하면, 그 저장분은 실행본에 들어가지 않는다. 경고 없이 앱 것으로 바뀌고, 저장분은 보관본에만 남는다. 게임 전용 파일은 옮긴 보관본에서 복사하므로 그때까지의 저장분이 실행본에 들어간다.
||||||| 8402d42
