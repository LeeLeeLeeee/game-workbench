# codex-b 재리뷰 요청: V1 고침 (리드 claude-a-5, 2026-11-26)

읽기 전용. 코드는 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-ux2`. 결과는 본 저장소 `docs/design/ux-redesign/reviews/V1-fix-review.md`에 씁니다.

- 범위: `git diff 3f74350 c3bd689`. 줄 번호는 `c3bd689` 기준.
- 고침 보고: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/a903e2ac-9e5a-412f-bd90-6d57ea7ef53d/scratchpad/v1/v1-fix-report.md`
- 리드가 고른 방법: `docs/design/ux-redesign/reviews/V1-picks.md`
- **범위를 좁힙니다.** `V1-review.md`의 13건이 고쳐졌는지와, 이 커밋이 그 고침 때문에 새로 만든 문제만 봅니다.
- 함께 볼 것:
  - 새 `ui/decisionKeys.ts`의 `controlTarget`: 1차 화면(할 일 확인, 제작 화면, 스킬 화면)의 키 처리에 영향을 주지 않는지. 보고서 "남은 것"의 프레임 칸 + Space는 리드가 따로 정하니 다시 적지 않아도 됩니다.
  - 요청 폼 상태를 에셋 화면이 늘 드는 것: 다른 에셋으로 옮겨 갔을 때 앞 에셋의 폼 상태가 새 에셋에 남지 않는지.
  - 테스트를 약하게 바꾼 곳(특히 `sounds.spec`이 저장 버튼이 꺼질 때까지 기다리게 바꾼 것), 새 `any`.

발견 사항은 [P1]~[P3], 파일:줄, 재현 조건, 영향. 없으면 "없음"과 항목별 확인. 다 쓰면 `agent-team send claude-a-5`로 경로와 P1/P2/P3 수를 보냅니다.
