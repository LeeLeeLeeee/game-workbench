틀린 곳 6, 빠진 것 5, 겹침 5, 줄일 것 4

# Wave 22 계획 검증

대상: `docs/design/app-update/plan-wave22.md` (`main` `f00d2e8a`) 및 근거 조사 `research/w22-frames.md`, `research/w22-directions-undo.md`, `research/w22-reflect.md`.

## 1. 틀린 곳

1. **`rigbuild` 감시 이벤트 시점** (`plan-wave22.md:47`, `research/w22-frames.md:44, 57`)
   - 계획과 조사는 `rigbuild`가 `frame-0..N-1.png`를 쓴 뒤 `rig-check/check.json`이 이벤트를 내서, `rigbuild` 검사가 도는 몇 분 동안 루트 PNG를 보여 줄 수 있다고 적었다.
   - 실제 `tools/animate/clip_pkg/rig_ops.py:58-62, 238-244`와 `tools/animate/rig_partrig.py:234-240`을 보면 `rig_check`는 외부 검사 프로세스(`timeout=600`)가 **끝날 때** `rig-check/check.json`을 쓰고, `pristine_build`는 시스템 임시 폴더(`tempfile.TemporaryDirectory`)를 쓴다. `frame-0..N-1.png`를 쓴 직후 검사가 도는 동안에는 감시 이벤트가 나지 않고, `check.json`이 쓰인 직후 곧바로 `draft.aseprite`까지 생성된다(`rig_ops.py:253-282`).

2. **07 머리글의 「Aseprite로 열기」가 그대로 남는 문제** (`plan-wave22.md:104`)
   - R3는 `DirectionsOutput`의 방향 줄마다 「Aseprite로 열기」를 두면 "머리의 「Aseprite로 열기」가 첫 방향만 여는 문제도 이것으로 풀립니다"라고 적었다.
   - 실제 `app/src/renderer/assets/maker/Progress.tsx:432-434, 917-918`과 `MakerActions.tsx:68`은 `reviewAseprite`가 있거나 `touchFile`이 있을 때만 머리 단추(`frame?.aseprite`)를 숨긴다. 07 단계에서 머리 단추를 숨기지 않으면 중복으로 남아 여전히 첫 방향만 연다.
   - 또 `makerAsepriteFile`(`app/src/main/assets/aseprite.ts:11`)은 `Pick<MakerView, 'job' | 'dir'>`만 받아 `spec`이 없으므로 `directionInfo(spec)`으로 검증하려면 인자에 `spec`을 더하거나 `asepriteAssetFile`에서 검증해야 한다.

3. **06 반영에서 `poses.run` 재사용 시 진입·실패 동작** (`plan-wave22.md:142`, `research/w22-reflect.md:57`)
   - P3과 조사는 `poses.run`에서 `begin`(`status.start`)과 `build_animation`만 건너뛰면 06 반영에 쓸 수 있다고 적었다.
   - 실제 `tools/make/poses.py:141`은 맨 앞에서 `require_pose_step(d)`를 불러, 모든 검사가 통과한 확인 대기(`status.py:917-930`)에서 `status.Stop`으로 바로 중단된다.
   - 게다가 `poses.py:216-220`의 `except` 블록은 예외가 나면 `record_checks(d, STEP, "failed", [], outputs, ...)`로 `status.json`을 `failed`로 덮어쓴다. 실패 시 기존 확인 대기 상태를 보존하려면 이 `except` 경로도 반영 모드에서 분리해야 한다.

4. **`animationOpen` 파일 위치 오기** (`plan-wave22.md:160`)
   - 묶음 겹침 표는 22-4의 `animationOpen` 사본 생성을 `main/assets/aseprite.ts`로 적었다.
   - 실제 `animationOpen` 핸들러는 `app/src/main/assets/ipc.ts:95-100`, 작업 파일 확인은 `app/src/main/assets/animation.ts:1454-1461`에 있다. `app/src/main/assets/aseprite.ts:66-77`의 `launchAseprite`는 파일 경로만 받아 실행하므로 요청 폴더나 `result.json`을 알지 못한다.

5. **`touch.edits`의 반투명·캔버스 크기 거절 설명** (`research/w22-reflect.md:93`)
   - 조사는 반투명 칸과 캔버스 크기 변경을 함께 묶어 `touch.edits`가 `sys.exit`한다고 적었다.
   - 실제 `tools/make/touch.py:137-145`에서 `edits`는 캔버스 크기 불일치만 `sys.exit("base.aseprite is ...")`로 종료하고, 반투명 칸(`0 < alpha < 255`)은 `drawn[..., 3] > 0`으로 불투명처럼 취급해 그대로 패치로 만든다. 04에서 반투명을 거르는 곳은 `touch.py:586`의 `np.array_equal(flat, base)`다. 07·06 반영에서 `np.array_equal` 비교를 빼먹으면 반투명 수정이 불투명으로 뭉개져 통과한다.

6. **22-2 머리 단추의 `n`과 확인 창 요청 건수 모순** (`plan-wave22.md:73-74`)
   - B3는 머리 단추 `빠진 방향 모두 요청 (n건)`의 `n`을 "모든 동작에서 목록에 단추가 나오는 방향의 합"으로 정하면서, 확인 창에서는 `directionRequest`가 `null`인 동작을 빼고 단추를 「n건 요청」이라고 적었다.
   - 뺀 동작이 하나라도 있으면 머리 단추의 `n`과 실제 요청 건수가 어긋나고, 모든 빠진 방향이 뺀 동작에 속하면 요청할 것이 0건인데 머리 단추가 뜨는 문제가 생긴다.

## 2. 빠진 것

1. **22-3 (R2): 07 반영 후 검사 실패 시 재반영 단절 및 `inputs` 실패 검사 예외**
   - `tools/make/directions.py:309-311`은 `ok`가 참일 때만 `extra_inputs=[o["file"] for o in outputs]`를 기록한다. 사용자가 Aseprite에서 고치다가 실수로 팔레트 밖 색을 찍거나 키·발 줄이 1px 어긋난 채 반영하면 `ok = False`가 되어 `status.json`의 `inputs`에서 `.aseprite` 해시가 사라진다. 그 뒤 Aseprite에서 고쳐 저장해도 앱이 변경을 감지하지 못하고, 반영 명령도 "모든 검사가 통과한 상태" 조건에 막혀 다시 반영할 수 없다.
   - 또 `<d>.aseprite` 수정 뒤 `status.py prepare`가 한 번이라도 돌면 `07-directions.checks`에 `id: "inputs"` 실패 검사가 붙는다(`tools/make/status.py:1046-1049`). R2 진입 조건이 `all(c["ok"] ...)`로만 검사하면 이 상태에서 반영이 거절되므로 `inputs` 검사는 제외해야 하며, 명령 인자 `ATTEMPT`와 현재 `record["attempt"]` 일치 검사도 명시해야 한다.

2. **22-3 (R3) · 22-5 (P4): `DirectionsOutput`·`PosesOutput`과 `Progress.tsx`의 상태 연동 및 완료 단계 숨김**
   - 계획은 반영 버튼과 상태 줄을 `DirectionsOutput`과 `PosesOutput` 안에 둔다고 적었지만, `FinalOutputProps`(`app/src/renderer/assets/maker/FinalOutput.tsx:19-33`)에는 `onChanged`, `frozen`/`busy`, `waiting`, `run`이 없다.
   - 또 `Progress.tsx:779-780`에 따라 두 컴포넌트는 확정 완료 뒤(`stage.id === 'complete'`, `step.state === 'done'`)에도 그대로 렌더된다. 04처럼 `Progress.tsx` 옆 패널에 공통으로 두거나 `FinalOutputProps`로 상태와 `step.state === 'needs_review'` 조건을 내려 주지 않으면, 확정 뒤에도 반영 버튼이 보이거나 반영 중 확정을 동시에 누를 수 있다.
   - 미반영 저장이 있을 때 UI의 확정 버튼(`Progress.tsx:519` `canConfirmNow`)을 미리 끌지, 눌러서 R1·P2 거절 문구를 보일지도 정해 두어야 한다.

3. **22-1 (F2): `anim_*`의 `log.jsonl` 쓰기 순서 때문에 `edits`가 1 밀리는 문제**
   - `tools/partrig/partrig/anim.py:261-267`은 `os.replace(out, path)`로 `draft.aseprite`를 먼저 교체한 뒤, `aseprite.export_all_frames`로 `_compare` 이미지를 만들고(수백 ms~수 초) 맨 마지막 266행에서 `.partrig-anim/log.jsonl`에 기록한다.
   - `app/src/main/watch.ts:160-163`은 `draft.aseprite`만 감시하고 `.jsonl`은 무시하며, `liveStamp`도 `draft.aseprite`와 `frame-*.png`만 본다. 그래서 `draft.aseprite` 교체 이벤트(200ms 디바운스) 때 `animationLiveFrames`가 먼저 돌면 방금 편집이 `log.jsonl`에 아직 없어 `edits`가 1 적게 고정되고, 다음 편집 전까지 갱신되지 않는다.

4. **22-2 (B1 · B3): `directionRequest`의 `purpose` 공백·이름 길이 검사와 전송 중 확인 창 고정**
   - B1은 `directionRequest`가 `null`을 돌려주는 조건으로 "게임에 넣은 요청 없음 · 동작 방식이 프리셋과 다름"만 적었다. 실제 `app/src/main/assets/animation.ts:420, 445`와 `AnimationPanel.tsx:189-190`은 `purpose`와 `brief`가 모두 비거나 `${of}-${dir}`가 48자를 넘으면 거절하므로, 이 두 조건도 `directionRequest`에서 걸러야 확인 창 통과 후 전송 실패를 막는다.
   - B3에서 `animationCreate`를 차례로 부르면 첫 요청 생성 직후 `maker` 감시 이벤트가 `animations` 목록을 다시 읽는다. 확인 창이 실시간 `unrequested` 목록에 묶여 있으면 전송 도중 대상 목록이나 개수가 흔들리므로, 확인 창을 열 때 대상 목록을 스냅샷으로 고정해야 한다.

5. **22-4 (U3): 「고치기 전으로」 활성화 조건과 되돌린 뒤 안내 줄 유지**
   - `app/src/renderer/assets/AnimationPanel.tsx:731`의 「고친 그림 다시 검사」는 `edited && !job.stale && !job.running && !finishing && known`일 때만 뜬다. 「고치기 전으로」도 같은 조건(`&& job.revertable`)으로 묶어야 에이전트 마무리 중이나 실행 상태 미확인 시 오동작하지 않는다.
   - 되돌리기가 성공하면 `edited`가 `false`로 바뀌며 `AnimationPanel.tsx:530-533`이 `recheckError`를 지우고 `749-753`의 edited 안내 줄도 비워진다. 되돌린 뒤 안내 한 줄("Aseprite에 열어 둔 창은 저장하지 말고 닫으세요")이 `perform`의 `setNotice(undefined)`(`536행`)에 지워지지 않도록 `perform` 완료 시점에 `setNotice(...)`로 남기는 위치가 필요하다.

## 3. 겹침

1. **순서 문제: 22-5는 22-3이 `main`에 합쳐진 뒤에 시작해야 함** (`plan-wave22.md:27, 150, 157-158`)
   - 계획은 22-5를 "22-2나 22-4를 먼저 끝낸 사람 · main 위에서 시작"으로 두었다.
   - 그러나 22-5는 22-3이 만드는 `makerReflectAseprite` IPC와 `MakerView.asepriteUnexported` 필드 위에 `06-poses`를 덧붙인다. `codex-a`(22-1 → 22-2)가 `codex-b`(22-3)보다 먼저 22-2를 끝내면 22-3이 없는 `main`에서 22-5를 시작해 인터페이스와 파일이 충돌한다.

2. **`app/src/shared/animation.ts` — 22-1, 22-4(및 필요 시 22-2)** (`plan-wave22.md:152-164` 표에 없음)
   - 22-1(F2)이 `AnimationView`(`app/src/shared/animation.ts:259-290`)에 `liveStamp`와 새 IPC 반환 타입을 넣고, 22-4(U3)가 같은 `AnimationView`에 `revertable`을 넣는다. 22-2(B1)도 `directionRequest`를 `shared/animation.ts`에 두면 세 묶음이 모두 이 파일을 고친다.

3. **`app/src/renderer/assets/maker/Progress.tsx`와 `FinalOutput.tsx` — 22-3, 22-5** (`plan-wave22.md:152-164` 표에 없음)
   - 22-3(R3)과 22-5(P4) 모두 `DirectionsOutput`·`PosesOutput`의 반영 버튼과 `Progress.tsx`의 상태·머리 단추를 연결해야 하므로 두 파일을 함께 고친다(`Progress.tsx:779-781, 917-918, 1004, 1140-1148`, `FinalOutput.tsx:19-33, 95-96`).

4. **`app/tests/unit/animation.test.ts` — 22-1, 22-2, 22-4** (`plan-wave22.md:152-164` 표에 없음)
   - 세 묶음 모두 이 단위 시험 파일을 고친다(22-1은 `liveStamp`·프레임 고르기와 상단 `exportAnimationSheet` mock 추가, 22-2는 중복 거절, 22-4는 되돌리기). 표에는 E2E 시험만 적혀 있다.

5. **공통 Python 반영 헬퍼 파일 — 22-3, 22-5** (`research/w22-reflect.md:77`, `plan-wave22.md:162-163`)
   - 조사는 07과 06이 "내보낸 그림과 지금 그림의 차이를 patches에 덧붙이고 표현 가능을 확인"하는 공통 함수를 함께 쓰자고 했지만, 묶음 표는 `directions.py`는 22-3만, `poses.py`·`kinds/finalize.py`는 22-5만 고친다고 적어 공통 함수를 둘 파일(`touch.py` 또는 `kinds/finalize.py`)의 소유와 순서가 빠져 있다.

## 4. 줄일 것

1. **22-1 (F1–F2): 루트 `frame-0..N-1.png` 별도 합성 경로 빼고 `draft.aseprite`만 지원**
   - `import`·`hold`는 N장을 1초 안에 쓰고 곧바로 `draft.aseprite`를 만들며(`w22-frames.md:39`), `rigbuild`도 `rig_check`가 끝난 직후 `draft.aseprite`를 만든다(1절 1번). 루트 PNG만 보이는 구간이 거의 없는데 N개 파일 stat 조합, pngjs 투명 합성, 허용 목록·잘린 PNG 처리와 단위 시험까지 넣는 것은 "어느 정도까지만"에 비해 과하다. `draft.aseprite` 하나만 내보내도 진행 중 프레임 확인 목적은 충분히 달성된다.

2. **22-1 (F3): 1줄/2줄 자동 비교 배율 순수 함수와 별도 시험 파일 단순화**
   - 실행 중 무대는 정밀 검수 화면이 아니라 진행 확인용이다. 한 줄과 두 줄 배율을 매번 비교하는 새 순수 함수와 별도 테스트 파일(`animation-stage-scale.test.ts`, `w22-frames.md:90`) 대신, 8컷 초과면 두 줄로 나누는 간단한 규칙과 기존 `fitScale` 계산으로 줄여도 충분하다.

3. **22-5 (P3–P4): 이번 Wave 22는 처음부터 P1(기록 파일) + P2(확정 막기)까지만**
   - 계획(`plan-wave22.md:144`)과 조사(`w22-reflect.md:85`)도 06 반영의 무게를 인정하고 있다. 06은 네 프레임 자르기, `poses.run` 분리, 앱에서 고칠 수 없는 끝점 실패까지 얽혀 있으므로, 이번 Wave에서는 조용히 어긋난 채 등록되는 버그만 P1·P2로 확실히 막고 P3·P4는 다음으로 넘기는 편이 낫다.

4. **22-4 (U1): `animationOpen`의 구 요청 사본 보충 경로 빼기**
   - `plan-wave22.md:120`은 이번 변경 전에 봉인된 요청을 위해 `animationOpen`이 Aseprite를 띄우기 전에 sha를 확인해 `.sealed/` 사본을 뜨도록 했다. Finder로 여는 경우는 어차피 놓치고(`w22-directions-undo.md:96`), 이미 U3에 사본 없는 옛 요청에는 단추를 안 보이는 규칙이 있다. `review.py` 봉인 시 사본 저장만 두고 `animationOpen` 보충은 빼는 쪽이 단순하고 안전하다.
