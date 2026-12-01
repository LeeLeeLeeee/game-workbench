P1 0건, P2 0건, P3 1건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 8 H3 · 게임 복사본 `~/agent-lab/games/.wb-overnight/w8/ink-archive` 브랜치 `w8` 9a7d269(기준 d3237ee) · 노트 `notes/W8-H3.md`(`app/w8-h` f4f308cd). 바뀐 것은 게임 시험 세 파일(`tests/mechanics.gd`, `ground_check.gd`, `map_tiles_check.gd`)이고, 게임 코드와 애드온은 그대로입니다. H3가 고치려던 문제는 이렇습니다. 원본에 Wave 7 코드를 넣은 뒤 확인에서 사람이 앱으로 첫 방을 고쳐 넣자 `mechanics`가 실패했습니다. 시험이 W7 시험 자료 방(Wave 7 시험용으로 만든 첫 방)처럼 칸 (6, 6)에 벽이 있고 출구 이름이 `door`라고 가정했기 때문입니다.

고친 시험은 그 가정에 기대지 않으면서, 게임이 고장 나도 통과하는 빈 시험이 되지도 않았습니다. 두 가정을 모두 깨는 첫 방(기둥 (6, 6)을 빼고 출구 이름을 앱 기본값 `exit_1`로 둔 3판 방)을 따로 만들어 돌렸습니다. 고치기 전 `mechanics`는 노트대로 2개 실패했고, 고친 뒤에는 통과했습니다. 이어서 같은 방에서 게임 코드를 다섯 가지로 망가뜨렸더니, 고친 `mechanics`가 다섯 모두 실패로 잡았습니다(아래 "실제 고장을 잡는지"). 남은 것은 문구 하나입니다. `map_tiles_check`가 로더 방에서 첫 방 비교를 건너뛰고도 "픽셀까지 같음"으로 통과를 알립니다(P3-1).

## P3

### P3-1. `map_tiles_check`가 첫 방 비교를 건너뛰고도 "픽셀까지 같음"으로 통과를 알립니다

`tests/map_tiles_check.gd` 55행(통과 문구), 69–71행(건너뛰기)

H3는 첫 방이 애드온 로더로 여는 판(2판, 3판)이면 예전 바닥 그리기와 앱 미리 보기의 픽셀 비교를 건너뛰게 했습니다. 맞는 판단입니다. 그런데 건너뛴 뒤에도 마지막 줄은 그대로 `PASS registered map ground matches the app preview pixel for pixel; prop anchor matches`입니다. 고친 첫 방에서 돌리면 출력이 이렇습니다.

```
archive_room: map version 3 opens with the add-on loader; the drawn-ground comparison is for version 1
PASS registered map ground matches the app preview pixel for pixel; prop anchor matches
```

`PASS` 줄만 읽는 사람이나 에이전트는 등록 맵 바닥을 비교해 통과한 것으로 읽습니다. 실제로 이 경우 비교한 것은 같은 파일 앞부분이 따로 그리는 16×12 시험 맵(타일 경계 그리기 확인용)뿐입니다.

**고칠 방향.** 건너뛰었으면 통과 문구를 바꿉니다. 예: `PASS test map tiles match; archive_room skipped (version 3 opens with the add-on loader)`.

## 실제 고장을 잡는지

고친 첫 방(기둥 없음, 출구 `exit_1`, 동쪽 벽 (15, 4))에서 게임 코드를 하나씩 바꾸고 고친 `mechanics`를 돌린 뒤 되돌렸습니다.

| 바꾼 것(게임 코드) | 고친 `mechanics`의 실패 |
|---|---|
| `room.gd` `_exit_id()`가 늘 `door`를 고름(출구 이름이 `door`라는, H3가 시험에서 뺀 가정을 게임이 가진 경우) | 3개. 게임이 맵에 없는 출구를 찾다 방 밖의 칸 (−6, 6)을 문으로 씁니다: "문 칸 (−6, 6) 열림", "시작 칸에서 문 칸까지 걸어갈 길", "문 칸 옆에 걸어 들어갈 칸" |
| 애드온 `map.gd` `set_exit_open`이 열린 문틀로 바꾸지 않음 | "열린 문틀 archive_door_open" |
| `room.gd` `door_point()`가 맵 출구를 무시하고 방 데이터의 문을 씀 | "문 칸 (14, 5)이 맵의 출구 exit_1 [15, 4]". 방 데이터의 문 (15, 6)이 벽이라 게임이 그 옆 닿는 칸 (14, 5)를 문으로 씁니다 |
| `room.gd` `start_point()`가 벽 위 `player` 꼬리표를 걸을 수 있는 칸으로 옮기지 않음 | "벽 위 player 꼬리표 → 걸을 수 있는 칸" |
| `archive.gd`에서 문 칸에 닿아도 다음 방으로 넘어가지 않음 | "문 칸으로 걸어 들어가 다음 방" |

첫째 경우는 게임이 고르는 출구가 맵에 없어서, 시험의 "닫힌 문틀"과 "열린 문틀" 확인은 출구를 찾지 못해 건너뜁니다. 하지만 문 칸 확인 셋이 실패하므로 고장은 드러납니다.

출구를 북쪽 벽 (8, 0)으로 옮긴 방도 만들어 봤습니다. 고친 `mechanics`가 통과하고, 문으로 넘어가지 못하게 바꾸면 "문 칸으로 걸어 들어가 다음 방"이 실패합니다. 걸어 들어가기가 동쪽 벽에 기대지 않습니다.

## 목표 대조

| 기준 | 결과 |
|---|---|
| 앱으로 고친 첫 방에서 게임 시험 통과 | 됨. 고친 첫 방에서 `mechanics`, `ground_check`, `map_tiles_check`(첫 방 비교 건너뜀), `--check=move/loop/smoke/boot` 모두 통과 |
| 고치기 전 시험이 이 방에서 실패하던 것 | 확인. d3237ee의 `mechanics`가 같은 방에서 "닫힌 문틀", "시험 자리 (6, 6)은 벽" 2개 실패 |
| 원본 그대로인 1판 방은 전처럼 | 됨. w8 복사본(9a7d269)에서 `mechanics` 통과, `ground_check` 통과, `map_tiles_check`는 전처럼 91,136픽셀 비교, 차이 0 |
| 빈 시험이 되지 않음 | 됨(위 절) |

**빠지거나 바뀐 확인.**
- 로더 방에서 빠진 "둘레 먹물 막힘"(칸 (0, 3)): 같은 함수(`check_first_room_art`)의 바로 앞 확인이 로더 방의 모든 칸이 맵 `pass`의 통행과 같은지 보므로, 빠진 것이 없습니다.
- 바뀐 "문 칸이 방 데이터의 문 (15, 6)이 아님"(게임이 맵 출구를 쓰는지 보던 확인): "문 칸이 맵의 출구 칸과 같음"으로 바뀌었습니다. 맵 출구를 쓰는지를 직접 보고, 위 표 셋째 줄의 고장을 잡습니다.

`mechanics.gd`와 `ground_check.gd`의 `open_cell`은 전투 시험이 싸울 자리로, 둘레 반경 두 칸이 모두 걸을 수 있는 칸을 고릅니다. 그런 칸이 방에 하나도 없으면 말없이 (10, 8)을 돌려줍니다. 그런 첫 방은 드물고, 그때는 전투 시험이 실패로 드러나므로 건수에 넣지 않았습니다. `--check=move`가 주인공이 칸 (3, 5)를 지나는지 보는 가정은 노트가 남은 일로 적었고, 리드의 판단을 기다립니다.

## 확인한 동작

게임 복사본은 고치지 않았습니다. 시험 방은 모두 임시 폴더에서 만들었습니다.

- 고친 첫 방: 원본 넣기 뒤 확인에 쓴 복사본(`w7orig`, 3판 첫 방이 있음)을 임시 폴더로 복사하고, w8 9a7d269의 `scripts/`, `tests/`, `addons/`를 얹었습니다. 첫 방 `map.json`에서 칸 (6, 6)을 벽(`walls`, `wallPieces`)과 통행 줄(`pass`)에서 바닥으로 되돌리고, 출구 이름을 `exit_1`로 바꿨습니다. `--import` 종료 0.
  - 고친 `mechanics` 통과, 고치기 전(d3237ee) `mechanics` 2개 실패.
  - `ground_check` 통과, `map_tiles_check` 통과(첫 방 비교 건너뜀, P3-1).
  - `--check=move/loop/smoke/boot --seed=1234`: 넷 모두 `"ok": true`.
  - 게임 코드 변이 다섯(위 표): 모두 실패로 잡힘, 확인 뒤 되돌림.
- 북쪽 출구 방(위 방에서 출구를 (8, 0)으로 옮기고 옛 동쪽 문 칸을 막음): `mechanics` 통과, 문 넘어가기 변이에서 실패.
- 원본 그대로인 1판 방: w8 복사본 9a7d269를 `git clone`한 임시 폴더에서 `mechanics`, `ground_check`, `map_tiles_check` 통과.
- 건너뜀: W7 시험 자료 방과 기둥 있는 방(노트가 통과로 적었고, 두 가정을 모두 깨는 위 방이 더 까다로운 경우라 다시 돌리지 않음), 창 모드 `hero_glow_check`(방 데이터를 쓰지 않음).
