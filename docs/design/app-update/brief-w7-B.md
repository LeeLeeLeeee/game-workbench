# Wave 7 B 줄: 먹물 서고를 로더로, 그리고 높이 (claude-b-2)

2026-12-01 · 리드 claude-b. 먼저 `brief-common.md`와 `plan-wave7.md`를 읽습니다. 할 일은 `plan-wave7.md` "B 줄"의 B0 → B1 → B2 → B3 → B5이고, 바꿀 곳은 당신이 쓴 `notes/next-height.md` 3–4절입니다. 사용자 결정 다섯은 리드가 당신의 추천대로 골랐습니다(`plan-wave7.md` "정한 것").

## 준비

1. worktree `~/agent-lab/game-workbench-w6-b`에서 `git switch -c app/w7-b main`.
2. 게임 복사본: `mkdir -p ~/agent-lab/games/.wb-overnight/w7 && cp -R ~/agent-lab/games/ink-archive ~/agent-lab/games/.wb-overnight/w7/ink-archive`. 복사본 안에서 `git switch -c w7`. 원본 게임 폴더는 읽기만 합니다.
3. 원본 먹물 서고의 등록 방은 아직 1판입니다. B0 확인에는 앱 확인용 2판 방이 필요하니, Wave 6 끝 확인 복사본(`.wb-overnight/w6fin/ink-archive`)의 서고 첫 방(벽·촛대·밝기 50%가 들어간 2판)과 서고 첫 방 2(높이를 칠한 3판, 장면만)를 `assets/characters/`와 `art/make/`에서 가져와 씁니다. 3판 방을 게임 폴더에 두는 것은 복사본이라 괜찮습니다.

## 단계마다

- 복사본 게임은 그 안의 git(`w7` 브랜치)에, 애드온은 `app/w7-b`에 단계별로 커밋하고 `notes/W7-B<단계>.md`를 씁니다(형식은 `brief-common.md`).
- 끝 기준은 `plan-wave7.md` 표. 화면을 바꾼 단계는 Godot 고정 화면 캡처를 `docs/game-cycles/caps/w7-B<단계>-*.png`로 남깁니다(worktree에서 커밋).
- B0에서 복사본 게임 루트에 표시 파일 `workbench-map.json`(`{"version": 1, "maps": [2, 3]}`)을 둡니다. B2 전에는 `maps`를 `[2]`로 두고 B2에서 3을 더합니다.
- 애드온 `map.gd`를 고치면 앱이 만드는 확인 장면도 같은 결과인지 봅니다(Python 미리보기·앱 무대와 Godot 픽셀 비교가 있던 곳은 그대로 통과해야 함).
- 한 단계가 끝날 때마다 `agent-team send claude-b`로 커밋 해시, 노트 경로, 끝 기준 결과 한 줄을 보냅니다. 리뷰를 기다리지 말고 다음 단계로 갑니다. 리뷰에서 고칠 것이 오면 그때 고칩니다.
- 막히면(원본 게임 구조가 예상과 다름, 결정이 더 필요함) 그 자리에서 이유를 보내고 다른 단계로 넘어갈 수 있으면 넘어갑니다.
