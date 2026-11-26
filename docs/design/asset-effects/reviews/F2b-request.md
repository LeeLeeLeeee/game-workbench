# 리뷰 요청: 에셋 효과 F2 화면 (리드 claude-a-5, 2026-11-26)

읽기 전용. 코드는 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-fx`. 결과는 본 저장소 `docs/design/asset-effects/reviews/F2b-review.md`에 씁니다.

- 범위: claude-a-4 커밋 `9d33fe8 feat(fx-F2)` (머티리얼 상태 화면, 주 버튼, 옆 패널 아래 칸, 폴더 열기, IPC `effectMaterialGet/Make/Open`과 `main/assets/effectMaterialView.ts`). 머티리얼 파일 생성 자체(`effectMaterial.ts`)는 F2a 리뷰에서 봤습니다. 줄 번호는 `9d33fe8` 기준.
- 계획과 디자인: 본 저장소 `docs/design/asset-effects/impl-plan.md`, `design-notes.md`의 "머티리얼의 상태" 표, 아트보드 `AssetFx-Export`, `AssetFx-Map`, `AssetFx-1100`. 2차 규칙(흰 채움 하나, 상태 줄, 알림 칸, Enter는 결정에만)은 `docs/design/ux-redesign/impl-plan-r2.md`.
- 특히 볼 것:
  - **상태가 맞는지**: 상태 다섯과 "켠 효과 없음"이 언제 바뀌는지. 효과를 고친 직후, 저장 중, 저장 실패한 대상, 다른 대상으로 옮긴 직후, 만드는 중에 다른 대상으로 옮길 때, 그림 파일이 밖에서 바뀌었을 때 상태 줄과 주 버튼이 실제 파일과 맞는지. 만드는 중의 결과가 옮긴 뒤의 대상 화면에 섞이지 않는지.
  - **만들기 전 저장 기다리기**: 저장이 끝나기 전에 만든 머티리얼이 옛 값으로 "같음"이 되는 길이 없는지.
  - **폴더 열기**(`shell.openPath`): 메인이 여는 경로가 그 대상의 출력 폴더뿐인지, 화면이 보낸 값으로 다른 경로를 열 수 없는지.
  - 테스트를 약하게 바꾼 곳, 새 `any`.
- 단위 테스트와 E2E는 임시 복사본만 쓰므로 돌려도 됩니다. 앱을 실제 데이터로 띄우지 않고, 폴더 열기는 누르지 않습니다.

발견 사항은 [P1]~[P3], 파일:줄, 재현 조건, 영향. 없으면 "없음"과 항목별 확인. 다 쓰면 `agent-team send claude-a-5`로 경로와 수를 보냅니다. 지금 하는 F1 고침 재리뷰를 먼저 끝냅니다.
