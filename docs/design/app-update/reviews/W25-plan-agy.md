틀린 곳 4, 빠진 것 7, 겹침 4, 줄일 것 4

기준: `docs/design/app-update/plan-wave25.md`(main `d71ac300`), `research/w25-next-step-run.md`, `research/w25-revert-cut.md`, `research/w25-failure-head.md`, 실제 코드(`app/src`, `tools/animate`).

## 1. 틀린 곳

1. **25-2 C2 — 봉인 사본 복사 + `recheck`로 "처음 상태"로 돌아온다는 전제** (`plan-wave25.md:54, 60, 76, 78`, `tools/animate/clip_pkg/review.py:398-421`)
   - `_seal_draft`(`review.py:406-421`)는 `draft.aseprite`만 `.sealed/`에 보관하고 `hand.json`은 보관하지 않습니다. C1(54줄)이 무기 요청에서 `hand.json`의 해당 컷을 덮어쓴 뒤 C2가 `.sealed/<sha>.aseprite`만 복원하면 `hand.json`은 수정 전 좌표로 남아 그림과 무기가 어긋납니다.
   - `recheck`(`review.py:398-403`)는 이전 `result.json`의 `open`을 이어받고 `verdict`를 무조건 `"draft"`로 씁니다. 따라서 C1 뒤 C2에서 같은 `recheck`를 돌리면 C1이 넣은 「n번을 수정 전 그림으로 되돌렸습니다…」 문구와 `draft` 판정이 남아 처음 결과(`ready`였던 경우 포함)로 돌아가지 않습니다.

2. **25-2 C3 — 「되돌리기 취소」가 「고치기 전으로」 자리를 써서 단추가 밀리지 않는다는 전제** (`plan-wave25.md:65, 78`, `app/src/renderer/assets/AnimationPanel.tsx:731-735`, `app/src/renderer/ui/layout.css:18`)
   - `AnimationPanel.tsx:734`의 「고치기 전으로」는 `{canRecheck && job.revertable && <Button>…</Button>}`로 조건부 렌더링돼 `review` 상태에서는 DOM에 없습니다.
   - 컷 되돌리기 직후 「되돌리기 취소」가 `.screen-head-actions`(`layout.css:18`)에 새로 생기면 「Aseprite로 열기」와 「재생·정지하며 확인함」이 왼쪽으로 밀립니다. E2E(78줄)가 「단추 위치 그대로」를 잴 때 머리 단추까지 포함하면 어긋납니다(무대·읽기 줄·프레임 줄만 고정).

3. **25-3 F1·글·시험 — 상세 `.screen-head-status`와 할 일 줄 글이 같다는 서술과 실험 문구 순서** (`plan-wave25.md:84, 98, 105`, `app/src/renderer/assets/maker/Progress.tsx:829-831, 863`, `app/src/renderer/ui/ScreenHeader.tsx:39`, `app/src/renderer/skills/experimentStatus.ts:28`)
   - `Progress.tsx:829-830, 863`은 `before_run`·`agent_turn`일 때 `rest` 뒤에 ` · 다음에 내가 할 일: …`를 붙이고, `ScreenHeader.tsx:39`는 앞에 `멈춤 · `을 붙입니다. 할 일 행의 `.todo-row-task`와 `title`에는 `멈춤` 접두사(별도 칩)와 `다음에 내가 할 일: …`가 없습니다. 105줄처럼 양쪽 텍스트가 완전히 같다고 검증하면 실패하며, 실패·멈춤 시 `Progress.tsx`가 `next`를 유지할지 뺄지도 정해야 합니다.
   - 98줄 표는 모든 화면을 `멈춤 · 실행 실패: <이유> · <다음 행동>` 순서로 적었지만, F3(`experimentStatus.ts:28`, `experiment-status.test.ts:21`)은 기존 `다음: 실행 · <이유>` 순서를 씁니다.

4. **25-3 F1 — `runReason`의 빈 문자열(`""`) 처리 누락과 `makeEntry`·`Progress`의 `succeeded` 차이** (`plan-wave25.md:83, 99-101`, `app/src/shared/agents.ts:249-254`, `app/src/main/maker/agentTarget.ts:182`, `app/tests/unit/maker-review-screens.test.ts:458-466`)
   - `shared/agents.ts:251-252`의 `runReason`은 `run.reason ?? '...'`만 쓰므로 `run.reason === ""`이면 `"실행 실패: "` 또는 `""`를 돌려줍니다. 빈 글 기본값(99–100줄)을 지키려면 `.trim()` 검사가 필요합니다.
   - `makeEntry`(`agentTarget.ts:182`)는 `run.state === 'succeeded'`에도 `runReason(run)`을 받아 `stopped`로 분류하는 반면, `Progress`는 `succeeded`를 `실행 기다림`으로 둬야 합니다(`maker-review-screens.test.ts:458-466`이 직접 검증). 공용 함수가 `failed`·`stopped`만 돌려주면 `makeEntry` 동작이 바뀌고, `succeeded`까지 돌려주면 `Progress`가 깨지므로 두 갈래를 명시적으로 구분해야 합니다.

## 2. 빠진 것

1. **25-1 N2·N3 — `canStartQueued`가 `todoOf`를 쓰면 `autoContinue`를 켠 뒤 손 대기가 탈락함** (`plan-wave25.md:33, 38-39`, `app/src/main/agents/orchestrator.ts:232, 273-285`)
   - 현재 `canStartQueued`는 `todoOf`의 `item.enqueueable`을 보는데, N1·N3은 `enqueueable` 표시를 `auto === false`일 때로 제한합니다.
   - 손으로 대기열에 넣은 뒤 설정에서 `autoContinue`를 켜면 `todoOf`에서 `enqueueable`이 꺼져 차례가 왔을 때 탈락합니다. N2의 어댑터 재확인 함수는 `autoContinue` 설정과 무관하게 결정·단계 일치만 판정해야 합니다.

2. **25-1 N2 — 준비 중 결정이 바뀌었을 때의 무실패 중단 경로와 결정 표식 전달** (`plan-wave25.md:33-34`, `app/src/main/agents/orchestrator.ts:151-163, 179-187`)
   - 현재 `startAgent`(`151, 158`)가 `wanted() === false`로 끝나면 `finishQueuedStart`(`181-185`)가 `manual === true`인 경우 실패 기록(`runner.recordFailure`)을 남겨 버립니다. 준비 중 결정 변경은 `STOPPED_BEFORE_START`처럼 실패를 기록하지 않는 별도 사유로 구분해야 합니다.
   - `161`·`184`줄이 쓰는 `lastDecision(target)`(`decisions.at(-1)`) 대신, N2가 확인한 미처리 결정 표식을 `runner.start`와 `recordFailure`에 넘겨야 합니다.

3. **25-2 C1 — `cli.py` 실패 처리에서 `restore-cut`을 제외하지 않으면 `status.json`이 `failed`로 덮임** (`plan-wave25.md:55-56`, `tools/animate/clip_pkg/cli.py:130-152`)
   - `cli.py:132, 143-150`은 `recheck`만 예외로 두고 다른 명령이 실패하면 `status(folder, "failed", ...)`나 `ScopeConflict` 기록을 남깁니다. `restore-cut`(및 취소 명령)을 `recheck`와 같이 예외 목록에 넣어야 거절·검사 실패 뒤에 `review` 상태가 유지됩니다.
   - 검사 실패 시 작업본 복구(55줄)에도 `draft.aseprite`와 함께 `hand.json` 복구가 빠져 있습니다.

4. **25-2 C1·C2 — 취소 경로(IPC·CLI)와 Aseprite 닫기 안내 문구 누락** (`plan-wave25.md:57, 60, 66`, `app/src/renderer/assets/AnimationPanel.tsx:755-760`)
   - C2 취소를 `clip.py` 하위 명령으로 둘지 앱 main에서 처리할지, IPC 채널을 몇 개 추가할지 정해져 있지 않습니다.
   - 57줄은 「Aseprite에 열어 둔 창은 저장하지 말고 닫으세요」 안내를 쓰라고 했지만 66줄의 완료 문구(「n번을 수정 전 그림으로 되돌렸습니다」)에는 빠져 있습니다. `AnimationPanel.tsx:759`처럼 완료 안내 뒤에 붙여야 합니다.

5. **25-2 C3 — 「n번 수정 전으로」 단추 노출 조건과 1·2자리 폭 고정** (`plan-wave25.md:64`, `app/src/renderer/assets/AnimationPanel.tsx:1029, 1039-1044`, `app/src/renderer/assets/animation.css:30-31`)
   - `AnimationPanel.tsx:1029`의 `comparing`은 `edited`·`published`·`stale`·`superseded`·`running`/`queued`에서도 `true`가 될 수 있습니다. 단추는 `comparing && job.state === 'review' && !job.stale && !job.superseded && !running && !queued`일 때만 보여야 합니다.
   - 부분 수정이 아닌 요청(`!job.spec.targetFrames`)에서는 `visibility: hidden` 자리를 아예 렌더하지 않아야 읽기 줄을 낭비하지 않습니다. 또 `3번 수정 전으로`와 `16번 수정 전으로` 사이의 폭 차이로 뒤 체크박스가 밀리지 않게 `min-width`와 `tabular-nums`를 잡아야 합니다.

6. **25-3 F1 — `AssetPage`에서의 `blockedReason`(막힘)과 `startFailed` 중복 방지** (`plan-wave25.md:83-85`, `app/src/renderer/assets/maker/Progress.tsx:336, 827, 863`, `app/src/renderer/assets/home/AssetPage.tsx:118`, `app/src/renderer/todo/TodoTab.tsx:493`)
   - `Progress`의 `blocked` prop은 `TodoTab.tsx:493`만 넘기고 `AssetPage.tsx:118`은 넘기지 않습니다. 에셋 화면에서도 막힘(`blocking.blockedReason`)과 시작 실패(`startFailed(blocking)`)에 `실행 실패:` 이유가 중복으로 붙지 않도록 `Progress` 내부에서 직접 제외해야 합니다.

7. **시험 범위 누락** (`plan-wave25.md:45-48, 75-78, 103-105`)
   - **25-1**: 손 대기에 넣은 뒤 `autoContinue`를 켰을 때 차례가 와도 탈락하지 않는 단위 시험, 그리고 결정이 바뀐 뒤 자동 경로(`continueAfterDecision`)가 들어오면 옛 손 대기를 빼고 새 자동 규칙을 적용하는 단위 시험.
   - **25-2**: `test_clip.py`에 ① 무기 요청에서 취소 뒤 `hand.json`까지 처음과 같은지, ② 거절·검사 실패 시 `status.json`이 `review`로 남는지, ③ `edited` 상태·고정 자세 충돌 거절 확인.
   - **25-3**: `agent-runner.spec.ts` 새 E2E(105줄)는 `Progress` 머리와 할 일 줄의 접두·접미 구성을 고려해 동일한 실패 이유 문자열이 양쪽에 표시되는지로 검증 기준을 맞춰야 합니다.

## 3. 겹침

1. **`app/src/main/maker/agentTarget.ts` (25-1 vs 25-3 — `makeEntry` 180–194줄 인접 충돌)**
   - 25-1은 189줄(`row.enqueueable`)을, 25-3은 182줄(`runProblem`)을 같은 블록 안에서 고칩니다. 두 묶음이 병렬 진행되므로 각자 판정 로직을 `makeEntry` 바깥 헬퍼로 빼고 `makeEntry` 안은 호출 한 줄씩만 바꾸게 경계를 정해야 합니다.
2. **`app/src/renderer/assets/maker/Progress.tsx` (25-1 N4 vs 25-3 F1)**
   - 25-1 N4가 `starting` 표시를 상태 줄에 추가하면 `331-345`줄과 `826-863`줄(`word`, `status`)을 25-3 F1과 동시에 건드립니다.
3. **`app/src/shared/agents.ts` (25-3 — 표 누락)**
   - `runReason`(`249-254`줄)의 빈 문자열 처리를 여기서 고치면 `agentTarget.ts`·`experimentStatus.ts`·`animation.ts`가 함께 영향을 받습니다.
4. **25-2 표 누락 파일 (`app/src/main/assets/ipc.ts`, `app/src/shared/types.ts`, `app/src/renderer/assets/animation.css`)**
   - 새 IPC 핸들러(`main/assets/ipc.ts`), `AnimationView` 취소 가능 상태(`shared/types.ts`), 읽기 줄 고정 자리 폭(`animation.css`)이 표(114–117줄)에서 빠져 있습니다.

## 4. 줄일 것

1. **25-1 N2 — 접수 때 기억할 스냅샷 최소화** (`plan-wave25.md:32-33`, `app/src/shared/maker/job.ts:78`)
   - 미처리 결정은 에셋당 한 건뿐이므로(`job.ts:78`) 결정의 5개 필드와 최근 실행 ID를 따로 다 복사해 대조하기보다, `{ decisionId, decisionAt, stepId, nextStepId }`만 기억하고 차례·시작 직전에 「같은 `waiting` 결정이 남아 있고 N1 후보 조건(`auto` 무시)을 여전히 만족하는가」만 확인하면 같은 안전성을 더 적은 코드로 얻습니다.
2. **25-1 N4 — `Progress.tsx`의 `agentWaiting('starting')` 배관은 실제 깜빡임이 없으면 생략** (`plan-wave25.md:43`, `app/src/main/agents/orchestrator.ts:129, 140-171`)
   - 중복 실행은 `orchestrator.ts:129`가 이미 막고 `starting` 구간도 짧습니다. E2E에서 눈에 띄는 「실행」 복귀가 재현되지 않으면 `Progress.tsx`를 건드리지 않아 25-3과의 병합 충돌도 피하는 편이 낫습니다.
3. **25-2 C2 — 취소 시 Aseprite `recheck` 재실행 대신 되돌리기 직전 스냅샷 복원** (`plan-wave25.md:60`, `app/src/main/assets/animation.ts:632-655`)
   - C1이 `draft.aseprite`를 덮기 직전에 이미 검증된 `(draft.aseprite, sheet.png, result.json, hand.json)` 스냅샷을 보관하고, C2 취소는 현재 작업본 해시가 C1 결과와 같을 때 그 파일들을 원자적으로 되돌려 놓으면 Aseprite를 다시 돌리지 않고도 즉시 `hand.json`·`verdict`·`open`까지 100% 처음 상태로 돌아갑니다(1절 1번 문제도 한 번에 해소).
4. **25-2 C1 — `restore_frames.lua`는 평면 이미지 레이어만 지원** (`w25-revert-cut.md:33-36`, `plan-wave25.md:53, 56`)
   - 중첩 그룹 레이어까지 일반화하지 말고 `clip.py` 작업본의 최상위 이미지 레이어(`body`, `fx.*` 등) 이름 목록이 같을 때만 옮기고, 그룹 레이어나 목록 불일치는 모두 「다시 요청하세요」로 거절하는 선에서 멈추는 편이 방침에 맞습니다.
