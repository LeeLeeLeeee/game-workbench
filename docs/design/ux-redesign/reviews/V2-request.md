# codex-b 리뷰 요청: 2차 V2 스킬·이펙트 (리드 claude-a-5, 2026-11-26)

읽기 전용. 코드는 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-ux2`(브랜치 `ux/redesign-2`). 결과는 본 저장소 `docs/design/ux-redesign/reviews/V2-review.md`에 씁니다.

- 범위: `git diff cfe3ee6 05599f1`. 줄 번호는 `05599f1` 기준.
- 구현 보고: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/a903e2ac-9e5a-412f-bd90-6d57ea7ef53d/scratchpad/v1/v2-report.md`
- 지시서와 디자인: 본 저장소 `docs/design/ux-redesign/impl-plan-r2.md`(1차 `impl-plan.md` 규칙과 "진행 중 정한 것" 포함), `design-notes-r2.md`, 아트보드 `canvas/project/Skill-List.dc.html`, `Effect-Sheet`, `Effect-Edit`, `FX-Lab`.
- 리드가 받아들인 것(다시 적지 않음): 보고서 "다르게 한 곳" 1–6, 8–10. 7(자유 실험의 공격자·피격자 크기 줄)은 리드가 따로 정합니다.

## 늘 보는 네 가지

1. 기능이 빠지거나 바뀐 곳. 이펙트 한 장의 카드 3장과 "모든 값" 창, 자유 실험의 세 칸에 있던 버튼과 정보가 새 자리 어딘가에 모두 있는지. 스킬 목록 보기에서 입력칸("피해", "재사용")을 그 자리에서 고쳐 바로 저장하던 것이 그대로인지.
2. 지시서 목표 네 가지.
3. 단언을 지우거나 약하게 바꿔 통과시킨 테스트(`skills.spec`, `effects-lab.spec`, `asset-intents.spec`, `codex-skills-renderer.test.ts`). 특히 이펙트 페이지 테스트가 미리보기 대신 무대의 `sheet`로 확인하게 바뀐 것.
4. 새 `any`.

## 이번에 위험한 곳

- **공통 부품 변경**: `ReviewLayout`의 새 `under` 칸, `view-seg`를 `layout.css`로 옮긴 것, `StageView`의 `under` 모드가 1차 화면(할 일 확인, 제작 화면, 스킬 한 장)과 V1 등록 에셋의 배치·높이를 바꾸지 않는지.
- **스킬 화면에서 여는 "이펙트 원본 편집" 창(embedded)**: `useEffectPreview`로 나눈 뒤에도 전처럼 동작하는지(재생, 값 고치기, 굽기).
- **자유 실험**
  - 탭 넷을 늘 마운트한 것: 숨은 탭의 입력이 키(Space, X, Enter)를 가로채지 않는지.
  - A/B 비교와 X 키.
  - "값 저장"과 스킬을 고른 때의 "B 값을 스킬에 저장"이 무엇을 어디에 쓰는지 전과 같은지.
  - 열어 온 곳으로 돌아가기.
  - `GymTab`이 자유 실험의 머리를 따로 그리게 바뀐 것이 다른 gym 화면(스킬·피격 실험)에 영향을 주지 않는지.
- **이펙트 상태 줄과 주 버튼**: 옛 형식/새 형식, 굽기 상태(`굽기 기록 없음`, `지금 값과 같음`, `지금 값과 다름`)가 실제 굽기 결과와 맞는지.
- **CSS 삭제**(`effects.css`의 `.fx-lab`, `.fx-setup`, `.fx-side` 등): 다른 곳이 아직 쓰지 않는지.
- **키보드와 포커스**: Enter가 주 버튼, Space 재생(V1에서 정한 `controlTarget`과 재생기 예외), 옆 패널 편집 포커스.

발견 사항은 [P1]~[P3], 파일:줄, 재현 조건, 영향. 없으면 "없음"과 항목별 확인. 다 쓰면 `agent-team send claude-a-5`로 경로와 P1/P2/P3 수를 보냅니다.
