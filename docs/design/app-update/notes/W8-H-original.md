# H 줄 게임 코드를 원본 먹물 서고에 넣을지 (Wave 8, 여쭐 자료)

2026-12-01 · claude-b-2 · 게임 복사본 `~/agent-lab/games/.wb-overnight/w8/ink-archive`(브랜치 `w8`). 원본 `~/agent-lab/games/ink-archive`(`cc22839`)를 그대로 복사한 기준 `ffa6d62`부터 마지막 `335a61e`까지입니다.

## 한 줄 답

넣어도 지금 플레이는 바뀌지 않습니다. 원본을 새로 복사해 넣어 보니, 넣기 전후 게임 화면이 픽셀까지 같았습니다. 게임의 자동 검사가 플레이하며 찍는 화면을 같은 시드로 비교했고, 한 판 전체를 도는 `loop` 22장과 첫 방에서 싸우고 죽고 다시 시작하는 `smoke` 23장이 모두 같았습니다. 게임 검사도 모두 통과했습니다.

바뀌는 것은 게임의 자동 검사입니다. 지금 검사는 시험용으로 만든 방 모양(특정 칸의 벽, 이름이 `door`인 출구)을 가정해서, 사용자가 앱에서 첫 방이나 보스 방을 고쳐 넣으면 게임은 멀쩡한데도 실패합니다. 넣으면 그런 실패가 없어집니다. 또 앱 스킬 화면의 공격 범위 그림이 "맞음"이라고 하는 자리에서 실제 게임도 맞히는지 보는 검사(`ground_check`)가 하나 늘어납니다. 주인공의 도장과 보스의 내려치기를 경계 바로 안과 밖, 모두 12자리에 실제로 쏴 봅니다.

## 원본에 넣을 파일 (40개, 전부)

| 파일 | 무엇 |
|---|---|
| `scripts/combat.gd` | 쓰이지 않던 피격 기본값 `HURTBOX`(14×14) 두 줄을 지움. 애드온(`combat.gd` 172행)은 옆모습 게임에서만 이 값을 읽고 쿼터뷰에서는 발밑 16×16을 씀. 지우기 전후 화면이 같고(위), 애드온이 이 값을 쓰게 바꾸면 `ground_check`가 5자리 실패해 판정이 달라지는 것도 확인함 |
| `scripts/room.gd` | 방 데이터 폴더와 맵 폴더 변수 둘(`rooms_dir`, `maps_dir`). 기본값은 지금 쓰는 폴더 그대로이고, 시험만 자기 방으로 바꿈 |
| `tests/mechanics.gd`, `tests/checks.gd`, `tests/map_tiles_check.gd` | 사용자의 실제 방은 맵 데이터(출구, 문틀, 통행, 벽 수)로만 보고, 특정 지형이 필요한 검사는 시험이 가진 방에서 돌림. `--check=move`, `smoke` 입력 재생도 시험의 첫 방 사본에서 돎 |
| `tests/ground_check.gd`(새 파일, `.uid` 포함) | 게임이 직접 쏜 도장과 내려치기의 맞음·빗나감이 앱 스킬 화면이 잰 경계와 같은지 12자리로 봄 |
| `tests/rooms/`(새 폴더, 32개, 164K) | 시험이 가진 방: 원본 첫 방 사본, 2판 방, 3판 높이 방, 원본 보스 방 사본과 이 방들이 쓰는 벽, 문틀, 책 더미, 촛대 그림. 게임의 등록 폴더(`assets/characters/`) 밖이라 앱 목록에 나오지 않음 |
| `STATUS.md` | `ground_check` 한 줄 |

넣지 않을 것은 없습니다. 애드온은 이번에 바뀌지 않았습니다. 원본의 `addons/workbench_play/`는 `.uid`를 빼면 main과 H 줄 브랜치(`app/w8-h`)의 애드온과 같아 손댈 일이 없습니다. 원본의 커밋 안 된 변경 220개(앱이 만든 그림과 기록, `.uid`)는 이 일과 무관해 그대로 둡니다. 넣을 40개 파일과 겹치는 것은 하나도 없습니다(파일 이름으로 대조함).

알아 둘 점: 원본의 내보내기 설정은 모든 리소스를 PCK에 넣습니다(`export_filter="all_resources"`). 그래서 `tests/rooms/`도 PCK에 들어가 PCK가 약 164K 커집니다. PCK에서 돌리는 `--check=move`, `smoke`가 이 방을 쓰므로 빼지 않는 편이 맞습니다.

## 넣는 방법

1. 앱을 끈 채 원본을 백업합니다(`~/agent-lab/games/.wb-overnight/backup-originals-<날짜>-w8/`).
2. 원본의 해당 파일은 지금 복사본 기준(`ffa6d62`)과 내용이 같습니다(확인함). 복사본에서 `git diff --binary ffa6d62 335a61e`를 원본에 `git apply --binary`로 얹고, 그 40개 파일만 `git add`해 한 커밋으로 남깁니다.
3. Godot 가져오기를 한 번 돌립니다(`--headless --editor --import`). 새 그림 8장의 가져오기 기록(`.import`)은 커밋에 들어 있습니다.

## 넣은 뒤 원본에서 돌릴 검사

원본을 새로 복사한 폴더에서 위 방법대로 넣고 돌려 본 결과입니다(원본은 고치지 않음).

| 검사 | 결과 |
|---|---|
| `--headless --editor --import` | 종료 0, 스크립트 오류 0 |
| `--check=move/loop/smoke/boot --seed=1234` | 넷 모두 `"ok": true` |
| `--script tests/mechanics.gd` | `"failed": []` |
| `--script tests/ground_check.gd` | `"failed": []`, 12자리 |
| `--script tests/map_tiles_check.gd` | `PASS`. 원본 첫 방은 옛 형식(1판)이라 게임이 그리는 바닥을 앱 미리 보기와 픽셀로 비교함 |
| `--script tests/hero_glow_check.gd`(창을 띄워 실제로 그림, 헤드리스로는 이 검사가 돌지 않음) | `PASS` |
| 넣기 전후 창 모드 `--check=loop`, `--check=smoke --shots` | 22장, 23장 모두 픽셀까지 같음 |

## 되돌리는 법

- 위 2의 커밋 하나를 `git revert`합니다. 가져오기 기록(`.import`)도 그 커밋에 들어 있어 함께 빠지고, `tests/rooms/`도 사라져 다음 PCK에서 빠집니다. 애드온과 게임 데이터는 건드리지 않으므로 이것으로 끝납니다.
- 통째로 되돌리려면 1의 백업에서 되살립니다.

## 넣은 결과 (2026-12-01)

사용자가 넣기로 정해 위 "넣는 방법"대로 넣었습니다. 원본 먹물 서고 저장소의 커밋은 `dfe2ced`이고, 검사가 모두 통과하며 넣기 전후 화면이 같습니다. push하지 않았습니다.

- **넣기 전 확인과 백업.** 원본에 `.workbench/app.lock`이 없어 앱이 꺼져 있음을 확인했습니다. `~/agent-lab/games/.wb-overnight/backup-originals-20261201-w8/ink-archive`에 통째로 복사했고, `diff -rq`로 원본과 같음을 확인했습니다.
- **넣기.** 복사본 `w8`의 `git diff --binary ffa6d62 335a61e`를 원본에 `git apply --binary`로 얹고, 그 40개 파일만 커밋했습니다(`dfe2ced`, 3,326줄 더함, 61줄 뺌). 원본의 커밋 안 된 변경은 넣기 전과 같은 220개이고, 목록도 백업의 것과 한 줄도 다르지 않습니다.
- **애드온.** 바꾸지 않았습니다. 원본의 `addons/workbench_play/`는 `.uid`를 빼면 main과 같습니다.

| 검사(원본 폴더) | 결과 |
|---|---|
| `--headless --editor --import` | 종료 0, 스크립트 오류 0 |
| `--check=move/loop/smoke/boot --seed=1234` | 넷 모두 `"ok": true` |
| `--script tests/mechanics.gd` | `"failed": []` |
| `--script tests/ground_check.gd` | `"failed": []`, 12자리 |
| `--script tests/map_tiles_check.gd` | `PASS`(1판 첫 방의 바닥을 픽셀로 비교) |
| `--script tests/hero_glow_check.gd`(창을 띄움) | `PASS` |
| 넣기 전후 창 모드 `--check=loop`, `--check=smoke --shots`(시드 1234) | `loop` 22장, `smoke` 23장 모두 픽셀까지 같음 |
