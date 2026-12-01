# Wave 11 앱 쪽: 방 밖 바닥과 방 크기 바꾸기 (codex-b-2)

2026-12-02 · 리드 claude-b. 공통 지시 `brief-common.md`, 계획 `plan-wave11.md`(리드가 고른 것은 "M0에서 고른 것"). 설계는 claude-b-2의 `notes/W11-M0.md`(브랜치 `app/w11-g`, `git -C ~/agent-lab/game-workbench-w6-b show app/w11-g:docs/design/app-update/notes/W11-M0.md`)와 `W11-M1-addon.md`("앱 쪽에 넘길 것"), `W11-M3-addon.md`입니다.

## 시작

worktree `~/agent-lab/game-workbench-w6-c`에서 main으로부터 브랜치 `app/w11-a`. M0 노트 5절 표의 앱 쪽 칸을 차례로 합니다.

1. **M1 앱:** `roomOutsideFloor`를 애드온과 같은 새 규칙으로(기준 함수 `outside_pixel()`과 같은 계약, `roomLightRules.json`의 `outsideFade` 표), 게임 `map.gd`에 `OUTSIDE_API`가 없으면 옛 규칙. 방 편집 미리 보기와 확인 장면이 같은 그림. `room-light.spec.ts`를 16×12, 24×18(둘레 벽 포함)로 늘려 앱과 Godot이 픽셀까지 같음(fixture `app/tests/fixtures/outside-floor.gd`는 애드온 브랜치에 있음). 애드온 해시 목록 다시 만들기.
2. **M2 방 크기 바꾸기:** 방 편집에 "방 크기 바꾸기"(가로·세로, 기준점 아홉 곳 중 고름·기본 가운데, 새 칸은 고른 지형으로). 지형, 통행 고침, 벽, 벽 조각 고정, 프롭, 출구, 꼬리표, 높이, 방 그림을 같은 양만큼 옮기고, 줄일 때 밖으로 나가는 것은 M0 노트대로. 게임 방 데이터의 칸 좌표가 밀린 양을 알리고 기록만(`resizedBy`). 키우기 전후 같은 칸이 같은지 단위 시험, 화면 시험.

## 지킬 것

- 형식과 식은 M0·M1 노트 그대로. 바꿔야 하면 리드에게 먼저.
- 애드온 소스와 fixture를 앱 커밋에 중복해 넣지 않고, 해시 목록만 갱신합니다(Wave 10과 같은 방식).
- 설계 팀원 claude-b-2와 직접 `agent-team send`로 맞춰도 됩니다.

## 보고

단계(M1, M2)가 끝날 때마다 `agent-team send claude-b`로 커밋 해시와 시험 결과(통과·실패·건너뜀 수)를 보냅니다.
