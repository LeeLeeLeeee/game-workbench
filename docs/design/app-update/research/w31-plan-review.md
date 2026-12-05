# Wave 31 계획 검증 (agy)

검토 대상: `docs/design/app-update/plan-w31.md`  
근거: `research/w30-head-chain.md`, `w30-1-review.md`, `w30-1-recheck.md`, `w30-polish.md`, `followups.md`(Wave 30), `tools/make/split_pkg/{moves,segment,cli}.py`, `tools/make/decisions.py`, `tools/animate/RUNBOOK.md`, `app/src/main/maker/{partEdits,ipc}.ts`, `app/src/shared/maker/files.ts`, `app/src/renderer/assets/maker/{Progress,PartReview,helpers}.ts(x)`, `progress/{usePartEdit,StageNotes}.ts(x)`.

고칠 것을 **중요한 순서**로 정리합니다.

---

## 1. [W31-1 빠진 위험 · `--recut` 재현 실패] `underfill()` 뒤에만 지우면 `cli.py`의 `complete()`가 다시 채우고, 새 기록 필드는 4곳의 검증에 걸림

- **문제**:
  1. **`--recut`에서 `hidden_fill.complete()`가 지운 칸을 다시 채울 수 있음**: 계획은 *"함께 지운 아래 부위와 좌표를 `edits.json`에 따로 남기고, 다시 자를 때 `underfill()` 뒤에 반영합니다"*라고 적었습니다. 하지만 `tools/make/split_pkg/cli.py:106-147`을 보면 `cut()`(내부에서 `underfill()` 실행)이 끝난 직후 `if cutting or fill:` 분기가 **`hidden_fill.complete()`를 추가로 실행**해 부위 파일(`parts/*.json`)의 가려진 칸을 다시 채웁니다. `underfill()` 직후에만 지우면 `--recut` 때 `complete()`가 그 자리를 도로 채워 부스러기가 되살아날 수 있습니다.
  2. **결정·고침 기록 검증 3곳과 관절 삭제 정리 1곳이 새 형식을 거절함**:
     - `app/src/shared/maker/files.ts:580-583` (`FIX_PARSERS.cells`): 각 `move`의 키 개수가 `2`개(`part`, `cells`) 또는 `3`개(`eraseHidden: true`)가 아니면 거절합니다.
     - `tools/make/decisions.py:232-238` (`validate_cells_fix`): `set(m) == {"cells", "part"}` 또는 `{"cells", "part", "eraseHidden"}`만 허용합니다.
     - `app/src/main/maker/partEdits.ts:129-135`: `edits.moves.length !== moves.length`이고 `applied.part === move.part && applied.eraseHidden === move.eraseHidden`인 경우만 통과시킵니다. 미리 보기에서 **다른 부위로의 이동이나 별도 아래 층 지우기 항목**이 추가되면 이 검증이 그대로 실패합니다.
     - `tools/make/decisions.py:663-666`: `05-joints`에서 관절을 지워 부위가 사라질 때 `edits.json`에서 없어진 부위 항목을 거르는데, 새 필드에 들어간 아래 부위 이름을 함께 거르지 않으면 이후 `--recut`이 없는 부위 이름으로 중단됩니다.
- **고칠 것**:
  - `edits.json`의 아래 층 지우기 반영은 `segment.py`의 `underfill()` 뒤뿐 아니라 **`cli.py:146`의 `complete()` 뒤(또는 `complete()`의 금지 마스크)** 에도 적용해 `--recut`과 `--fill-hidden` 모두에서 지운 칸이 되살아나지 않게 합니다.
  - 새 `edits.json`·`decisions.json` 형식을 `files.ts`(`isFixEdits`), `decisions.py`(`validate_cells_fix` + `663-666` 관절 삭제 필터), `partEdits.ts:128-136`에 한꺼번에 맞춰 설계합니다.

---

## 2. [W31-2 실험 설계의 허점] 사전 30초 진단이 빠졌고, 비교 조건에서 모델 외 변인이 동시에 바뀌어 원인을 깔끔히 못 가림

- **문제**:
  1. **Wave 29 기록과 `clip.py gait` 사전 확인 없이 바로 고비용 모델 2종을 돌림**: `tools/animate/RUNBOOK.md:136`에 따르면 `rig` 갈래 걷기는 `clip.py gait "$D" --groups "leg_near|leg_far" --travel 2 --lift 3`으로 초안을 만듭니다. Wave 29의 `plan.md`·`poses.json`·`rig-plan.json`을 먼저 열어 보고 `clip.py gait`를 등불지기 사본에 1회 직접 돌려 보기만 해도(30초), `gait` 자체가 `leg_far`를 못 내민 것인지·에이전트가 `gait`를 안 썼는지·`rig` 구조상 먼 다리가 망토/몸통에 가린 것인지 바로 드러납니다.
  2. **「바꾸는 것은 모델만」이 실제로 성립하지 않음**:
     - 사본 B(Claude `opus` high)는 Wave 29(Codex `gpt-6.1-terra` medium)와 **모델뿐 아니라 에이전트 하네스(명령 실행·MCP)와 `clip.py look --by` 교차 심사 모델까지 바뀝니다**(`RUNBOOK.md:169`: Codex 실행은 `claude`가 심사, Claude 실행은 `codex gpt-6.2-astra`가 심사). B만 성공해도 모델 탓인지, 심사자가 `plan` 단계에서 먼 다리를 더 잘 잡아 준 탓인지 가려지지 않습니다.
     - 사본 A(Codex `gpt-6.2-sol` high)도 모델과 추론 깊이(`medium → high`) 두 가지가 동시에 바뀝니다.
  3. **확인 지점에 `poses.json` 좌표와 `plan-check/sheet.png`가 빠짐**: 계획은 `plan.md`와 최종 그림(`clip.py look`)만 봅니다. `plan.md`에는 "먼 다리가 앞으로 착지"라고 써 놓고 실제 `poses.json`의 `leg_far` IK x좌표가 뒤에 있거나, 좌표는 앞인데 `rigbuild`에서 가려진 경우를 놓칩니다.
  4. **N=1 결과로 기본 모델 변경 제안 위험 + 15분 제한 미기록**: `high` 깊이는 `RUNBOOK.md:44`의 15분 제한에 걸려 초안으로 끝날 가능성이 큽니다. 또 등불지기 사본이 Wave 29 걷기를 돌린 **같은 등록본**인지도 명시되지 않았습니다.
- **고칠 것**:
  - 실험 전에 30초 사전 확인을 넣습니다: ① Wave 29 실패 걷기의 `plan.md`·`poses.json`·`plan-check/sheet.png` 확인, ② 등불지기 사본에 `clip.py gait` 1회 직접 실행해 `leg_far` x좌표와 `moved`/`pulled`/`raised` 확인.
  - 관측 지점을 4단계(`plan.md` → `poses.json`의 `leg_far`/`leg_near` x좌표 → `plan-check/sheet.png` → 최종 `draft`·`look`)로 나누고, **소요 시간(15분 제한 도달 여부)** 과 **`look --by` 심사자 차이**를 결과 해석에 함께 적습니다.
  - 기본 모델/깊이 변경 제안은 「15분 안 완료 + 동일 조건 재현 확인(또는 `gpt-6.2-sol medium` 대조)」 조건을 붙여 과잉 결론을 막습니다.

---

## 3. [파일 겹침 + 계획 표 누락] W31-1이 실제로 손대야 할 파일 6개가 표에서 빠졌고, `decisions.py`가 W31-3b에만 적힘

- **문제**:
  - W31-1의 표(`plan-w31.md:15`)에는 아래 6개 파일이 빠져 있습니다.
    1. `app/src/shared/maker/files.ts` (`PartMove` 타입 및 `FIX_PARSERS.cells` 검증 — 위 1번)
    2. `tools/make/decisions.py` (`validate_cells_fix` 및 `05-joints` 관절 삭제 시 `edits.json` 필터 — 현재 표에는 **W31-3b에만** 적혀 있음)
    3. `app/src/shared/ipc.ts` (미리 보기 채널 추가 시)
    4. `app/src/preload/index.ts` (미리 보기 브리지 노출 시)
    5. `app/src/shared/contracts/api.ts` (미리 보기 메서드 시그니처 추가 시)
    6. `app/src/renderer/assets/maker/Progress.tsx` (`Progress.tsx:886,1296`이 `usePartEdit` 반환값과 `PartReviewControls`·`partsProps`를 중개하므로, 옆 패널 미리 보기 상태·단추·무대 강조 칸 props를 넘기려면 반드시 수정 필요)
  - 다행히 W31-3a(`StageNotes.tsx`, `helpers.ts`)는 W31-1과 겹치지 않고, W31-3b는 W31-1 머지 뒤에 시작하므로 병렬 충돌은 막혀 있습니다. 다만 표에 빠진 파일(특히 `decisions.py`, `files.ts`, `Progress.tsx`)을 `brief-w31-1.md`에 넣지 않으면 구현자가 범위를 넘겼는지 헷갈리거나 리뷰에서 누락됩니다.
- **고칠 것**:
  - W31-1의 손대는 곳에 `shared/maker/files.ts`, `tools/make/decisions.py`, `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts`, `renderer/assets/maker/Progress.tsx`를 명시합니다.
  - W31-1이 `helpers.ts`를 건드리지 않게 경계를 유지합니다(`helpers.ts`는 W31-3a 단독 소유).

---

## 4. [W31-1 빠진 위험] 미리 보기 연쇄 과확장, 미리 보기 ↔ 적용 불일치, 「고른 칸만 적용」 의미 모호

- **문제**:
  1. **연쇄 출발점이 `w30-head-chain.md` 결론보다 넓음**: `w30-head-chain.md:14`는 *"이때 `(45,30)`은 처음 고른 `(45,31)`의 바로 이웃이어서 자동으로 고친 칸을 새 출발점으로 삼을 필요는 없습니다"*라고 확인했습니다. 그런데 계획(`plan-w31.md:26`)은 *"지금까지 바뀐 칸에 닿은 것을 차례로"*로 출발점을 넓히면서 세 가드(원래 부위 일치, 기존 색 보존, 아래 층 보존)를 한꺼번에 풉니다. 이렇게 되면 얇은 외곽선이나 인접 부위로 몇 칸씩 번졌을 때 사용자가 「전부 수락」 아니면 「전부 포기」만 고르게 됩니다.
  2. **「고른 칸만 적용」의 의미가 불분명함**: 현재 `stage_moves`는 기본적으로 안전한 `extend_moves`(같은 부위·색 보존·아래 층 보존)를 자동 수행합니다. 미리 보기 확인창의 보조 단추 「고른 칸만 적용」이 **① 기존 안전한 `extend_moves`까지만 적용(위험 확장 제외)** 인지, **② `extend_moves`까지 끈 순수 고른 칸만 적용**인지 정해져 있지 않습니다.
  3. **미리 보기 열림 중 편집/상태 변경 시 오래된 미리 보기 적용 위험**: 사용자가 미리 보기 확인창이 뜬 상태에서 부위를 다시 고르거나, 올가미를 수정하거나, 다른 단계 탭으로 갔다가 돌아오면 미리 보기 내용과 현재 선택이 어긋납니다.
- **고칠 것**:
  - 미리 보기 연쇄 출발점은 **`w30-head-chain.md:14`대로 「사용자가 직접 고른 칸의 바로 이웃(N8)」** 으로 좁히고(필요 시에도 최대 반복·칸 상한을 작게 고정), `_attempt-6`과 `_attempt-4`가 둘 다 1회에 0칸이 되는지 확인합니다.
  - 「고른 칸만 적용」은 **기존 안전한 자동 정리(`extend_moves`)까지 포함하고, 확인이 필요한 추가 정리만 뺀 실행**으로 못 박습니다(그래야 `_attempt-4`처럼 안전한 연쇄가 깨지지 않음).
  - `usePartEdit.ts`에서 선택·편집·`basis.fingerprint`·단계가 바뀌면 열린 미리 보기를 즉시 닫고, 적용 시 같은 `basis.fingerprint`로 재검증합니다.

---

## 5. [W31-3b 빠진 위험] `status.py prepare` 성공 뒤 `decisions.json`을 되돌리면 ID 충돌로 다음 결정이 영구 무시됨

- **문제**:
  - 계획(`plan-w31.md:34`)은 *"실패하면 방금 저장한 결정을 되돌리고, 되돌릴 수 없으면 어디까지 반영됐는지와 다음에 할 일을 한 문장으로 보여 줍니다"*라고 적었습니다.
  - `partEdits.ts:137-167`에서 결정 `dN`을 저장한 뒤 실패하는 지점은 성격이 완전히 다른 두 구간입니다.
    - **구간 A (`status.py prepare` 실패, `status.json`에 `dN` 미반영)**: `decisions.json`에만 `dN`이 남아 `step.waiting !== null`이 되고 사용자가 부위 화면에서 잠깁니다(`job.ts:78`). 이때는 `dN`을 `decisions.json`에서 제거해 되돌리는 것이 안전합니다.
    - **구간 B (`status.py prepare` 성공 뒤 파일 이동 또는 `status.py finish` 실패)**: 이미 `_attempt-K` 보관, `attempt` 증가, `live/edits.json` 갱신, **`status.json`의 `handled`에 `dN` 기록**이 끝났습니다. 이 시점에 `decisions.json`에서 `dN`을 지우면, 다음 결정이 같은 번호 `dN`을 재발급받아 `status.json`의 `handled`와 충돌하고 영구 무시됩니다.
- **고칠 것**:
  - 결정 되돌리기는 **「`dN`이 `decisions.json`의 마지막 항목이고, `status.json`의 어느 `handled`에도 없고, 새 보관 폴더 `_attempt-K`도 생기지 않았을 때」** 로 엄격히 제한합니다.
  - 그 이후(구간 B) 실패에서는 `decisions.json`을 건드리지 않고, `partEdits.ts`가 한 문장으로 상태와 다음 행동(예: `"이전 시도는 _attempt-K에 보관했고 고침 기록은 저장했습니다. 같은 칸을 다시 적용하지 말고 부위 단계를 이어서 실행하세요."`)을 알리게 합니다.

---

## 6. [W31-3a 작은 위험] `StageNotes.tsx` 부위 이름 치환 시 일반 영어 오류 단어 오치환 주의

- **문제**:
  - `helpers.ts:266`의 정규식은 `PART_WORDS`에 있는 `body`, `head`, `root`, `arm`, `hand`, `foot` 같은 일반 영어 단어도 치환합니다. `StageNotes.tsx:73`의 `stage.reason`에는 부스러기 메시지(`torso 숨기면 3칸`)뿐 아니라 Aseprite/도구 오류의 영어 문장이 들어올 수 있어, `06-parts` 전체에 무조건 적용하면 영어 오류 문장 속 일반 단어(`body`, `root` 등)가 한국어 부위 이름으로 바뀔 수 있습니다.
- **고칠 것**:
  - `helpers.ts`에서 꺼낸 부위 이름 치환 함수는 `stage.id === 'parts'`일 때만 호출하되, 가능하면 `crumbs` 실패(또는 한국어 문맥/알려진 검사 문구)에 한정하거나, 최소한 `PART_WORDS` 중 `step.checks`의 실제 `rig` 부위 이름 또는 `stage.id === 'parts'`의 검사 문구에만 적용합니다.

---

## 7. [더 단순한 방법] 미리 보기 지연 제거와 중복 경로 줄이기

- **`--preview`는 `review_parts()`와 Aseprite 실행을 건너뜀**: `cli.py`의 `--move-cells`는 매번 PNG 12장 렌더링 + `flex` + Aseprite 저장·내보내기까지 돌려 수 초가 걸립니다. 미리 보기 옵션은 메모리에서 `stage_moves` 시뮬레이션과 부스러기 계산만 돌려 JSON(바뀌는 부위·좌표·지우는 가려진 칸·덮는 색)을 출력하면 ~0.1초로 끝나므로, 「더 고칠 칸이 없으면 바로 적용」 경로에서 체감 지연이 없고 임시 폴더/파일도 남기지 않습니다.
- **단일 IPC 경로 유지 옵션**: 새 IPC 채널(`makerPreviewPartMoves`)을 늘리는 대신 기존 `makerApplyPartMoves`에 `mode: 'check' | 'selected' | 'all'`(또는 `confirmExtra?: boolean`) 인자를 두거나, `check` 호출이 추가 정리 없을 때 바로 적용까지 이어 가게 하면 `ipc.ts`·`preload`·`api.ts` 변경과 중복 검증 코드를 절반으로 줄일 수 있습니다.
- **W31-1의 `edits.json` 아래 층 지우기 기록을 한 형식으로 통일**: 미리 보기로 확인받은 아래 층 지우기와 Wave 30에서 넘긴 「직접 옮긴 보이는 부스러기의 아래 칸 지우기」(`w30-1-recheck.md`)는 결국 같은 데이터(`부위 이름 + 좌표 목록`)입니다. `move`에 선택 필드 하나(예: `clearHidden?: Record<string, Point[]>` 또는 `{part, cells}[]`)로 통일하면 `moves.py`, `segment.py`, `cli.py`, `files.ts`, `decisions.py` 모두 분기가 하나로 끝납니다.
