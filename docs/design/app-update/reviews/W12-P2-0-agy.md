검토 · 틀린 곳 6, 빠진 것 6, 제안 4

대상: `docs/design/app-update/notes/W12-P2-0.md` (코드 기준: `~/agent-lab/game-workbench-w6-c`, 브랜치 `app/w12-p2`)
배경: `docs/design/ui-ux/ui-ux-improvement-plan.md` 3절, `docs/design/app-update/brief-w12-P2.md`, `tools/animate/RUNBOOK.md`, `CLAUDE.md`

---

## 1. 검증 (틀리거나 근거가 약한 곳)

1. **리그 부분 수정에서 기존 레이어와 손질을 유지한 채 지정 컷만 바꾸는 Aseprite 경로가 현재 코드에 없음**
   - 노트는 임시 위치에 리그 후보를 만든 뒤 복사해 둔 작업본의 지정 컷에만 적용해 기존 레이어, 효과, 손질을 보존하자고 쓰며 `tools/make/aseprite_io.py:189`(`export_animation`)를 근거로 들었습니다.
   - 실제 `tools/animate/clip_pkg/rig_ops.py:128`은 `aseprite_io.build_animation`으로 단일 `body` 레이어의 새 `.aseprite`를 통째로 만듭니다(`tools/make/parts.lua:16-24`). `tools/make/aseprite_io.py`와 앱 브리지(`app/src/main/maker/asepriteBridge.ts:23, 142-186`)에는 기존 `.aseprite`의 지정 프레임 셀과 시간만 바꾸는 작업(`operation`)이 없습니다.
   - 샌드박스 에이전트는 `.aseprite-bridge`를 거쳐 Aseprite를 부르므로, 이 경로를 구현하려면 `asepriteBridge.ts`에 새 작업을 추가하고 `aseprite_io.py`와 Lua 스크립트를 함께 확장해야 합니다.

2. **`rig` 부분 수정에서 지정 컷의 자세만 바꿔도 미지정 컷의 부위 변형이 연쇄로 바뀔 수 있음**
   - 노트는 `rigplan`에서 이전 계획과 비교해 지정 밖 자세와 시간을 고정하면 된다고 전제했습니다.
   - 하지만 `tools/animate/rig_partrig.py:107-118`은 1번부터 프레임 순서대로 돌며 각도 오차 `tol = 2.5`도 안의 기존 변형을 탐욕적으로 재사용합니다. 예를 들어 원래 3번 컷(`20.0°`)이 만든 `p020_0` 변형을 미지정 4번 컷(`21.5°`)이 재사용했는데, 부분 수정에서 3번 컷만 `50.0°`로 바꾸면 4번 컷 자세를 건드리지 않았는데도 `p020_0`이 목록에서 사라집니다. 그러면 4번 컷은 손질되지 않은 새 변형 `p021_5`로 다시 그려집니다.
   - 부분 `rigbuild`에서는 미지정 컷이 기존 `parts-rig/<char>/motions/<tag>.json`에서 쓰던 변형 이름을 먼저 고정해야 단순 자세 수정에 따른 가짜 충돌을 막을 수 있습니다.

3. **공유 모양 충돌 시 "컷 번호를 알려 주고 범위를 다시 받기"가 현재 실패 화면에서 막힘**
   - 노트는 공유 부위 모양이 지정 밖 컷에 영향을 주면 컷 번호를 알려 주고 사용자가 범위를 넓히도록 권합니다.
   - 그런데 `app/src/main/assets/animation.ts:523`은 다시 요청을 만드는 즉시 이전 요청에 `superseded.json`을 써서 대체합니다(할 일 목록에서 사라짐). 그 뒤 새 요청이 비대화형 실행 중 `clip.py fail`로 멈추면 `animation.ts:343`이 `output()`을 실행하지 않아 `job.sheet`가 `null`이 됩니다.
   - `app/src/renderer/assets/AnimationPanel.tsx:438-441`은 `job.sheet`가 없으면 빈 안내 화면(`.mk-empty`)만 띄우고 썸네일과 체크박스를 그리지 않습니다. 사용자는 "4번도 포함해 다시 요청하세요"라는 메시지를 보고도 그 화면에서 컷을 다시 고를 수 없습니다.

4. **PNG 원본 경로의 이식성·보안과 "적용한 컷만 출처 갱신"의 기록 주체가 비어 있음**
   - `tools/animate/clip_pkg/frame_import.py:151`은 `import.json`의 `raw`에 절대 경로(`str(raw.resolve())`)를 저장합니다. 게임 폴더를 옮기거나 다른 경로에서 열면 같은 폴더에 `raw-v1.png`가 있어도 깨지며, 앱 메인 프로세스(`animation.ts`)가 `pathGuard`의 게임 폴더 경계 검사 없이 임의 절대 경로를 읽으면 보안 경계가 뚫립니다.
   - `app/src/main/assets/animation.ts:484-497, 518`의 `inheritRig`는 리그 작업본일 때만 `import.json`을 복사합니다(`app/tests/unit/animation.test.ts:205-212`). PNG 다시 요청은 지금 `import.json`을 이어받지 않습니다.
   - PNG 일부 교체(`tools/animate/RUNBOOK.md:184-185`)는 `clip.py import --only --out`으로 후보 PNG를 만든 뒤 실제 반영은 partrig MCP `anim_copy`로 합니다. `clip.py`는 시험용으로 뽑은 후보 중 어느 컷이 실제 `draft.aseprite`에 복사됐는지 모르므로, 출처 맵을 누가 갱신할지(예: `anim_copy` 로그 `.partrig-anim/log.jsonl` 해석 또는 `clip.py` 적용 명령 신설) 정하지 않으면 컷 출처가 어긋납니다.

5. **`request.md` 지시문과 `partrig` MCP·`rigoutline`·`hold`의 범위 통제가 빠져 있음**
   - `app/src/main/assets/animation.ts:151`이 만드는 `request.md`는 지금도 "자세·동작 흐름을 바꾸면 그림을 새로 받고 `import --restart`로 새 작업본을 만드세요… `parts-rig/`가 함께 왔으면… `rigbuild`를 다시 돌립니다"라고 지시합니다. `targetFrames`가 있을 때 `request.md`를 부분 수정 지시로 분기하지 않으면 에이전트가 지시문대로 `--restart`나 전체 재조립을 시도합니다.
   - `tools/partrig/partrig/anim.py:184-264`의 `anim_*` 도구(특히 `frames`를 생략하면 전 프레임을 바꾸는 `anim_timing`, 260~262행)와 `tools/animate/clip_pkg/rig_ops.py:152-222`의 `rigoutline`(전 프레임 모양 파일을 제자리 수정)은 `targetFrames`를 읽지 않습니다. `review`에서 뒤늦게 막으면 에이전트가 5~10분 손질한 뒤 실패합니다.
   - 노트는 PNG 문단에서만 `--restart` 차단을 적었지만, `hold`(`tools/animate/clip_pkg/hold.py:105`)와 `rigbuild`(`rig_ops.py:92`)에도 `--restart`가 있으므로 세 명령 모두 막아야 합니다.

6. **등록 기준 그림(`기준그림`/`base`) 전달 경로와 없는 경우·중복 표시 처리가 약함**
   - 노트는 등록 에셋의 단일 프레임 `기준그림` 또는 `base`를 쓰자며 `AssetsTab.tsx:284`(실제는 285행)를 가리켰습니다. 하지만 `AnimationJobView`(`AnimationPanel.tsx:292-305`)는 `TodoTab`에서도 쓰이며 `CharacterView`를 받지 않습니다. `AnimationView`(`app/src/shared/animation.ts:128-148`)에는 요청 스냅샷 `reference`(`dir/reference.png`)만 있으므로 `animation.ts`에서 등록 기준 그림을 별도로 실어 보내야 합니다.
   - 외부에서 `idle`만 등록해 `기준그림`과 `base`가 둘 다 없는 캐릭터일 때의 폴백 기준(`reference.png` 표시 또는 없음 표시)이 없습니다. 또한 `ClipStage`(`AnimationPanel.tsx:534`)가 이미 `reference.png`를 무대에 같은 배율로 띄우고 있어, 대다수 요청(`reference.png === 기준그림`)에서 무대와 우측 탭에 같은 그림이 두 번 겹쳐 보입니다.

---

## 2. 빠진 것 (구현 전에 정해야 할 것)

1. **1440×960·1100px 창에서 하단 통합 프레임 스트립의 폭과 슬롯 배치**
   - `app/src/renderer/ui/layout.css:41, 57, 76-79` 기준 목록 칸(240px/200px)과 옆 패널(360px/300px)을 빼면 무대 폭은 1440px 창에서 **840px**, 1100px 창(`app/tests/e2e/animation.spec.ts:63`)에서 **600px**입니다.
   - 최대 16컷(`animation.ts:67`)의 썸네일(체크박스, 번호, 경고 점, ms 입력)과 재생/어니언 스킨/`작업 기록`을 높이 36px의 `.read-bar`(`layout.css:54`) 한 줄에 넣으면 8컷에서도 넘칩니다.
   - `ReviewLayout`의 `read`(재생, 이전 프레임 겹쳐 보기, 현재 위치, 작업 기록)와 `under`(`ReviewLayout.tsx:16, 41`, 가로 스크롤 가능한 썸네일+체크박스+ms 스트립)로 나눌지 정해야 합니다. 어니언 스킨을 상단 `view`에서 내리면 40px `ViewBar`를 없애 무대 높이를 확보할 수 있고, `animation.spec.ts:116, 120`의 셀렉터도 맞춰야 합니다.

2. **우측 `Reference` 탭과 기존 옆 패널(`남은 문제`, `컷별 경고`)의 배치**
   - `SidePanel.tsx:60`의 `sideHead`로 `검토 / 참고` 전환 탭을 두면 컷별 경고와 참고 그림을 동시에 볼 수 없어 노트(11행)의 "우측 경고와 같이 볼 수 있습니다"와 어긋납니다. 반대로 옆 패널 상단에 참고 그림을 고정하면 360px(좁은 창 300px) 폭에서 `남은 문제`와 `경고` 스크롤 영역이 좁아집니다.
   - 상단 고정 접기/펼치기 카드로 둘지, `참고` 탭을 별도로 두되 컷별 경고를 함께 노출할지 구현 전에 확정해야 합니다.

3. **썸네일 클릭·체크박스 분리와 `targetFrames` 입력 경계 규칙**
   - 현재 썸네일은 전체가 `<button>`(`AnimationPanel.tsx:559`)입니다. 버튼 안에 `<input type="checkbox">`를 넣으면 HTML 규격 위반이자 클릭이 겹칩니다. 썸네일 선택(재생 정지·컷 보기)과 수정 체크박스를 분리한 구조로 바꿔야 합니다.
   - 컷을 체크한 뒤 `고칠 점`이 비어 있을 때 `다시 요청`을 막을지, 선택한 컷을 `다시 요청` 영역에 요약(`수정 대상: 3, 6번 컷` + 해제 버튼)할지, 1..N번 전체를 다 체크했을 때 부분 수정으로 둘지 전체 요청으로 전환할지 정해야 합니다.
   - `request.json`의 `targetFrames` 검증에서 **빈 배열 `[]` 거부**, Python의 **`bool`이 `int`로 통과하는 문제**(`isinstance(True, int) == True`, `request.py:128` 참고), `retryAnimation`(`animation.ts:508`)에서 `{ ...spec, brief }` 전개 시 이전 `targetFrames`가 일반 전체 재요청으로 새지 않게 명시적으로 제거하는 처리를 못 박아야 합니다.
   - 단축키: `decisionKeys.ts:15`와 `input.ts:16`은 네이티브 `<input>`에서 `Enter`와 `R`을 막으므로 체크박스와 ms 입력은 반드시 네이티브 `<input>`으로 쓰고, ms 입력에는 `blurOnEscape`(`input.ts:10`)를 붙여 `Esc`로 단축키 복귀가 되게 해야 합니다.

4. **다중 재시도·삭제·목록 조회 시 보존 사본과 참고 그림의 수명·성능**
   - 부분 수정 요청 B가 `draft.aseprite`를 일부 고친 뒤 Aseprite 오류(`cause: 'tool'`)로 실패해 재시도 C를 만들면, C의 보존 사본은 B의 망가진 `draft.aseprite`가 아니라 **B가 보관하던 원본 보존 사본**을 이어받아야 합니다.
   - `publishAnimation`(`ipc.ts:46-50`)이 같은 동작의 이전 요청을 휴지통으로 옮기거나 사용자가 이전 요청을 삭제해도 참고 그림이 깨지지 않게 하려면, 이전 폴더 참조만 남길지 필요한 컷 PNG를 새 요청 폴더에 복사할지 정해야 합니다.
   - `listAnimations`(`animation.ts:403`)는 모든 요청을 한 번에 직렬화합니다. `raw-v1.png`(예제 기준 1.35MB)를 목록 전체에 base64로 실으면 IPC가 무거워지므로, 참고 컷은 `getAnimation` 시점이나 컷 단위로 잘라낸 경량 이미지로 내려야 합니다.

5. **보존 사본 보호와 `review.py` 비교 범위 명세**
   - 새 요청 폴더 안에 두는 보존 사본(예: `.baseline/draft.aseprite`)은 `PARTRIG_ROOT` 아래에 놓입니다. `tools/partrig/partrig/anim.py:39`는 작업 폴더 안 `.aseprite` 파일을 모두 열 수 있으므로, `anim_*`가 보존 사본을 열거나 덮어쓰지 못하게 막고 `previous.json`에 보존 사본의 `sha256`을 남겨 `review.py`가 비교 전에 사본 무결성을 확인해야 합니다.
   - `aseprite_io.export_animation`은 보이는 레이어를 합친 RGBA만 내보내므로, Aseprite에서 직접 숨겨진 레이어만 바꾼 경우는 RGBA 비교로 잡히지 않습니다. 보존 계약은 "도구 경로에서는 미지정 컷의 레이어·셀·시간 미편집, 최종 검사에서는 합친 RGBA 바이트와 시간 일치"로 범위를 분명히 적어야 합니다.

6. **다중 레이어 `draft.aseprite`에서의 `anim_copy` 동작과 P2 이전 리그 요청 처리**
   - `tools/partrig/lua/anim_ops.lua:34-42`의 `pick_layer`는 `fx.`로 시작하지 않는 이미지 레이어가 2개 이상이면 `layer` 인수 없이 실패합니다. 노트의 테스트 계획(46행, "별도 레이어를 둔 초안")과 실제 사용자 손수정 파일을 다루려면 `layer: "body"` 지정 규칙을 `RUNBOOK.md`와 적용 도구에 맞춰야 합니다.
   - P2 이전에 만든 리그 요청(`916a052b…`처럼 `plan-check/sheet.png`만 있고 투명 컷 자세 PNG가 없는 폴더)을 열었을 때 `참고 컷 없음`으로 둘지 정해야 합니다.

---

## 3. 고를 것에 대한 의견

### ① 컷 참고 그림의 범위: PNG 원본 컷 + 리그 자세 참고 (권함) vs PNG 생성 컷만
- **의견: 권함(PNG 원본 컷 + 리그 자세 참고)에 조건부 동의**
- **이유:** `CLAUDE.md`와 `RUNBOOK.md` 원칙상 부위 리그가 있는 캐릭터의 자세 동작은 리그(`rig`)가 주력입니다. PNG만 지원하면 주력 경로에서 우측 참고 칸이 늘 비어 Phase 2의 대조 효과가 반감됩니다.
- **조건과 보완:**
  - 화면 라벨을 갈래에 맞게 `생성 원본 컷`(PNG)과 `계획 자세 참고`(리그)로 구분해, 리그 사용자가 무손질 계획 자세를 최종 결과의 중복 표시로 오해하지 않게 합니다.
  - 리그 자세 참고는 `rigbuild`가 계획(`motion_check.Plan`)을 계산할 때 투명 배경 1배 시트(`plan-poses.png`)로 함께 저장해 눈금과 접지선을 빼고, P2 이전 리그 요청은 억지로 `plan-check/sheet.png`를 자르지 않고 `참고 컷 없음`으로 둡니다.
  - PNG 원본은 `import.json`에 작업 폴더 기준 상대 경로를 쓰고(이전 절대 경로는 게임 폴더 경계 검사 후 읽기), 렌더러에는 1MB 넘는 원본 전체 대신 선택 컷만 잘라 내려 IPC 부담을 줄입니다.

### ② 프레임 ms 입력의 저장 범위: P2에서는 미리보기용으로 명시하고 재생에만 적용 (권함)
- **의견: 권함(미리보기 전용)에 동의 + 되돌리기·요청 전달 보완 제안**
- **이유:** 현재 등록과 검증은 `draft.aseprite`와 `result.json`의 해시·`durations` 일치(`animation.ts:257-260, 563-569`)에 묶여 있습니다. 화면 입력이 Aseprite를 직접 저장하면 Aseprite 왕복과 `review` 재실행(다른 모델 `look` 해시 무효화)이 연쇄로 걸려 파일 계약과 UX가 모두 무거워집니다.
- **꼭 보완할 점:**
  - 사용자가 3번 컷을 `90ms → 150ms`로 고쳐 보고 바로 `게임에 넣기`를 누르면 원래 `90ms`로 등록됩니다. 하나라도 바꾼 컷이 있으면 `미리보기 시간(등록에 반영 안 됨)` 라벨과 `원래대로` 버튼을 바로 보여 주고, `게임에 넣기` 안내에도 원래 시간으로 들어감을 밝혀야 합니다.
  - **추가 제안:** 미리보기에서 바꾼 시간이 있을 때 `다시 요청` 영역에 "바꾼 시간 사유에 넣기" 버튼(예: `프레임 시간 조정: 3번 150ms, 6번 120ms`를 `고칠 점`에 추가)을 두면, 파일 계약을 건드리지 않고도 탐색한 타이밍을 에이전트에게 바로 넘길 수 있습니다.

### ③ 공유 모양이 지정 밖 컷에 영향을 줄 때: 컷 번호를 알려 주고 범위를 다시 받기 (권함)
- **의견: 원칙에 동의하되, 사전 안내와 실패 후 범위 확장 재요청 경로를 반드시 함께 넣어야 함**
- **이유:** 지정 밖 컷을 자동으로 바꾸면 "미지정 컷 바이트 보존" 약속이 깨지고, 공유 부위 모양을 컷별로 따로 복제하면 `RUNBOOK.md` 판단 원칙 3("같은 부위는 모든 프레임에서 같은 그림")과 충돌합니다. 사용자 확인을 거치는 원칙이 맞습니다.
- **더 나은 보완(막다른 길 해소):**
  - **사전 안내:** 리그 작업본에는 이미 `parts-rig/<char>/motions/<tag>.json`에 컷별 변형 목록이 있습니다. 사용자가 3번을 체크했을 때 4번과 모양을 공유하고 있으면 `다시 요청` 영역에 `3번 부위 모양은 4번과 공유됩니다(모양 수정 시 4번도 영향)`라고 미리 알립니다.
  - **실패 후 복구:** 실행 중 공유 모양 충돌로 멈출 때는 `status.json`에 `cause: "scope"`, `affectedFrames`, `suggestedTargetFrames`를 남기고, 실패 화면에 빈 화면 대신 **"`3, 4, 6번`으로 범위 넓혀 다시 요청" 버튼**(또는 보존 사본 기준 컷 선택기)을 제공합니다. 이렇게 해야 비대화형 실행이 멈춰도 사용자가 막히지 않고 한 번에 이어갈 수 있습니다.
  - **가짜 충돌 방지:** 검증 2번에서 짚은 `rig_partrig.py:107-118`의 미지정 컷 변형 배정을 고정해, 단순 자세 수정 때문에 공유 모양 충돌이 오발하지 않게 합니다.

---

## 4. 개선점과 추가로 고려할 방향

### 이번 범위(P2)에 넣을 제안 (4건)

1. **PNG·리그·hold 공통의 `patch-frames` 단일 적용 경로로 단순화**
   - 지금 노트 안대로면 PNG(`import --only` + MCP `anim_copy`), 리그(임시 `rigbuild` + 별도 셀 교체), `hold`(임시 후보 + 셀 교체)가 각각 다른 적용 경로를 탑니다.
   - `asepriteBridge.ts`와 `aseprite_io.py`에 기존 `draft.aseprite`의 지정 프레임만 `body` 레이어 셀과 `duration`을 교체하는 단일 작업(`patch-frames`)을 두고, `clip.py`에서 PNG·리그·hold 모두 이 경로로 적용하면(기존 `fx.*`와 사용자 레이어·미지정 컷은 그대로 유지), 세 갈래의 보존 보장과 컷별 출처 기록(`import.json`의 `frameSources`)을 한 곳에서 일관되게 처리할 수 있습니다.

2. **무대와 우측 참고 영역의 중복 제거**
   - `reference.png`와 등록 `기준그림`의 해시가 같을 때(대다수 요청)는 두 곳에 같은 그림을 반복해 띄우지 않습니다. 무대는 기존처럼 `기준 그림(같은 배율) + 만든 동작(같은 배율) + 1배`를 유지하고, 우측 참고 영역에는 `선택 컷의 참고 그림`을 고정 표시하되, `reference.png`가 등록 `기준그림`과 다를 때만 `등록 기준 그림`을 함께 보여 주면 840px 무대와 360px 옆 패널을 덜 좁힙니다.

3. **`targetFrames` 조기 가드(`partrig` `anim_*` · `rigoutline` · `import --only`)**
   - `review` 단계의 최종 보존 검사는 최후 방어선으로 두되, `partrig/anim.py`의 `_edit`과 `rig_ops.py`의 `rig_outline`·`rig_plan`·`rig_build`, `frame_import.py`의 `import --only`가 `request.json`의 `targetFrames`를 미리 읽어 지정 밖 수정을 즉시 거절하게 합니다. 에이전트가 5~10분 작업한 뒤 `review`에서 실패하는 낭비를 막습니다.

4. **미리보기 ms 변경 → 다시 요청 사유 첨부 버튼**
   - ②의 미리보기 전용 원칙을 유지하면서, 사용자가 재생으로 찾아낸 프레임별 ms 조정값을 한 클릭으로 `고칠 점`에 적어 넣을 수 있게 해 실제 수정 왕복을 줄입니다.

### 다음으로 넘길 것 (P2 이후)

1. **검토 화면에서 바꾼 ms를 Aseprite에 바로 저장하고 재검토까지 묶는 빠른 타이밍 반영** (파일 계약 및 `look` 해시 정책 조정 필요)
2. **Aseprite의 숨김 레이어·사용자 추가 레이어 단위 픽셀 보존 검사** (P2는 합친 RGBA + 시간 비교와 도구 경로 미편집으로 충분)
3. **공유 부위 모양을 특정 컷 전용 변형으로 자동 분리(fork)하는 옵션** (`RUNBOOK` 모양 일관성 원칙과 예외 기준 정리 후 검토)
4. **부분 수정 시 `look frames`의 문제 컷 집중 검토 및 비용 절감** (P2는 전체 흐름 확인을 위해 기존 2라운드 `look frames` 유지)
