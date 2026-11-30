# W5 B-look · 쿼터뷰 그림자와 카메라

쿼터뷰에서 인물과 소품이 떠 보이고, 작은 방을 고정 화면에 맞추면 둘레가 넓게 비었다. Godot 로더는 에셋의 발 위치를 배치에 쓰고 있었고(`map.gd`의 `add_actor`와 `_prop_foot`), 확인 장면은 바닥 그림의 중앙에 카메라를 뒀다(`room_preview.gd`의 `_ready`).

## 바꾼 것

- `map.gd`는 게임 팔레트에서 밝기 가중합(적 2126, 녹 7152, 청 722)이 가장 낮은 색을 골라 발밑에 타원을 그린다. 32px 한 칸이면 24×8px이며, 불투명도는 96/255다. 바닥 위, 벽과 인물과 소품 아래에 그린다. 쿼터뷰에서는 기본으로 켜고 `shadows: false`로 끈다. 팔레트 파일을 읽을 수 없는 게임은 로더의 `shadow_palette`에 색을 넘길 수 있다.
- Python의 `map-preview.png`는 기존에 그리던 프롭 아래에 같은 그림자를 합성한다. TypeScript의 `shadowStamp`와 Python은 `shadowRules.json`을 함께 읽는다. 단위 시험에서 두 함수의 RGBA 바이트와 기준점이 일치하는지, Godot 상수가 공용 값과 일치하는지 확인했다.
- 확인 장면의 `camera_mode`는 고정(0), 1배 따라가기(1), 2배 따라가기(2) 중 고를 수 있다. 쿼터뷰 방에 플레이어가 있으면 기본은 2배 따라가기다. 옆모습 방과 플레이어가 없는 방은 고정 화면으로 연다. 따라가기 모드에서 화면보다 방이 넓은 축은 바닥 이미지 경계로 이동을 제한하고, 방이 작은 축은 중앙에 둔다.

## 먹물 서고 비교

복사본의 16×12칸 바닥(448×224px)에 v4 벽과 책 더미를 배치했다. 여섯 장 모두 화면은 480×270px이고 발 위치는 방 좌표 (240, 112)다. 인물의 보이는 부분이 48px인 기준 그림을 ⅔배와 1배로 그렸다. 발밑 색은 게임 팔레트의 `#0d0f1a`다.

| 카메라 | 기준 키 32px | 1.5배 키 48px |
| --- | --- | --- |
| 고정 | [그림](W5-B-look-exp/fixed-32.png) | [그림](W5-B-look-exp/fixed-48.png) |
| 1배 따라가기 | [그림](W5-B-look-exp/follow-1-32.png) | [그림](W5-B-look-exp/follow-1-48.png) |
| 2배 따라가기 | [그림](W5-B-look-exp/follow-2-32.png) | [그림](W5-B-look-exp/follow-2-48.png) |

이 방에서는 1배 화면이 방보다 두 축 모두 넓어 같은 키의 고정과 1배 캡처가 바이트 단위로 같다. 2배는 인물을 따라가다가 경계에서 멈춘다. 1배도 화면보다 넓은 가상 방에서 가로로 따라가고 세로는 중앙에 두는 것을 확인했다.

재현하려면 먹물 서고 복사본에 `W5-B-look-exp/`의 `capture.gd`, `room.tscn`, `map.json`, `map-ground.png`를 `look/`에 둔다. 애드온의 두 스크립트를 복사본의 `addons/workbench_play/`에 복사한다. `W5-B8-exp/v4-wall/`의 `wall.json`, `walls.png`, `walls-low.png`는 복사본의 `assets/characters/v4_wall/`에 둔다. Godot 실행 인수는 다음과 같다. 캡처 출력 폴더는 미리 만든다.

```sh
/Applications/Godot_mono.app/Contents/MacOS/Godot --audio-driver Dummy \
  --path "$ink_archive_copy" --resolution 480x270 --quit-after 900 \
  --script res://look/capture.gd -- "$capture_dir"
```

## 시험

| 명령 | 통과 | 실패 | 건너뜀 |
| --- | ---: | ---: | ---: |
| `python3 -m pytest -q tools/make/tests/{test_shadow,test_map,test_wall}.py` | 147 | 0 | 0 |
| `WB_REGISTRATION_GAMES=1 npx vitest run tests/unit/{maker-shadow,room-editor,room-ground,new-room-form,map-v2,map-registration,map-registration-notice,map-backdrop,map-backdrop-reads,maker-maps,maker-walls}.test.ts` | 114 | 0 | 0 |
| `npm run typecheck` | 1 | 0 | 0 |
| `npx electron-vite build` 후 `CHOKIDAR_USEPOLLING=true WB_REGISTRATION_GAMES=1 npx playwright test tests/e2e/{room-editor,maker-wall,map-registration-notice}.spec.ts --grep-invert 'gym:'` | 12 | 0 | 0 |
| `bash tools/make/tests/map_wall/test_wall.sh`와 `--b8` | 2 실행 | 0 | 0 |
| `bash tools/make/tests/map_wall/test_rooms.sh` | 2 게임 | 0 | 0 |
| 먹물 서고 `capture.gd` | 6 모드·키 조합 | 0 | 0 |
| 잿불 광부 복사본의 옆모습 확인 장면 | 1배 고정, 바닥 중앙 | 0 | 0 |

Godot 창 시험에서 인물과 프롭 발밑 픽셀을 그림자를 잠시 숨긴 같은 장면과 비교했다. 두 위치에서 팔레트 색의 합성값과 채널별 1 이내로 맞았고, 타원 밖 픽셀은 같았다. 높고 낮은 벽의 인물 가림과 같은 높이의 배치 순서도 통과했다. 방 편집 E2E는 앱의 전체 방 화면과 같은 좌표를 비교하도록 캡처에서 고정 카메라를 지정한다. 먹물 서고 캡처는 2배 시나리오에서 장면 기본값을 사용한다.

## 남은 연결

앱의 방 편집 그림자에는 구현 A가 `shadowStamp`를 연결한다.

## 손댄 파일

- `godot/addons/workbench_play/map.gd`, `godot/addons/workbench_play/room_preview.gd`
- `app/src/shared/maker/shadow.ts`, `app/src/shared/maker/shadowRules.json`, `app/tests/unit/maker-shadow.test.ts`
- `app/tests/fixtures/room-capture.gd`
- `tools/make/shadow.py`, `tools/make/map_geometry.py`, `tools/make/map.py`(팔레트 인수 전달만 별도 커밋)
- `tools/make/tests/test_shadow.py`, `tools/make/tests/map_wall/wall_check.gd`, `tools/make/tests/map_wall/wall_fixture.py`
- `docs/design/app-update/notes/W5-B-look.md`
- `docs/design/app-update/notes/W5-B-look-exp/`의 `capture.gd`, `room.tscn`, `map.json`, `map-ground.png`, `fixed-32.png`, `fixed-48.png`, `follow-1-32.png`, `follow-1-48.png`, `follow-2-32.png`, `follow-2-48.png`
