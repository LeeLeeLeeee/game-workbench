# 원본 먹물 서고에 Wave 7 게임 코드 넣기 (claude-b-2)

2026-12-01 · 리드 claude-b. 사용자가 "추천대로"로 넣기를 정했습니다. `notes/W7-B-original.md`(main에 있음)의 "원본에 들어갈 파일", "넣기 전에 고칠 것", "넣는 방법", "넣은 뒤 원본에서 돌릴 검사"대로 합니다. 아래는 그 글과 달라진 점과 지킬 것입니다.

## 할 일

1. **넣기 전 고침.** 복사본(`~/agent-lab/games/.wb-overnight/w7/ink-archive`, 브랜치 `w7`)에서 `tests/mechanics.gd`의 `check_modes` 마지막 줄을 "로더 방 수가 기대한 수와 같다"로 고쳐 커밋하고, 복사본에서도 `mechanics`가 통과하는지 봅니다.
2. **백업.** `~/agent-lab/games/.wb-overnight/backup-originals-20261201-w7/`에 원본 먹물 서고와 불씨 광부를 통째로 복사합니다. 앱이 켜져 있지 않은지(원본의 `.workbench/app.lock`) 먼저 봅니다.
3. **코드 옮기기.** 표의 `scripts/`, `tests/` 파일과 `workbench-map.json`(`{"version": 1, "maps": [2, 3]}`)을 복사본의 지금 머리(1의 커밋) 내용으로 원본에 넣고, 그 파일만 `git add`해 한 커밋으로 남깁니다. 시험 데이터, 시험 방, `tests/height_check.gd`는 넣지 않습니다. 원본의 다른 커밋 안 된 변경 218개는 건드리지 않습니다.
4. **애드온.** Wave 7이 main에 병합됐으므로, main의 `godot/addons/workbench_play/`와 내용이 다른 파일(지금은 `map.gd`)을 원본 먹물 서고와 불씨 광부에 복사합니다. 앱으로 바꾸지 않습니다(확인용이 아닌 앱 설정에 원본을 넣지 않기 위해). 애드온은 Wave 6 때처럼 커밋하지 않습니다. 복사 뒤 두 게임의 애드온이 `app/src/main/gym/playAddonVersions.json`의 지금 판과 맞는지 봅니다.
5. **검사.** 원본 먹물 서고에서 글의 검사(`--import`, `--check=move/loop/smoke/boot`, `mechanics`, `hero_glow_check`)를 돌리고, 넣기 전 `--check=loop --shots`와 넣은 뒤 화면이 같은지 비교합니다. 불씨 광부는 애드온만 바뀌므로 `--import`와 그 게임의 `--check` 검사만 돌립니다.

## 하지 않는 것

- 원본에서 방을 다시 넣거나 앱을 원본에 대고 실행하지 않습니다. 앱에서 고친 방이 원본 코드로 실제 게임에 나오는지는, 이 일이 끝난 뒤 claude-a-4가 넣은 뒤 원본의 새 복사본으로 확인합니다.
- 게임 저장소를 push하지 않습니다.

## 보고

`notes/W7-B-original.md` 끝에 "넣은 결과" 절을 붙입니다(원본 커밋, 백업 경로, 애드온 판 확인, 검사 결과, 화면 비교). 문서는 main 작업 폴더(`~/agent-lab/game-workbench`)에서 고치고 커밋하지 않습니다. 끝나거나 막히면 `agent-team send claude-b`로 원본 커밋과 검사 한 줄 요약만 보냅니다.
