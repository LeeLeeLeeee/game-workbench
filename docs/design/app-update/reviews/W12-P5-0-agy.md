검토 · 틀린 곳 6, 빠진 것 6, 제안 4

# Wave 12 Phase 5 확인 노트 검토

2026-12-02 · 대상 `docs/design/app-update/notes/W12-P5-0.md` · 코드 기준 `game-workbench-w6-c` (`app/w12-p5`, `431e838a`)

노트는 macOS Godot 4.7 헤드리스에서 뷰포트 캡처가 `null`을 반환한다는 사실을 직접 확인했고, 결과 계약과 에이전트 요청 재사용 방향을 현실적으로 좁혔습니다. 다만 개별 자동 확인에서 Godot 창을 자동으로 띄우는 방안, `save_check` 두 번 실행과 결과 JSON 수정의 경계, 게임 코드 변경 감지 방식은 구현 전에 다시 잡아야 합니다.

## 1. 검증

1. **개별 자동 확인의 자동 창 캡처가 실제 실행 경로와 충돌합니다 (`W12-P5-0.md:43`).**
   - `saveAttempt`는 시도를 저장할 때 `auto`가 아니라 `save_check`를 두 번 돌립니다(`app/src/main/gym/service.ts:259-265`). 자동 캡처를 `auto`에만 걸면 노트 48·50줄이 기대하는 저장 직후 실패에서 그림이 생기지 않고, `save_check`에 그대로 걸면 Godot 창이 연속으로 두 번 뜹니다.
   - `runItem`은 장면의 모든 저장 입력을 차례로 돌립니다(`app/src/main/gym/service.ts:156-166`). 저장 입력 3개가 실패하면 `ResultCard`가 “창 없이 돌려”라고 안내하는 `자동 확인`(`R`) 도중 1280×720 Godot 창이 세 번 연달아 떠 macOS 포커스를 뺏습니다(`app/src/renderer/gym/item/ResultCard.tsx:24`, `godot/addons/gym/gym.gd:104-116` — `--gym-start-frame`과 달리 캡처 재생은 창을 최소화하지 않습니다).
   - `window` 잠금은 앱 전역 하나뿐입니다(`app/src/main/gym/service.ts:194, 341`). 다른 게임이나 장면에서 Godot 창이 열려 있을 때 자동 캡처가 실패하더라도 헤드리스 판정 결과 자체는 실패 처리되지 않게 분리해야 합니다.

2. **게임 코드 변경 감지 대상과 `SavedInput.fingerprint`의 분리가 빠져 있습니다 (`W12-P5-0.md:21, 43`).**
   - 노트는 장면·맵 텍스트만 해시하는 현재 `fingerprint`가 `actors/hero.gd` 같은 스크립트 변경을 놓친다고 짚었지만(`app/src/main/gym/item.ts:66`), 무엇을 어떻게 해시해 저장할지 적지 않았습니다.
   - `.gd` 파일 해시를 기존 `SavedInput.fingerprint`에 합치면 안 됩니다. `view.ts`는 `fingerprint`가 다를 때 입력에 `맵 바뀜` 배지를 붙이므로(`app/src/main/gym/view.ts:294, 342`), 플레이어 코드를 고칠 때마다 모든 저장 입력이 `맵 바뀜`으로 표시됩니다. 스크립트 변경 감지는 `RunMeta`에 별도 필드(`codeSha256`)로 분리해야 합니다.
   - 현재 `logicAgent.ts`의 캡처 검증은 캡처 대상 한 프레임(`frame`, 예: 100)의 `series.values`만 비교하고 `failedFrame`(101)은 비교하지 않으며, 기록 값이 비어 있으면 그대로 통과합니다(`app/src/main/gym/logicAgent.ts:65`). 이 점에서도 별도 코드 해시 비교가 필요합니다.

3. **앱이 `RunResult` JSON을 나중에 덮어쓸 때의 검증과 동시성 규칙이 빠져 있습니다 (`W12-P5-0.md:43`).**
   - 현재 `<runId>.json`은 Godot만 쓰고 앱은 `<runId>.meta.json`과 `<runId>.agent.json`만 씁니다(`godot/addons/gym/gym.gd:337`, `app/src/main/gym/logicAgent.ts:17`).
   - 앱이 캡처 성공 뒤 `<runId>.json`에 `snapshotPath`를 채워 넣으려면, `store.ts`의 `isRunResult`에 `failedFrame`, `expected`, `actual`, `snapshotPath` 검증을 추가해야 합니다(`app/src/main/gym/store.ts:172-182`). 렌더러가 `snapshotPath`를 이미지로 읽게 되므로 단순 문자열 접두사 검사가 아니라 `within` + `realpathSync` + 일반 파일 확인으로 `<runId>.frames/*.png` 밖과 심볼릭 링크를 차단해야 합니다.
   - MCP `capture_gym_frames`와 앱 UI 캡처 버튼이 같은 실행 JSON을 동시에 고치지 않도록 실행 ID별 직렬화가 필요합니다(`app/src/main/gym/service.ts:340`).

4. **실패 항목을 고르거나 저장에서 실패가 재현됐을 때 “결과를 바로 보여 준다”가 현재 탭 구조와 맞지 않습니다 (`W12-P5-0.md:41`).**
   - `GymItemPage`의 탭 상태(`'input' | 'result' | 'bugs'`)는 컴포넌트 내부 상태이고 기본값이 `'input'`입니다(`app/src/renderer/gym/GymItemPage.tsx:114`). `GymTab`은 `selectRun`만 넘길 뿐 탭을 바꿀 수 없고(`app/src/renderer/gym/GymTab.tsx:348`), `saveAttempt`가 끝나도 탭은 바뀌지 않습니다(`app/src/renderer/gym/GymItemPage.tsx:64`). 에이전트 보고의 `onOpen`은 오히려 `setTab('input')`으로 되돌립니다(`app/src/renderer/gym/GymItemPage.tsx:197-200`).
   - 왼쪽 트리에서 입력 행을 누르거나 저장 확인에서 실패가 재현됐을 때 `result` 탭으로 전환하는 제어를 `GymTab`과 `GymItemPage` 사이에 명시적으로 넣어야 합니다.

5. **`GymJudge` 선언형 헬퍼의 다중 조건과 비실패 상태 계약이 모호합니다 (`W12-P5-0.md:42`).**
   - 현재 `gym_judge.gd`는 `e.then.call()` 안에서 실제로 호출된 `g.value()`만 기록합니다(`godot/addons/gym/gym_judge.gd:61-66`). GDScript의 `and`는 앞 조건이 거짓이면 뒤를 평가하지 않으므로, 여러 값을 검사하는 조건에서 뒤 키의 실제값이 누락될 수 있습니다. 선언형 헬퍼는 `judgeFrame`에서 선언된 모든 키를 빠짐없이 읽고 없는 키는 `null`로 남겨야 합니다.
   - 노트가 든 `{"velocity_y": {"op": "<", "value": 0}}` 형태는 같은 키의 범위 조건(`0 < x < 10`)을 표현하지 못합니다. 또한 `contracts/gym.ts`의 `GymValue`는 `number | boolean`만 허용해 문자열 상태를 비교하려면 타입 확장이 필요합니다(`app/src/shared/contracts/gym.ts:31`).
   - `verdict`가 `fail`이 아닌 실행(`pass`, `not_triggered`, `no_judge`)과 기존 `expect_within` 람다에서 `failedFrame`, `expected`, `actual`, `snapshotPath`를 `null`로 둘지 생략할지 계약으로 고정해야 합니다. 특히 통과 실행에 `failedFrame`이 남지 않아야 합니다.

6. **`addons/gym` 버전 관리와 애드온 갱신 경로가 빠져 있습니다 (`W12-P5-0.md:25, 43`).**
   - 저장소의 `godot/addons/gym/gym.gd:10`은 `--gym-start-frame`과 `--gym-capture`를 추가한 뒤에도 계속 `VERSION := "0.1.0"`입니다(`app/src/main/gym/service.ts:448`, `app/src/main/gym/logicAgent.ts:41`). 새 결과 필드와 선언형 헬퍼를 넣으면서 버전을 올리지 않으면 앱이 구형 애드온을 구분할 근거가 문자열 검색에 머뭅니다.
   - 노트는 구형 애드온일 때 “그림 자리에서 갱신 방법을 안내합니다”라고 적었지만, 현재 `addons/gym`에는 `workbench_play`의 `PlayAddonUpdate` 같은 앱 내 덮어쓰기 기능이 없고 Finder로 애드온 폴더를 여는 `revealAddon`만 있습니다(`app/src/renderer/gym/GymTab.tsx:341`). 안내 문구가 실제 가능한 행동(폴더 열기 후 교체)과 맞는지 확인해야 합니다.

## 2. 빠진 것

1. **`save_check` 두 번 실행과 실행 기록(`historyRows`)의 연결 기준.**
   - `view.ts`의 `historyRows`는 같은 `pairId`를 가진 두 번의 `save_check` 실행을 한 줄로 묶어 최신 실행(`runs[0]`)만 보여 줍니다(`app/src/main/gym/view.ts:366-374`). 만약 첫 번째 실패에서 캡처하고 두 번째 실행에는 안 붙이면, 기록에서 고른 최신 실행에는 그림이 없는 상태가 됩니다. 재현이 확인된 뒤(두 번 모두 실패) 반드시 최신 실행 ID에 캡처를 연결해야 합니다.

2. **왼쪽 목록 폭(240px·좁은 창 200px) 안의 트리 배치와 소요 시간 집계 규칙.**
   - `.workspace-list`는 기본 240px, 1279px 이하에서는 200px입니다. 들여쓰기한 입력 행에 입력 이름, 상태 배지, 소요 시간을 한 줄에 넣으면 `coyote_time-1` 같은 이름이 잘립니다. `할 일` 탭의 하위 행처럼 두 줄 구성을 쓸지 정해야 합니다.
   - 저장 입력이 여러 개인 장면 행에 어떤 시간을 표시할지(입력별 최신 실행 시간의 합인지, 마지막 실행 하나인지)와, 최초 실행 시 `ensureGodotImported`에 걸린 임포트 시간을 `RunMeta.durationMs`에 포함할지 분리할지 정해야 합니다(`app/src/main/gym/runner.ts:54, 81`). 임포트 시간이 섞이면 첫 실행만 수 초로 부풀려집니다.

3. **`에이전트에게 맡기기`의 빈 입력 차단, 버그 메모 우선순위, 해시 호환, RUNBOOK 갱신.**
   - `LogicRequest`는 요청 입력 칸이 비어 있으면 `에이전트에게 맡기기` 버튼을 막습니다(`app/src/renderer/gym/item/LogicRequest.tsx:39`). 실패 리포트가 이미 선택된 상태에서도 사용자가 설명을 꼭 써야 하는지, 기본 요청 문장을 채워 줄지 정해야 합니다.
   - 열린 버그 메모가 있을 때 `LogicRequest`는 장면 요청보다 메모 요청을 우선합니다(`app/src/renderer/gym/item/LogicRequest.tsx:49`). 과거 실패 실행을 고른 상태에서 버그 메모가 열려 있으면 어느 근거가 붙는지 충돌 규칙이 필요합니다.
   - `experiments.ts`는 `input.json`의 해시를 `inputHashSource(rest)`로 검증합니다(`app/src/main/gym/experiments.ts:208`). 새 `logic.run` 필드는 기존 실험 폴더의 해시 검증을 깨뜨리지 않게 선택 필드로 넣어야 합니다.
   - 에이전트가 요청을 받아 실제로 그림을 읽고 고치려면 `tools/gym/RUNBOOK.md`에도 `input.json`의 실패 비교 결과와 `snapshotPath` 확인 단계를 추가해야 합니다.

4. **입력 없는 장면(`input === null`)의 실패 캡처와 프레임 경계.**
   - 노트는 43줄에서 “저장 입력의 실패”만 언급하지만, `logicAgent.ts`는 `input === null`인 장면도 이미 캡처할 수 있습니다(`app/src/main/gym/logicAgent.ts:43, 53`). `enemy_chase`처럼 입력 없는 장면이 실패했을 때도 같은 캡처 버튼을 지원할지 명시해야 합니다.
   - `max_frames`에 도달해 판정이 닫힐 때 `judge.close(frame - 1)`로 `judgeFrame`이 정해집니다(`godot/addons/gym/gym.gd:322`). 0프레임 실패뿐 아니라 실행이 중간 오류로 멈춘 경우(`outcome === 'error'`)에도 캡처 대상 프레임이 없음을 일관되게 처리해야 합니다.

5. **실패 그림의 카드 내 표시 방식과 캡처 실패 복구 동선.**
   - 캡처 PNG는 1280×720 가로형입니다. 1100px·1440px 창에서 `ResultCard` 안에 어떻게 축소 표시할지, 클릭 확대나 `파일 위치 열기`를 둘지 정해야 합니다.
   - 창 재생 타임아웃, `window` 점유 중, 코드 변경 불일치로 캡처가 실패했을 때 실패 비교 표는 유지하면서 “다시 자동 확인”이나 “직전 프레임 그림 만들기”로 바로 이어지게 해야 합니다.

6. **실패 요약 복사 문구의 프레임 기준과 누락 값 표기.**
   - `gym`은 프레임을 0부터 셉니다(`godot/addons/gym/gym.gd:26`). 애니메이션 도구의 1부터 세는 프레임 번호와 헷갈리지 않게 복사 문구에 `실패 프레임: 101 (0부터)`처럼 기준을 적고, 구형 결과로 `expected`가 없거나 그림이 `null`일 때 어떤 문구를 넣을지 정해야 합니다.

## 3. 고를 것에 대한 의견

1. **범위와 배치 — 동의(보완 조건 있음).**
   - 현재 선택한 게임 안에서 `장면 → 저장 입력별 최신 결과` 트리를 펼치고, 공통 함수 묶음과 여러 게임 일괄 확인을 뒤로 미루는 판단이 맞습니다. 공통 함수 프로젝트의 등록 형식과 실행 규칙이 아직 없기 때문입니다.
   - 보완할 점: 입력 행 클릭과 저장 직후 실패 재현 때 `결과` 탭으로 자동 전환되도록 `GymTab`–`GymItemPage` 상태를 연결하고, 240px/200px 목록 폭에 맞춰 입력 하위 행은 두 줄로 배치하는 편이 안전합니다.

2. **결과 계약 — 동의(보완 조건 있음).**
   - `RunResult` v1의 선택 필드 4개(`failedFrame`, `expected`, `actual`, `snapshotPath`)와 `RunMeta.durationMs` 구성은 사용자 계획 6절(`ui-ux-improvement-plan.md:115`)과 정확히 맞습니다.
   - 보완할 점: `RunMeta.codeSha256` 추가(`fingerprint`와 분리), `addons/gym/gym.gd`의 `VERSION` 상향(`0.2.0`), 선언형 헬퍼의 비단락(non-short-circuit) 전 항목 기록과 범위 조건 지원(예: 배열 또는 `{min, max}`), 비실패 실행의 `null` 고정까지 계약에 함께 묶어야 합니다.

3. **그림을 찍는 시점 — 수정 권고.**
   - 개별 `자동 확인`마다 자동으로 Godot 창을 띄우는 안은 반대합니다. UI가 “창 없이 돌려”라고 안내하는 동작에서 1280×720 창이 갑자기 뜨고, 저장 입력이 여럿 실패하면 창이 여러 번 깜빡여 사용자 작업을 방해합니다. `save_check` 2회 실행이나 이미 열린 플레이 창과의 충돌도 생깁니다.
   - 더 나은 후보: **모든 헤드리스 확인(`save_check`, `auto`, `run_all`)은 창을 띄우지 않고 끝내고**, 실패 리포트 안에 눈에 띄는 원클릭 `직전 프레임 그림 만들기` 버튼을 두는 편이 일관되고 예측 가능합니다. 꼭 자동 캡처를 넣고 싶다면 ‘창이 비어 있을 때, 단일 실패(또는 `save_check` 재현 쌍의 마지막 실행) 1회만’으로 엄격히 제한하고, 창이 열려 있으면 조용히 건너뛰고 버튼만 남겨야 합니다.

4. **요청과 실행 — 동의(보완 조건 있음).**
   - 실패 요약 복사와 기존 `에이전트에게 맡기기`(`experiments.ts`) 재사용이 가장 단순하고 `할 일` 검수 흐름과도 이어집니다.
   - 보완할 점: 선택 실행 근거는 `logic.run` 같은 별도 필드로 넣어 `logic.bug`와 충돌하지 않게 하고, 빈 요청 입력 시 처리 규칙과 `tools/gym/RUNBOOK.md` 갱신을 같은 단계에 포함해야 합니다.

## 4. 개선점과 추가로 고려할 방향

### 이번 범위 (Phase 5에 넣을 것)

1. **게임 코드 해시 분리와 `snapshotPath` 경계 검증 추가.**
   - `item.ts`의 `fingerprint`는 맵·장면 전용으로 두고, 게임 `.gd` 파일(`.godot`, `.workbench`, `addons`, `node_modules` 제외)로 계산한 `codeSha256`를 `RunMeta`에 기록합니다. 캡처 전 이 해시와 입력 SHA를 대조하면 코드 수정 뒤 잘못된 그림이 붙는 문제를 `맵 바뀜` 오탐 없이 막을 수 있습니다.
   - `store.ts`는 `snapshotPath`를 읽고 쓸 때 실행의 `<runId>.frames/*.png` 안인지 실제 경로 기준으로 검증합니다.

2. **캡처 기본 정책 단순화와 애드온 버전 상향.**
   - 헤드리스 실행 중 자동 창 팝업을 없애고(또는 단일 실패·창 유휴 시 1회로 제한), `결과` 탭의 실패 리포트에서 원클릭 `직전 프레임 그림 만들기`로 생성하게 하면 `save_check`·`auto`·`run_all`의 동작이 한 규칙으로 정리됩니다.
   - `godot/addons/gym/gym.gd`의 `VERSION`을 `0.2.0`으로 올려 구형 애드온 판별과 안내 문구를 단순하게 만듭니다.

3. **소요 시간 측정에서 최초 임포트 분리와 표기 통일.**
   - `runner.ts`의 `ensureGodotImported`가 끝난 뒤 실제 Godot 검사 프로세스 실행 시간만 `RunMeta.durationMs`로 재야 매 실행의 시간이 일관됩니다. 장면 행은 소속 입력 최신 실행 시간의 합, 입력 행은 최신 실행 1회의 시간으로 기준을 고정합니다.

4. **실패 리포트에 전후 프레임 값 연결과 RUNBOOK 반영.**
   - 캡처 그림이 없는 구형 애드온·실패 직후에도 원인을 바로 읽을 수 있도록, 기대값·실제값 표 아래에서 실패 프레임과 직전 프레임(`failedFrame - 1`)의 핵심 값을 같이 보여 주거나 아래 그래프의 `failedFrame` 위치와 시각적으로 이어 줍니다.
   - `tools/gym/RUNBOOK.md`에 `input.json`의 실패 비교 결과와 `snapshotPath`를 확인하는 절차를 추가해, 에이전트 요청이 실제 수정 품질로 이어지게 합니다.

### 다음으로 넘길 것 (Phase 5 이후)

- **공통 함수 묶음과 여러 게임 일괄 확인:** 공통 로직 프로젝트 등록 구조와 실행 격리 규칙을 따로 설계한 뒤 진행합니다.
- **`addons/gym` 앱 내 원클릭 갱신:** `PlayAddonUpdate`와 같은 구조로 게임의 구형 `addons/gym`을 앱 안에서 덮어쓰는 버튼은 별도 작업으로 떼는 편이 안전합니다.
- **전후 여러 프레임 연속 캡처:** `whenFrame`, `failedFrame - 1`, `failedFrame` 3장을 필름스트립으로 비교하는 기능은 직전 1장 흐름이 안정된 뒤 확장합니다.
- **최소화·오프스크린 창 캡처 실험:** macOS Godot에서 최소화 또는 화면 밖 창으로 뷰포트 PNG를 안정적으로 뽑을 수 있는지 확인된 뒤에야 헤드리스 실패 자동 캡처를 다시 검토할 만합니다.
