# Wave 28-C 계획 검증 · `plan-w28-lasso.md`

대상: `docs/design/app-update/plan-w28-lasso.md` · 근거 조사: `research/w28-lasso.md` · 검토: agy (코드 수정 없음)

## 요약

계획의 방향(현재 부위 지도에 칸만 옮기고 `--recut`은 쓰지 않음)은 맞지만, 코드와 대조하면 **네 가지 치명적 빈틈**이 있습니다. (1) **순서**: 현재 `ipc.ts`·`partEdits.ts`처럼 `decisions.json` 기록과 `prepare` 아카이브를 사본 검증보다 먼저 하면 실패 때 에셋이 잠기고 자동 실행이 `--recut`으로 손수정을 덮어씁니다. (2) **실패 구분·호환**: `flex_review.py` 종료 코드 `1`은 `crumbs`와 `aseprite` 오류를 구분하지 않으며, `rig.json["edits"]`를 함께 갱신하지 않으면 이후 모든 `split.py` 실행이 `cli.py:100`에서 중단됩니다. (3) **부스러기·올가미 한계**: 가려진 층의 부스러기는 "보이는 칸만 이동"으로 고칠 수 없고, `dropIslands`의 4방향 제약이 올가미로 잡은 부스러기를 되돌립니다. (4) **확정 결과 보호**: `07-directions`가 있는 캐릭터에서는 `reopened()` 때문에 확정된(`done`) `06-parts`도 `canFix`가 켜집니다.

---

## 1. 빠진 실패 경우

1. **가려진 층에 생긴 부스러기는 "보이는 칸만 이동"으로 고칠 수 없음**
   - `tools/make/split_pkg/flex_review.py:48-51`의 `crumbs()`는 부위 `i`를 숨긴 합성(`stack(images, i)`)에서 생기는 부스러기를 찾습니다. 여기에는 `i` 옆의 다른 부위 **보이는 칸**뿐 아니라, **`i` 뒤에 가려져 있던 숨은 채움(`underfill`/`whole`) 칸**이 `i`를 숨길 때 드러나며 부스러기가 된 경우도 섞입니다.
   - 계획(`plan-w28-lasso.md:12`)과 조사(`w28-lasso.md:23`)는 "보이는 칸만 옮기고 가려진 칸은 이동 대상에서 뺀다"고 정했습니다. 첫 대상인 등불지기 4차 시도의 부스러기(몸통 3칸, 머리 2칸, 가까운 아래팔 6칸) 중 하나라도 가려진 층 칸이라면 이 도구만으로는 통과시킬 수 없습니다. 착수 전 등불지기 4차 시도의 부스러기가 실제로 보이는 칸인지 확인하고, 가려진 칸 부스러기일 때의 사용자 안내(겹쳐 보기 확인·다시 요청 등)를 정해야 합니다.
2. **`dropIslands`의 4방향 연결 제한이 올가미·부스러기 이동과 충돌**
   - `app/src/renderer/assets/maker/progress/partReview.ts:104,139-161`의 `dropIslands`는 목적 부위의 기존 **보이는 칸**과 상하좌우 4방향으로 이어지지 않은 이동 칸을 전부 원래 부위로 되돌립니다.
   - 올가미로 잡는 부스러기는 목적 부위와 대각선(8방향)으로만 닿은 외곽선 칸이거나, 앞 부위(예: 몸통)에 가려 보이는 영역이 끊어진 뒤 부위(예: 먼 팔)에 보내는 칸일 수 있습니다. 올가미 이동에도 `dropIslands`를 돌리거나, 올가미 뒤 밀기(`pushBorder`) 한 번에 `dropIslands`가 돌면 방금 올가미로 고른 칸이 취소됩니다. 올가미 선택 칸은 `dropIslands` 대상에서 제외하거나 연결 판정 기준을 분리해야 합니다.
3. **`flex_review.py` 종료 코드 `1`이 `crumbs` 실패와 `aseprite`·`recompose` 실패를 구분하지 못함**
   - `flex_review.py:416,425,454,459`는 `recompose`, `crumbs`, `aseprite` 중 어느 하나가 `ok: False`여도 똑같이 종료 코드 `1`을 반환합니다.
   - Aseprite CLI 시간 초과·저장 실패도 `{"id": "aseprite", "ok": False, ...}`와 종료 코드 `1`로 끝납니다. 종료 코드만 보고 새 `failed` 시도를 기록하면 도구 오류로 직전 작업본을 망가진 시도로 교체하게 됩니다. 적용 전 반드시 `checks.json`을 읽어 **`recompose.ok && aseprite.ok`일 때만 새 시도로 반영**(`crumbs.ok`면 `needs_review`, 아니면 `failed`)하고, 둘 중 하나라도 실패면 적용을 중단해 직전 작업본을 보존해야 합니다.
4. **`rig.json["edits"]` 미갱신 시 후속 `split.py` 실행이 전부 중단됨**
   - `tools/make/split_pkg/cli.py:100-101`은 `rig.json`의 `edits`와 `06-parts/edits.json`이 다르면 `--recut`을 요구하며 종료합니다.
   - `--recut` 없이 현재 부위 지도(`parts/*.json`)에 칸만 옮기고 `edits.json`을 누적할 때 **`rig.json["edits"]`를 같이 맞추지 않으면**, 이후 `--look`, `--fill-hidden`, `--draw-hidden` 실행이 즉시 실패합니다.
5. **`Job.requestFix` (`job.ts:88`)와 `Progress.tsx:442` 가드 누락**
   - `app/src/shared/maker/job.ts:88`은 `state === 'needs_review'`(또는 `reopened`)만 `canFix`로 허용하고 `failed`를 거절합니다. 계획/조사에 `job.ts:88` 변경이 빠져 있으며, 열 때도 반드시 `s.id === '06-parts'`로만 좁혀야 다른 실패 단계의 `canFix`가 열리지 않습니다.
   - `app/src/renderer/assets/maker/Progress.tsx:442`는 `partsStep.outputs.length > 0`일 때만 `usePartReview`를 켭니다. `--output` 없이 `finish 06-parts failed --checks ...`로 기록된 실패 시도는 디스크에 `rig.json`·`parts/*.json`이 다 있어도 부위 화면이 열리지 않습니다.
6. **이전 시도의 `human-check.json`이 새 시도에 남으면 `status.py finish`가 거절함**
   - `tools/make/status.py:356-369`, `human_check.py:58-59`는 `06-parts/human-check.json`이 존재할 때 `subject`의 SHA-256이 현재 그림과 다르면 `Stop`으로 `finish`를 거절합니다. 사본을 만들 때 `human-check.json`은 복사하지 말고 `_attempt-n`에만 보관해야 합니다.
7. **`rasterMark` (`app/src/main/assets/markup.ts:58-76`)의 작은 올가미·범위 클램프 주의**
   - 정수 픽셀 좌표로 다각형을 채우는 `rasterMark`는 1px 높이 수평 올가미에서 0칸을 선택할 수 있고, `Math.ceil(row[i] - 0.5)` 구간을 `[0, width]`로 클램프하지 않습니다. 순수 함수로 공유할 때 범위 클램프와 1px 단위 선택 보정이 필요합니다.
8. **누락된 `OUTPUTS` 목록 불일치**
   - `app/src/main/maker/partEdits.ts:10-13`은 `review/order.png`를 찾고 `review/whole-4x.png`·`review/flex-4x.png`는 빠뜨리고 있습니다(`flex_review.py:386,390,443`이 생성하는 파일과 불일치). 새 적용 경로에서는 실제 생성되는 `review/` 파일 목록과 맞춰야 합니다.

---

## 2. 순서가 틀린 곳

1. **`decisions.json` 기록과 `prepare` 아카이브가 사본 검증보다 앞서는 순서 (가장 치명적)**
   - 현재 `ipc.ts:438-446`과 `partEdits.ts:25-43`은 ① `requestFix`(`decisions.json` 기록) → ② `status.py prepare`(`06-parts`를 `_attempt-n`으로 즉시 아카이브) → ③ `split.py` 실행 → ④ 실패 시 `agents.continueAfterDecision`(에이전트 자동 실행) 순서입니다.
   - 이 순서를 그대로 두면 사본 검증이 실패(합성 불일치, Aseprite 오류, 파일 변경 감지)했을 때 이미 `decisions.json`에 미처리 `fix`가 남아 에셋이 잠기고(`job.ts:78`), `ipc.ts:446`이 에이전트를 자동 실행해 기존 손수정을 `--recut`으로 덮어씁니다.
   - **올바른 순서**:
     1. `pixelSaves` 잠금 획득 + `attempt`·입력 지문·`step.state`·Aseprite 일치 확인.
     2. 임시 사본 폴더에서 칸 이동 + 합성 0칸 대조 + Aseprite 내보내기·전체 검사 실행.
     3. `recompose.ok && aseprite.ok`가 아니면 사본을 버리고 오류 반환(`decisions.json`·`06-parts` 무변경, `continueAfterDecision` 호출 금지).
     4. 검증을 통과한 뒤에만 `requestFix`(`decisions.json`) → `status.py prepare`(기존 `06-parts`를 `_attempt-n`으로 보관) → 사본 결과를 `06-parts`로 원자적 반영 → `status.py finish`(`crumbs.ok`면 `needs_review`, 아니면 `failed`) → `EVENTS.changed` 발행.
2. **작업 순서 1번(실패 06에서 밀기 열기)과 2번(현재 부위 지도에 칸 이동)이 뒤바뀜**
   - 계획은 조사 2절의 `1 → 2 → 3 → 4` 순서로 진행하겠다고 적었습니다.
   - 하지만 2번보다 1번을 먼저 열면, 그사이 실패 06의 적용이 기존 `partEdits.ts:39-46`의 `--recut` + 종료 코드 `1` → `needs_review` 승격 경로를 타게 됩니다. **2번(현재 부위 지도 이동 + `failed`/`needs_review` 분기)을 먼저 구현하고 1번(실패 06 편집 열기)을 붙이는 순서**가 안전합니다.

---

## 3. 확정 결과·손수정·보관 시도를 덮어쓸 위험

1. **`07-directions`가 있는 캐릭터에서 확정된(`done`) `06-parts`가 `canFix`로 열릴 위험**
   - `workflowRules.json:75-77`에서 `07-directions`는 `"local": true`이므로, `job.ts:98-100`의 `reopened()`가 `06-parts`가 **`done`(확정 완료)**이고 `07-directions`가 `needs_review`/`failed`일 때도 `06-parts`의 `canFix`를 `true`로 만듭니다.
   - `step.canFix`만 검사하면 확정된 06을 덮어쓰고 `07-directions`를 초기화할 수 있습니다(`workflowRules.json:53`). `Progress.tsx`와 `ipc.ts` 모두 `step.state === 'needs_review' || step.state === 'failed'`를 명시적으로 검사하고, `07-directions`가 `pending`이 아니면 거절해야 합니다.
2. **Aseprite 개별 레이어 손질 덮어쓰기 위험 (계획 본문에서 누락)**
   - 조사 3절(`w28-lasso.md:30`)은 "합성이 같아도 Aseprite 각 레이어 내부를 손으로 고쳤을 수 있으므로 확인 뒤 쓴다"고 했으나, `plan-w28-lasso.md` 본문에는 이 조건이 빠져 있습니다. 이 확인이 없으면 사용자가 Aseprite에서 가려진 레이어에 칠해 둔 손수정이 새 `<char>.aseprite` 생성으로 덮어쓰입니다.
3. **`pixelSaves` 잠금만으로 막히지 않는 동시 실행 경로**
   - `ipc.ts`에서 `makerConfirm`·`makerRedo`·`makerFix`·`makerPick`은 `pixelBusy`를 검사하지만, **`agents.start`/`agents.enqueue`(할 일 탭 실행), `makerDelete`, `makerChangeSkeleton`, `makerRestoreCharacterBasis`**는 `pixelSaves`를 보지 않습니다.
   - 계획 방침대로 잠금 범위를 넓히지 않더라도, `makerApplyPartMoves`에 `pixelSaves`를 걸고 사본을 반영하기 직전에 `status.json`의 `attempt`/`state`와 `agents.runOf(target)`을 한 번 더 확인하는 가드(수 줄)는 넣어야 교체 직전 충돌을 막습니다.
4. **기존 `_attempt-n` 보관본과 `04-touch`/`05-joints` 보호**
   - 사본 작업이 끝난 뒤 `prepare`로 기존 `06-parts`를 `_attempt-n`에 옮기고 새 결과를 올리는 구조를 지키면, `04-touch`·`05-joints`·과거 `_attempt-n`은 건드리지 않습니다. 단, `makerApplyPartMoves` 실패 시 `ipc.ts:446`의 `agents.continueAfterDecision`은 반드시 제거해야 합니다.

---

## 4. 더 작은 방법

1. **`split.py`에 `--move-cells` 모드 하나만 추가해 Python 한 곳에서 사본 이동·검증 끝내기**
   - `partEdits.ts`에서 파일 복사·JSON 파싱·검증을 나눠 구현하는 대신, `tools/make/split_pkg/`에 사본 이동·검증 CLI(`split.py D --move-cells <moves.json> --staging <dir>`) 하나만 두면 기존 `rig2d.load`, `part_text`, `review_parts()`를 그대로 재사용할 수 있고 `rig.json["edits"]` 동기화와 `recompose`/`aseprite` 판정도 한 곳에 모입니다.
2. **Aseprite 레이어별 내보내기 비교 대신 저장 시점 SHA-256 비교(10줄)**
   - 매번 Aseprite CLI로 레이어별 내보내기를 대조하는 대신, `06-parts`를 저장할 때 `<char>.aseprite`의 SHA-256을 `rig.json`(또는 `06-parts/aseprite.sha256`, `04-touch/touch.json`의 `aseprite` 해시와 같은 패턴, `step_state.py:102-107`)에 기록하고 적용 전 해시가 다르면 거절하면 훨씬 작고 빠릅니다.
3. **부스러기 좌표는 `06-parts/checks.json`에만 추가해 `files.ts` 파서 변경 0줄로 유지**
   - `PartReview.tsx:92`는 `status.json`이 아니라 `06-parts/checks.json`을 `window.wb.makerJson`으로 직접 읽고 `partReview.ts:readPartChecks`로 파싱합니다. 반면 `files.ts:474-484`의 `cleanCheck`는 모르는 필드를 안전하게 걸러 냅니다. 따라서 `flex_review.py`의 `crumbs` 항목에 선택 필드 `clusters: [{hidden, cells}]`만 추가하면 `files.ts`를 건드리지 않고 UI에서 바로 읽을 수 있습니다.
4. **올가미는 `PartPicture` SVG에 직접 붙이고 `markup.ts`에서는 스캔라인 15줄만 공유**
   - `PartReview.tsx:240-358`의 `PartPicture`는 이미 `cellAt`, 포인터 캡처, 우클릭 팬, `<svg viewBox="0 0 w h">`를 갖고 있습니다. `MarkupEditor.tsx`를 끌어오지 말고 `markup.ts:57-76`의 스캔라인 판정만 `shared/` 순수 함수로 빼서 `PartPicture`에 `<polygon>` 미리보기와 `usePartEdit`의 `stageSelection`(보낼 부위 선택 → `partEdit` 반영)만 붙이면 변경 폭이 작아집니다.
