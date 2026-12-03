틀린 곳 6, 빠진 것 5, 겹침 4, 줄일 것 3

# Wave 21-4 계획 검증 (agy)

- 대상: `docs/design/app-update/plan-wave21.md` 「21-4 애니메이션 흐름」(S1–S8, main `87257e05`)
- 기준: `reviews/W21-walk.md`, `main`, `app/w21-1`, `app/w21-2`, `app/w21-3`

## 1. 틀린 곳

1. **S5 (`plan-wave21.md:183-184`): `runner.ts` 줄 번호가 `w21-1`에서 바뀌었고, "성공 명령 뒤 거절 무시" 규칙은 기존 단위 시험과 충돌함**
   - `main/agents/runner.ts:371-373`은 `main` 기준이며, `app/w21-1` 브랜치에서는 **`runner.ts:380-383`**입니다.
   - 184줄의 "거절 뒤에 에이전트가 다른 명령을 성공시키고 이어서 일했으면 그 거절은 막힘 이유가 아닙니다"는 기존 단위 시험 **`app/tests/unit/agent-runner.test.ts:153-165`**와 정면으로 충돌합니다. 이 시험은 `partrig.edit` 실패(`blockCandidate`) 뒤에 `command_execution`이 `exit_code: 0`으로 성공하고 멈춘 경우에도 `state: 'failed'`와 `blockedReason`을 유지할 것을 검증합니다(실제 막힌 실행도 멈추기 전에 `Read`나 조회 명령을 성공시킬 수 있음).
   - `S5`의 실제 원인은 **`app/src/main/assets/animationTarget.ts:73-80`에 `progress` 메서드가 없어** `runner.ts:362-368`(`app/w21-1`)이 애니메이션 실행의 `l.record.advanced`를 한 번도 계산하지 못하기 때문입니다(`makeTarget`은 `agentTarget.ts:229-234`에 `progress`가 있음). `animationTarget.progress`를 구현해 `result.json` 갱신(또는 `status.json`의 `review`·`updatedAt`)으로 `advanced: true`를 판정하면 `runner.ts`의 막힘 판단과 기존 시험을 깨지 않고 해결됩니다.

2. **S6 (`plan-wave21.md:190`): `canEditPose`가 부위 리그 유무를 검사하지 않아 숨기기만 해서는 버그가 남음**
   - 계획은 "`AnimationPanel.tsx:339`의 「핵심 자세 잡기」는 쓸 수 없는 캐릭터(`canEditPose`가 거짓)에서는 숨기고"라고 적었습니다.
   - 실제 `app/src/renderer/assets/AnimationPanel.tsx:204, 263`은 `canUseRig: !reference`이고 `canEditPose`도 `form.canUseRig && source && ...`만 볼 뿐 **부위 리그 존재 여부(`character.body !== null` 또는 `06-parts/rig.json`)를 검사하지 않습니다.** 그래서 `W21-walk.md:72`에서 리그가 없는 숯쟁이와 사서에서도 `canEditPose`가 참이라 단추가 켜져 있었습니다. `canEditPose`가 거짓일 때 숨기기 전에 `canUseRig` 자체에 부위 리그 유무 조건을 먼저 넣어야 합니다.

3. **S2 (`plan-wave21.md:164`): `clip.py import`만 보면 부위 리그(`rigbuild`) 갈래와 파일 번호 차이를 놓침**
   - 계획은 "`clip.py import`가 `import.json`과 `frame-<n>.png`를 씀"이라고 적었습니다.
   - 실제로는 `tools/animate/clip_pkg/frame_import.py:172, 177`(`clip.py import`)은 **`frame-1.png`~`frame-N.png`(1부터 시작)**을 쓰고, 부위 리그 갈래인 `tools/animate/clip_pkg/rig_ops.py:239`(`clip.py rigbuild`, `W21-walk.md:17`의 정찰병 공격)은 **`frame-0.png`~`frame-(N-1).png`(0부터 시작)**을 씁니다. 또 부분 다시 요청(`import --only ... --out fix-v2`, `W21-walk.md:317`)은 하위 폴더 `fix-v2/frame-*.png`에 씁니다. `import`만 가정하거나 1부터 시작하는 이름만 읽으면 부위 리그 캐릭터에서는 여전히 빈 무대이거나 첫 프레임이 빠집니다.

4. **S8 (`plan-wave21.md:203`): 애니메이션 항목의 `updatedAt`은 끝난 시각이 아니라 요청 생성 시각(`createdAt`)임**
   - `TodoTab.tsx:203`에서 가장 최근에 끝난 항목을 고르려 해도, **`app/src/main/assets/animationTarget.ts:50`**(`main`과 `app/w21-2` 동일)은 `const at = row.createdAt`을 씁니다(요청을 만든 시각이지 끝난 시각 `status.updatedAt`이 아님).
   - 반면 `makeTarget`(`agentTarget.ts:84`)은 단계가 끝난 `status.json`의 `updatedAt`을 씁니다. `animationTodoRows`(`main/assets/animation.ts:983`)와 `animationTarget.ts:50`이 끝난 시각(`status.updatedAt` 또는 `result.json` 시각)을 넘기지 않으면, 10분 걸려 방금 끝난 동작이 그사이에 끝난 제작 단계보다 옛 항목으로 밀립니다.

5. **S3·S6 (`plan-wave21.md:172, 192, 230`): `AssetsTab.tsx` 줄 번호가 `w21-3`에서 바뀌었고, 머리 줄 `"방향 1개"` 위치가 다름**
   - `AssetsTab.tsx:519`(`방향 1/2`)은 `main`에서는 `518`줄이고 `app/w21-3`에서는 **`596`줄**입니다.
   - `AssetsTab.tsx:672`(노멀맵 안내)는 `app/w21-3`에서 **`751`줄**입니다.
   - S3(172줄)의 머리 줄 `"동작 1개 · 방향 1개"` → `"방향 그림 1개"`는 `AssetsTab.tsx`가 아니라 **`app/src/shared/animation.ts:101-106`**의 `characterMotionSummary`(`AssetsTab.tsx:503`과 `main/assets/scan.ts:333`이 공유)에 있습니다.

6. **S1 (`plan-wave21.md:159`): 모든 `Skill` 호출을 「글 다듬는 중」으로 바꾸면 다른 스킬에도 오표시**
   - `app/w21-1:app/src/main/agents/activity.ts:56`의 `case 'Skill'`은 `clear-writing`뿐 아니라 에이전트가 부르는 모든 스킬을 받습니다. `W21-walk.md:98, 168`의 `clear-writing`만 `"글 다듬는 중"`으로 두고, 다른 스킬은 `"지침 확인하는 중"`이나 `"도구 준비하는 중"`처럼 일반 문구로 나눠야 합니다.

## 2. 빠진 것

1. **S3 (`plan-wave21.md:171`): 앞 동작의 「동작 방식」을 읽어 올 저장 경로 누락**
   - `AnimationPanel.tsx:205-217`(`openDirection`)은 `character.motions`만 읽고, `asset.json`에는 등록된 동작의 `style`이 없습니다. 앞 동작의 `style`과 `styleHint`는 게시된 요청 폴더의 `request.json`(`useAnimationJobs`가 내려 주는 `jobs` 중 `published` 요청, `AnimationPanel.tsx:394`)에만 있으므로, `openDirection`이 `jobs`에서 기준 동작의 게시 요청을 찾아 `style`을 매칭하는 경로를 정해야 합니다.

2. **S4 (`plan-wave21.md:176-178`): `w21-2`의 `edited`(손수정 미검사) 상태와 비활성 사유 우선순위 누락**
   - `app/w21-2:AnimationPanel.tsx:727`은 손수정 미검사(`edited`) 상태에서 `<details ref={redoDetails} inert={edited}>`로 접힘 영역을 잠급니다. 범위 줄(「수정 대상 · 1개 (4번)」)을 `<details>` 밖으로 뺄 때 `edited` 상태에서도 보일지 숨길지 정해야 합니다.
   - 177줄의 꺼진 단추 이유("고칠 점을 적으면 누를 수 있습니다")도 `pathTimesConflict`·`missingMarks` 같은 다른 비활성 이유와 겹칠 때의 우선순위가 필요합니다.

3. **S7 (`plan-wave21.md:197`): 작업 중 `KeyR` 단축키 차단 누락**
   - `app/w21-2:AnimationPanel.tsx:657`의 `canRedo`에서 작업 중(`job.running || run?.state === 'running'`)을 빼더라도, 583줄의 `KeyR` 키보드 단축키 조건(`if (e.code !== 'KeyR' || edited || job.state === 'published' || job.superseded) return`)을 함께 막지 않으면 작업 중에도 `R` 키가 동작합니다.

4. **S1 (`plan-wave21.md:159`): `human_check.py`의 Codex(무래퍼) 명령 매칭 누락**
   - `app/w21-1:app/src/main/agents/activity.ts:105`의 `make` 도구 정규식은 여전히 `^tools/agent/run\s+`를 필수로 요구합니다(`101`줄의 `clip.py`만 선택으로 풀림). `tools/make/human_check.py`를 105줄 아래에 그대로 더하면 Codex 실행에서는 매칭되지 않으므로 `tools/agent/run`을 선택으로 풀어야 합니다.

5. **S2 (`plan-wave21.md:164`): 실행 중 프레임을 전달하는 IPC/계약과 `watch.ts` 갱신 경로 누락**
   - `main/assets/animation.ts:730-732`는 `job.state === 'review'`일 때만 `sheet`를 채웁니다. 실행 중(`working`·`requested`)에 `frame-*.png`를 무대에 그리려면 `AnimationView`에 진행 중 프레임 필드를 더하거나 별도 IPC를 추가해야 하고, `watch.ts:164-165`는 `.png`를 무시하므로 `import.json` 변경 이벤트로 다시 불러오는 흐름을 확인해야 합니다.

## 3. 겹침

1. **`app/src/shared/animation.ts` — 21-2, 21-3, 21-4 세 묶음이 모두 수정 (겹침 표에서 누락)**
   - 실제 `app/w21-2`와 `app/w21-3` 브랜치 둘 다 `app/src/shared/animation.ts`를 고쳤습니다. `21-4`도 S3(`characterMotionSummary`, 101줄)과 S2(진행 중 프레임 형식)로 같은 파일을 고치므로 겹침 표(`plan-wave21.md:215-231`)에 추가해야 합니다.

2. **`app/src/renderer/todo/TodoTab.tsx` — 21-4가 자동 선택뿐 아니라 영수증 그림(440줄)도 수정 (겹침 표 누락)**
   - 겹침 표(230줄)는 `TodoTab.tsx`에서 "21-4는 자동 선택만, 21-3은 영수증 안내만"이라고 적었습니다. 실제로는 `21-4` S7(198줄, 영수증 가운데 프레임)도 `TodoTab.tsx:440`(`MotionReceiptPicture`의 `frame={0}`)을 고치므로 21-3과 영수증 영역이 인접합니다.

3. **`app/src/main/assets/animationTarget.ts` — 21-2에 이어 21-4(S5·S8)가 두 곳 수정**
   - `21-2`가 55줄(`edited`)을 고쳤고, `21-4`는 S5(`progress` 메서드 추가, 73–80줄)와 S8(`updatedAt` 끝난 시각 반영, 50줄)을 함께 고칩니다. 21-2 병합 뒤 시작하므로 순서는 맞지만 21-4 작업 구역에 명시해야 합니다.

4. **`app/src/main/agents/activity.ts`·`runner.ts`와 `tools/animate/RUNBOOK.md` — 21-1·21-2와 같은 파일**
   - `21-1`이 `activity.ts`·`runner.ts`를, `21-2`가 `tools/animate/RUNBOOK.md`를 고쳤습니다. `21-4`(S1, S5, S7)는 이 파일들을 이어서 고치므로 21-1과 21-2가 `main`에 들어간 뒤 `main`에서 분기하는 순서를 지켜야 합니다.

## 4. 줄일 것

1. **S2의 실행 중 무대 개별 프레임 나열 (`plan-wave21.md:164-165`)**
   - `import`(1-based `frame-1..N.png`), `rigbuild`(0-based `frame-0..N-1.png`), 부분 재요청(`fix-v2/frame-*.png`) 세 갈래를 모두 감지해 `AnimationView`·IPC·무대 레이아웃(크기 고정 + 다수 PNG 로드)까지 새로 뚫어야 해 `21-4`에서 가장 큰 작업입니다.
   - `21-1` P1·P2·P5로 작업 줄이 이미 사람 말과 경과 시간으로 살아났으므로, 무대에는 제작 화면(`Progress.tsx:157-180`)처럼 **기준 그림 + 안내 한 줄("에이전트가 동작을 만드는 중입니다. 다른 에셋을 작업해도 됩니다.")**만 먼저 두고 실행 중 프레임 나열은 뒤로 미루는 편이 가볍습니다.

2. **S3의 「오른쪽 위 방향 요청」 앞 동작 방식 자동 계승 (`plan-wave21.md:171`)**
   - `asset.json`에 `style`이 없어 과거 게시된 요청 폴더(`request.json`)를 뒤져 프리셋 `styleId`로 역매칭해야 합니다. 방향 요청 폼에서 동작 방식을 한 번 고르는 비용보다 예외 처리(직접 적기, 삭제된 요청, 옛 요청)가 큽니다. `openDirection`(`AnimationPanel.tsx:212`)에서 `?? 'agent'`를 `?? null`로 바꿔 S6 안내("아래에서 고르세요")가 뜨게 하거나, `jobs`에 남아 있을 때만 채우는 정도로 줄이면 충분합니다.

3. **S4의 「고칠 곳 표시」·「수정」 설명 문구와 반복 동작 경고 (`plan-wave21.md:178-179`)**
   - H4의 핵심은 「4번만 다시 요청」 단추 글, 접힘 밖 범위 줄, 꺼진 이유 한 줄입니다. 여기에 두 기능 설명과 반복 동작 경고까지 한꺼번에 얹으면 확인 화면 오른쪽 칸이 다시 길어집니다. 설명 문구는 `?` 도움말로 넘기고 화면에는 단추 글·범위 줄·꺼진 이유만 두는 편이 간결합니다.
