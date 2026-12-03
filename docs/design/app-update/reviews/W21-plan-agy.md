틀린 곳 6, 빠진 것 7, 겹침 5, 줄일 것 4

# Wave 21 계획 검증 (agy)

- 대상: `docs/design/app-update/plan-wave21.md` (main `47a1dea0`, 범위: 21-1, 21-2, 21-3)

## 1. 틀린 곳

1. **P1 (`plan-wave21.md:33-34`): `agent-runner.test.ts`의 `activities()`는 `log: null`로 바뀌지 않고, `runner.ts`의 `emit` 생략 조건이 너무 넓음**
   - `app/tests/unit/agent-runner.test.ts:52`의 `activities()`는 `runner.log(key)?.lines`(`activity.log`)를 읽습니다. P1이 `system/thinking_tokens`를 `{ activity: '생각하는 중', log: null }`로 바꾸면 `activity.log`에 쓰이지 않으므로 `activities()`(103–111줄)는 바뀌지 않습니다(이미 25줄 `thinking`도 `log: null`이라 114줄 `updates.map((u) => u.activity)`에서만 검사).
   - `app/src/main/agents/runner.ts:529-541`에서 "작업 줄 글이 바뀌지 않았으면 `emit`을 건너뜀"으로만 조건을 걸면, `log`만 추가됐거나 `warning`·`denied`가 바뀐 이벤트도 화면에 안 전해져 `AgentHandoff.tsx:123`(작업 기록 실시간 갱신)이 멈춥니다. `activity`·`warning`·`denied`가 모두 같고 `log`도 없을 때만 생략해야 합니다.

2. **P5 (`plan-wave21.md:65`): `commandEvent`와 `claudeTool`만 고치면 Codex와 agy가 빠지고 작업 기록 원문도 사라짐**
   - `app/src/main/agents/activity.ts:75`의 `commandEvent` 정규식은 `tools/agent/run`이 붙은 Claude Code 명령만 잡습니다. Codex는 `tools/agent/run` 없이 `python3 tools/animate/clip.py ...`를 실행하므로(`agent-runner.test.ts:122` 참조) 이 표에 걸리지 않습니다.
   - `partrig` MCP 도구(`anim_read`, `anim_patch`, `anim_timing` 등)를 `claudeTool`(`activity.ts:41-59`) 기본 줄에 넣으면 `claude()`(`activity.ts:225-228`)가 `log`에도 같은 문자열을 써서 작업 기록의 원래 도구 이름(`mcp__partrig__anim_patch`)이 사라집니다. 게다가 Codex(`activity.ts:278` `mcp_tool_call`)와 agy(`activity.ts:162` `agyStep`)는 `claudeTool`을 부르지 않습니다.

3. **E4 (`plan-wave21.md:108`): 06 부위에서 머리의 「Aseprite로 열기」는 기준 그림(`base.aseprite`)을 열지 않음**
   - `app/src/main/assets/aseprite.ts:11-19`(`makerAsepriteFile`)는 뒤 단계부터 `.aseprite`를 찾습니다. `05-joints`에는 자체 `.aseprite` 출력이 없어 `04-touch/base.aseprite`가 열리므로 `tools/make/status.py:1041-1043`(`aseprite_edited(d)`)에 걸려 "관절과 부위를 다시 만들어야 합니다"가 맞습니다.
   - 반면 `06-parts`에는 자체 출력 `06-parts/<char>.aseprite`(`tools/make/steps/06-parts.md:41`)가 있어 머리의 단추가 `06-parts/<char>.aseprite`를 엽니다. 이 파일을 고쳐도 `status.py:986-991`의 `aseprite_edited(d)`(`04-touch/base.aseprite`만 검사)에는 걸리지 않고, 대신 앱이 `06-parts/<char>.aseprite`의 손수정을 `recompose.png`나 부위 JSON으로 읽어 들이지 않습니다. 두 단계에 같은 문구를 붙이면 06에서는 사실과 다릅니다.

4. **D4 (`plan-wave21.md:135`): `held: false` 아이템에 `held`와 `06-poses`를 바로 붙이면 잡는 점이 없어 실패함**
   - 계획은 D1과 같은 장치로 `held`·`madeFor`·`06-poses`를 더하고 `writeWeaponPoseReferences`(`main/maker/ipc.ts:322-323`)를 직접 쓴다고 적었습니다.
   - 그러나 `app/src/main/maker/weaponPoses.ts:10-15`, `tools/make/poses.py:45-48`, `app/src/main/assets/staticRegistration.ts:144`는 모두 `item.json`에 유효한 `grip: [x, y]`가 있어야 동작합니다. 처음에 `held: false`로 만든 아이템은 `item.json`의 `grip`이 `null`이라 `writeWeaponPoseReferences`가 즉시 `"확정할 아이콘과 잡는 점을 읽을 수 없습니다."`로 실패합니다. `06-poses` 바로 붙이기는 이미 `held: true`(잡는 점 확정됨)인 무기 아이템에만 열거나, `held: false` 아이템은 05 마무리에서 잡는 점을 먼저 정하게 해야 합니다.

5. **D4 (`plan-wave21.md:136`): 처음 자세를 붙이는 아이템에는 앱으로 저장한 `combat`이 있을 수 없음**
   - `app/src/main/assets/itemCombat.ts:23`은 `weaponItem(game, name)`(이미 `poseSet`이 등록된 무기)이 아니면 `combat` 저장을 거절합니다. 자세가 없던 아이템에 처음 `06-poses`를 붙일 때는 앱이 기록한 `combat`이 존재하지 않습니다(손으로 `item.json`을 고쳤거나 이미 `poseSet`이 있는 무기를 다시 등록할 때만 해당).

6. **파일 이름·줄 번호 오류 (`plan-wave21.md:46, 167`)**
   - 167줄 겹침 표의 `main/maker/files.ts`는 존재하지 않는 파일입니다. 실제 파일은 **`shared/maker/files.ts`**(122줄이 인용한 589–595줄)입니다.
   - 46줄의 `main/watch.ts:159-160`도 실제 `ignoredFile` 정의는 **`main/watch.ts:160-161`**입니다(159줄은 `isTouchEditor`의 닫는 괄호).

## 2. 빠진 것

1. **P2 (`plan-wave21.md:38, 41`): 작업 줄 경과 시간 계산용 `activityAt?` 필드 누락**
   - 41줄은 작업 줄 글이 바뀐 시각부터 경과를 센다고 했지만, 38줄은 `AgentRunView`에 `movedAt?`만 더합니다. `activity`가 바뀐 시각(`activityAt?`)을 `AgentRunView`·`view()`·`readRecord`에 함께 두지 않으면 다른 항목이나 탭을 다녀와 `AgentHandoff`가 다시 마운트될 때 경과를 계산할 수 없습니다.

2. **P3 (`plan-wave21.md:51-54`): `07-directions`의 판 번호, `04-touch` `hints.json` 갱신 시점, `workingStage`의 `readJson` 권한 누락**
   - 53줄 `06-poses`는 `sources/<자세>-v*.json`으로 여러 판을 보면서 54줄 `07-directions`는 `sources/<방향>-v1.json`으로 1판만 고정했습니다. 재생성(`v2`)이 있으면 놓칩니다.
   - 51줄 `04-touch`는 `hints.json`을 `"살펴볼 곳 n곳 남음"`으로 세지만, `tools/make/touch.py:643-644`는 `touch.py`를 다시 돌릴 때만 `hints.json`을 다시 쓰며 의도한 디테일 힌트도 그대로 남습니다.
   - `app/src/main/maker/usecases.ts:861`의 `workingStage`는 현재 `store: Pick<MakeAssetRepo, 'listFiles'>`만 받습니다. `patches.json`·`hints.json`·`look.json`·`requests/directions.json`을 읽으려면 `readJson`까지 넘겨야 합니다.

3. **E1 (`plan-wave21.md:88-90`): `DesignMarkup.tsx`의 기존 반영 단추 처리와 `maker-preview.spec.ts:668` 문구 누락**
   - `app/src/renderer/assets/maker/progress/DesignMarkup.tsx:98-112` 대화상자 안에 이미 있는 「Aseprite 저장 반영」 단추를 그대로 둘지 뺄지 정하지 않았습니다.
   - `Progress.tsx:1113`은 이미 `"Aseprite에서 저장한 내용이 그림에 반영되지 않았습니다."`를 보여 주며 `app/tests/e2e/maker-preview.spec.ts:668`이 이 정확한 문구를 검사합니다. E1이 문구를 바꾸면 676줄뿐 아니라 668줄도 함께 고쳐야 합니다.

4. **E2 (`plan-wave21.md:94-96`): `directions.py --reflect-aseprite`의 `status.prepare` 우회, 방향별 `openAseprite` 경로, 미반영 상태 필드 누락**
   - `tools/make/directions.py:319`는 시작 시 `status.prepare(d)`를 호출합니다. `.aseprite`를 손수정한 뒤라면 `status.py:1040-1049`가 입력 불일치(`inputs: ok=False`)를 `status.json`에 써 버리고 정지합니다. 반영 모드는 `touch.py:551`처럼 `status.load`로 읽고 `status.json`의 `inputs`·`checks`·`endedAt`을 직접 갱신해야 합니다.
   - 방향마다 「Aseprite로 열기」를 두려면 `app/src/main/assets/aseprite.ts:30-37`(`source === 'maker'` 분기는 현재 `motion` 인자를 무시함)과 `main/assets/ipc.ts`·`preload`·`AsepriteButton`에 특정 제작 파일 지정 경로가 필요합니다.
   - 반영하지 않은 `07-directions/*.aseprite`를 화면에 알릴 `MakerView` 상태 필드(04의 `touchAsepriteUnexported`, `shared/contracts/maker.ts:122`에 해당)도 정의해야 합니다.

5. **E3 (`plan-wave21.md:101-103`): `draft.aseprite` 수정 시 `job.state === 'failed'` 붕괴와 고정 컷(`userPoses`)·경로 시간(`validate_path`) 처리 누락**
   - `app/src/main/assets/animation.ts:593-596, 743`은 `draft.aseprite` 해시가 `result.json`과 다르면 예외를 던져 `job.state = 'failed'`로 바꾸고 `sheet`·`durations`·`checks`를 모두 비웁니다. 이때 `AnimationPanel.tsx:679`의 주 단추가 「실행」(에이전트 시작)으로 바뀌고 `animationTarget.ts:58`이 할 일 목록에서 「멈춘 것」으로 내립니다. `recheck` 실패 시에도 `result.json`을 덮어쓰면 안 되므로, `AnimationView`에 미검사 수정 상태를 별도로 두어 일반 실패와 분리해야 합니다.
   - `tools/animate/clip_pkg/review.py:334-337`은 `userPoses`(고정 자세 컷) 픽셀이 부위 재조립과 1픽셀이라도 다르면 실패하고, `review.py:378`의 `validate_path`는 프레임 시간이 바뀌면 실패합니다. 사람이 고정 컷이나 컷 시간을 Aseprite에서 손본 뒤 `recheck`을 누를 때의 동작이 빠져 있습니다.

6. **D1·D4 (`plan-wave21.md:120-122, 135`): `extend` 결정의 `kind`, `apply_decisions` 동작, `manifest.view` 조건 누락**
   - `shared/maker/files.ts:586`과 `tools/make/status.py:707`은 결정 `kind`를 `confirm`, `pick`, `redo`, `fix` 네 가지만 허용합니다. `extend`를 `redo`에 얹으면 `status.py:783-896`이 새 단계를 `archive`하고 `attempt`를 `2`로 올려 버립니다. 새 `kind: 'extend'`를 추가하면 `files.ts`, `status.py`, `job.ts`, `stages.ts:205`, `StageNotes.tsx:16`을 모두 고쳐야 하므로 방식을 정해야 합니다.
   - `tools/make/status.py:322`는 `(manifest.get("view") == "quarter") != (spec["directions"]["set"] == "quarter")`를 검사합니다. 옛 옆모습 게임에서 만든 캐릭터(`manifest.view` 없음)를 쿼터뷰 게임에서 붙이려 할 때 막히므로, D1 조건에 `manifest.view` 확인을 넣어야 합니다.
   - 붙인 직후 자동 실행(`agents.continueAfterDecision`)이 이어지려면 `app/src/main/maker/agentTarget.ts:238`(`wantsAgent`)이 반응하도록 새 단계의 `waiting`에 `extend` 결정이 걸려야 합니다.

7. **D2 (`plan-wave21.md:126`): 등록 에셋 화면(`AssetsTab.tsx`)이 제작 상태와 에이전트 작업 여부를 읽는 경로 누락**
   - D2는 등록 에셋 화면에서 붙일 수 없는 이유("에이전트가 작업 중입니다", "쿼터뷰의 부위 캐릭터는 방향 세트를 붙일 수 없습니다" 등)를 표시합니다. 지금 `AssetsTab.tsx`의 `CharacterView`와 `overview`에는 제작 `spec`(`parts`, `held`, 미완료 단계·대기 결정)과 에이전트 실행 상태가 다 들어 있지 않으므로, 붙이기 가능 여부와 사유를 내려 주는 조회 경로를 정해야 합니다.

## 3. 겹침

1. **`app/src/shared/contracts/maker.ts` — 21-1과 21-2 병렬 충돌 (겹침 표 누락)**
   - `21-1` P3가 `MakerView['workingStage']`에 `progress?: string`을 더하고, `21-2` E2가 07 방향 Aseprite 미반영 상태(122줄 `touchAsepriteUnexported` 옆)를 `MakerView`에 더합니다. 두 묶음이 동시에 진행됩니다.

2. **`app/src/main/maker/ipc.ts` — 21-2가 끝에만 더하지 않고 `makerGet`(91–118줄)도 수정**
   - 겹침 표(`plan-wave21.md:161`)는 21-2와 21-3이 끝에만 처리기를 더하고 기존 줄은 고치지 않는다고 적었습니다. 실제로 `21-2` E2는 `makerGet`(`ipc.ts:91-118`)에 07 Aseprite 미반영 확인을 추가해야 합니다.

3. **`app/src/renderer/assets/maker/Progress.tsx`와 `TodoTab.tsx` — 21-3(D3) 누락, E2·E4의 실제 컴포넌트 누락**
   - 겹침 표(`plan-wave21.md:159`)는 `Progress.tsx`에 21-1과 21-2만 적었으나, `21-3` D3(131줄)의 "등록 영수증에 기존 동작 n개 안내"는 `app/src/renderer/todo/TodoTab.tsx`와 `Progress.tsx`의 영수증 영역을 건드립니다(`TodoTab.tsx`가 표에 없음).
   - `21-2` E4의 머리 「Aseprite로 열기」 단추는 `Progress.tsx`가 아니라 **`MakerActions.tsx:68`**과 **`AssetPage.tsx:95`**에서 만들어 넘기고, E2의 방향 그림 확인은 **`DirectionsOutput.tsx`**에 있습니다.

4. **`app/src/main/assets/ipc.ts`와 `app/src/main/assets/aseprite.ts` — 겹침 표 누락**
   - `21-2` E2(방향별 `.aseprite` 열기)와 E3(`animationRecheck` IPC)가 두 파일을 고칩니다. 21-4가 21-2 뒤 애니메이션 화면을 손대면 같은 IPC 파일이 이어집니다.

5. **`tools/make/status.py` — 21-2와 21-3의 경계 확정 필요**
   - 겹침 표(`plan-wave21.md:162`)는 21-2가 필요하면 리드에게 알리고 `status.py`를 고친다고 했습니다. E2를 `touch.py`처럼 `directions.py` 안에서 `status.load`와 `status.json` 직접 갱신으로 처리하도록 못 박으면 `status.py`는 `21-3` 전용으로 깔끔하게 분리됩니다.

## 4. 줄일 것

1. **P3의 파일 기반 세부 수치 파싱 (`plan-wave21.md:46-56`, 21-1)**
   - `04-touch`(`patches.json` 이유 묶음·`hints.json`·`checks.json`), `06-parts`(`draw/*.in.json`·`.take.json`·`look.json`), `06-poses`, `07-directions` 네 단계의 내부 JSON을 앱(`usecases.ts`)이 직접 파싱합니다. `04-touch`의 `hints.json`은 `touch.py`를 다시 돌리기 전까지 줄지 않고 `06-parts`는 `--recut` 뒤 수가 줄어 오히려 헷갈릴 수 있습니다.
   - `P1`(「생각하는 중」) + `P2`(도구 경과 + 5분 넘으면 「마지막 출력 n분 전」) + `P4`(높이 고정) + `P5`(애니메이션 사람 말)만으로도 H2(17분 고착)는 풀립니다. P3를 남기더라도 파일 개수만 세면 되는 `06-poses`와 `07-directions`까지만 두고 `04-touch`·`06-parts` 내부 JSON 파싱은 빼는 편이 가볍습니다.

2. **P2의 앱 재시작 후 `output.log` 수정 시각 복원 (`plan-wave21.md:39`, 21-1)**
   - 앱을 다시 켜서 이어 받은 실행(`fromDisk` orphan)은 이미 흐름이 끊겨 `activity`가 안내 문구로 고정되는 드문 경우입니다. 여기에 `output.log`의 `statSync` 분기까지 얹을 실익이 작으므로 실행 중인 세션(`live`)의 `movedAt`만 다루면 충분합니다.

3. **E2의 방향 그림 `patches.json` 역산 반영 (`plan-wave21.md:94-97`, 21-2)**
   - 04(`touch.py`)는 이미 백엔드가 있어 E1은 단추만 꺼내면 끝나지만, E2는 `.aseprite` 차이를 `patches/<방향>/patches.json`으로 역산하고 `status.json` 입력 해시 갱신, `watch.ts`, 방향별 `openAseprite` IPC, `DirectionsOutput` UI까지 새로 뚫어야 합니다.
   - `21-2`는 백엔드가 있는 **E1(04)**과 손수정 빈도가 가장 높은 **E3(애니메이션)** + **E4(05 경고)**에 집중하고, E2는 뒤로 미루거나 `patches.json` 역산 없이 "수정된 `.aseprite` 내보내기 → `work/<방향>.png` 갱신 → 검사·입력 해시 갱신"으로 단순화하는 편이 맞습니다.

4. **D4의 `item.json` `combat` 자동 병합 (`plan-wave21.md:136`, 21-3)**
   - 「틀린 곳 5번」대로 `itemCombat.ts:23` 때문에 자세가 없던 아이템에는 앱으로 저장한 `combat`이 들어 있을 수 없습니다. 처음 `06-poses`를 붙이는 흐름에서는 기존 재등록 경로만으로 충분하므로 `staticRegistration.ts`의 JSON 병합 분기는 빼고, D4는 `held: true` 무기 아이템에 `06-poses`를 붙이는 핵심 흐름에 집중하는 편이 안전합니다.
