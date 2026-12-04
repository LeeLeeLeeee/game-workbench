틀린 곳 4, 빠진 것 6, 겹침 3, 줄일 것 3

# Wave 23 계획 검증

대상: `docs/design/app-update/plan-wave23.md` (`main` `69eed05c`) 및 근거 조사 `research/w23-changed.md`, `research/w23-queue.md`, `research/w23-reflect.md`.

## 1. 틀린 곳

1. **23-2 (Q4): 대기 중 「대기 취소」 자리와 `AgentHandoff`의 옆 패널 「실행」 단추** (`plan-wave23.md:80`, `research/w23-queue.md:95`)
   - 계획은 "요청 화면 머리는 대기열에 있는 동안 「실행」 대신 「대기 취소」를 둡니다(제작과 스킬 화면과 같음)"라고 적었다.
   - 실제 제작 화면(`app/src/renderer/assets/maker/Progress.tsx:355-360, 369, 1144`)과 스킬 화면(`app/src/renderer/skills/RefinePanel.tsx:100-110, 271`)은 머리가 아니라 **옆 패널**에 대기 문구와 「대기 취소」를 두고, 머리에서는 「실행」(`runInHead`)만 숨긴다.
   - 더 큰 문제는 `AnimationPanel.tsx:621-623`의 `handoff`가 `<AgentHandoff startInHead={runInHead} ... />`를 넘긴다는 점이다. `app/src/renderer/ui/AgentHandoff.tsx:174`는 `!startInHead`이면 옆 패널에 자체 「실행」 단추를 그린다. 대기 중에 머리에서 `runInHead`만 끄고 「대기 취소」를 두면 옆 패널에 「실행」 단추가 되살아나 대기열을 건너뛸 수 있다. 제작 화면처럼 대기 중에는 `handoff`를 대기 안내·취소로 바꾸거나 `AgentHandoff`의 실행 단추를 막아야 한다.

2. **23-4 (P3): `poses.py`의 `run` 재사용 줄 범위와 `except` 덮어쓰기** (`research/w23-reflect.md:37`, `plan-wave23.md:108-109`)
   - 조사는 "`run`의 `157-216`을 `require_pose_step`과 `begin` 없이 부르는 갈래를 만듭니다"라고 적었지만, `item, length, span` 로드·`frames` 생성·`review/<자세>-grid.png`/`review/<자세>.png` 저장·좌표 그림 `outputs` 추가는 모두 `tools/make/poses.py:146-152`에 있다. `157-216`만 떼어 내면 39행과 계획 109행이 요구한 review 그림이 갱신되지 않고 `outputs`에서도 빠진다.
   - 또 `poses.py:219-223`의 `except` 블록은 예외가 나면 `record_checks(d, STEP, "failed", [], outputs, ...)`로 `status.json`을 `failed`로 덮어쓴다. 반영 갈래는 `require_pose_step`·`begin`뿐 아니라 이 `except` 경로까지 분리해야 오류 시 기존 확인 대기 상태가 보존된다.

3. **23-4 (P4): `makerReflectAseprite` 06 분기의 거절 문구** (`research/w23-reflect.md:51`, `plan-wave23.md:112`)
   - 조사는 `app/src/main/maker/ipc.ts:573-582` 확인 분기를 넓혀 06을 받는다고 적었지만, `ipc.ts:579`의 거절 문구가 `'현재 방향 그림 확인에서만 Aseprite 저장을 반영할 수 있습니다.'`로 07에 고정돼 있다. 같은 분기를 그대로 쓰면 06에서 잘못된 단계 문구가 나온다.

4. **23-1 (C2): `exportLiveDraft` 시그니처 누락과 `inherited` 표현의 모호함** (`research/w23-changed.md:46-52`, `plan-wave23.md:38`)
   - 현재 `exportLiveDraft(dir, spec)`(`app/src/main/assets/animation.ts:1295, 1325`)는 `game`을 받지 않아 `preservedDraft(game, dir)`(`animation.ts:1239`)를 부를 수 없다. `getAnimationLiveFrames`에서 `game`을 내려 주어야 한다.
   - 또 계획 38행의 "작업본 sha가 보존 사본 sha와 같으면(`inherited`) 내보내지 않고 `changed: []`입니다"는 작업본 내보내기까지 건너뛰는 것처럼 읽힌다. 작업본은 무대에 그림을 그리려고 여전히 내보내야 하며, 보존 사본만 따로 내보내지 않는다는 뜻으로 분명히 적어야 한다.

## 2. 빠진 것

1. **23-4 (P2–P3): `poses.py --reflect-aseprite`의 종료 코드 0 처리와 `np.asarray` 복사** (`tools/make/poses.py:200, 277`, `tools/make/directions.py:447-450`, `app/src/main/maker/ipc.ts:589-593`)
   - `app/src/main/maker/ipc.ts:592`는 스크립트 종료 코드가 0이 아니면 `reject(new Error(stderr || stdout))`로 처리한다. 그래서 07은 `directions.py:447-450`에서 검사가 실패해도 `sys.exit(0)`으로 끝낸다.
   - 계획과 조사에 06 반영 명령의 종료 코드 처리가 빠져 있다. `poses.py:277`처럼 `sys.exit(reflect(...))`를 쓰면, 손수정 반영 뒤 검사(팔레트, 끝점 등)가 실패할 때 `1`로 끝나면서 `{"checks": [...]}` JSON이 화면 에러 줄에 그대로 노출된다.
   - 투명 칸 맞추기(`a[a[..., 3] == 0] = 0`)도 기존 `poses.py:200`의 `np.asarray(flat)`는 읽기 전용 배열을 돌려줄 수 있으므로 `np.array(flat, copy=True)`를 써야 안전하다.

2. **23-4 (P5): 일반 `poses.run` 손수정 보호 가드 위치와 `--outline-accept`** (`tools/make/poses.py:90-145, 219-223`, `plan-wave23.md:117`)
   - 보통 `run`의 `export.json` 해시 비교를 `begin()`(`status.start`) 뒤나 `try:` 안에 넣으면 `status.Stop`이 `219행`의 `except`에 잡혀 `status.json`이 `failed`로 덮인다. 반드시 `require_pose_step(d)` 직후이자 `begin()` 호출 전에 멈춰야 기존 `needs_review`가 유지된다.
   - 또 `poses.py --outline-accept`(`poses.py:90-113`)도 `require_pose_step(d)`만 통과하면 `patches.json`을 덮어쓴다. 미반영 편집본이 있을 때 에이전트가 `--outline-accept`를 돌리면 뒤이어 사용자가 반영할 때 `patched_pose == <char>.poses.png` 검사(`plan-wave23.md:103`)가 깨진다. `require_pose_step(d)` 안에 미반영 편집본 가드를 두면 두 경로를 한 번에 막는다.

3. **23-2 (Q3): 손 대기열과 자동 실행 꺼짐(`autoContinue === false`)의 경계 셋** (`app/src/main/agents/orchestrator.ts:175-180, 214-236, 368`, `app/src/main/assets/ipc.ts:45-50`)
   - **`STOPPED_BEFORE_START` 제외**: `orchestrator.ts:175-180`의 `keepAutoFailure`는 자동 실행이 꺼지면 기록하지 않는다. 손 항목 실패를 `runner.recordFailure`로 남길 때 `started.message === STOPPED_BEFORE_START`를 제외하지 않으면, 시작 직전에 사용자가 취소·멈춘 요청이 「멈춤 · 실행 실패」로 남는다.
   - **`drainQueue` 루프와 남은 손 항목 순번 알림**: 자동 실행이 꺼졌을 때 기존 `drainQueue`(`226-228행`)는 맨 앞을 꺼낸 뒤 `dropQueue(); return`한다. 자동 항목만 먼저 제거하고 손 항목은 계속 꺼내도록 고쳐야 하며, 앞의 자동 항목이 빠지면서 순번이 당겨진 **남은 손 항목들에도 `notifyQueue`**를 보내야 다른 게임의 「대기 n번째」 표시가 갱신된다.
   - **`starting` 구간(1–3초) 공백**: `drainQueue`가 `removeQueued(0)`으로 빼서 `starting`에 넣고 `findAgent`/`prepareRun`을 도는 몇 초 동안은 `queuedOf(target)`과 `runOf(target)`이 둘 다 `null`이다. `animationNotice`(`ipc.ts:45-50`)가 `queuedOf`만 채우고 `'starting'`을 `running`이나 대기로 다루지 않으면, 「모두 실행」 직후 시작 중인 3건이 잠깐 다시 「실행 기다림」으로 보이고 대상 수에 다시 잡힌다.

4. **23-1 (C2): 실행 중 보존 사본 캐시 전략과 상한** (`plan-wave23.md:38-40`, `research/w23-changed.md:52-56`, `app/src/main/assets/animation.ts:1285, 1301-1319`)
   - `inherited === true`일 때 작업본을 이미 내보내므로, 그 바이트에서 프레임 해시를 바로 구해 보존 사본 캐시에 미리 넣어 두면 이후 작업본이 처음 바뀔 때 Aseprite를 2번 연속 돌리는 지연(`w23-changed.md:95`)을 없앨 수 있다.
   - 새 보존 사본 해시 캐시에 `liveSheets`(`animation.ts:1316`) 같은 상한이 없고, 키에 `frameWidth×frameHeight×frameCount`를 포함하지 않으면 다른 스펙과 섞일 위험이 있다. 또 Aseprite 일시 오류나 타임아웃을 sha에 영구 캐시하면 앱을 다시 켜기 전까지 `changed`가 영원히 안 나오므로, 실패 캐시에는 상한이나 재시도 간격을 정해 두어야 한다.

5. **23-1 (C3): `AnimationWorkingStage` 상태 줄 분기 순서와 `ClipFrames` 접근성** (`plan-wave23.md:34, 45-49`, `app/src/renderer/assets/AnimationPanel.tsx:832-833, 857-868, 1144-1149`)
   - `inherited === true`일 때 메인이 `changed: []`를 돌려주므로(`plan-wave23.md:38`), `AnimationWorkingStage`에서 `loaded.inherited` 분기를 `loaded.changed` 분기보다 먼저 두어야 기존 「이어받은 작업본 · 아직 바뀐 컷 없음」이 「아직 그림이 바뀐 컷 없음」이나 「전체 16컷 그대로」로 덮여 E2E(`animation.spec.ts:876, 896`)가 깨지지 않는다.
   - `ClipFrames`(`AnimationPanel.tsx:1144`)에서 둘째 줄은 높이를 맞추려 늘 그리되, `aria-describedby`에는 글이 있는 칸(「바뀜」·「시간 바뀜」)만 id를 이어야 스크린리더가 빈 요소를 참조하지 않는다.

6. **23-3 (D3): `DirectionsOutput`의 실패 배지 `tier`와 방향 이름 중복** (`plan-wave23.md:93`, `app/src/renderer/assets/maker/DirectionsOutput.tsx:35-43`, `tools/make/directions.py:312`)
   - `directions.py:312`는 방향별 검사 `detail` 앞에 이미 `"위 · 팔레트 밖 3칸"`처럼 방향 이름을 붙인다. `DirectionsOutput.tsx:41-43`은 왼쪽 `check-label`에 이미 방향 이름을 그리므로 `detail`을 그대로 쓰면 `"위 [안 맞음] 위 · 팔레트 밖 3칸"`처럼 중복된다(앞 `${label} · ` 정리 필요). 또 「안 맞음」 배지에 쓸 `BadgeTier`(`shared/contracts/shell.ts:70`: `'stopped'`)를 정해 두면 일관된다.

## 3. 겹침

1. **`app/tests/e2e/animation.spec.ts` — 23-1과 23-2** (`plan-wave23.md:50, 69, 123-134`)
   - 23-1은 898·911행(부분 수정 실행 중 무대·검토 띠)을, 23-2는 158·1761행(「실행 전」·「위 실행 대기」)과 모두 실행 E2E를 고친다. 묶음 표에는 `maker-preview.spec.ts`만 있고 `tests/e2e/animation.spec.ts`가 빠져 있다.

2. **표에 빠진 수정 파일 — 23-1과 23-2** (`plan-wave23.md:123-134`)
   - 23-1은 `renderer/assets/animation.css`, 23-2는 `renderer/assets/asset-sheet.css`, `shared/agents.ts`(`AUTO_RUN_LIMIT` 주석·새 IPC 반환 타입), 그리고 1절 1번에 따라 대기 중 옆 패널 실행 단추를 막을 `renderer/ui/AgentHandoff.tsx`(또는 `AnimationPanel.tsx`의 `handoff`)를 고친다. (`codex-a`와 `codex-b` 사이에는 실제 파일 충돌이 없다. 23-4는 `shared/contracts/api.ts:420`이 이미 `StepId`를 받아 건드리지 않아도 된다.)

3. **`app/tests/e2e/maker-preview.spec.ts` 인접 줄 충돌 — 23-3과 23-4** (`plan-wave23.md:94, 114, 132`)
   - 23-4가 고치는 06 시험(`838-880행`)이 파일 맨 끝에 있고, 23-3도 새 07 시험을 파일 끝에 붙인다. 23-4는 반드시 23-3이 `main`에 합쳐진 뒤 리베이스해 06 시험을 고쳐야 충돌을 피한다.

## 4. 줄일 것

1. **23-1 (C2–C3): 실행 중 보존 사본 내보내기·픽셀 비교 범위 축소** (`plan-wave23.md:36-49`)
   - 검토 화면(C1)은 이미 있는 `job.facts.revision`만으로 새 IPC와 비용 없이 「바뀜 / 시간 바뀜」을 보여 줄 수 있다. 반면 실행 중 비교(C2)는 보존 사본 내보내기 공유 함수, sha별 프레임 해시·실패 캐시, PNG 해독·RGBA 비교, 대상 밖 바뀜 문구 분기, 진짜 PNG 단위 시험까지 들어간다. 실행 중 대상 밖 변경은 이미 `anim_*`와 `apply_frames`가 막고 있어(`w23-changed.md:23, 70`) 거의 생기지 않는다. "어느 정도까지만" 기준이라면 C1을 우선하고, 실행 중 무대는 22-1의 작업본 미리보기와 `inherited` 표시로 두거나 대상 밖 바뀜 전용 분기를 빼는 편이 가볍다.

2. **23-2 (Q4): 「실행 기다림 n건 모두 실행」의 별도 확인 창(`dialog`) 생략** (`plan-wave23.md:79`, `research/w23-queue.md:109`)
   - 「빠진 방향 모두 요청」은 새 요청 폴더를 여러 개 만들고 뺀 동작 이유를 알려야 해서 확인 창이 필요했다. 반면 「모두 실행」은 이미 만든 요청을 3건 제한 대기열에 올릴 뿐이고, 각 요청에서 「대기 취소」나 「멈추기」로 바로 되돌릴 수 있다. 별도 모달·스냅샷·창 안 오류 줄 대신 바로 대기열에 올리는 단추로 줄여도 흐름이 충분히 안전하고 빠르다.

3. **23-1 (C1): 일반 요청의 `ClipFrames`에는 빈 둘째 줄을 그리지 않음** (`plan-wave23.md:34`, `research/w23-changed.md:79`)
   - 처음 요청과 전체 다시 요청(대부분의 검토 화면)까지 모든 썸네일 버튼 안에 빈 둘째 줄을 늘 그려 두면, 1100×960 화면에서 프레임 띠 높이가 커져 무대 높이가 줄어든다. 부분 수정 요청(`Boolean(job.facts.revision)`)일 때만 둘째 줄을 고정 높이로 그려도, 같은 요청 안에서 선택·재생 시 높이가 전혀 흔들리지 않으면서 일반 요청의 무대 공간을 지킬 수 있다.
