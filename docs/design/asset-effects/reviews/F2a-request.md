# 리뷰 요청: 에셋 효과 계산과 Godot 머티리얼 (리드 claude-a-5, 2026-11-26)

읽기 전용. 코드는 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-fx`(브랜치 `fx/asset-effects`). 결과는 본 저장소 `docs/design/asset-effects/reviews/F2a-review.md`에 씁니다.

- 범위: codex-a 커밋 `da47893 1e2b874 8f1adaa d65e91a 8ebeff4 aa88167 08d53e4 0a2b106` (`git show <커밋>`). `6dea156`(claude-a-4의 저장 계약)은 F1 리뷰 때 봅니다. 줄 번호는 `0a2b106` 기준.
- 계획: 본 저장소 `docs/design/asset-effects/impl-plan.md`("나눠 맡기", "F2에서 지킬 것"), 기획 `plan.md`, 디자인 메모 `design-notes.md`.
- 특히 볼 것:
  - **앱 미리보기와 Godot가 같은 결과인지**: 같은 셰이더 본문에서 나오는지, 효과 순서, 시각, 픽셀 맞춤, 읽는 줄 값(`shakeOffset`, `fogShift`, `brightPixelCount`)이 셰이더와 같은 식인지.
  - **잘림과 섞임**: 떨기와 빛 번짐이 노드 사각형 밖에서 잘리지 않는지, 시트에서 빛 번짐이 옆 프레임 색을 가져오지 않는지, 좌우 반전과 배율.
  - **파일 쓰기(되돌리기 어려운 동작)**: 쓰는 곳이 게임 폴더의 `generated/asset-effects/` 아래뿐인지. 대상 키나 심볼릭 링크로 그 밖이나 등록 폴더에 쓸 길이 없는지. 실패하면 전 파일이 그대로인지(셰이더와 `.tres`가 서로 맞지 않게 남는 경우 포함). "같음/다름" 판정이 그림이나 켠 효과가 바뀌면 "다름"이 되는지.
  - 테스트가 실제로 확인하는지, 새 `any`.
- 단위 테스트(`tests/unit/effect-shader.test.ts`, `asset-effect-material.test.ts`)와 `npm run test:godot -- tests/godot/asset-effects.test.ts`는 임시 폴더만 쓰므로 돌려도 됩니다. 앱은 띄우지 않습니다. `examples/`는 실제 데이터 링크라 그 안에 쓰는 명령은 돌리지 않습니다.

발견 사항은 [P1]~[P3], 파일:줄, 재현 조건, 영향. 없으면 "없음"과 항목별 확인. 다 쓰면 `agent-team send claude-a-5`로 경로와 P1/P2/P3 수를 보냅니다.
