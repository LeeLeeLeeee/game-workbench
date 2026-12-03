# Wave 20 계획 검증 (agy)

틀린 곳 10건, 빠진 것 7건, 겹침 6건, 줄일 것 5건

- 대상: `docs/design/app-update/plan-wave20.md` (main `e1ef28c4`)
- 기준: `notes/W20-inventory.md`, `reviews/W20-agy-ideas.md`, `reviews/W20-walk.md`, 실제 코드(`app/src`, `tools/make`, `tools/animate`)

## 1. 틀린 곳

1. **F1 (`plan-wave20.md:33-37`): 06·07 검사 구성, Python 확정 검사(`status.py`), `reviewTask` 경로가 코드와 다름**
   - `tools/make/poses.py:26-41`은 `fits_check`, `picture_checks`(`palette`, `alpha`, `outlineGaps`), `points`, `length`, `angle`, `outlineClumps`만 검사합니다. `outline2px`와 `quality.outline_checks`는 `tools/make/directions.py:84`에만 있고 `poses.py`에는 없습니다. 또 `poses.py`가 쓰는 `outlineGaps`는 `tools/make/kinds/finalize.py:47-56`의 `picture_checks`에서 나오는데 `05-item`과 `05-prop`도 같은 함수를 씁니다(`workflowRules.json:19`, `finalize.py:100`). `directions.py:84`가 쓰는 `outline_pixel_checks`도 `tools/make/touch.py:461-466, 654`(04 손질)와 공유합니다. 공통 함수를 바로 경고로 바꾸면 04와 05까지 함께 바뀌므로 06과 07에서만 분기해야 합니다.
   - `poses.py:185`와 `directions.py:284`의 Aseprite 생성 조건뿐 아니라, `poses.py:200-211`(종료 코드, `--look` 실행 조건, 실패 메시지)과 `directions.py:299-306, 331`(`extra_inputs` 기록, 종료 코드, `--look` 실행 조건)도 모두 `c["ok"]`를 봅니다. 특히 `directions.py:304`가 `extra_inputs`를 빼면 `tools/make/status.py:743-744`가 확정 자체를 막습니다.
   - `gateChecks`를 목록으로 바꾼다면 `app/src/shared/maker/job.ts:115-120`(`confirmCheckRefusal`)뿐 아니라 **`tools/make/status.py:739-741`**(`c.get("id") in gates`)도 점 뒤 이름으로 맞추게 고쳐야 합니다. 다듬기 검사를 `ok: true, severity: "warning"`으로 내고 `gateChecks: "all"`을 유지하는 쪽이 두 곳의 불일치를 피할 수 있습니다.
   - `app/src/shared/maker/stages.ts:226`의 `reviewTask`는 `StepDef.reviewTask`의 고정 문구를 반환하고 `reviewTaskChecks`도 `check.id`가 정확히 일치할 때만 반응합니다. 접두어가 붙은 `held.outlineGaps`나 `ne.outline2px`에서 칸 수를 더해 동적으로 `"남은 흠 n칸"`을 만들려면 별도 계산 함수가 필요합니다.

2. **F4 (`plan-wave20.md:60`): 04 손질의 표시 재요청은 `RedoRequest.tsx` 안의 단추 분기가 아님**
   - 계획은 `04-touch`에서 "표시가 있으면 「표시한 곳만 고치기 · 손질 유지」, 글만 있으면 「픽셀 그림 손질 처음부터」"로 단추 글을 나눈다고 적었습니다.
   - 실제 `app/src/renderer/assets/maker/progress/RedoRequest.tsx:58-61, 70`과 `Progress.tsx:822-828, 1103`을 보면, 「고칠 곳 표시」 단추는 `DesignMarkup` 모달을 열어 모달 안에서 바로 재요청을 보냅니다(`onSent`). `RedoRequest.tsx:70`의 하단 단추는 표시를 달지 않고 글만으로 재요청하는 별개 단추입니다. 하나의 단추를 조건 분기할 수 없고, 「고칠 곳 표시」 단추(또는 모달 안의 보내기 단추)와 하단 텍스트 재요청 단추의 이름을 각각 바꿔야 합니다.

3. **R2 (`plan-wave20.md:74, 77-78`): `toolWarning`의 `{` 시작 조건이 실제 JSON 오류를 놓치고, 거절 수를 붙이는 본체(`todoItems.ts`)가 빠짐**
   - 계획 74줄이 인용한 실제 문자열은 `"주의: Exit code 1 { \"checks\": [ …"`입니다. Claude Code가 도구 오류를 돌려줄 때(`app/src/main/agents/activity.ts:203-207`) 앞에 `Exit code 1\n`이 붙어 넘어오므로, `toolWarning`에서 문자열이 `{`로 시작하는지만 보면 이 JSON을 걸러내지 못합니다(`activity.ts:102`의 `mcpWarning`도 앞에 `${tool}: `가 붙음). `Exit code \d+` 뒤나 첫 `{` 위치를 기준으로 판단해야 합니다.
   - 계획 77줄은 거절 수 제거 대상으로 `agentTarget.ts:126`(`working()`)만 짚었으나, 끝난 실행의 `"허용되지 않아 건너뛴 명령 1개"`(`W20-walk.md:108`)를 할 일 줄에 붙이는 본체는 **`app/src/main/todoItems.ts:15-21`**(`item()` 함수의 `if (!progressed)` 아래 20줄)입니다. `todoItems.ts:20`을 함께 고치지 않으면 끝난 단계의 할 일 줄에 거절 수가 그대로 남습니다.

4. **R3 (`plan-wave20.md:84-86`): `activity.ts`만 바꾸면 작업 기록도 원래 명령을 잃고, 출력만 들어올 때 화면에 전달되지 않음**
   - `app/src/main/agents/activity.ts:3-5`의 `LineEvent`는 `activity` 문자열 하나만 갖고, `app/src/main/agents/runner.ts:281-285`의 `note()`는 그 한 문자열을 화면(`l.record.activity`)과 작업 기록(`activity.log`, `l.lines`) 양쪽에 같이 씁니다. `activity.ts`가 사람 말로 바꿔 버리면 계획 85줄의 "원래 명령과 경로는 「작업 기록」에 그대로 남습니다"가 깨집니다. 화면용 문구와 기록용 문구를 필드로 분리해야 합니다.
   - `runner.ts:454-458`은 stdout 한 줄을 파싱해 `events.length === 0`이면(Claude `thinking` 블록 등) 바로 `return`해 `emit(l)`을 부르지 않습니다. 마지막 출력 시각을 메모리에만 갱신하면 화면(`AgentHandoff.tsx`, `TodoTab.tsx`)은 새 시각을 받지 못합니다. 2분 경과를 판별하려면 마지막 활동 시각(`activityAt`)과 마지막 출력 시각(`lastOutputAt`)을 둘 다 두고, `events.length === 0`일 때도 일정 간격으로 `emit(l)`을 보내야 합니다.

5. **R4 (`plan-wave20.md:92`): `status.json`의 `startedAt`과 `endedAt`이 `06-poses`·`07-directions`에서 실제 기다림 시간을 담지 못함**
   - `tools/make/status.py:253, 1107, 1160`에 `startedAt`과 `endedAt` 필드는 존재합니다(재시도 시 `status.py:896`이 초기화하므로 최신 시도만 남음).
   - 그러나 `tools/make/directions.py:248, 277`(`--outline-accept`, `check_all`)과 `tools/make/poses.py:138`(`kinds/finalize.py:21` `begin`)은 AI 그림 생성과 손질이 끝난 뒤 마지막 검사에서 `status.start()`를 다시 호출해 `startedAt`을 현재 시각으로 덮어씁니다. 바로 몇 초 뒤 `status.finish()`가 불리므로 `status.json`에는 실제 기다림(예: 6분) 대신 **수 초(1분 미만)**가 기록됩니다.
   - `tools/make/touch.py:671`의 `--reflect-aseprite`도 나중에 Aseprite를 저장한 시각으로 `04-touch`의 `endedAt`을 덮어쓰고, UI의 「픽셀 그림」은 `02-pixel`, `03-clean`, `04-touch` 세 단계(`stages.ts:12`)를 합친 것입니다. `status.json`의 시간차를 그대로 중앙값 내면 `06-poses`와 `07-directions`는 "보통 1분 미만"이 나오고, `04-touch`는 수 시간짜리 이상치가 섞입니다.

6. **R6 (`plan-wave20.md:104`): `experimentStatus.ts` 줄 번호 오류**
   - `"멈춤 · 다음: 실행 · 실행 전"`은 `app/src/renderer/skills/experimentStatus.ts:28`이 아니라 **`experimentStatus.ts:46`**(`if (attempt.state === 'waiting')`)입니다. 28줄은 실행 중이던 에이전트가 결과 없이 끊긴 경우(`runEnded(attempt, run)`)라 「멈춤」이 맞습니다.

7. **N2 (`plan-wave20.md:128`): 「보이는 이름 (선택)」 칸은 이미 `<label>`로 이어져 있고, 원인은 `aria-label` 덮어쓰기**
   - `app/src/renderer/assets/home/NewAsset.tsx:868-870`은 이미 `<label className="na-field"><span className="na-label">보이는 이름 (선택)</span><input ... aria-label="보이는 이름" /></label>` 구조입니다.
   - `W20-walk.md:120`에서 `"보이는 이름 (선택)"`으로 찾지 못한 이유는 이름표가 끊겨서가 아니라 `<input>`의 `aria-label="보이는 이름"`이 `<label>` 글자를 덮어쓰기 때문입니다. `aria-label` 속성을 제거하면 `<label>` 글자 그대로 읽힙니다.

8. **A1 (`plan-wave20.md:132`): `scan.ts` 줄 번호와 대상 함수가 틀림**
   - `app/src/main/assets/scan.ts:417-420`(`registeredAssets`)은 에셋 목록 카드용이며 이미 `기준그림`, `base`, `기준그림-<방향>`(`bases[png]?.of === '기준그림'`)을 제외하고 있습니다.
   - `W20-walk.md:116`이 겪은 에셋 화면 머리의 「동작 2개」·「동작 1개」는 **`app/src/main/assets/scan.ts:332`**(`getCharacter()`의 `summary`: `` `${kind === 'character' ? '동작' : '이미지'} ${motions.length}개` ``)이며, 왼쪽 동작 목록 머리의 숫자도 **`app/src/renderer/assets/AssetsTab.tsx:503`**(`motions.length`)에서 기준그림과 방향 그림을 함께 셉니다.

9. **V1 (`plan-wave20.md:159`): 디자인 고르기 화면에는 "지금 크게 보는 후보" 상태가 없음**
   - 계획은 "디자인에서는 지금 크게 보는 후보의 위치만 보이고, 답도 그 후보에 대한 것으로 다시 요청 이유에 들어갑니다"라고 적었습니다.
   - 실제 `app/src/renderer/assets/maker/progress/CandidateReview.tsx:28-50`은 후보 3장을 한 그리드에 나란히 표시할 뿐, 한 후보를 골라 크게 보는 상태나 전환 UI가 없습니다. 이 문장대로 구현하려면 후보 확대 보기를 새로 만들거나, 기존 나란히 보기 안에서 후보별 구분 방식을 따로 정해야 합니다.

10. **V7 (`plan-wave20.md:186`): `CandidateReview.tsx` 경로와 44줄 `aria-label` 누락**
    - 실제 경로는 `app/src/renderer/assets/maker/progress/CandidateReview.tsx:45`입니다. 바로 위 44줄 `aria-label={`후보 ${i + 1}로 ...`}`에도 같은 조사 오류가 있으므로 함께 고쳐야 합니다.

## 2. 빠진 것

1. **걷기 다듬기 4의 「보이는 이름 (선택)」 예시(`NewAsset.tsx:869`) 누락**
   - `W20-walk.md:111`은 아이템 화면에 영문 이름 `werewolf`와 보이는 이름 `늑대인간`이 함께 나온다고 적었습니다. `N2`(`plan-wave20.md:124`)는 `NewAsset.tsx:865`의 영문 이름 예시만 언급하고, **`NewAsset.tsx:869`의 `placeholder="늑대인간"`**을 빼먹었습니다.

2. **목록 8의 타일셋·재질 「다음에 내가 할 일」 문구(`stages.ts:60-62`) 누락**
   - `W20-inventory.md:17`이 짚은 "타일셋과 아이템의 「다음에 내가 할 일」에 캐릭터 문구" 중 아이템은 `외곽선과 색`으로 바뀌었지만(`W20-walk.md:125`), 외곽선 규칙이 없는 타일셋과 재질에도 `app/src/shared/maker/stages.ts:61`이 여전히 `"외곽선과 색"`을 보여 줍니다.

3. **F2 (`plan-wave20.md:46`): 손질 없이 다시 요청하는 백엔드 경로와 헤더 주 단추(`Progress.tsx:885-886`)가 비어 있음**
   - `app/src/shared/maker/job.ts:240`의 `recordRedo`는 `04-touch`가 `canRetryTouch` 조건을 만족하면 `markup`이 없을 때 무조건 `resumeTouch: true`를 붙입니다. 지금 `makerRedo` 경로로는 `04-touch`를 손질 없이 다시 요청할 수 없으므로 `resumeTouch: false` 옵션을 추가할지, 아니면 `02-pixel` 다시 요청으로 보낼지 정해야 합니다.
   - 실패 화면의 화면 머리 주 단추(`app/src/renderer/assets/maker/Progress.tsx:885-886`)도 `TOUCH_RETRY_LABEL`(`현재 손질 파일로 재시도`) 하나만 보여 줍니다. `RedoRequest.tsx`만 바꾸면 머리 단추와 동작이 어긋납니다.

4. **F3 (`plan-wave20.md:53-56`): 첫 등록 영수증 조건, `TodoTab.tsx:190`의 자동 선택 규칙, `App.tsx` 콜백, 에셋 탭 범위가 비어 있음**
   - `Progress.tsx:550-556, 571`의 `showRegistrationReceipt`는 `backups.length > 0 || message`일 때만 영수증을 띄웁니다. 첫 등록은 `backups`가 비어 있어 영수증 없이 바로 `onRegistered`와 `onDecided`로 넘어갑니다.
   - `app/src/renderer/todo/TodoTab.tsx:190`의 `items.find((item) => item.group === 'review') ?? items[0]` 폴백 때문에 내 차례가 없을 때 목록 첫 항목인 막힘 항목(`갱도 타일`)이 저절로 열립니다. 영수증을 닫은 직후뿐 아니라 할 일 탭에 처음 들어왔을 때도 막힘 항목을 자동으로 안 열 것인지 정해야 합니다.
   - `TodoTab.tsx:169-174`에는 「첫 동작 요청」(`onRequestMotion`)과 「에셋에서 보기」(등록 에셋으로 이동) 콜백이 없습니다. `app/src/renderer/App.tsx:242-244`에서 두 콜백을 내려 줘야 합니다.
   - 애니메이션 확인 화면은 할 일(`TodoTab.tsx:399-400`)과 에셋 탭(`AssetsTab.tsx:552-555`) 두 곳에서 열립니다. 영수증을 할 일에만 띄울지, 에셋 탭에서도 띄울지 명시가 없습니다(에셋 탭은 현재 등록한 동작 재생 화면으로 바로 전환).

5. **R5 (`plan-wave20.md:99`): 다른 게임 작업 수를 `App.tsx`로 전달하는 경로 누락**
   - `App.tsx:188-189, 213`은 현재 게임의 `todo?.items`만 셉니다. 다른 게임에서 도는 건수를 `ProjectSummary.activeAgentTargets`(`App.tsx:263`)에서 집계할지, 별도 이벤트/IPC로 실시간 갱신할지, 다른 게임의 대기 건수도 합칠지 정해야 합니다.

6. **R6 (`plan-wave20.md:103`): 대기열(`queued`)에 들어간 새 동작 요청 문구 누락**
   - `app/src/main/assets/animation.ts:705-706`의 `jobState()`는 `run`만 받고 대기열(`queued`) 여부는 모릅니다. 자동 실행이 켜져 있어도 동시 실행 한도에 걸려 대기 중이면 `run === null`이라 여전히 "실행을 누르면 에이전트가 시작합니다"로 남습니다.

7. **V7 (`plan-wave20.md:187`): `Progress.tsx:485`의 보기 초기화 제거 누락**
   - `Progress.tsx:219-220`의 초기값뿐 아니라 `Progress.tsx:485`의 `useEffect`가 에셋이나 시도가 바뀔 때마다 `setCandidateView(defaultCandidateView)`로 되돌립니다. 앱을 켠 동안 기억하려면 상위 상태(`SessionMemoryContext` 등)에 저장하고 485줄 초기화도 바꿔야 합니다(`wall`, `material`, `map`처럼 원래 `original`이 기본인 종류와의 구분 포함).

## 3. 겹침

1. **`app/src/renderer/assets/maker/Progress.tsx` — 20-1과 20-2가 동시에 확정 단추 주변을 수정 (겹침 표 누락)**
   - 겹침 표(`plan-wave20.md:198`)는 `20-2`의 수정 구역을 작업 중 무대만 적었으나, `20-2`의 R7(`109줄`)이 확정 단추 글(`Progress.tsx:790, 871-874`)을 바꿉니다. `20-1`(F1 확정 단추 옆 남은 흠 `864-876줄`, F2 헤더 실패 단추 `885-886줄`, F3 첫 등록 영수증 `550-584줄`)과 `20-2`(R7 `790줄`, R4 작업 중 무대 `921-922, 961-965줄`)가 동시에 돌면서 같은 구역이 충돌합니다.
   - `20-4`도 표에 적힌 후보 보기(`219, 485줄`) 외에 V1·V2(`1078-1088줄` `HumanCheck` 연결)와 V5(마무리 무대 한 줄)로 같은 파일을 건드립니다.

2. **`app/src/renderer/App.tsx` — 20-1과 20-2 병렬 충돌 (겹침 표에서 누락)**
   - `20-1` F3(`App.tsx:242-244` `TodoTab`에 영수증용 콜백 전달)과 `20-2` R5(`App.tsx:188-189, 213` 위쪽 작업 수)가 동시에 편집합니다.

3. **`app/src/main/maker/usecases.ts`와 `app/src/shared/types.ts` — 20-1과 20-2 병렬 충돌 (겹침 표에서 누락)**
   - `20-1` F2(`makerRedo`의 손질 없이 재요청 옵션)와 `20-2` R4(`usecases.ts:861` `workingStage` 진행 중 그림 추가, 단계별 보통 소요 시간 전달)가 같은 파일들을 동시에 바꿉니다.

4. **`app/src/shared/maker/stages.ts`와 `steps.ts` — 20-1과 20-4 겹침 (겹침 표에서 누락)**
   - `20-1` F1(`stages.ts:226`, `steps.ts:113-120`)·F4(`steps.ts:52` 관절 `fixLabel`)와 `20-4` V5(`stages.ts:71-72` 아이템·프롭 마무리 설명)가 겹칩니다.

5. **`app/src/renderer/assets/AnimationPanel.tsx` — 20-1, 20-3, 20-4 세 묶음 겹침 (표에 F3·V2 누락)**
   - 표(`plan-wave20.md:201`)는 `20-3`(319줄)과 `20-4`(628-680줄)만 적었습니다. 실제로는 `20-1` F3(애니메이션 등록 뒤 영수증 `508-513줄` 및 `TodoTab.tsx:399-400`)과 `20-4` V2(걷기 확인 `"칸(x,y)"` 표시 `748-750줄`, 원천은 `tools/animate/motion_check.py:786, 795`와 `tools/animate/outline_rules.py:361`)도 이 영역을 건드립니다.

6. **`app/src/main/assets/animation.ts` — 20-2와 20-4 겹침 (겹침 표에서 누락)**
   - `20-2` R6(`706줄`)이 문구를 바꾸고, `20-4` V2가 걷기 경고 좌표를 구조화해 넘기면 같은 파일의 `facts.open` 파싱부도 함께 바뀝니다(20-4가 20-2 뒤라 순서는 맞지만 표에 빠짐).

## 4. 줄일 것

1. **V2의 걷기 확인 「그림에서 보기」 (`plan-wave20.md:165`, 20-4)**
   - 지금 `job.facts.open`은 `tools/animate/motion_check.py:786, 795`와 `outline_rules.py:361`이 만든 자유 한국어 문자열 배열입니다. 여기서 좌표를 꺼내 애니메이션 재생 무대의 특정 프레임 픽셀에 강조 표시까지 붙이려면 Python 도구, `main/assets/animation.ts`, `AnimationPanel.tsx`, `SpritePlayer` 캔버스 오버레이까지 5개 층을 새로 뚫어야 합니다.
   - `AnimationPanel.tsx:750`에서 `" — 칸(x,y): ..."` 뒷부분만 화면에서 접고 `"n곳"`만 보이게 줄이면(원본 좌표는 `title`이나 접기 안으로) 걷기의 70줄 읽기 부담(다듬기 5)은 바로 풀립니다.

2. **V1·V2의 디자인 후보 「지금 크게 보는 후보」 전환과 후보 위 「위치 보기」 상자 (`plan-wave20.md:159, 164`, 20-4)**
   - `CandidateReview.tsx`에 없는 확대 선택 상태와 `MakerImage.tsx`의 픽셀 상자 오버레이(반응형 이미지 좌표 변환 포함)를 새로 만들어야 합니다.
   - 제목을 「사람이 볼 것 (선택)」으로 바꾸고, 한 줄 안내를 붙이고, `"아직 고르지 않음"`을 빼고, 디자인 위치 문구를 `"후보 1"`·`"후보 2"`·`"후보 3"`처럼 사람 이름으로 바꾸는 데까지만 해도 H5의 혼란은 대부분 해소됩니다.

3. **R4의 `status.json` 중앙값 계산과 `07-directions/work/` 진행 중 그림 (`plan-wave20.md:92, 95`, 20-2)**
   - 위 「틀린 곳 5번」대로 `06-poses`와 `07-directions`는 `status.start()` 재호출 때문에 `status.json` 시간이 수 초로 기록되어 Python 도구까지 손대야 하고(`20-1`과 충돌), 새 게임에서는 2건 미만이라 아예 보이지 않습니다.
   - `status.json`을 전부 훑어 중앙값을 계산하는 대신 걷기 실측에 맞춘 단계별 안내 범위(예: 디자인 2–4분, 픽셀 그림 15–25분, 부위 20–35분)를 정적 문구로 두거나, 시작 시각이 정확한 `01`·`04`·`05`·`06`만 이상치(예: 2시간 초과)를 걸러 계산하는 편이 가볍습니다. 진행 중 그림도 `04-touch`의 `03-clean/clean.png` 한 장만 먼저 두고 `07-directions/work/` 다중 파일 그리드는 미룰 수 있습니다.

4. **R3의 `lastOutputAt` + 2분 「생각하는 중」 판별 구조 (`plan-wave20.md:86`, 20-2)**
   - `AgentRunView` 스키마 확장, `runner.ts` 스로틀 `emit`, 렌더러의 `activityAt`·`lastOutputAt` 2분 비교까지 얹는 대신, `activity.ts:186-193`에서 Claude `thinking` 블록(`block.type === 'thinking'`)이 오면 바로 `{ activity: '생각하는 중' }`을 내보내는 편이 훨씬 작고, 17분 동안 옛 검색 줄이 멈춰 있던 H2 문제도 바로 해결합니다.

5. **A3의 내부 이름 일괄 정리 (`plan-wave20.md:140-144`, 20-3)**
   - `app/src/renderer/gym/StageTimeline.tsx:64, 71`은 이미 `effect?.name ?? ref.effect`와 `item?.detail?.sound?.name ?? ref.sound`로 이름을 우선 표시하고 있습니다. `effect-1`·`sound-5`·`위 재질`이 남는 특정 엣지 케이스를 전부 찾아다니는 일은 걷기에서도 드러나지 않았으므로, 정확한 재현 위치가 확인된 것만 남기거나 `followups.md`로 넘기고 `20-3`은 `N1`·`N2`·`A1`·`A2`에 집중하는 편이 맞습니다.
