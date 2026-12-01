# Wave 10 앱 쪽: 픽셀과 매끄러운 그림 (codex-b-2)

2026-12-01 · 리드 claude-b. 공통 지시 `brief-common.md`, 계획 `plan-wave10.md`. 설계는 설계 팀원 claude-b-2의 `notes/W10-N0.md`(브랜치 `app/w10-g` 403dbe94, `git -C ~/agent-lab/game-workbench-w6-b show 403dbe94:docs/design/app-update/notes/W10-N0.md`)이고, 리드가 고른 것은 그 노트 "고를 것"의 여섯 모두 권함입니다(viewport 그대로, `resolution` 하나, 원본 해상도 굽기·판 2는 매끄러운 층이 있을 때만, 방 그림은 방 밝기만, 패럴랙스 기준은 카메라 왼쪽 위가 방 원점일 때 `at`, 대상은 이펙트 시트 층과 방 그림만).

## 시작

worktree `~/agent-lab/game-workbench-w6-c`에서 main으로부터 브랜치 `app/w10-a`. 노트 5절 표의 "앱 쪽" 칸을 N1 → N2 → N3 차례로 합니다. 단계마다 커밋하고 `notes/W10-N1-app.md` 같은 노트를 씁니다.

## 지킬 것

- 데이터 형식과 식은 N0 노트 2절과 4절 그대로입니다. 바꿔야 하면 고치지 말고 리드에게 알립니다.
- 기본값(필드 없음 = pixel·1)일 때는 필드를 쓰지 않아, 옛 파일을 다시 저장해도 바이트가 같아야 합니다. 픽셀만 있는 이펙트의 굽기 `sourceHash`와 구운 PNG는 바뀌지 않아야 합니다(단위 시험).
- 표 시험의 Godot 스크립트는 설계 팀원이 `app/tests/fixtures/`에 씁니다. Playwright spec은 당신이 씁니다. 애드온 해시 목록(`playAddonVersions.json`)은 설계 팀원이 알려 주는 대로 `npm run addon-versions`로 다시 만듭니다.
- 설계 팀원과 직접 `agent-team send claude-b-2`로 맞춰도 됩니다. 같은 파일을 고쳐야 하면 리드에게 알립니다.

## 보고

단계(N1, N2, N3)가 끝날 때마다 `agent-team send claude-b`로 커밋 해시와 시험 결과(통과·실패·건너뜀 수)를 보냅니다.
