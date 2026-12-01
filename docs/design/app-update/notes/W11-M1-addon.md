# W11-M1 · 애드온 쪽: 방 밖 바닥을 바닥으로 잇기

2026-12-02 · 설계 팀원 claude-b-2 · 브랜치 `app/w11-g` 커밋 `9f08e6ac`

## 바꾼 것

- `godot/addons/workbench_play/map.gd`
  - `OUTSIDE_API := 1`, `OUTSIDE_FADE`(d = 0..10 표), `OUTSIDE_HASH`를 둡니다.
  - `_build_outside_floor(ground, data)`: 후보 칸이 있고 칸 너비가 4의 배수면 새 규칙(`_build_outside_ground`)을 쓰고, 아니면 예전 사본 8장(`_build_outside_copies`, 예전 코드 그대로)을 씁니다.
  - `outside_cells(data)`(정적 함수): 후보 칸 고르기(M0 "M1에서 다듬은 밖 바닥 계약").
  - `outside_pixel(...)`(정적 함수): 계약의 기준 함수. 픽셀 하나의 RGBA를 냅니다.
  - `_build_outside_ground`: 바닥 그림에 게임 화면 한 장을 사방으로 더한 넓이를 그립니다.
    - 방에서 10칸 이상 떨어진 칸은 모두 마지막 밝기라, 미리 어둡게 한 후보 칸을 칸 모양 마스크로 복사합니다(`blit_rect_mask`).
    - 10칸 안쪽 띠만 픽셀마다 계산합니다. 칸 모양 안 픽셀의 증가분을 한 번 계산해 둡니다.
    - 방 안쪽 칸과 바닥이 불투명하게 덮는 픽셀은 계산하지 않습니다.
    - 2048px보다 크면 여러 조각으로 나눕니다. 조각에는 지금과 같은 `OUTSIDE` 표시가 붙어 카메라 범위에 들어가지 않습니다.
- `godot/addons/workbench_play/README.md`: 맵 로더 절의 밖 바닥 문단을 새 규칙으로.
- `app/tests/fixtures/outside-floor.gd`(새 파일): 방 폴더를 로더로 열어 밖 바닥 조각을 한 장으로 모은 PNG와 `{origin, size, pieces, rule, cells}`를 냅니다. 앱이 같은 사각형에 `roomOutsideFloor`를 그려 픽셀로 비교하는 데 씁니다.

바뀐 파일의 sha256: `map.gd` `6203c3c8a97e0dbb63364e59da83edcc40b78b8a139cea54d6e77aadc1c36fa4`, `README.md` `c63e5c95732cbb0b5614530c644755546c67b4f63f684df845023b13f0ab3a99`.

## 시험

| 무엇 | 결과 |
|---|---|
| 빠른 그리기와 기준 함수가 같음(헤드리스) | 24×18칸 방(비교 자료의 E 방, 후보 280칸)에서 무작위 4만 픽셀. 바닥이 불투명하게 덮는 픽셀을 빼고 모두 `outside_pixel`과 바이트까지 같음 |
| 방 여는 시간 | 24×18칸 방 239ms(예전 사본 방식 53ms). 처음 짠 픽셀 하나씩 그리기는 1,781ms |
| 실제 게임 모습(창 모드) | 비교 복사본(`compare/ink-m1`)의 16×12칸 방과 24×18칸 방(가운데, 왼쪽 모서리 가까이). 비교 그림 B처럼 방 밖이 바닥으로 이어지고 멀수록 어두워짐. 검은 격자 없음 |
| 방 안 픽셀 그대로(창 모드) | 같은 16×12칸 방, 같은 주인공 자리를 main의 `map.gd`와 새 `map.gd`로 두 번씩. 두 번이 서로 같고, 달라진 73,730픽셀 가운데 바닥이 불투명한 곳은 0 |
| 다른 화면 그대로(창 모드) | w11 복사본 두 게임의 `smoke` 캡처가 main 애드온과 새 애드온에서 바이트까지 같음(먹물 서고 23장, 불씨 광부 21장). 두 게임의 등록된 방은 1판이라 로더 밖 바닥을 쓰지 않음 |
| fixture | 24×18칸과 16×12칸 방에서 `rule: ground`, 조각 1개, 후보 280칸과 96칸 |

통과 6, 실패 0, 건너뜀 0. 창 모드 검사는 이 창에서 직접 돌렸습니다.

## 앱 쪽에 넘길 것

- 계약은 `W11-M0.md`의 "M1에서 다듬은 밖 바닥 계약"입니다. `roomLightRules.json`에 `outsideFade` 표와 해시 수를 두고, `roomOutsideFloor`가 같은 함수를 요청받은 넓이에 그리면 됩니다.
- 게임의 `map.gd`에 `OUTSIDE_API`가 없으면 예전 사본 8장으로 그립니다.
- **이미 있는 `app/tests/e2e/room-light.spec.ts`는 이 애드온에서 실패할 것으로 봅니다(돌려 보지 않음).** 시험 방에 후보 칸이 있으면 애드온은 새 규칙을 쓰는데, 앱의 `roomOutsideFloor`는 아직 예전 규칙이기 때문입니다. 앱 쪽이 새 규칙을 넣으면 다시 맞아야 합니다. 같은 spec에 24×18칸 방(둘레 벽 포함)을 더하고, `outside-floor.gd`로 바닥이 불투명하지 않은 픽셀을 비교하기를 권합니다.
- `playAddonVersions.json`에 위 두 해시를 더해야 합니다.

## 남은 것

- 방 여는 시간 239ms는 방에 들어갈 때마다 한 번 듭니다. 더 줄이려면 스레드에서 만들어 뒤늦게 붙이는 방법이 있지만, 이번에는 하지 않았습니다. 30×22칸 방은 재지 않았습니다.
- 3판(높이가 있는) 방에서는 아직 확인하지 않았습니다. M3·M4에서 봅니다.

## 손댄 파일

- `godot/addons/workbench_play/map.gd`, `README.md`, `app/tests/fixtures/outside-floor.gd`
- `docs/design/app-update/notes/W11-M0.md`(리드 결정과 계약), `W11-M1-addon.md`(이 노트)
- 비교 복사본 `~/agent-lab/games/.wb-overnight/compare/ink-m1`(시험용 사본, 원본 아님)
