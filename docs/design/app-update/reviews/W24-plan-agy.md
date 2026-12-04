틀린 곳 4, 빠진 것 7, 겹침 5, 줄일 것 4

기준: `docs/design/app-update/plan-wave24.md`(main `3c32b6fb`), `research/w24-todo-run.md`, `research/w24-compare.md`, `research/w24-check-text.md`, 실제 코드(`app/src`, `app/tests`).

## 1. 틀린 곳

1. **24-2 V2 — "기준 그림과 수정 전 그림 중 큰 폭과 높이" 전제** (`plan-wave24.md:69`, `app/src/main/assets/animation.ts:606, 909-910`, `app/src/renderer/assets/AnimationPanel.tsx:1087-1093`)
   - `job.reference`는 `s.frameWidth × s.frameHeight`로 만들고(`animation.ts:909-910`), 검토용 시트와 보존 사본 시트도 같은 `spec.frameWidth × spec.frameHeight`입니다(`animation.ts:606, 1274-1286`). 두 그림의 크기는 이미 같습니다.
   - 비교 모드에서 무대가 흔들리는 실제 원인은 무기를 숨길 때 `stageScale`(`AnimationPanel.tsx:1087-1093`)의 `pad`(`item?.size ?? 0`)가 빠지는 쪽입니다. 기준 그림과 수정 전 그림의 최대값을 구할 것이 아니라, 비교 중에도 `stageScale`과 캔버스 여백 계산에 기존 `pad`를 유지해야 합니다.

2. **24-3 T6 — 안내 문구에 `data/assets.json`을 고정한 점** (`plan-wave24.md:102`, `app/src/renderer/assets/play/PlayLibrary.tsx:30, 152`, `w24-check-text.md:14`)
   - `PlayLibrary.tsx:30`은 사용자가 「다른 파일에서 이름 가져오기…」(152줄)로 고른 경로까지 포함해 `${entry.source}`를 동적으로 넣습니다.
   - 계획처럼 `data/assets.json`으로 고정하면 다른 파일에서 가져왔을 때 잘못된 경로가 뜹니다. `${entry.source}`를 유지해 `스킬 경로를 ${entry.source}에서 읽는 게임 코드 (${entry.references.join(', ')})`로 바꾸거나, 조사안처럼 「이전 파일」로 써야 합니다(기존 `${entry.source}을`의 받침 조사 어긋남도 함께 해소됩니다).

3. **겹침 표 — 24-1 R5와 24-3 T1의 수정 대상 누락** (`plan-wave24.md:51-53, 115-116`, `w24-todo-run.md:32`)
   - 116줄은 R5를 `AnimationPanel.tsx`에만 적었지만, 멈춘 동작의 `job.message`를 만드는 곳은 `app/src/main/assets/animation.ts:794-823`이고 에셋 탭 목록은 `app/src/renderer/assets/AssetsTab.tsx`입니다(`w24-todo-run.md:32`).
   - 115줄은 `Progress.tsx`의 24-3 변경을 「T2·T3: 무대 아래 줄, 확정 단추 아래 문단」으로만 적었지만, T1의 옆 패널 `reflectionSummary`(`Progress.tsx:436`)도 함께 고쳐야 합니다.

4. **24-3 T3 — 확정 단추 아래 「남은 흠」 자리 예약 범위와 `넘기는 것` 불일치** (`plan-wave24.md:92, 133`, `app/src/renderer/assets/maker/Progress.tsx:907-923`, `app/src/shared/maker/stages.ts:210-213`)
   - `remainingFlawCount`(`stages.ts:210-213`)는 `06-poses`·`07-directions`에서만 0 초과를 돌려주지만, `<p id={`${reasonId}-flaws`}>`가 들어 있는 `Progress.tsx:907-923`은 모든 종류·모든 확정 단계의 `ScreenHeader`가 공용으로 씁니다.
   - 92줄대로 흠이 없을 때도 빈 문단 자리를 지키게 하면, 133줄에서 넘긴다고 한 06·07 외 단계까지 헤더 높이가 불필요하게 늘어납니다. 자리를 지킬 경우에도 `06-poses`·`07-directions`로 조건을 한정해야 합니다(자리 예약 자체의 축소는 4절 참고).

## 2. 빠진 것

1. **24-1 R2 — `drainQueue` 시작 전 재확인에서 자동 실행(`manual: false`)을 가려내야 함** (`plan-wave24.md:39`, `app/src/main/agents/orchestrator.ts:221-230`, `app/src/main/maker/agentTarget.ts:82, 185-189`)
   - 대기열 `queue`에는 자동 이어서 실행(`manual: false`, 제작 확정 뒤 `agent_turn` 등)과 한 번에 실행(`manual: true`, 첫 실행 전 `before_run`)이 섞여 들어갑니다.
   - R1의 「제작: 아직 첫 실행 전」 재확인을 `manual: false` 항목에까지 적용하면, 자동 실행 대기 중이던 제작 2~7단계(`agent_turn`)가 차례가 왔을 때 조용히 탈락합니다. R1 후보 재확인은 `next.manual === true`에만 걸고 `manual: false`는 기존 `agentWanted(next.target)`를 유지해야 합니다.
   - 또한 `agentTarget.ts:185-188`의 `idle`에는 `before_run`과 `agent_turn`이 모두 들어 있고 `run`은 `runSinceDecision`을 거친 값(82줄)이므로, R1·R2의 제작 후보 판정은 `todo`의 `group`·`run`만 보지 말고 `stage.state === 'before_run' && !view.job.started && lastRun === null`을 직접 확인해야 합니다.

2. **24-1 R2 — 실험 대기열 넣기 시 `'gym'` 알림 누락과 `start` 앞지르기 기준** (`plan-wave24.md:38-40`, `app/src/main/agents/orchestrator.ts:85, 281, 353-360`)
   - 현재 `notifyQueue`(`orchestrator.ts:85`)와 `enqueueAnimations`(`281`)는 `{ gameId, scope: 'maker' }`만 보냅니다. 실험(`experiment`)이 대기열에 들어가거나 취소될 때 `ExperimentSheet`·`RefinePanel`이 즉시 갱신되도록 `scope: 'gym'` 알림도 함께 보내야 합니다.
   - `start`(`orchestrator.ts:353-360`)의 앞지르기 차단은 「손 대기(`queue[ahead].manual`)」만 막고 자동 대기(`manual: false`)는 기존처럼 허용할지, `ahead !== null` 전체를 막을지 못 박아야 합니다. 기존 `agent-queue.test.ts`와 호환되려면 `queue[ahead].manual || target.kind === 'animation'`으로 손 대기만 막는 기준이 안전합니다.

3. **24-1 R3·R4 — `idle`이 0건이 되면 부분 수락 안내가 사라지는 문제와 `starting` 배관 누락** (`plan-wave24.md:45-49`, `app/src/renderer/todo/TodoTab.tsx:305`, `app/src/main/agents/orchestrator.ts:193-196, 267-268`)
   - `TodoTab.tsx:305`는 `(group.id === 'idle' || group.id === 'notice') && rows.length === 0`이면 섹션 전체를 숨깁니다. R4 안내(「2건 넣음 · 1건은 이미 실행됐거나 바뀌어 뺐습니다」)를 `idle` 묶음 머리에 두면, 모두 실행으로 `idle`이 0건이 되는 즉시 섹션이 사라져 사용자가 안내를 볼 수 없습니다. 안내가 남아 있을 때는 `idle` 섹션을 유지하거나, 안내를 묶음 바깥의 고정 상태 줄에 두어야 합니다.
   - R3의 「준비 중」 칩은 현재 `todoList`·`TargetQuery`·`TodoItem`에 `starting` 상태가 전달되지 않습니다(`orchestrator.ts:267-268`, `shared/todo.ts:20-41`, `todo.css:11-16`). 별도 칩으로 두려면 이 경로를 모두 연결해야 합니다(단순화 제안은 4절 1번).

4. **24-2 V1·V2 — IPC 반환 형식 미확정, 일시정지 진입 조건, 오버레이 체크박스 처리** (`plan-wave24.md:63-70`, `app/src/renderer/assets/AnimationPanel.tsx:1026-1040`)
   - V1이 보존 사본 전체 시트(`SpriteSheet`)를 돌려주는지, 컷 1장 PNG만 잘라 돌려주는지 정해지지 않았습니다(`w24-compare.md:19`의 두 안이 그대로 남음). 전체 시트 반환으로 고정하면 컷을 바꿀 때마다 IPC를 다시 부를 필요가 없고, 늦게 온 응답 버리기 키도 `(gameId, asset, id, sheet.sha256)` 한 가지로 끝납니다.
   - V2에서 재생 중 `Space`·`일시정지`를 눌러 우연히 바뀐 컷에 멈췄을 때도 비교 모드로 전환할지, 컷을 직접 클릭했을 때만 전환할지 정해야 합니다.
   - 비교 중에 양파껍질·관절선·경로를 숨길 때 무대 아래 체크박스(`AnimationPanel.tsx:1035-1040`)를 비활성화하지 않으면 눌러도 반응이 없어 고장처럼 보입니다.

5. **24-3 T3 판단(「남은 흠」 유지)의 중복 표시와 T5 복합 상태 문구** (`plan-wave24.md:91-98`, `app/src/shared/maker/stages.ts:245-247`, `app/src/renderer/assets/maker/DirectionsOutput.tsx:48-55`)
   - **T3 판단**: 조사(`w24-check-text.md` §3)와 달리 06·07에서 「남은 흠 n칸」을 남긴 결정 자체는 타당합니다(Wave 20 F1의 확정 전 경고 수 고지 목적을 유지). 다만 현재 `stages.ts:245-247`(`stageTask`)도 화면 머리 상태 줄에 `· 남은 흠 n칸`을 붙이고 있어, 확정 단추 아래와 **같은 숫자가 두 번** 뜹니다. 한 곳으로 정리해야 합니다.
   - **T5 복합 상태**: `directionLook`이 「다른 모델 검사 안 함」이면서 **같은 방향의 그림 검사에 `주의` 경고가 함께 있을 때**, 칩은 `주의`가 되지만 설명 줄(`<span className="check-detail">`)에 그림 경고 이유를 같이 보여 줄지 「다른 모델 검사 안 함」만 둘지 빠져 있습니다. 후자만 보이면 `주의`의 이유가 다시 불분명해집니다.

6. **24-3 T4 — 같은 방향에 `aseprite` 외 실패가 함께 있을 때의 치환 방식** (`plan-wave24.md:95`, `app/src/renderer/assets/maker/DirectionsOutput.tsx:42-51`)
   - `DirectionsOutput.tsx:42-43`은 실패 목록을 ` · `로 이어 붙입니다. `${id}.aseprite`만 별도 문구(「Aseprite 파일이 아직 없습니다…」)로 치환하고 다른 실패 이유는 유지한다는 점을 명시해야 합니다.

7. **시험 범위 누락** (`plan-wave24.md:122-129`)
   - **기존 시험 깨짐**: `app/tests/e2e/skill-names.spec.ts:24-27`과 `app/tests/unit/skill-names.test.ts:89-90`은 `const ASSETS = "res://data/assets.json"`만 있는 스크립트와 `.sounds`만 읽는 `mine_hud.gd`를 대상으로 기존 안내 문구를 검증합니다. T6 구현 시 `skill-names.spec.ts`도 픽스처·기대 문구 수정 대상에 넣어야 합니다.
   - **기존 `maker-preview.spec.ts` 영향**: `120`줄(T2 `checkSummary` 문구)과 `705, 821, 832, 932, 943, 1009`줄(T1 `다시 검사했습니다 · 안 맞음 N · 주의 M`)이 함께 영향을 받습니다.
   - **추가 필요한 회귀 시험**: ① `agent-queue.test.ts`에서 `manual: false`인 제작 `agent_turn` 자동 대기가 R2 재확인으로 탈락하지 않는지 + 실험 대기 시 `scope: 'gym'` 알림 방출, ② `animation.test.ts`에서 R5의 멈춘 동작 메시지 통일, ③ `todo.spec.ts`에서 R4 부분 수락으로 `idle`이 0건이 돼도 안내가 유지되는지.

## 3. 겹침

1. **`app/src/renderer/assets/maker/Progress.tsx` (24-1 R2 vs 24-3 T1·T2·T3)**
   - 실제 수정 줄은 분리돼 있어 병합 충돌 위험은 낮습니다. `24-1`은 `queueLine`(`331-335`), `24-3`은 `reflectionSummary`(`436`, 표 누락)·`summary`(`834, 1015`)·`remainingFlaws`(`918-920`)만 맡도록 구역을 명시하면 안전합니다.
2. **`app/src/main/assets/animation.ts` (24-1 R1·R5 vs 24-2 V1)**
   - 표에는 R1만 적혔지만 R5(`794-823`)도 같은 파일을 수정합니다. 둘 다 `codex-a` 순차(`24-1 → 24-2`)로 유지해야 합니다.
3. **`app/tests/unit/animation.test.ts`, `app/tests/e2e/animation.spec.ts` (24-1 vs 24-2)**
   - 24-1(R1·R4·R5)과 24-2(V1–V3)가 두 시험 파일을 모두 고치는데 겹침 표에서 빠졌습니다.
4. **`app/src/shared/ipc.ts` (24-2 V1 — 표 누락)**
   - 새 IPC 채널 추가 시 `shared/contracts/api.ts`·`preload/index.ts`와 함께 반드시 수정됩니다.
5. **`app/src/renderer/assets/AssetsTab.tsx` 및 R3 `starting` 배관 파일 (24-1 — 표 누락)**
   - R4(`AssetsTab.tsx:102-130`)와 R5(`AssetsTab.tsx` 목록 상태)가 `AssetsTab.tsx`를 고치지만 표에 없습니다. R3 「준비 중」을 별도 칩으로 구현하면 `shared/todo.ts`·`main/todo.ts`·`main/todoItems.ts`·어댑터 3종·`todo.css`까지 `24-1` 범위가 넓어집니다.

## 4. 줄일 것

1. **24-1 R3 — 「준비 중」 전용 칩 대신 `작업 중`으로 묶기** (`plan-wave24.md:45`, `app/src/main/agents/orchestrator.ts:194`)
   - 실행 파일 탐색은 보통 1초 미만으로 끝나는데, 이를 위해 `shared/todo.ts`~어댑터 3종~`TodoTab.tsx`~`todo.css`까지 새 상태 배관을 뚫는 것은 과합니다. `orchestrator.ts:194`의 `busy()`가 이미 `starting`을 `running`으로 보고 있으므로, `todoList`에서도 `starting` 대상을 `running`(「작업 중」)으로 분류해 `idle`에서 바로 빼기만 하면 중복 실행 차단과 즉각 반응 목적을 충분히 달성합니다.
2. **24-2 V1 — 컷 단위 자르기 분기를 버리고 보존 사본 시트 1장 캐시로 고정** (`plan-wave24.md:63-64`, `app/src/main/assets/animation.ts:1274-1286`)
   - 이미 있는 `exportDraftSheet`가 전체 시트 `{ bytes, sheet }`를 반환합니다. 컷마다 PNG를 잘라 주고받는 경로를 만들지 말고, 시트 1장만 캐시·반환해 `FrameCanvas`가 `frame={clip.frame}`으로 그리게 고정하는 편이 단순합니다.
3. **24-3 T3 — 확정 단추 아래 「남은 흠」 빈 문단 높이 예약 빼기** (`plan-wave24.md:92`, `app/src/renderer/assets/maker/Progress.tsx:907-923`)
   - 「남은 흠 n칸」 자체를 06·07에 두더라도, 흠이 0칸인 정상 화면의 `ScreenHeader` 안에 1–2줄 빈 공간을 상시 잡아 두는 것은 화면 낭비가 큽니다. 흠은 재검사나 반영처럼 사용자가 누른 동작 뒤에만 바뀌므로, `remainingFlaws > 0`일 때만 표시하되 화면 머리(`stageTask`)와 확정 단추 아래 중 한 곳만 남기는 선이 적당합니다.
4. **24-3 T6 — `.gd` 변수 추적 대신 단순 문자열 규칙으로 제한** (`plan-wave24.md:100-101`, `app/src/main/assets/skillNames.ts:140-152`)
   - GDScript 변수 할당·전달까지 추적하는 파서를 만들기보다, `res://<source>`를 포함하는 파일에서 `#` 주석을 제거한 뒤 `skills` 키 접근(`.skills`, `["skills"]`, `['skills']`, `get("skills"`, `get('skills'`)이 있는지만 검사하는 선으로 멈추는 것이 「어느 정도까지만」 방침에 맞습니다.
