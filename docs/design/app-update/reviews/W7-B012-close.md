P1 0건, P2 0건, P3 1건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 B0·B1·B2 리뷰 반영 닫는 확인 · 게임 복사본 `~/agent-lab/games/.wb-overnight/w7/ink-archive`의 19d2e63(B0 반영), f5eaf0f(B1 반영), cdf5b22(B2 반영) · 애드온 worktree `game-workbench-w6-b` 브랜치 `app/w7-b`의 da673eff, aaec0471, 8579b4af · 노트 `W7-B0/B1/B2.md`의 "리뷰 반영" 절.

고치기로 한 항목은 모두 풀렸습니다. 대상은 리뷰 1의 B0·B2 항목 셋과 astra 리뷰의 항목이고, 리드가 드문 경우로 뺀 셋(astra B0 P3-5, B1 P3-4, B2 P3-1)은 제외입니다.

B1 반영에서 애드온이 그림을 올리는 방식이 바뀌었습니다. 전에는 그림의 `offset`과 `position`을 고쳐 썼고, 이제는 그림과 그 부모 사이에 끼운 노드 둘(`WorkbenchLift`, `WorkbenchRaise`)로 올립니다. 이 변경은 앱의 확인 장면(`room_preview.gd`)과 픽셀 비교 시험을 깨지 않았습니다. 불씨 광부는 `add_actor`를 쓰지 않아 영향이 없습니다.

남은 것은 하나입니다. 로더가 3판 방을 거절할 때 원인이 그림을 아직 가져오지 않은 것이면, 게임 화면은 "애드온이 이 방의 맵을 열지 못했습니다"만 말합니다(P3-1). 방을 잘못 여는 일은 이제 없고 문구만 모자라므로, B0–B2는 닫고 이 문구는 B3 이후에 고쳐도 됩니다.

## P3

### P3-1. 그림을 아직 가져오지 않아 거절된 3판 방은 화면에 이유가 나오지 않습니다

게임 [room.gd](/Users/iyeonghyeon/agent-lab/games/.wb-overnight/w7/ink-archive/scripts/room.gd) (`load_room`의 `problem`, `_open_loader`의 `push_error`)

내 B2 리뷰 P3-1(거절된 3판 방이 높이 없이 시작함)은 풀렸습니다. 게임은 이제 그 방을 시작하지 않고 `map_error` 단계에서 이유를 보입니다. 같은 재현으로 다시 확인했습니다. 리뷰용 사본에서 `archive_room_h`의 가져온 바닥 그림(`.godot/imported/map-ground.png-*.ctex`)을 지우고 `height_room`에 들어가면, 게임 단계는 오류 화면인 `map_error`이고 방에 나온 적은 0마리입니다.

다만 이때 로더가 거절 이유를 적어 두는 목록(`problems`)이 비어 있어, 화면 문구는 대체 문장 "애드온이 이 방의 맵을 열지 못했습니다."뿐입니다. 이 경우는 앱이 방을 넣은 직후 Godot 편집기를 열기 전에 게임을 돌리면 생깁니다. 앱이 맞게 만든 방이 거절되는 원인으로는 이것이 가장 그럴듯합니다(높이 형식 오류는 앱이 넣기 전에 막음). 그런데 무엇을 하면 되는지(Godot에서 프로젝트를 한 번 열어 가져오기)가 나오지 않습니다. 출력 창의 오류 줄도 "drawing it the old way"라고 적어, 3판 방은 그리지 않는 지금 동작과 다릅니다.

**고칠 방향.** 로더가 바닥 그림을 읽지 못한 것을 `problems`에 한국어 한 줄로 남깁니다. 예: "바닥 그림을 읽지 못했습니다. Godot에서 프로젝트를 열어 가져오기를 마치세요." 3판일 때는 오류 줄의 "drawing it the old way"도 바꿉니다.

## 리뷰 항목

| 리뷰 | 항목 | 결과 |
|---|---|---|
| 리뷰 1 B0 | P2-1 로더 방에서 책 더미를 지나감 | 풀림(시험 데이터). 시험 방의 책 더미 `pass: walk`를 지워 막힘으로 바꿨고, `mechanics.gd`에 "책더미 충돌"을 되살렸습니다. B0 리뷰 때 쓴 임시 스크립트로 프롭 여덟 칸을 다시 물으니 모두 막힘이었습니다. 원인(앱이 1판 방을 옮길 때 프롭을 걸음으로 적음)은 앱 쪽 작업 줄(C 줄)이 고칩니다. 그때까지 원본 두 게임의 옮겨진 방에서는 로더로 열면 책 더미를 여전히 지나갈 수 있습니다 |
| 리뷰 1 B0 | P3-1 떼어 둔 로더를 풀지 않아 종료 때 누수 오류 | 풀림. 표시 파일 있음과 없음 모두 `move`, `loop`, `smoke`, `boot`, `mechanics`의 종료 오류가 0줄입니다(B0 때 `loop` 5줄, 표시 파일 없을 때 1줄씩) |
| 리뷰 1 B1 | 없음 | — |
| 리뷰 1 B2 | P3-1 로더가 연 수 없는 3판 방을 평평하게 엶 | 풀림. 위 P3-1의 재현에서 방이 시작되지 않습니다. 화면 문구는 P3-1로 남깁니다 |
| astra B0 | P2 5건, P3 4건 | 노트의 표대로 고쳤습니다. 문틀과 출구 걷기, `spawn` 꼬리표 부족, 꼬리표가 막힌 칸, 출구 없는 방, 로더 방 여부 단언, 흔들림 남음, 표시 파일 형식, 로더 해제, 떠난 인물 참조입니다. 게임 `mechanics.gd`의 새 검사(`check_door`, `check_spawn_tags`, `check_door_fallback`, `check_modes`, `check_marker`, `check_orphans`)가 모두 통과합니다 |
| astra B1 | P2 1건, P3 3건 | 풀림. 아래 "그림 올리기 방식 변경" |
| astra B2 | P2 2건, P3 3건 | 풀림. `height_check.gd`가 방울 높이, 2판 촛대 모서리, 거절된 방, 구르기 한 프레임 모서리, 계단 서쪽 옆면, 2판→3판 연속 열기를 보고 모두 통과합니다 |

노트는 각 새 검사가 고치기 전 코드에서 실패한다고 적었습니다. 이번 확인에서는 그 되돌림 실험을 다시 하지 않고 노트를 따랐습니다.

## 그림 올리기 방식 변경(B1 반영)

이제 세 인자 `add_actor(인물, 순서, 그림)`이면 애드온이 그림의 부모와 그림 사이에 `WorkbenchLift`(정렬 자리)와 `WorkbenchRaise`(높이만큼 올림)를 끼웁니다. 게임이 쓰는 그림의 `position`과 `offset`은 건드리지 않습니다. 그림을 올리는 노드가 생기므로, 그림의 부모나 좌표를 직접 읽는 곳이 깨질 수 있습니다. 그런 곳을 찾았습니다.

| 쓰는 곳 | 결과 |
|---|---|
| 앱 확인 장면 `room_preview.gd` | 3판이면 빈 `Node2D` 뿌리에 `Sprite2D`를 달아 `add_actor(뿌리, 순서, 그림)`, 2판이면 그림 자체를 `add_actor(그림, 순서)`로 넣습니다. 장면은 그 뒤 그림의 좌표를 읽지 않고, 주인공 걷기는 뿌리의 `position`만 움직입니다. E2E `room-height`의 확인 장면 시험(한국어 화면 글자, 긴 줄 줄바꿈, 높은 칸 그림, 실루엣, 3단 절벽)과 공동 높이 시험 방 기대값이 모두 통과합니다 |
| 앱 무대·Python 미리보기와 Godot 픽셀 비교 | `room-light`, `room-shadow`, `room-silhouette`, `light.spec`, `room-height`가 통과합니다. "scatters real Ink Archive floor variants and matches … Godot" 하나는 실패하지만, 시작 조건(원본 먹물 서고의 옛 등록 기록 `migrate`)에서 멈춥니다. 오늘 원본을 새 등록 형식으로 옮긴 탓이고, Godot 비교까지 가지 않습니다. 원본의 커밋된 판으로 바꿔 봐도 등록 기록이 커밋되어 있지 않아 같은 자리에서 멈췄습니다 |
| 두 인자 `add_actor`(그림 없이) | 감싸지 않습니다(`picture != null`일 때만). `tools/make/tests/map_wall/wall_check.gd`, `room_check.gd`가 이 꼴입니다. `test_wall.sh --b8`은 0개 실패입니다. `test_wall.sh`(기본)는 6개 실패하지만, 바탕 커밋 c3571e9b와 B2 반영 전 17f87dbf에서도 같은 6개입니다. 바탕에서 나던 스크립트 오류 16줄(지운 인물)은 B0 반영 뒤 사라졌습니다 |
| 먹물 서고 | `room.gd` `_home`이 `add_actor(인물, -1, 인물.body)`. 노트의 41장 픽셀 비교와 `check_feet`(64px → 96px → 64px 동작 바꾸기, 평지, 단 위, 예전 방)가 통과합니다. `hero_glow_check`도 노트에서 통과 |
| 불씨 광부 | 게임 스크립트와 시험에 `add_actor`나 `workbench_play/map.gd`를 쓰는 곳이 없습니다(`~/agent-lab/games/ember-miner`의 `scripts/`, `tests/`). 실행 애드온의 전투 부분만 씁니다 |

## 확인한 동작

- 게임: 복사본 `w7`을 임시 폴더로 다시 복사해 cdf5b22로 꺼내고 `--import`를 한 번 돌렸습니다. 복사본은 고치지 않았습니다.
  - 표시 파일 있음: `move`, `loop`, `smoke`, `boot`가 모두 `ok: true`이고 종료 오류 0줄. `mechanics`, `height_check`도 `failed: []`. `height_check`의 오류 두 줄은 일부러 깨뜨린 시험 방(`height_bad`)의 것입니다.
  - 표시 파일 없음: `move`, `loop`가 `ok: true`이고 오류 0줄. `mechanics`는 `failed: []`.
  - 탐침 둘: 책 더미 칸 `walkable`, 가져온 그림을 지운 3판 방 들어가기.
- 앱(8579b4af, 임시 복제본):
  - E2E `room-height`, `room-light`, `room-shadow`, `room-silhouette`, `light.spec`, `room-editor` 72개 중 71개 통과(실패 하나는 위 표).
  - vitest `play-addon`, `play-addon-failure`, `height-rules`, `light` 45개 통과, `npm run typecheck` 오류 0.
  - `test_wall.sh --b8` 0개 실패, `test_wall.sh` 6개 실패(바탕부터 있음).
