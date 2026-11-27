P1 0건, P2 0건, P3 1건

리뷰 1(claude-a-2, Opus) · Wave 4 실제 확인 결함 수정 · 브랜치 `app/w4-fix`, 커밋 637c5b2(main에서 시작). 범위는 셋입니다. (1) 다섯 건이 맞게 고쳐졌는지, (2) 특히 1번이 다시 넣기 막음(게임 파일 덮어쓰기 방지)을 약하게 만들지 않았는지와 2번이 도는 실행과 끝난 실행을 잘못 보는 경우, (3) `any`.

## (1) 다섯 건: 모두 고쳐짐

| 건 | 확인 |
|---|---|
| 1 · 넣은 맵의 02 다시 요청과 05 실행이 막힘 | `agentTarget.ts`가 등록 흔적이 있어도 제작 단계를 읽습니다. 그래서 02 다시 요청, 02 확정, 05 실행이 열립니다. 단계가 끝난 등록 방만 등록 카드로 돌립니다(`registeredRoom` → `registeredEntry`) |
| 2 · 02 확정 뒤 05가 "에이전트 작업 중"에 머묾 | `makerAgentLiveness`(`stages.ts`)가 `status.json` 시각 대신 지금 `running`인 단계의 `startedAt`을 앱 실행의 종료 시각과 비교합니다. 사람의 결정이 `status.json`만 바꾼 경우는 끝난 실행으로 봅니다. 02 확정이 05를 준비만 하고 멈춘 상태(`mapPlacementPending`)는 유예 시간 동안 작업 중으로 보지 않습니다. 제작 화면(`Progress`)과 할 일(`agentTarget`)이 같은 함수를 씁니다 |
| 3 · 02 다시 요청 직후 머리글이 "확정됨"이고 "실행"이 없음 | 지금 02가 에이전트 차례면 다른 탭과 같은 머리글과 "실행"을 보입니다. `maker-review-screens` 새 시험 통과 |
| 4 · 넣은 새 방이 할 일 "멈춘 것"에 들어감 | 등록을 마치고 남은 단계가 없는 방은 할 일 항목을 만들지 않습니다. `room-editor` 시험과 E2E 통과 |
| 5 · 새 방 크기가 늘 16×16 | "이 방으로 새 방"이 원본 방의 칸 수를 기본값으로 씁니다. `new-room-form` 새 시험 통과 |

## (2) 위험 두 곳

**1번이 다시 넣기 막음을 약하게 만들었나 → 아님.** 등록 경로의 쓰기 전 거절(`transfer.ts`의 `hasRoomRegistration`)은 이 커밋에서 바뀌지 않았습니다. 새로 열린 02 다시 요청, 02 확정, 05 실행은 제작 폴더의 파일만 씁니다(`pixel.py`, `map_terrain.py`, `map.py`). 마지막 "확정하고 게임에 넣기"는 같은 거절을 지나, 게임 파일은 그대로이고 이유 문장이 나옵니다. `room-editor` 단위 시험(게임 폴더 전체 파일 해시 비교)도 통과합니다.

**2번의 판정 → 잘못 보는 경우를 찾지 못함.**
- 앱이 띄운 실행이 실제로 도는 동안은 실행 기록의 `state === 'running'`이 `alive`를 주므로, 이 변경으로 끝난 것으로 보이지 않습니다.
- 실행이 끝났고 `running` 단계가 없으면 `gone`입니다. 수정 전에 02 확정이 `status.json`을 새로 써서 "작업 중"으로 보이던 경우가 이것입니다.
- 실행이 끝난 뒤 새로 시작된 단계(`startedAt`이 종료보다 늦음)는 따로 띄운 수동 실행으로 보고 `null`을 줍니다. 이때는 기존처럼 하트비트 유예로 판단합니다. `status.py start`가 단계를 시작할 때마다 `startedAt`을 새로 적으므로 이 구분이 성립합니다.
- 자동 이어 실행은 `wantsAgent`가 `mapPlacementPending`일 때도 한 번 시작합니다. 실행이 끝난 뒤 다시 돌릴지 정하는 `isStillAgentTurn`은 미처리 결정만 보므로, 실패한 실행이 되풀이되지 않습니다.
- 애니메이션(`animation.ts`)은 여전히 `status.json` 시각을 쓰지만 이 커밋의 범위 밖입니다.

## P3-1 · 넣은 맵을 고쳐 확정했는데 다시 넣지 못한 사실이 할 일과 목록에 남지 않습니다

[agentTarget.ts `registeredEntry`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/maker/agentTarget.ts) · 이번 변경 · 코드로 확인

1번으로 넣은 맵의 02와 05를 다시 할 수 있게 됐습니다. 그런데 05를 확정하면 "확정하고 게임에 넣기"가 리드 결정대로 거절되고, 그 뒤 단계가 끝난 등록 방은 할 일 항목 없이 등록 카드로만 남습니다. 게임에는 옛 그림이 있고 제작 쪽은 새 결과인데, 이 차이는 그 맵의 제작 화면을 다시 열 때만 보입니다(마지막 확정 뒤 "게임에 넣기" 거절 문구). 데이터 문제는 아니지만, 사용자가 고친 방이 게임에 들어갔다고 잘못 알 수 있습니다.

**고칠 방향.** 제작 쪽 결과가 게임 등록본과 다르면 등록 카드에 "제작본이 게임보다 새로움 · 다시 넣기는 아직 지원하지 않음"처럼 글자로 표시하세요. 다시 넣기를 지원할 때 없애면 됩니다.

## (3) `any`

커밋에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- vitest `maker-maps`, `room-editor`, `maker-review-screens`, `new-room-form`, `maker-stages`, `assets-overview-list`, `todo-review`, `codex-agent-recovery`, `agent-queue` 127개 통과.
- `npx electron-vite build` 뒤 `room-editor.spec.ts` 6개, `maker.spec.ts`의 재질·타일셋·프롭·맵 18개, `todo.spec.ts` 9개 통과.
- worktree는 고치지 않았고, `git status`는 깨끗했습니다.
