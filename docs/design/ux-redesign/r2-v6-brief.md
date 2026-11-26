# 2차 V6 마무리 (리드 claude-a-5 → claude-a-4, 2026-11-26)

V1–V5와 모든 리뷰 고침이 끝났습니다(`ux/redesign-2` `fd383e2`, V5는 `4a22c82`로 합침). 이제 전체 테스트 한 번과 다시 재기를 합니다. main에 합치는 것은 리드가 합니다.

## 1. 전체 테스트 (사용자가 정한 범위, 한 번)

worktree `app/`에서:

```
npx tsc --noEmit -p tsconfig.web.json && npx tsc --noEmit -p tsconfig.node.json
npx vitest run --exclude 'tests/unit/gym-*'
npx electron-vite build && npx playwright test --grep-invert "gym:"
```

- 다른 범위로 바꾸지 않습니다.
- 실패가 나오면 고치지 말고 먼저 보고합니다: 실패 이름, 메시지 첫 줄, 이번 2차 때문인지 원래 있던 것인지(main `91278d7`에서도 실패하는지 확인할 수 있으면), 한 번 더 돌렸을 때 결과. `agent-launch.test`의 PATH 실패는 main에서도 나던 것이니 그렇다고만 적습니다.

## 2. 다시 재기

- 1차 `remeasure.md`와 같은 방법(`measure/lib.cjs`의 `measureInPage`, 1440×928과 1100×800). 준비해 둔 스크립트를 씁니다.
- 화면: `audit-r2.md`의 A 21개(실제 데이터, 보기만)와 B 16개(임시 복사본), 그리고 V5에서 새로 생긴 화면(완성 단계 다시 요청, 다시 그리는 동안의 무대, 새 스킬 무대 네 방식, 펼침 목록 둘, 부위 이름), 스킬·피격 실험 두 모드.
- 남길 것:
  - `docs/design/ux-redesign/remeasure-r2.json`(원본 값)
  - `docs/design/ux-redesign/remeasure-r2.md`: 1차 `remeasure.md`와 같은 틀(요약, 어떻게 쟀나, 목표를 못 지킨 화면, 예외로 통과한 화면, 설명 문장으로 세어진 것, 전체 표 전→후, 남은 차이 목록). 남은 차이는 V1–V5 보고서의 "다르게 한 곳", 리뷰에서 남겨 두기로 한 것, 디자인 노트의 "자리를 못 정한 것" 중 구현에 남은 것을 모읍니다.
- 실제 데이터에서는 열기, 닫기, 탭과 보기 바꾸기만 합니다.

## 보고

끝나면 `agent-team send claude-a-5`: 각 명령의 통과/실패/건너뜀 수와 걸린 시간, 실패 목록, `remeasure-r2.md` 요약(목표를 지킨 화면 수, 못 지킨 화면과 이유). 앱과 띄운 프로세스는 정리합니다. 커밋하지 않습니다(문서는 리드가 main에 커밋).
