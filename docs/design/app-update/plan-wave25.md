# Wave 25 계획: 제작 다음 단계 한 번에 실행, 바뀐 컷 되돌리기, 실패 이유를 화면 머리에도

2026-12-04 · 리드·계획 claude-b. 사용자가 Wave 24 보고의 다음 후보 셋을 모두 골랐습니다("a,b,c ㄱㄱ"). 방침은 그대로입니다: "완벽 말고 어느 정도까지만, UI/UX와 제작 흐름 개선에 집중". 그림 품질과 검사 기준은 올리지 않습니다.

재료는 조사 셋입니다. 파일:줄은 조사에 있고, 이 계획은 무엇을 어디까지 할지만 정합니다. agy 검증(`reviews/W25-plan-agy.md`: 틀린 곳 4, 빠진 것 7, 겹침 4, 줄일 것 4)을 모두 반영한 판입니다. 줄인 것: 25-1 접수 기억 값(결정 ID·시각·단계·다음 단계만), 25-1 `starting` 화면 배관(깜빡임이 보일 때만), 25-2 취소(다시 검사 대신 스냅샷 복원), 25-2 레이어(최상위 이미지 레이어만).
- `research/w25-next-step-run.md` (codex-a): 제작 다음 단계 후보, 접수와 시작 사이 확인, 자동 실행과의 관계
- `research/w25-revert-cut.md` (claude-a): 컷 되돌리기 도구 길, 손수정 보존과 취소, 되돌린 뒤 검토 상태, 단추 자리
- `research/w25-failure-head.md` (codex-b): 할 일 글과 상세 머리 글을 만드는 곳, 맞출 범위, 실패·멈춤 글

## 팀과 흐름

세 묶음을 동시에 만듭니다(2026-12-04 사용자: "claude-a, b도 잘 써줘", "병렬로 진행 안되는 건가?"). 최종 리뷰는 그 묶음을 만들지 않은 사람 가운데 먼저 일이 끝난 사람이 맡습니다. 묶음마다 구현 → 최종 리뷰 → 리드 사본 앱 확인 → main 순서입니다. 남은 작은 흠은 `followups.md`로 넘깁니다. 모든 묶음이 끝난 뒤 리드가 `npm run test:all`을 한 번 돌립니다.

| 묶음 | 담당 · 작업 폴더 · 브랜치(main에서 새로) | 내용 |
| --- | --- | --- |
| 25-1 제작 다음 단계도 할 일에서 한 번에 | codex-a · `~/agent-lab/game-workbench-w14-a` · `app/w25-1` | N1–N4 |
| 25-2 바뀐 컷 하나만 수정 전으로 | claude-a · `~/agent-lab/game-workbench-w13-c` · `app/w25-2` | C1–C4 |
| 25-3 실패 이유를 에셋 화면 머리에도 | codex-b · `~/agent-lab/game-workbench-w13-a` · `app/w25-3` | F1–F3 |

## 25-1 제작 다음 단계도 할 일에서 한 번에 (codex-a)

### N1 후보
- Wave 24의 첫 실행 후보(동작, 제작 첫 실행, 실험)는 그대로 둡니다.
- 더하는 것은 **자동 이어서 실행이 꺼져 있을 때**, 미처리 결정이 있는 제작 `agent_turn` 두 경우뿐입니다.
  - 후보를 고른 결정(`pick`)이 처리 전.
  - 마지막 단계 전의 중간 확정(`confirm`)이 처리 전이고 `confirmCheckRefusal`을 통과.
- 두 경우 모두 그 결정 바로 다음 단계가 `pending`이고 시작 기록이 없으며, 현재 결정 뒤 앱 실행 기록이 없어야 합니다(`runSinceDecision(lastRun, decision) === null`). 앞 단계의 정상 실행 기록은 괜찮습니다.
- 다음 단계는 `stage.step` 하나로 추정하지 않고 `job.steps`의 `waiting` 단계와 바로 뒤 단계로 찾습니다.
- 빼는 것: 현재 결정에 대한 실패·멈춤·시작 실패, 이미 시작한 단계, 실패한 02를 다른 후보로 다시 돌리기, 검토 중, 마지막 확정 뒤 등록, 읽기 오류, 오래된 입력, 등록·배치 복구, 다시 요청·수정·뼈대 고치기, 맵 05 배치, 미처리 결정 없는 `agent_turn`. 이것들은 개별 「실행」으로 둡니다.

### N2 접수와 시작 사이 확인
- 대기열에 넣을 때 main 안에서 `{ decisionId, decisionAt, stepId, nextStepId }`만 기억합니다(미처리 결정은 에셋당 한 건). IPC 인자는 늘리지 않습니다. 기준은 화면에 목록을 보인 때가 아니라 main이 접수를 받은 때입니다.
- 차례가 왔을 때와 `runner.start` 직전에 같은 함수로 다시 봅니다: 같은 `waiting` 결정이 남아 있고 N1 후보 조건을 여전히 만족하는지. 이 함수는 자동 실행 설정을 보지 않습니다. 지금 `canStartQueued`가 보는 할 일의 `enqueueable`은 자동이 꺼졌을 때만 켜지므로, 손 대기 뒤 자동을 켜면 탈락합니다. 제작 손 대기는 이 함수로 판정합니다. 다르면 실패 기록 없이 대기열에서 빼고 다음 차례로 넘어갑니다. 판정은 제작 모듈의 `AgentTargetAdapter` 쪽에 둡니다.
- 시작 직전 확인에서는 그 항목 자신의 `starting` 표시를 후보 판정에서 뺍니다. 준비 중 결정이 바뀌면 `STOPPED_BEFORE_START`처럼 실패를 기록하지 않는 별도 사유로 끝냅니다(지금 `finishQueuedStart`는 손 대기의 `wanted() === false`를 실패로 기록함). 실행 기록과 실패 기록에는 `lastDecision(target)`(파일 끝 결정) 대신 N2가 확인한 미처리 결정 표식을 넘깁니다. 실행 준비에 실패하면 결정이 그대로일 때만 그 결정에 실패 이유를 남깁니다.
- 프로세스가 시작된 뒤 바깥에서 파일을 고치는 경우는 이번 범위 밖입니다.

### N3 자동 실행과의 관계
- 자동 이어서 실행이 켜져 있으면 지금처럼 `continueAfterDecision`이 시작하거나 대기열에 넣습니다. 새 후보는 자동이 꺼졌을 때의 후보 표시와 접수에서만 생깁니다.
- 이미 손으로 넣은 항목은 설정을 바꿔도 남고, 차례가 오면 N2로 다시 판정합니다. 같은 에셋에 새 결정이 생겨 자동 경로가 불리면, 손 대기의 결정이 맞을 때만 같은 대기로 보고 아니면 그 항목을 빼고 자동 규칙을 적용합니다.

### N4 화면
- 새 화면은 없습니다. 「실행 기다림 n건 모두 실행」 건수만 늘고, 대기와 실행은 24-1의 「대기 n번째」, 「작업 중」을 씁니다.
- 제작 상세에서 대기열에서 빠져 실행 기록이 생기기 전에 「실행」이 잠깐 돌아오는지 E2E로 확인합니다. 중복 실행은 이미 `orchestrator`가 막으므로, 눈에 띄게 돌아올 때만 `Progress.tsx`에서 「실행」을 막습니다. 아니면 `Progress.tsx`를 건드리지 않고 노트에 적습니다(25-3과 겹침을 피함).

### 시험
- 단위 `todo-review.test.ts`: 고르기, 중간 확정, 마지막 단계로 들어가기, 오래된 정상 실행 기록은 후보. 현재 결정의 실행 기록, 실패한 02 다시 고르기, 마지막 확정 뒤 등록 대기, 자동 켜짐, 이미 대기·준비 중은 후보 아님.
- 단위 `agent-queue.test.ts`: 대기 중 결정만 바뀌면 새 결정으로 실행하지 않음, 준비 중 바뀌면 실패 기록 없이 다음 대상 시작, 손 대기 뒤 자동을 켜도 차례가 오면 탈락하지 않고 한 번만 시작, 결정이 바뀐 뒤 `continueAfterDecision`이 들어오면 옛 손 대기를 빼고 자동 규칙 적용, 동시 3건.
- E2E `todo.spec.ts`, `assets.spec.ts`: 가짜 실행기로 자리를 채운 뒤 고르기와 확정을 마친 제작 두 건을 할 일에서 한 번에 넣기. 단추 건수, 대기 순서, 상세 머리, 「실행」 숨김, 자리가 나면 시작.

## 25-2 바뀐 컷 하나만 수정 전으로 (claude-a)

### C1 되돌리기 명령
- `clip.py restore-cut <요청 폴더> <컷 번호>`를 더합니다. 새 `restore_frames.lua`로 그 요청의 보존 사본(`.baseline/draft.aseprite`)에서 그 컷의 모든 이미지 레이어 셀을 작업본(`draft.aseprite`)으로 옮깁니다. `fx.<이름>` 레이어 때문에 `patch_frames.lua`는 쓰지 않습니다. 프레임 시간은 건드리지 않습니다.
- 무기를 든 요청이면 보존 사본의 `hand.json`에서 같은 컷도 옮깁니다.
- 옮기기 직전에 지금 검사를 통과한 `draft.aseprite`, `sheet.png`, `result.json`, (있으면) `hand.json`을 요청 폴더 안 스냅샷으로 보관합니다. 옮긴 뒤 바로 지금의 `recheck`와 같은 검사를 돌립니다. 검사가 실패하면 스냅샷으로 작업본과 `hand.json`을 되돌리기 전으로 돌려놓고 실패 글을 돌려줍니다. 결과 `result.json`에 `restoredCut: { frame, fromAsepriteSha256 }`을 남깁니다.
- `restore_frames.lua`는 최상위 이미지 레이어(`body`, `fx.*` 등)만 다룹니다. 그룹 레이어가 있거나, 캔버스·색 모드·프레임 수·레이어 이름 목록이 보존 사본과 다르면 「다시 요청하세요」로 거절합니다.
- 다른 거절: 요청 상태가 `review`가 아님(`edited` 포함), 에이전트 작업·대기 중, 다시 검사 중, 그 컷이 `revision.redrawn`에 없음, 보존 사본 해시가 `previous.json`과 다름.
- `cli.py`의 실패 처리에서 `restore-cut`(취소 포함)을 `recheck`처럼 예외로 둡니다. 거절이나 검사 실패 뒤에도 `status.json`은 `review`로 남아야 합니다.
- 앱은 지금 `recheck`를 부르는 길(`main/assets/ipc.ts`의 `execFile`)과 같은 방식으로 부르고, 같은 막음을 씁니다. IPC는 채널 하나(`{ frame }` 또는 `{ undo: true }`)로 둡니다.

### C2 한 번 취소
- 취소는 C1의 스냅샷(`draft.aseprite`, `sheet.png`, `result.json`, `hand.json`)을 한꺼번에 되돌려 놓습니다. Aseprite도 다시 검사도 돌리지 않으므로 판정, 남은 문제, `hand.json`까지 처음과 같아집니다(`.sealed`는 `hand.json`을 담지 않고, `recheck`는 판정을 늘 `draft`로 써서 쓰지 않음). `clip.py restore-cut <폴더> --undo`로 둡니다.
- `restoredCut`이 있고 스냅샷이 있으며, 지금 작업본 해시가 되돌린 뒤 검사의 `asepriteSha256`과 같을 때만 취소할 수 있습니다. 다음 다시 검사나 새 요청이 생기면 스냅샷을 지우고 취소는 사라집니다.

### C3 화면
- 읽기 줄의 「고칠 곳 표시」 옆에 고정 자리 하나를 둡니다. 부분 수정 요청(`job.spec.targetFrames`)일 때만 이 자리를 그리고, 아니면 자리도 그리지 않습니다. 자리는 `min-width`와 `tabular-nums`로 「3번」과 「16번」의 폭 차이가 뒤 체크박스를 밀지 않게 합니다. 확인 창은 없습니다.
- 자리에 보이는 것: 비교 중이고 `job.state === 'review' && !job.stale && !job.superseded`이며 실행·대기 중이 아니면 「n번 수정 전으로」, 그렇지 않고 취소할 수 있으면 「되돌리기 취소」, 둘 다 아니면 `visibility: hidden`. 머리 단추 줄에는 아무것도 더하지 않습니다(`review`에서는 「고치기 전으로」가 그려지지 않아 새 단추가 머리 단추를 밉니다).
- 진행과 결과는 기존 「고친 그림 검사」 상태 줄에 글로 씁니다: 「n번을 수정 전 그림으로 되돌리고 검사하고 있습니다…」 → 「n번을 수정 전 그림으로 되돌렸습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.」 도는 동안 단추는 꺼지고 같은 글을 `title`에 둡니다.
- 되돌린 뒤 그 컷은 `redrawn`에서 빠지므로 「바뀜」 글과 비교 무대가 사라지고 요약 줄 숫자가 바뀝니다. 무대와 프레임 줄 위치는 그대로여야 합니다.

### C4 남은 문제 글
- 앱이 되돌린 경우 남은 문제에 일반 재생 확인 안내 대신 「n번을 수정 전 그림으로 되돌렸습니다. 재생해서 확인하세요.」를 씁니다. 판정은 지금 `recheck`처럼 `draft`이고, 사람 확인 기록은 시트가 바뀌어 오래된 기록이 됩니다. 게임에 넣기는 됩니다.

### 넘기는 것
- 컷 시간 되돌리기, 여러 컷 한 번에, 레이어 목록이 다를 때 맞춰 옮기기, `import.json` 출처 기록 고치기.

### 시험
- Python `tools/animate/test_clip.py`(실제 Aseprite): 그 컷만 보존 사본과 같고 다른 컷과 시간은 그대로, `fx` 레이어가 두 번 그려지지 않음, 무기 요청의 `hand.json`, `redrawn`에서 빠짐, 거절 경우들(`edited`, 그룹 레이어, 레이어 목록 다름), 거절과 검사 실패 뒤 `status.json`이 `review`, 검사 실패 때 작업본과 `hand.json` 원래대로, 취소하면 `result.json`과 `hand.json`까지 처음과 같음.
- 단위 `animation.test.ts`: 「되돌리기 취소」를 보일지 정하는 읽기.
- E2E `animation.spec.ts` 실제 Aseprite 부분 수정 사례(511행): 「3번 수정 전으로」 → 상태 글, 3번 「바뀜」이 빠지고 요약이 「6번을 새로 그림 · 나머지 15컷은 그대로」, 무대·읽기 줄·프레임 줄과 머리 단추 위치 그대로, 「되돌리기 취소」로 처음 상태. 뒤 단계가 이어지도록 끝에 취소해 둡니다.

## 25-3 실패 이유를 에셋 화면 머리에도 (codex-b)

### F1 제작
- `runSinceDecision` 뒤의 종료 이유 판단(현재 결정 뒤 실행이 끝났는지, 진척이 있으면 빼는 조건, 완료 시각 계산 포함)을 공용 함수 하나로 옮겨 할 일의 `makeEntry`와 상세의 `Progress`가 함께 씁니다. 렌더러도 쓰므로 `shared/maker/` 아래 새 파일에 둡니다. 함수는 끝난 종류(`failed`, `stopped`, `succeeded`)와 이유를 함께 돌려줍니다. `makeEntry`는 지금처럼 `succeeded`(단계 완료 없이 끝난 실행)도 멈춤으로 보고, `Progress`는 `failed`·`stopped`만 씁니다(`succeeded`는 지금처럼 「실행 기다림」, `maker-review-screens.test.ts`가 확인함). `makeEntry` 안은 호출 한 줄만 바꿉니다(25-1과 겹침).
- 대상은 `before_run`과 `agent_turn`에서의 실패나 멈춤뿐입니다. 이때 상세 머리는 상태 칸에 「멈춤」, 글에 `이유 · 기존 stageTask`를 씁니다. 머리에 붙던 ` · 다음에 내가 할 일: …`은 그대로 둡니다. 할 일 줄은 칩과 글 구성이 머리와 다르므로, 두 곳은 같은 이유 글(「실행 실패: …」)을 담는지로 맞춥니다.
- `Progress`는 막힘(`blockedReason`)과 시작 실패(`startFailed`)를 안에서 직접 빼고 지금 글을 둡니다. 에셋 화면(`AssetPage`)은 `blocked`를 넘기지 않으므로 넘겨받은 값에 기대지 않습니다.
- 새 결정 뒤의 옛 실패, 대기·재실행 중, 단계 검사 실패, 기록 오류, 등록 복구는 지금 글을 그대로 둡니다.

### F2 동작
- 상태 파일은 작업 중이고 앱 실행이 끝난 경우, 할 일은 `job.message`를 그대로 한 번만 씁니다. `jobState`의 그 갈래에서 내부 `AnimationTodoRow`에 다음 행동이 이미 들어 있다는 표시를 넘기고, 할 일은 `stopped()` 대신 그 글을 씁니다. 지금의 문장 비교 분기는 이 표시로 바꿉니다. 내부 표시는 IPC로 내보내지 않습니다.
- 등록 에셋 머리에서 「실행 실패」라는 말이 두 번 나올 수 있는 것은 이번에 고치지 않습니다.

### F3 실험
- `experimentStatus`에서 대기열을 확인한 뒤, `waiting`인데 현재 시도의 실행이 `failed`·`stopped`로 끝났으면 `working`일 때 쓰는 종료 이유 표시를 그 순서(「다음: 실행 · <이유>」) 그대로 씁니다. `runEnded` 자체는 넓히지 않습니다(단추와 옆 패널 판단이 따라 바뀌므로).

### 글

| 실행 기록 | 머리와 할 일 글 |
| --- | --- |
| 실패, 이유 있음 | 제작·동작: 「멈춤」 + 「실행 실패: <이유> · <그 화면의 다음 행동>」. 실험은 지금 순서 「다음: 실행 · 실행 실패: <이유>」 |
| 실패, 이유 없음(빈 글 포함) | 이유 자리에 「이유가 기록되지 않았습니다」. `shared/agents.ts`의 `runReason`이 빈 글과 공백도 `null`처럼 다루게 `.trim()` 검사를 더합니다 |
| 사용자가 멈춤 | 기록의 이유(「사용자가 멈췄습니다」), 이유가 없으면 「실행을 멈췄습니다」. 동작의 「멈췄습니다. 「실행」을 누르면 이어서 만듭니다.」는 그대로. 신호 이름이 아니라 기록된 상태로 구분 |
| 실행 기록 없음, 성공 뒤 다음 단계 대기 | 지금 글 그대로(`runReason`이 성공에도 글을 돌려주니 성공을 실패로 보이지 않게) |

### 시험
- 단위: `maker-review-screens.test.ts`의 머리 검사에 실패 이유 있음·없음, 멈춤, 새 결정 뒤 옛 실패. `codex-last-todo-boundaries.test.ts`, `maker-stages.test.ts`의 대기·응답 없음 글. `animation.test.ts`의 앱 실행 실패와 남은 `working` 파일에서 `job.message`와 할 일 글이 같고 다음 행동이 한 번. `experiment-status.test.ts`, `codex-todo-list.test.ts`의 `waiting`+실패와 진짜 실행 전.
- E2E: `agent-runner.spec.ts`의 가짜 에이전트로 새 요청 첫 실행이 상태 파일을 쓰기 전에 실패 → 상세 머리 상태 칸이 「멈춤」이고, 머리 글과 할 일 줄 글(`title` 포함)이 같은 「실행 실패: …」 이유를 담음. 에셋 탭에서 연 상세도 같음. 같은 파일의 사용자 멈춤과 도구 막힘 사례.

## 묶음 사이에 겹치는 파일

| 파일 | 25-1 | 25-2 | 25-3 |
| --- | --- | --- | --- |
| `main/maker/agentTarget.ts` | 후보 판정과 다시 확인 함수는 `makeEntry` 밖 새 함수로, `makeEntry` 안은 `row.enqueueable` 줄만 | | 종료 이유 판단은 새 공용 파일로, `makeEntry` 안은 `runProblem` 줄만 |
| `renderer/assets/maker/Progress.tsx` | 깜빡임이 보일 때만 「실행」 막기 | | 머리 상태 글, 막힘·시작 실패 제외 |
| `shared/agents.ts` | | | `runReason` 빈 글 처리 |
| `main/agents/orchestrator.ts` | 접수 기억, 차례·시작 직전 확인 | | |
| `main/assets/animation.ts` | | `restoredCut` 읽기, 되돌리기·취소 IPC 처리 | `jobState`의 작업 중 갈래와 내부 표시 |
| `main/assets/animationTarget.ts`, `main/todoItems.ts` | | | F2 |
| `renderer/assets/AnimationPanel.tsx`, `renderer/assets/animation.css` | | C3 | |
| `main/assets/ipc.ts`, `shared/types.ts` | | 새 IPC 처리, `AnimationView`의 취소 가능 상태 | |
| `shared/ipc.ts`, `shared/contracts/api.ts`, `preload/index.ts` | | 새 채널 줄만 | |
| `tests/unit/animation.test.ts`, `tests/e2e/animation.spec.ts` | | 새 시험 | 새 시험(F2) |
| `tests/e2e/todo.spec.ts`, `assets.spec.ts` | 새 시험 | | 기대 글이 바뀌면 그 줄만 |

표의 구역만 고칩니다. 25-1과 25-3이 같은 파일(`agentTarget.ts`, `Progress.tsx`)을 고치므로, 25-3은 공용 함수를 새 파일에 두고 기존 함수 안은 호출 한 줄로 바꿉니다. 뒤에 합치는 쪽이 main 위로 맞춥니다.

## 공통 규칙

- 화면이 재생, 선택, 펼치기, 실행, 읽기 때문에 움직이면 안 됩니다. 상태는 글로 나타냅니다.
- 원본 게임은 건드리지 않습니다. 확인은 `.wb-overnight/` 사본에서만 합니다.
- **바뀐 화면 글을 찾는 시험(24-1 교훈).** 화면 글을 바꾸면 보고 전에 옛 글로 `app/tests/{unit,e2e}`를 `rg`로 찾고, 걸린 시험 파일은 계획의 시험 목록에 없어도 파일 전체를 돌립니다. 25-3 조사의 `rg` 두 줄을 출발점으로 씁니다.
- 드문 경우를 쫓지 않습니다. 찾으면 노트에 적고 넘깁니다.
- 노트: `notes/W25-1.md`, `W25-2.md`, `W25-3.md`. 항목마다 커밋, push 없음. 보고 전에 `npm run typecheck`와 `tests/unit/architecture-cycles.test.ts`.

## 넘기는 것

- 자동 실행이 켜져 있을 때 기다리는 제작을 「모두 실행」에 넣기.
- 다시 요청·수정·뼈대 고치기 뒤의 제작 실행을 한 번에 넣기.
- 컷 시간 되돌리기, 여러 컷 한 번에 되돌리기.
- 등록 에셋 동작 머리의 「실행 실패」 반복.
