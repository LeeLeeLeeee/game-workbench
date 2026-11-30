흐름 끊김 3 · 못 함 6 · 다듬기 5 · 문서 정리 3

main `b67bc69d`에서 코드와 기존 확인 기록을 읽었습니다. 높이 있는 방을 원본 게임에 넣는 작업은 `next-height.md`, 맵 등록 소유권은 `next-registration.md`를 봅니다.

## (가) 사용자 흐름이 끊기는 것

- **지형과 통행만 칠한 방에서도 Godot 장면 만들기.** 맵 2판에 인물·프롭·벽·출구가 없으면 장면 버튼이 꺼집니다. 바닥 그림을 보기 위해서도 배치를 먼저 해야 합니다. 장면 생성 코드는 빈 배치도 처리합니다. 쿼터뷰·탑다운의 걷기 시험은 `player` 인물을 쓰고, 옆모습의 이동은 게임에서 확인합니다.
  `app/src/renderer/assets/maker/RoomEditor.tsx:969–973,1160`, `app/src/main/maker/roomEditor.ts:1141–1169`, `godot/addons/workbench_play/room_preview.gd:81–103`. 작음 · 선행 없음.
- **애드온 교체가 멈췄을 때 연결 화면에서 복구하기.** 실행 폴더가 비어 있으면 화면이 일반 설치를 권합니다. 그 경로가 교체 잠금과 일지를 건너뛰고, 앱이 닫히며 남긴 잠금이 있으면 되돌리기도 막힙니다. 옛 애드온을 갱신해야 하는 방에서 작업이 멈출 수 있습니다.
  `reviews/W6-B-addon-close.md` P2-1·P3-2, `app/src/renderer/gym/PlayConnection.tsx:56–76`, `app/src/main/gym/playConnection.ts:100–108`, `app/src/main/gym/playAddon.ts:197–207,219–224,280`. 중간 · 교체 중단과 잠금을 남긴 종료 두 경우를 확인할 복사본.
- **47장 옆모습 타일셋의 재질 경계 실패 풀기.** Wave 2b 견본에서 27장이 경계 검사에 걸려 확정하지 못했습니다. 지금도 경계 검사가 확정에 쓰입니다. 같은 견본이 여전히 실패하는지 보고, 실패가 남으면 견본의 갱도 테두리부터 고칩니다.
  `followups.md:47–51`, `docs/game-cycles/verify-app-update.md` ‘Wave 2b 확인’, `tools/make/tileset.py:399–406,465–479`. 큼 · 당시 47장 견본과 바로 비교할 새 견본.

## (나) 지금은 못 하는 일

- **옆모습 방에서 바탕 지형 그리기 끄기.** 게임 배경이 비쳐야 하는 갱도 칸을 방 편집에서 칠할 수는 있지만, 그 지형의 바닥을 그릴지는 정할 수 없습니다. 미리 설정된 `draw: false`는 바닥 렌더러가 읽습니다.
  `app/src/renderer/assets/maker/RoomEditor.tsx:1319–1342`, `app/src/shared/maker/roomGround.ts:57–65`, `docs/design/map-wall/design.md` 2-5절. 중간 · 선행 없음.
- **방 편집에서 출구의 도착 방과 칸 연결하기.** 사용자는 출구 이름과 문틀을 고를 수 있습니다. 로더는 출구 이름과 위치를 돌려주고, 실제 도착지는 게임 코드가 정합니다. 새 방을 만들고 연결까지 앱에서 끝낼 수 없습니다.
  `app/src/renderer/assets/maker/RoomPlacementPanel.tsx:142–167`, `godot/addons/workbench_play/map.gd:341–348`, `plan-wave6.md:36`, `docs/design/map-wall/design.md` 4-5절. 큼 · 기존 게임이 쓰는 문 이름과 전환 규칙을 보존할 방법 합의.
- **옆모습 방에 높이와 빛 쓰기.** 옆모습 방에는 쿼터뷰의 단·계단 도구와 방 밝기·발광 프롭 미리보기가 없습니다. 불씨 광부 같은 방에서 높낮이나 빛을 보며 작업하려면 게임 장면으로 가야 합니다.
  `app/src/renderer/assets/maker/RoomEditor.tsx:1018–1019,1195–1217`, `plan-wave6.md:36`, `docs/design/map-wall/design.md` 6절. 큼 · 옆모습의 점프·발판 규칙과 빛 지원 범위 결정.
- **탑다운 방에 벽 세트 칠하기.** 벽 세트 만들기가 쿼터뷰로 제한돼 탑다운 방에서 재사용 가능한 벽을 칠할 수 없습니다.
  `app/src/shared/maker/wall.ts:5–20`, `docs/design/map-wall/design.md` 6절, `plan-wave6.md:36`. 큼 · 네모 칸 벽의 조각 규격, 통행, 가림 규칙 결정.
- **벽에 장식 붙이기.** 창문이나 벽 서가를 벽 칸에 고정하는 도구가 없습니다. 장식을 바닥 프롭으로 놓으면 벽을 수정할 때 장식도 따로 맞춰야 합니다.
  `app/src/renderer/assets/maker/RoomEditor.tsx:1247–1266`, `app/src/renderer/assets/maker/RoomPlacementPanel.tsx:64–100`, `plan-wave6.md:36`. 큼 · 장식의 기준점과 벽을 지우거나 바꿀 때의 처리 결정.
- **긴 벽에 같은 역할의 조각을 섞기.** 각 조각 역할에 그림 하나를 쓰므로 같은 곧은 벽이 반복됩니다. 바닥처럼 여럿을 등록해 섞는 설정이 없습니다.
  `app/src/shared/maker/wall.ts:23–32`, `app/src/shared/maker/room.ts:173–192`, `docs/design/map-wall/design.md` 2-7절과 남은 항목, `plan-wave6.md:36`. 큼 · 조각 연결과 손으로 고른 조각을 보존하는 변형 규칙 결정.

## (다) 다듬기와 드문 경우

- **등록 타일셋 머리 줄과 실제 검사 줄 맞추기.** Wave 6 확인의 서고 타일은 보이는 검사 두 줄이 통과했는데도 ‘확인할 줄 있음’이 떴습니다. 복사본의 `asset.json`에는 `variants.png`의 프레임 정의가 없어 크기·프레임 수가 `no_baseline`이 됩니다. 타일셋은 그 두 줄을 숨기지만 머리 줄이 함께 집계합니다.
  `reviews/W6-final-check.md` ‘다듬기’ 1, `app/src/main/assets/scan.ts:262–269`, `app/src/main/assets/checks.ts:148–159`, `app/src/renderer/assets/player/AutoChecks.tsx:37`, `app/src/renderer/assets/AssetsTab.tsx:500–504`. 작음 · 선행 없음.
- **조각처럼 보이는 바닥 변형을 빼고 반복 정도 다시 재기.** Wave 6 서고는 같은 타일이 이웃한 비율을 100%에서 35.3%로 줄였지만, 위 재질 변형 넷 중 셋이 조각처럼 보였습니다. 셋을 비율 0으로 빼면 남은 그림 두 장으로 예상한 비율은 6:2에서 62.5%, 1:1에서 50%입니다. 자르기 검사나 견본을 손볼 때 조각을 뺀 실제 방까지 확인합니다.
  `reviews/W6-final-check.md` 1절, `tools/make/tileset.py:130–165`, `app/src/renderer/assets/maker/TilesetVariantReview.tsx:62–96`. 중간 · 서고 견본과 조각 판정 기준.
- **밖에서 고친 05 `map.json`을 앱에서 보관하고 다시 만들기.** 결과 파일을 밖에서 고친 뒤에는 05 다시 요청이나 배치를 버리는 동작도 같은 검사에서 멈춥니다. Finder에서 파일을 옮겨야 작업을 이어갈 수 있습니다.
  `reviews/E1-recheck3.md` P3-1, `followups.md:64`, `tools/make/map.py:433–470`. 중간 · 외부 변경 보호를 지키면서 이동과 재실행을 이어 주는 동작.
- **두 창에서 높이를 고친 뒤 다른 판의 보관 위치 다시 보기.** 충돌 시 방 전체를 골라야 하고, 고르지 않은 판의 보관 위치는 선택 직후에만 나옵니다. 창을 닫고 다시 열면 위치와 복원 방법을 찾기 어렵습니다.
  `reviews/W6-A-height-close2.md` P3-1, `followups.md:83–84`, `app/src/main/maker/roomEditor.ts:813–848`, `app/src/renderer/assets/maker/RoomEditor.tsx:1469–1485`. 작음 · 보관 위치와 복원 안내만 포함. 항목별 합치기는 별도 설계.
- **높은 단의 앞 끝과 평지의 인물 가림 확인.** 두 인물의 바닥 y 차이가 단 높이의 절반 이내이면 단 위 인물이 평지 인물의 머리를 덮을 수 있습니다. 원본 게임 통합에서 같은 상황을 비교할 때 확인 사례로 씁니다.
  `docs/design/light-height/design.md` 7-6절 ‘남는 한계’, `followups.md:82`. 중간 · 원본 게임에서 두 높이의 인물을 함께 그릴 수 있어야 함. 통합 순서는 `next-height.md`.

## 문서 정리

- **옛 방의 중복 출구와 6장 벽을 10장으로 바꿀 때의 조각 선택을 완료로 표시.** 지금은 중복 출구를 복구 후보로 다루고, 벽은 사용자가 고른 조각을 기록해 자동으로 놓인 조각을 다시 고릅니다.
  `followups.md:73,76`, `app/src/main/maker/roomEditor.ts:643,1146`, `app/src/shared/maker/roomWalls.ts:74–124`. 작음 · 선행 없음.
- **‘등록한 맵은 다시 넣을 수 없다’는 Wave 4 설명 갱신.** 2판 방은 방 편집에서 등록 상태를 확인하고 다시 넣을 수 있습니다. 남은 등록 예외는 `next-registration.md`를 가리킵니다.
  `followups.md:66`, `app/src/renderer/assets/AssetsTab.tsx:430–431,500–501`, `app/src/main/maker/roomEditor.ts:1026–1051`. 작음 · 선행 없음.
- **초기 배치 설계에서 현재 방 편집 위치 안내.** ‘배치’ 탭과 `generated/placements` 예시에 현재 이름과 경로를 덧붙입니다. 작업 배치는 `05-map/placement.json`, 확인 장면은 `generated/rooms/<방>/<번호>/room.tscn`에 저장됩니다.
  `docs/design/placement/design-notes.md:15,84–88,106`, `docs/design/map-wall/design.md` 3-3절, `app/src/renderer/assets/AssetsTab.tsx:430–431`, `app/src/main/maker/roomEditor.ts:1167–1169`. 작음 · 선행 없음.

## Wave 7에 넣자고 권하는 것

- **지형과 통행만 칠한 방의 Godot 장면 생성.** 배치를 채우는 수고 없이 바닥부터 확인할 수 있고, 변경 범위가 장면 버튼으로 좁습니다.
- **애드온 교체 중단 시 복구.** 원본 게임에 높이를 넣는 과정에 애드온 갱신이 필요하다면, 갱신 도중 멈춰도 사용자가 앱에서 작업을 이어갈 수 있어야 합니다.
