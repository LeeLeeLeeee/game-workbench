# Wave 12 Phase 3: 타일셋 즉석 브러시 테스트와 경계 보정 (구현 팀원)

2026-12-02 · 리드 claude-b. 계획 `plan-wave12.md`, 사용자 계획 `docs/design/ui-ux/ui-ux-improvement-plan.md` 4절. 리드 검토로 더한 것: 회전·반전 보정은 그림자·빛 방향이 있는 타일에서 틀어질 수 있으니, 보정한 뒤 재질 경계 검사를 다시 거치게 합니다. 04 확정 그림은 건드리지 않습니다. 47장 옆모습 타일셋이 경계 검사에 걸려 확정하지 못하는 문제가 `followups.md`에 있으니 이 단계가 그 문제를 보는 데 도움이 되는지도 봅니다.

## 시작

worktree `~/agent-lab/game-workbench-w6-c`, 브랜치 `app/w12-p3`(Phase 2가 main에 들어간 뒤 main에서, 아직이면 `app/w12-p2` 위에서). 노트 `notes/W12-P3-0.md`(확인), `W12-P3.md`(구현).

## P3-0 확인 (먼저, 그리고 리드에게 보고)

- 지금 `05-tileset` 화면(`TilesetOutput.tsx`, `TilesetVariantReview.tsx` 등)의 큰 섬·타일 모음 미리 보기와, 계획의 "8×8–12×12 빈 격자에 칠하면 바로 연결 결과" 사이의 차이. 16장(dual-grid)과 47장(blob) 연결 규칙이 앱(TypeScript)과 도구(`tools/make/tileset.py` 등) 어디에 있고, 브러시 판이 같은 규칙을 쓸 수 있는지.
- 실패 경계 타일과 그 이유가 지금 어디에 기록되는지(검사 JSON), 회전·반전·겹침 조절을 `decisions.json`의 타일셋 부분 `fix`로 보내는 길과 형식, 기존 확정·손질과의 관계, 보정 뒤 경계 검사를 다시 거치는 흐름.
- 고를 것과 권함. 노트를 쓰면 `agent-team send claude-b`로 경로와 한 줄 답, 고를 것을 보내고 기다립니다(리드가 검토 팀원에게 노트 검토를 맡긴 뒤 고릅니다).
