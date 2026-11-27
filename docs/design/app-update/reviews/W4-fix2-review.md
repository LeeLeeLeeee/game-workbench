P1 0건, P2 0건, P3 0건

리뷰 1(claude-a-2, Opus) · Wave 4 결함 수정 두 번째 · 브랜치 `app/w4-fix2`, 커밋 55cc106. 범위는 넷입니다. (1) 두 확정 경로 모두 게임 파일을 쓰지 않는지, (2) 공용 화면 머리 변경이 다른 화면을 바꾸지 않는지, (3) 할 일에서 막힘이 아니라 알림인지, (4) `any`.

## (1) 두 확정 경로: 게임 파일을 쓰지 않음

- **거절 지점.** 등록 거절은 이제 예외가 아니라 결과 `{ ok: false, code: 'room-already-registered', message }`입니다. `registerMake`는 함수 첫머리(제작 보기를 읽기 전), `registerLegacy`는 쓰기 전에 이 결과를 돌려줍니다. 마지막 확정(`makerConfirm`의 마지막 단계)과 "게임에 넣기"(`makerFinish` → `finishMake`)가 모두 이 함수를 지나고, `finishMake`는 결과를 그대로 넘깁니다.
- **화면 판단.** 화면은 문장이 아니라 `code`로 판단하므로, 문구가 바뀌어도 "게임에 들어감"으로 잘못 보이지 않습니다.
- **시험.** `map-registration-notice.test.ts`가 두 경로를 각각 IPC로 불러 등록 폴더의 파일이 전후로 같은지 봅니다. E2E는 등록된 `map.json`의 바이트를 전후로 비교합니다. 둘 다 통과했습니다.
- **비교 함수.** "제작본이 게임보다 새로움" 판정(`roomUpdatePending`)은 세 내보내기 파일(`map.json`, `map-ground.png`, `map-preview.png`)을 읽어 비교하기만 하고 쓰지 않습니다. 읽다 실패하면 표시하지 않습니다.

## (2) 공용 화면 머리: 다른 화면은 그대로

`ScreenHeader`의 변경은 상태 줄의 선택 속성 `wrap` 하나입니다. 이 속성이 있을 때만 `data-wrap`이 붙고, 새 CSS 규칙(`.screen-head-status[data-wrap] { white-space: normal; }`)도 그때만 적용됩니다. 이 속성을 넘기는 곳은 제작 화면의 "제작본이 게임보다 새로움" 상태와 할 일의 알림 화면뿐입니다. 다른 화면의 머리는 HTML과 CSS 모두 이전과 같습니다.

## (3) 할 일: 막힘이 아니라 알림

- **묶음과 문구.** 이 항목은 새 묶음 `notice`("알림")에 들어가고, `blockedReason`이 없어 "막힘"으로 표시되지 않습니다. 알림 묶음은 항목이 있을 때만 보이고, 알림 항목은 이유 문장과 "제작 화면 열기" 버튼만 보입니다.
- **숫자와 이동.** 상단 할 일 숫자(`reviewCount`), 게임 목록의 "확인할 것"(`orchestrator.reviewCount`), 에셋 목록의 확인 수(`overview.ts`), 다음 항목으로 옮기기(`nextReview`)는 모두 `review`만 셉니다. 알림이 이 숫자를 늘리지 않습니다.
- **알림이 사라지는 때.** 내보낸 파일이 게임 등록본과 같으면 알림이 생기지 않습니다(`keeps an unchanged export out of the notices…` 통과).

참고로, `roomUpdatePending`은 할 일을 다시 읽을 때마다 등록된 맵의 바닥 그림까지 바이트로 비교합니다. 큰 옆모습 맵(가로 수천 px)이 많으면 할 일 갱신이 느려질 수 있습니다. 지금 두 게임 규모에서는 문제가 아니라 세지 않았습니다.

## (4) `any`

커밋에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. 시험의 `as unknown as AgentOrchestrator`는 모의 객체용입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- vitest `map-registration-notice`, `room-editor`, `maker-maps`, `todo-review`, `assets-overview-list`, `maker-review-screens`, `codex-todo-keyboard` 98개 통과.
- `npx electron-vite build` 뒤 `map-registration-notice.spec.ts`, `room-editor.spec.ts`, `todo.spec.ts` 16개 통과.
- worktree는 고치지 않았고, `git status`는 깨끗했습니다.
