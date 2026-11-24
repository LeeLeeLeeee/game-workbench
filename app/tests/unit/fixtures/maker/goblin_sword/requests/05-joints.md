# 05 관절 맞추기 · goblin_sword

- 캐릭터 폴더: `art/make/goblin_sword/` (게임 폴더 기준). 경로는 모두 이 폴더 기준입니다.
- 결과 폴더: `05-joints/`
- 확인: 확정 · 관절 (사용자가 앱에서 확정할 때까지 멈춤)
- 규칙: `docs/asset-production-guide.md`와 `tools/make/RUNBOOK.md`를 먼저 읽고, 그림 판단은 `docs/asset-rules.md`를 따릅니다.

## 할 일

확정한 `04-touch/base.*`와 `skeleton.json`은 고치지 않습니다. 관절만 그림에 맞춥니다.

1. `python3 tools/make/split.py <캐릭터 폴더> --propose`로 `05-joints/fit.json` 초안을 만듭니다. 이미 있으면 보존합니다.
2. `--joints`로 `05-joints/review/joints-8x.png`와 관절 검사 `05-joints/checks.json`(모두 알림)을 만들고, 그림 위 관절과 뼈 선을 보며 `fit.json`의 `pivots`, `ends`, `tips`를 고칩니다. 관절이 많으면 `--joints <뼈 이름 앞부분>`으로 그 팔다리만 16배로 그린 `joints-<앞부분>-16x.png`를 봅니다.
3. 수정 요청이 있으면 `prepare`가 옮겨 둔 관절을 확인합니다. 요청 좌표를 따르되 그림 위로 붙이는 편이 분명히 나으면 붙이고 이유를 검토 체크에 적습니다.
4. `--joints`를 다시 실행해 확인 그림과 검사를 갱신합니다. `fit.json`과 확인 그림을 결과에, `05-joints/checks.json`을 검사(`--checks`)에 적고, 남은 알림은 이유와 함께 검토 체크에 적은 뒤 `needs_review`로 멈춥니다.

사용자가 앱에서 관절을 확정한 뒤에만 부위를 자릅니다.
