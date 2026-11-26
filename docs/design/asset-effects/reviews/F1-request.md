# 리뷰 요청: 에셋 효과 F1 화면과 저장 (리드 claude-a-5, 2026-11-26)

읽기 전용. 코드는 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-fx`(브랜치 `fx/asset-effects`). 결과는 본 저장소 `docs/design/asset-effects/reviews/F1-review.md`에 씁니다.

- 범위: claude-a-4 커밋 `6dea156 80dc4b0 7a699ee e7c6e59` (`git show <커밋>`). 사이의 codex-a 커밋은 F2a 리뷰에서 봤습니다. 줄 번호는 `e7c6e59` 기준.
- 구현 보고: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/a903e2ac-9e5a-412f-bd90-6d57ea7ef53d/scratchpad/fx/f1-report.md`
- 계획: 본 저장소 `docs/design/asset-effects/impl-plan.md`(리드 결정, "F1에서 지킬 것"), 디자인 메모 `design-notes.md`, 아트보드 `docs/design/ux-redesign/canvas/project/AssetFx-*.dc.html`. 2차 규칙은 `docs/design/ux-redesign/impl-plan-r2.md` "진행 중 정한 것".
- 이미 정해서 고치는 중인 것(리뷰에서 빼도 됨): 원본 없는 대상의 ×만 켜기, 일시정지 때 효과 시계가 프레임 시작으로 돌아가는 것, 아이템에는 효과 탭 없음.
- 특히 볼 것:
  - **저장(사용자 파일을 바꾸는 동작)**: 바뀌는 것이 등록 폴더의 `asset-effects.json` 하나뿐인지. 대상 키나 링크로 폴더 밖에 쓸 길이 없는지. 읽을 수 없는 파일을 덮지 않는지. 빠르게 여러 번 고칠 때(슬라이더, 대상 바꾸기, 되돌리기) 늦게 끝난 저장이 새 값을 덮거나, 다른 대상의 효과를 지우거나 섞는 경우가 없는지. 다른 대상으로 옮길 때 마지막 값이 저장되는지.
  - 효과 탭이 디자인 메모와 리드 결정대로인지(탭, 더하기의 종류, 빛 번짐 하나, 되돌리기 두 상태, 비교 기본값, 원본 없음 묶음, 기준그림, 빛 미리보기 게임에서 숨기는 것). 키(Space, ←→, L)가 탭과 입력칸에서 맞게 동작하는지.
  - 그림 탭(기존 화면)이 깨지지 않았는지, 테스트를 약하게 바꾼 곳, 새 `any`.
- 단위 테스트와 E2E는 임시 복사본만 쓰므로 돌려도 됩니다. 앱을 실제 데이터(`examples/`)로 띄우지 않습니다.

발견 사항은 [P1]~[P3], 파일:줄, 재현 조건, 영향. 없으면 "없음"과 항목별 확인. 다 쓰면 `agent-team send claude-a-5`로 경로와 P1/P2/P3 수를 보냅니다. F2a 재리뷰 요청이 먼저 오면 그것부터 해도 됩니다.
