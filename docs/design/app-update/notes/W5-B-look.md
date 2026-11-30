# W5 B-look · 쿼터뷰 그림자와 카메라

쿼터뷰 그림자는 인물과 프롭의 발밑에 그립니다. 한 칸이 32px인 1×1칸 프롭과 인물의 그림자는 24×8px입니다. 벽, 프롭, 인물보다 아래에 그리므로 벽 뒤 인물의 그림자도 벽에 가려집니다.

## 팔레트와 내보내기

Python의 `map-preview.png`, TypeScript의 방 합성, Godot 실행 화면에 같은 명암 단계를 적용했습니다. 그림자 안의 불투명 바닥 픽셀을 더 어두운 팔레트 색으로 바꿉니다. 이전 합성의 밝기를 기준으로 두고, 그 밝기를 만들던 RGB에 가장 가까운 어두운 팔레트 색을 고릅니다. 거리가 같으면 팔레트에서 먼저 나오는 색을 씁니다. 그림자가 겹쳐도 원래 바닥색을 한 번만 바꾸고, 투명하거나 반투명한 바닥 픽셀은 그대로 둡니다. 화면과 PNG의 그림자 색을 맞추면서 PNG를 등록할 때 팔레트 검사도 통과하는 방식입니다.

먹물 서고의 448×224px 바닥에 책 더미를 (6, 6)과 (8, 7)에 배치해 확인했습니다. 팔레트는 제작에 쓰인 24색입니다.

| 미리보기 | 팔레트 밖 불투명 픽셀 | 반투명 픽셀 | 그림자 때문에 바뀐 픽셀 |
| --- | ---: | ---: | ---: |
| 리뷰의 반투명 합성 재현 | 198 | 0 | 미집계 |
| 명암 단계로 바꾼 뒤 | 0 | 0 | 168 |

쿼터뷰를 제작하면 제작 팔레트를 `map.json`의 `shadowPalette`에 저장합니다. Godot은 내보낸 맵에서도 이 필드를 읽습니다. 옛 맵은 게임 팔레트 파일을 읽고, 팔레트가 없으면 경고를 남깁니다. Godot 옵션 `shadows: false`로 효과를 끌 수 있습니다.

먹물 서고의 복사본에서 macOS 내보내기를 실행했습니다. 게임의 JSON 포함 설정을 쓰고, 내보내기 시작 장면에 시험용 v4 방을 지정했습니다. 실행된 패키지에 `.workbench/settings.json`과 `palettes/game.gpl`이 모두 없음을 검사했습니다. 같은 화면에서 그림자 층을 숨겼을 때 217픽셀이 달랐습니다. [패키지 실행 화면](W5-B-look-exp/export-shadows.png)

앱 쪽 방 합성에 인물 하나와 2×1칸 프롭을 넣고, 그림자를 켠 Godot 화면과 224×112px의 모든 RGBA 바이트를 비교했습니다. 두 발밑 픽셀은 그림자가 없을 때 `#5a646e`, 있을 때 `#2b323a`였고, 전체 화면에서 다른 픽셀은 0개였습니다. 기존 Electron 방 편집 비교의 시험 게임에는 팔레트가 없습니다. 구현 A가 방 편집 화면과 저장 미리보기에 공용 함수 `shadeRoomGround`를 연결하고 Electron 비교에 팔레트를 넣는 작업이 남았습니다.

## 카메라

확인 장면의 `camera_mode`는 고정(0), 1배 따라가기(1), 2배 따라가기(2)입니다. 쿼터뷰 방에 플레이어가 있으면 기본값은 2배 따라가기입니다. 옆모습 방과 플레이어가 없는 방은 고정 화면으로 엽니다. 따라가기 모드는 바닥의 가로·아래 경계를 쓰고, 위쪽은 뒤 벽이나 프롭이 솟은 높이에 1px 여백을 더합니다. 화면보다 방이 작은 축은 가운데에 둡니다.

먹물 서고 복사본의 16×12칸 바닥에 v4 벽과 책 더미를 배치했습니다. 캡처 크기는 480×270px이고, 발 위치는 방 좌표 (240, 112)입니다. 인물의 보이는 부분을 32px와 48px로 그렸습니다.

| 카메라 | 기준 키 32px | 1.5배 키 48px |
| --- | --- | --- |
| 고정 | [그림](W5-B-look-exp/fixed-32.png) | [그림](W5-B-look-exp/fixed-48.png) |
| 1배 따라가기 | [그림](W5-B-look-exp/follow-1-32.png) | [그림](W5-B-look-exp/follow-1-48.png) |
| 2배 따라가기 | [그림](W5-B-look-exp/follow-2-32.png) | [그림](W5-B-look-exp/follow-2-48.png) |

플레이어를 뒤쪽 (160, 45)으로 옮기자 카메라 중심은 (160, 50.5)에서 멈췄습니다. 위 경계는 바닥의 y=0에서 y=-17로 넓어졌습니다. 리뷰에서 화면 맨 윗줄 480px 중 150px이 벽이었고, 수정 후에는 0px입니다. 벽 꼭대기가 화면 안에 들어옵니다. [뒤쪽 캡처](W5-B-look-exp/follow-2-top.png)

## 재현과 시험

먹물 서고 복사본의 `look/`에 `W5-B-look-exp/`의 `capture.gd`, `room.tscn`, `map.json`, `map-ground.png`를 둡니다. 애드온의 `map.gd`와 `room_preview.gd`를 복사본의 `addons/workbench_play/`에 복사합니다. `W5-B8-exp/v4-wall/`의 `wall.json`, `walls.png`, `walls-low.png`는 `assets/characters/v4_wall/`에 둡니다. 캡처 출력 폴더를 만든 뒤 실행합니다.

```sh
/Applications/Godot_mono.app/Contents/MacOS/Godot --audio-driver Dummy \
  --path "$ink_archive_copy" --resolution 480x270 --quit-after 900 \
  --script res://look/capture.gd -- "$capture_dir"
```

내보내기 시험은 `room.tscn`, `map.json`, `map-ground.png`, `export-check.gd`와 `export-check.tscn`을 복사본의 `assets/characters/look_review/`에 두고 진행합니다. 복사본의 시작 장면을 `export-check.tscn`으로 지정합니다. Apple Silicon용 텍스처를 가져오도록 `textures/vram_compression/import_etc2_astc`를 켭니다. Godot 4.7 Mono 내보내기 템플릿으로 macOS 패키지를 만든 뒤, 패키지 실행 파일에 `--audio-driver Dummy -- "$capture_dir"`를 넘깁니다.

| 시험 | 통과 | 실패 | 건너뜀 |
| --- | ---: | ---: | ---: |
| `pytest test_shadow.py test_map.py test_wall.py` | 148 | 0 | 0 |
| Electron 방 편집, 벽 제작, 맵 등록 알림 E2E (`gym:` 제외) | 12 | 0 | 0 |
| 방 합성·Godot RGBA 비교 `room-shadow.spec.ts` | 1 | 0 | 0 |
| `test_wall.sh` 기본과 `--b8` | 2회 | 0 | 0 |
| `test_rooms.sh` | 2게임 | 0 | 0 |
| 먹물 서고 `capture.gd` | 카메라 6조합, 뒤 벽 1건 | 0 | 0 |
| 먹물 서고 macOS 패키지 실행 | 1 | 0 | 0 |

Electron 빌드와 `npm run typecheck`도 통과했습니다.
