# Wave 30 계획 검증 (agy)

검토 대상: `docs/design/app-update/plan-w30-polish.md` (`9849e871`)  
근거: `research/w29-dogfood.md`, `followups.md`(Wave 29), `tools/make/split_pkg/{moves,flex_review,segment,cli}.py`, `tools/make/decisions.py`, `app/src/main/maker/{partEdits,ipc,agentTarget,usecases}.ts`, `app/src/shared/maker/{requests,stages,steps,job,files}.ts`, `app/src/renderer/assets/maker/{Progress,PartReview,helpers}.ts(x)`, `progress/{usePartEdit,CandidateReview,StageNotes}.ts(x)`, `AnimationPanel.tsx`, `NewAsset.tsx`, `TodoTab.tsx`.

고칠 것을 **중요한 순서**로 정리합니다.

---

## 1. [부스러기 반복 정리 · 적용 즉시 실패] `stage_moves`가 `edits.json`에 추가 칸을 쓰면 `partEdits.ts` 대조에서 매번 실패함

- **문제**:
  - `app/src/main/maker/partEdits.ts:96-130`의 실행 순서는 다음과 같습니다.
    1. `split.py --move-cells`가 사용자 입력 `moves`(N칸)를 받아 `staging/edits.json`을 씁니다.
    2. `saveFix()`(`app/src/main/maker/ipc.ts:486`)가 `decisions.json`에 **원래 사용자 입력 `moves`(N칸)** 만 저장합니다.
    3. `status.py prepare`(`tools/make/decisions.py:696-699`)가 `decisions.json`을 읽어 `live/edits.json`에 **N칸만** 이어 붙입니다.
    4. `partEdits.ts:128`이 `isDeepStrictEqual(staging/edits.json, live/edits.json)`을 검사하고, 다르면 `'부위 작업 폴더에 새 파일이 생겼습니다.'`로 중단합니다.
  - 따라서 `stage_moves`가 함께 정리한 칸(M칸)을 `staging/edits.json`에 넣으면 **M > 0인 모든 실행이 이전 시도를 `_attempt-N`에 보관한 직후 실패**합니다.
- **고칠 것**:
  - `split.py --move-cells`가 `staging/edits.json`에 기록한 실제 적용 목록(또는 추가 정리 결과)을 `applyPartMoves`가 먼저 읽고, `saveFix(appliedMoves)`에 그 확장된 `moves`를 넘겨 `decisions.json`·`live/edits.json`·`staging/edits.json`·`rig.json["edits"]` 네 곳이 모두 같아지게 맞춥니다.
  - `partEdits.ts:135`의 기록 문구와 `MakerActionResult.notice`(「고른 칸 N칸, 함께 정리한 칸 M칸」)도 같은 결과에서 계산해 반환하고, `usePartEdit.ts:191,229`가 하드코딩 문구 대신 `result.notice`를 쓰게 합니다.

---

## 2. [부스러기 반복 정리 · 합성/재절단/과다 침식 위험] 같은 방식 반복·`images` 갱신·`--recut` 불일치·연쇄 침식 경계 필요

- **문제**:
  1. **`--recut`에서 `eraseHidden`은 재현되지 않음**: 계획은 *"함께 정리한 칸은 `edits.json`에 들어가야 다시 자를 때도 같은 결과가 나옵니다"*라고 적었지만, `tools/make/split_pkg/segment.py:185-186`은 `e.get("eraseHidden") is True`를 `continue`로 건너뜁니다. 가려진 부스러기 지우기는 `--recut` 뒤 `underfill`/`hidden_fill.complete`가 새로 돌면 다시 생길 수 있습니다(보이는 칸 이동만 `claim()`으로 `locked` 됨).
  2. **반복 중 `images` 갱신과 보이는 칸/가려진 칸 갈래 혼선**: `moves.py:42`는 시작 시 `parts`로 `images`를 한 번만 만듭니다. 반복문 안에서 `maps` 변경을 `images`에 반영하지 않으면 `crumbs(images, line)`와 `painted`가 옛 상태를 봅니다. 또 한 줄의 `hidden` 부위에서 새로 생긴 부스러기가 **반대 갈래**일 수 있습니다(예: `eraseHidden` 중 앞 부위가 `target`이 아닌 보이는 칸이 새로 걸리거나, 보이는 칸 이동 중 `target` 뒤에 가려진 칸이 새로 걸림). `eraseHidden` 갈래에서 `source != target`인 칸을 지우면 합친 그림(`recompose`)에 구멍이 뚫립니다.
  3. **얇은 외곽선·작은 부위 연쇄 침식 위험**: `flex_review.py:45`의 `is_line & ~grow(grow(fill))`와 `small_pieces(fill, 4)` 때문에, 1–2px 두께의 끈·목·무기 자루·작은 부위(`tinyParts`)에 닿은 칸을 고치면 반복 횟수 상한(예: 10회)만으로는 이웃 부위 수십 칸을 `target`으로 연쇄 흡수하거나(`emptyParts` 유발) `moves.py:78-80`이 밑 층 가려진 칸까지 통째로 지울 수 있습니다.
  4. **3겹 이상 겹침에서 같은 `(x, y)` 중복**: `eraseHidden`이 `painted[-2]`를 지운 뒤 같은 좌표의 `painted[-3]`이 또 부스러기가 될 수 있는데, `moves.py:59`의 `seen` 및 `edits.json` 중복 좌표 처리 기준이 정해지지 않았습니다.
- **고칠 것**:
  - 반복마다 `maps`에서 `images`를 갱신해 `crumbs(images, line)`을 다시 계산하고, **원래 요청한 방식과 맞는 칸만** 이어서 정리합니다(`eraseHidden`이면 `source == target and len(painted) >= 2`, 보이는 칸 이동이면 `source != target`).
  - "고친 칸에 닿은 것"의 인접 범위(8방향인지 4방향인지)와 함께 **반복 횟수 상한 + 총 추가 정리 칸 수 상한(예: 소규모 상한 또는 `CRUMB_PX` 배수) + 빈 부위(`emptyParts`) 방지 가드**를 두고, 3겹 이상 같은 좌표는 한 번의 적용에서 재방문하지 않거나(다음에 남은 칸으로 표시) 별도 `moves` 항목으로 명시적으로 분리합니다.
  - `eraseHidden` 항목은 `edits.json`에 이력 보존용으로 기록되지만 `--recut`은 가려진 채움을 다시 계산한다는 점을 계획과 주석에 정확히 맞춥니다.

---

## 3. [파일 겹침 + 계획 표 누락] `Progress.tsx`가 W30-2·W30-3 사이에 겹치고, 핵심 수정 파일 3개가 표에서 빠짐

- **문제**:
  1. **`Progress.tsx` 겹침 (W30-2 ↔ W30-3)**:
     - W30-2의 3번째 머리글 항목(*"01 디자인이 모든 후보를 그림 판단으로 빼서 실패했지만 **앱에서 고를 수 있는 후보가 있으면** …"*)은 `stages.ts`만으로 정확히 판별할 수 없습니다. `JobStep.checks`에는 `visualExclusion` 여부만 있고, 실제 선택 가능 조건(`preview.ok && preview.fits && failures === ['visualExclusion']`)은 `app/src/main/maker/usecases.ts:979-1028`이 `.preview.json`을 읽어 **`view.rejectedPickReasons`** 로만 내려 줍니다. 따라서 `Progress.tsx:366`에서 `stageTask()`로 `hasPickableRejected`를 넘겨야 하는데, `Progress.tsx`는 W30-3(리드) 소유입니다.
     - 마찬가지로 `06-parts`가 도구 탓 실패지만 앱에서 고칠 수 있을 때, `Progress.tsx:1038-1041`의 주 단추는 여전히 「부위 다시 요청」을 띄우고, `TodoTab` 경로에서는 `agentTarget.ts:176`의 `blocked`가 `Progress.tsx:959`의 `stageTask()`를 덮어씁니다.
  2. **W30-1 표에 빠진 핵심 파일 2개**:
     - `PartReview.tsx`: 계획 표는 107줄 래퍼인 `PartsReview.tsx`만 적었지만, W30-1이 고쳐야 할 **「보낼 부위」 기본값(`PartReview.tsx:212,489`)**, **고른 칸 채움 표시(`PartReview.tsx:470-475`, 현재 `fillOpacity={0.06}`)**, **부스러기 줄 위치 이동(`PartReview.tsx:619`)** 은 모두 `PartReview.tsx`에 있습니다.
     - `helpers.ts`: *"아래 검사 줄의 부위 이름을 한국어 이름으로(torso → 몸통)"*는 `Progress.tsx:932,1127`이 부르는 **`helpers.ts:354-387`(`checkSummary`/`checkReason`)** 에 있습니다(`flex_review.py:437`만 고치면 이미 저장된 `checks.json`은 그대로 영어로 남고, `helpers.ts`를 고쳐야 기존·신규 모두 해결됩니다).
  3. **W30-3 표에 빠진 파일 1개**:
     - *"픽셀 그림 확인의 에이전트 의견에 `\n`이 글자로 보이는 것"*은 `Progress.tsx`가 아니라 **`app/src/renderer/assets/maker/progress/StageNotes.tsx:60-68`** 입니다.
- **고칠 것**:
  - 파일 소유를 표에 명확히 반영합니다.
    - **W30-1**: `moves.py`, `flex_review.py`(필요 시), `partEdits.ts`, `ipc.ts`, `PartReview.tsx`, `usePartEdit.ts`, `partReview.ts`, `helpers.ts` (`PartsReview.tsx`는 필요 없으면 제외).
    - **W30-2**: `requests.ts`, `01-design.md`, `stages.ts`, `agentTarget.ts` (여기서 `stageTask`가 선택 인자 `options?: { canPickRejected?: boolean }`를 받게 시그니처만 열고, `Progress.tsx` 호출부 연결은 W30-3이 맡으면 파일 충돌 0건).
    - **W30-3**: `Progress.tsx`(W30-2의 `stageTask` 인자 연결 포함), `CandidateReview.tsx`, `StageNotes.tsx`, `AnimationPanel.tsx`, `NewAsset.tsx`, `TodoTab.tsx`.

---

## 4. [디자인 기준 변경 위험] `spec.parts` 판별 실수 시 부위로 움직일 캐릭터가 망가지고, `SILHOUETTE` 줄을 놓치면 `parts: false` 제외가 계속 남음

- **문제**:
  1. **부위로 움직일 캐릭터(특히 구버전 `spec.parts === undefined`) 회귀 위험**: `app/src/shared/maker/steps.ts:189`에 따르면 `spec.parts`가 생략(`undefined`)된 예전 캐릭터도 부위로 움직이는 캐릭터(`wantsParts(spec) = spec.parts !== false`)입니다. `requests.ts`에서 `if (spec.parts)`처럼 truthy 검사로 짜면 구버전 부위 캐릭터의 팔다리 분리 지시가 빠집니다.
  2. **`requests.ts:270`의 `SILHOUETTE` 문장이 빠짐**: 계획은 `poseWords`와 `poseLabel`만 짚었지만, `designPrompt`의 `requests.ts:270`은 옆모습 캐릭터 전체에 대해 `SILHOUETTE: filled solid, the figure still reads: the head, every limb and any ears, horns or tail stay distinct shapes separated by background, not one blob.`을 무조건 넣습니다. `spec.parts === false`에서도 이 문장이 남으면 이미지 모델과 Codex가 계속 「팔다리가 배경으로 떨어져야 함」으로 해석합니다.
  3. **`01-design.md`에서 부위 여부를 에이전트가 구분할 기준이 모호함**: `01-design.md:9,54`에 *"부위로 움직일 캐릭터에만 적용"*이라고만 쓰면 에이전트가 `spec.json`의 `parts`가 없을 때(`undefined` = 부위 있음)를 잘못 읽을 수 있습니다. 또 `tools/make/steps/04-touch.md:34`에도 `- 팔다리(와 무기)가 몸통과 떨어져 있나(조립 자세).`가 남아 있습니다.
- **고칠 것**:
  - `requests.ts`에서는 반드시 기존 헬퍼 **`wantsParts(spec)`**(`spec.parts !== false`)를 사용해 `wantsParts(spec) === true` 캐릭터의 `POSE`·`SILHOUETTE`·`poseLabel` 문장을 **한 글자도 약화하지 않고 유지**합니다(`templates.ts`, `skeleton3d.ts`도 건드리지 않음).
  - `!wantsParts(spec)`일 때는 `poseWords`·`poseLabel`뿐 아니라 **`requests.ts:270`의 `SILHOUETTE`도** 쿼터뷰처럼 *"forms separated by contour or shading where they overlap"* 쪽으로 분기합니다.
  - `01-design.md:9,54`에는 *"부위로 움직일 캐릭터(`spec.json`의 `parts`가 `false`가 아니거나 `requests/manifest.json`에 `06-parts`가 있는 요청)의 조립 자세에서만 팔다리·무기가 몸통과 떨어져야 합니다"*로 판별 기준을 못 박고, 가능하면 `04-touch.md:34`도 같은 한 줄로 맞춥니다.

---

## 5. [빠진 항목 · 구현 함정] W30-3과 W30-1/2의 6가지 세부 함정

- **문제**:
  1. **`TodoTab.tsx`에서 `onDecided`만 빼도 다른 에셋으로 넘어감**: `TodoTab.tsx:217-222`를 보면, 사용자가 목록 행을 직접 클릭하지 않고 자동 선택된 상태(`selected === null`)에서 후보를 고르면, 그 항목이 `group: 'review'`에서 `'running'`/`'idle'`로 바뀌는 순간 `items.find(i => i.key === shown.current && i.group === 'review')`가 실패해 **여전히 다음 `review` 항목(등불지기 걷기)으로 자동 이동**합니다.
  2. **꺼진 `<Button disabled>`는 클릭 이벤트가 안 옴**: W30-3의 *"꺼진 단추를 누르면 펼쳐 줍니다"*는 `AnimationPanel.tsx:721`의 `<Button disabled={!!retryBlock}>`에서 브라우저가 `onClick`을 막아 동작하지 않습니다.
  3. **`\n`이 글자로 보이는 원인은 CSS가 아니라 이스케이프 문자 `\\n`**: `app/src/renderer/assets/maker/maker.css:1380`은 이미 `.mk-review-opinion { white-space: pre-wrap; }`을 갖고 있습니다. `StageNotes.tsx:61`이 실제 개행(`\r?\n`)만 나누고 에이전트가 넣은 리터럴 두 글자 `\\n`을 줄바꿈으로 바꾸지 않아서 생긴 문제입니다.
  4. **한국어 조사 `로/으로`는 ㄹ 받침 예외가 있음**: `PartReview.tsx:623`의 `endsInConsonant`(`% 28 !== 0`)를 `usePartEdit.ts:158`(`${partLabel(target)}로`)에 그대로 쓰면 `몸통으로`는 맞지만 `발으로`, `가까운 아래팔으로`처럼 **ㄹ 받침(`% 28 === 8`)에서 틀립니다**.
  5. **W30-2의 「사용자가 적용한 뒤 실패」 판별 기준이 `JobStep`에 없음**: `partEdits.ts:137-139`는 `status.py finish`에 `cause`를 넘기지 않고 `review` 체크 `detail`에만 `'앱의 부위 고치기로 바로 적용: ...'`을 적습니다. `stages.ts`가 어떤 조건으로 「사용자 적용 실패」와 「도구 탓 실패(앱 수정 가능)」를 구분할지 명시되지 않았습니다. 또 `06-parts`가 `aseprite`나 `recompose` 실패일 때는 앱에서 칸을 옮겨 고칠 수 없으므로, `recompose.ok && aseprite.ok && !crumbs.ok`일 때만 「부위 화면에서 칸을 옮겨 고치세요」라고 해야 합니다.
  6. **agy 확인 창 이름과 끝 확인 대상**: `CandidateReview.tsx:73-76,142`에서 화면 카드 이름은 `agy 후보 2`가 아니라 **`agy 후보 5`**(`candidateNumber = accepted + number`)입니다(`w29-dogfood.md:31`). 또한 계획의 「끝 확인」은 `04-touch`에 있는 「밤 도둑」만 언급했는데, W30-2의 **「01 디자인 전체 제외 실패 머리글」** 을 눈으로 확인하려면 이미 `lantern-keeper`에 남아 있는 **「기름 도둑」 또는 「등불 도둑」**(`w29-dogfood.md:45`)도 함께 열어 봐야 합니다.
- **고칠 것**:
  1. `TodoTab.tsx`에서 후보 선택(및 비-등록 확정) 시 `onDecided` 대신 `onRequested(current.key)`처럼 **`setSelected(current.key)`로 현재 항목을 고정**해 `review → running/idle` 전환 뒤에도 화면이 안 넘어가게 합니다. 추가로 `AnimationPanel.tsx:626`의 `Enter`는 `confirmed`(「재생·정지하며 확인함」 체크)가 켜져 있을 때만 활성화되므로, 혹시 다른 항목으로 전환되더라도 방금 열린 직후에는 `Enter`가 바로 안 눌리게 방어하면 안전합니다.
  2. `AnimationPanel.tsx:793`은 **처음부터 `<details open>`으로 펼치거나**, 단추를 `needsReason` 때문에 `disabled`하지 말고 클릭 시 `redoDetails.current.open = true; reasonInput.current?.focus()`를 실행하게 합니다(키보드 `R`과 동일 동작).
  3. `StageNotes.tsx:61`에서 `detail.replaceAll('\\n', '\n')`으로 리터럴 `\n`을 실제 개행으로 바꾼 뒤 `split(/\r?\n/)` 합니다.
  4. 조사 헬퍼는 받침 코드 `pad = (code - 0xac00) % 28`에 대해 `pad !== 0 && pad !== 8 ? '으로' : '로'`로 작성합니다.
  5. W30-2의 `06-parts` 실패 안내는 `recompose.ok && aseprite.ok && !crumbs.ok`일 때(도구 탓이든 사용자 적용이든) 한 조건으로 「부위 화면에서 칸을 옮겨 고치세요」 쪽을 보여 주고, `Progress.tsx`의 `rejectedPickDialog` 제목은 `CandidateReview`와 같은 `candidateName(view, file, candidateNumber)`(예: `agy 후보 5 선택 확인`)을 그대로 넘깁니다.
  6. 끝 확인 체크리스트에 「기름 도둑」/「등불 도둑」 01 디자인 실패 머리글 확인을 추가합니다.

---

## 6. [더 짧게 끝낼 방법] 중복 작업·불필요한 변경 줄이기

- **W30-2의 `06-parts` 머리글 조건 두 개를 하나로 합침**: `06-parts` 실패에서 `recompose`·`aseprite`가 통과이고 `crumbs`만 실패하면(도구 탓이든 사용자 적용 뒤 남은 부스러기든) 어차피 다음 행동이 같습니다. `failureRoute` + `agentTarget.ts:176`에서 `canFixPartsInApp(step)` 한 조건으로 분기하면(에이전트 탓/도구 탓 문구 둘 다 사라짐) 분기가 절반으로 줄고 `review` 문자열 파싱에 의존하지 않아도 됩니다.
- **W30-1은 IPC/타입 파일(`contracts/maker.ts`, `contracts/api.ts`)을 건드리지 않음**: `MakerActionResult`에 이미 `notice?: string`(`app/src/shared/contracts/maker.ts:25`)이 있으므로, `partEdits.ts`가 `notice: '고른 칸 N칸, 함께 정리한 칸 M칸을 정리했습니다.'`를 반환하고 `usePartEdit.ts`가 이를 표시하면 공유 계약 변경 없이 끝납니다.
- **W30-3의 「고칠 점 적기」는 기본 펼침(`open`)으로 단순화**: 꺼진 단추에 우회 클릭 처리와 스타일을 따로 만드는 대신 `<details open>`으로 기본 열어 두면 코드 1줄로 단추 비활성 이유와 입력 칸이 동시에 보입니다.
- **이미 고친 항목 제외 확인**: `followups.md:339` 끝에 남아 있는 「할 일 줄에 `collect` 명령 원문이 주의로 뜸」은 `w29-dogfood.md:29`대로 W29-3에서 이미 해결됐으므로 이번에 손대지 않습니다.
