# Wave 44 시험 정리 계획

2026-12-06 · 리드 claude-b · 사용자 요청 「a, b 해볼게」 중 a(시험 정리). 시험 범위는 사용자가 고른 대로 「고친 시험만 돌리고, 끝에 전체 한 번」입니다.

## 왜

W43은 「시험 하지마」로 시험을 돌리지도 고치지도 않았습니다. 그래서 바뀐 화면을 기대하는 옛 시험이 깨져 있고, 새 기능의 시험이 없습니다. 목록은 `followups.md`의 「Wave 43에서 넘긴 것」 첫 절과 `reviews/w43-1-review.md`부터 `w43-4-review.md`의 '넘길 것'입니다.

## 갈래

| 갈래 | 누가 · 폴더 · 브랜치 | 할 일 |
|---|---|---|
| W44-1 깨진 시험 고치기 | Codex · `~/agent-lab/game-workbench-w44-1` · `w44-1-fix-tests` | W43 때문에 깨진 기존 시험(단위, E2E, Python, Godot)을 지금 동작에 맞게 고칩니다. 시험 때문에만 남은 `QueuePlace`의 숫자 쪽과 `typeof position === 'number'` 갈래를 지웁니다. |
| W44-2 새 기능 시험 | Codex · `~/agent-lab/game-workbench-w44-2` · `w44-2-new-tests` | W43에서 생긴 기능의 시험을 **새 파일로만** 더합니다. 기존 시험 파일은 W44-1 몫이라 고치지 않습니다. |

## 규칙

- 시험 범위: 고치거나 새로 만든 시험 파일만 돌립니다(`npx vitest run <파일>`, `npx playwright test <파일>`, `python3 -m pytest <파일>`). 전체(`npm run test:all`)는 두 갈래를 합친 뒤 리드가 마지막에 한 번만 돌립니다.
- 앱 코드는 시험을 맞추려고 바꾸지 않습니다. 시험이 진짜 버그를 드러내면 고치지 말고 리드에게 보고합니다(어떤 동작이 틀렸는지, 재현 방법).
- 시험은 사용자가 볼 수 있는 동작을 확인합니다. 내부 구현에 매이는 시험을 새로 만들지 않습니다.
- 원본 게임(`~/agent-lab/games/*`)과 `examples/`는 건드리지 않습니다. E2E는 각 작업 폴더의 `app/out`을 씁니다. 본 폴더(`~/agent-lab/game-workbench/app`)에서 빌드하지 않습니다. 사용자가 그 빌드로 앱을 켜 두었습니다.
- 숫자 단계마다 커밋합니다. 보고서는 `docs/design/app-update/reports/w44-<n>.md`, 리뷰는 `reviews/w44-<n>-review.md`입니다.

## 순서

구현 → 만들지 않은 사람의 리뷰 → main 병합 → 리드가 `npm run test:all` 한 번 → 결과 보고.
