# W23 조사: 바뀐 컷 표시

**요약.** 검토 화면 오른쪽의 「3, 6번을 새로 그림 · 나머지 14컷은 그대로」는 `result.json`의 `revision.redrawn`과 `revision.retimed`에서 나옵니다. `clip.py review`가 보존 사본과 프레임마다 실제 픽셀과 시간을 비교해 적는 값이라, 요청한 번호가 아닙니다. 그래서 검토 화면의 칸 글은 렌더러가 이미 받은 `job.facts.revision`만으로 새 IPC 없이 만들 수 있습니다. 실행 중 무대는 `animationLiveFrames`가 이미 내보낸 작업본 시트와 보존 사본 시트를 메인에서 프레임마다 비교해 `changed`를 같은 응답에 실어 보내면 됩니다. 작업본 내보내기 횟수는 그대로이고, 보존 사본을 내보내는 Aseprite 실행이 요청마다 한 번 늘어납니다.

읽는 사람: `app/`과 `tools/animate/`를 아는 구현자. 경로는 저장소 기준이고, **[제안]**이 없는 문장은 코드에서 확인한 사실입니다.

- **부분 수정 요청**: `request.json`에 `targetFrames`가 있는 다시 요청. 없으면 전체 요청입니다. `targetFrames`의 컷을 **대상**, 나머지를 **대상 밖**이라 부릅니다. 대상 밖 컷이 바뀐 것을 코드는 범위 충돌(`ScopeConflict`, `scope`)이라 부릅니다.
- **보존 사본**: 부분 수정 요청 폴더의 `.baseline/draft.aseprite`. 다시 요청한 순간의 부모 작업본이고, 그 sha256이 `previous.json`의 `asepriteSha256`입니다.

## 1. 「n번을 새로 그림 · 나머지 k컷은 그대로」의 출처

요청 글의 「새 그림」은 실제 화면에서 「새로 그림」입니다. 만드는 곳은 `app/src/renderer/assets/AnimationPanel.tsx:857-867`의 `revisionSummary`이고, 검토 중(`review`, `edited`)인 부분 수정 요청에서만 오른쪽 패널 메모에 나옵니다(`AnimationPanel.tsx:759`).

데이터는 이렇게 흐릅니다.

1. `tools/animate/clip_pkg/scope.py:107-121` `verify_outside`: 보존 사본을 Aseprite로 내보내 프레임으로 자르고, 지금 작업본의 프레임과 RGBA 바이트를 비교합니다(116행). 시간은 117행에서 비교합니다. 대상 밖 컷이 바뀌었으면 `ScopeConflict`를 던집니다(118-120행).
2. `tools/animate/clip_pkg/review.py:440`이 이 함수를 부르고, 507행이 결과를 `result.json`의 `revision: { redrawn, retimed }`로 씁니다. 부분 수정이 아니면 `verify_outside`가 `None`을 돌려주므로(`scope.py:108-110`) 필드가 없습니다.
3. `app/src/main/assets/animation.ts:574-588` `reviewFacts`가 `revision`을 읽습니다. 두 배열의 모든 번호가 `targetFrames` 안에 있고 배열 안에 같은 번호가 두 번 없을 때만 받습니다(578-581행). 742행에서 `AnimationView.facts.revision`(`shared/animation.ts:254`)이 됩니다.

`revision`이 없는 옛 결과는 `AnimationPanel.tsx:859`의 대체 문구 「3, 6번 수정 요청 · 나머지 14컷은 그대로」로 보입니다. 이 문구만 요청 번호로 만든 글이고 픽셀을 보지 않습니다.

대상 밖 컷이 바뀌는 일은 세 곳에서 막힙니다.
- 실행 중: `anim_*`는 대상 밖 번호를 고치려 하면 거절하고 충돌을 기록합니다(`tools/partrig/partrig/anim.py:48-73`). `patch-frames`, `hold`, `rigbuild`가 쓰는 `apply_frames`도 적용 전에 `verify_outside`를 부릅니다(`scope.py:155`).
- `review`: 위 1번에서 `ScopeConflict`가 나면 `status.json`에 실패를 기록합니다(`clip_pkg/cli.py:137`).
- 다시 검사: `recheck`도 같은 `_review_export`를 지나며 `revision`을 같은 보존 사본과 다시 계산합니다(`review.py:440, 519-538`). 대상 밖이 바뀌면 `cli.py:132-135`가 `result.json`은 두고 `status.json`에 `cause: recheck-scope`와 `affectedFrames`를 씁니다. 앱은 `animation.ts:298-309` `scopeFailure`로 이를 읽습니다.

## 2. 검토 화면에서 컷별 "바뀜" 알기

가장 싼 방법은 이미 있는 `job.facts.revision`입니다. 프레임 띠를 그리는 `ClipFrames`(`AnimationPanel.tsx:1129-1165`)는 `clip.job`을 받으므로 새 IPC도, 메인의 새 계산도 필요 없습니다. **[제안]** 검토 화면에서는 픽셀 비교를 새로 하지 않습니다.

이 값은 화면에 보이는 시트와 늘 맞습니다. `review`는 `sheet.png`와 `result.json`을 한 번에 쓰고(`review.py:511-515`), `recheck`도 둘을 임시 폴더에 만든 뒤 함께 바꿉니다(`review.py:519-538`). Aseprite에서 저장했지만 아직 다시 검사하지 않은 `edited` 상태에서는 화면이 지난 `sheet.png`를 보여 주고(`animation.ts:825-829`), `revision`도 그 시트의 것입니다. 22-4의 「고치기 전으로」는 `draft.aseprite`만 바꾸고 `result.json`은 건드리지 않습니다(`revertAnimation`, `animation.ts:632`).

요청 종류마다 비교 기준은 이렇습니다.

| 요청 | 비교 기준 | `revision` |
|---|---|---|
| 처음 요청 | 없음 | 없음. **[제안]** 칸 글을 붙이지 않습니다. |
| 부분 수정 요청 | 보존 사본. `retryAnimation`이 부모 작업본을 복사하고 `saveBaseline`으로 남깁니다(`animation.ts:1466-1478`, `1219-1230`). 부모에 검사하지 않은 저장이 있으면 다시 요청을 막으므로(`animation.ts:1415`, `600-604`), 검토 화면에서 다시 요청했다면 보존 사본은 부모의 검토 그림과 같습니다. | 있음 |
| 부분 수정 뒤 손수정하고 다시 검사 | 같은 보존 사본. 그래서 "바뀜"은 에이전트와 사람의 수정을 합친 것입니다. | 다시 검사가 통과할 때마다 새로 씀 |
| 전체 다시 요청 | `.baseline`을 만들지 않습니다(`animation.ts:1478`은 `targetFrames`일 때만). | 없음 |

**[제안]** 이번에는 부분 수정 요청만 표시합니다. 전체 다시 요청까지 넓히려면 `review`가 `previous.json`이 있을 때도 `revision`을 쓰게 하거나, 메인이 부모 폴더의 `sheet.png`와 비교해야 합니다. 둘 다 후속으로 넘깁니다.

## 3. 실행 중 무대에서 컷별 "바뀜" 알기

지금 22-1 코드는 이렇게 돕니다. `exportLiveDraft`(`animation.ts:1295-1319`)가 작업본 바이트를 읽어 sha256을 구하고, `previous.json`의 sha와 같으면 이어받은 작업본 그대로라는 뜻으로 `inherited: true`를 돌려줍니다(1299-1300행). 내보낸 시트는 요청 폴더마다 sha와 함께 캐시하고(1285, 1301-1302, 1314-1316행), 한 요청의 내보내기는 하나씩 돌립니다(`getAnimationLiveFrames`, 1321-1330행). 렌더러의 `AnimationWorkingStage`(`AnimationPanel.tsx:788-853`)는 그림을 해독한 뒤 `{ sheet, bitmap, inherited }`를 한 번에 바꾸고(797행), 실패하면 이전 그림을 둡니다(798-800행). 요청마다 컴포넌트 key가 다르고(714행), effect의 `active`로 늦은 응답을 버립니다.

비교 기준은 `preservedDraft(game, dir)`(`animation.ts:1239-1256`)가 이미 찾습니다. 보존 사본을 `previous.json`의 sha로 확인하고, 옛 요청이면 부모 폴더의 작업본을 씁니다. `getAnimationScopeBaseline`(1263-1281행)이 이것을 내보내지만, 범위 충돌일 때만 돕니다(1266행).

**[제안]** 설계:
1. `AnimationLiveFrames`(`shared/animation.ts:295`)에 `changed?: number[]`(1부터)를 더합니다. 부분 수정 요청이 아니거나, 보존 사본이 없거나, 내보내기나 해독이 실패하면 필드를 뺍니다.
2. `getAnimationScopeBaseline`의 내보내기 부분을 함수 하나로 빼서 두 곳이 같이 씁니다. 결과는 보존 사본 sha를 키로 프레임별 해시 배열로 캐시합니다. 보존 사본은 요청 폴더마다 하나이고 실행 중에 바뀌지 않으므로, 앱을 켜 둔 동안 요청 하나에 Aseprite를 한 번 더 돌릴 뿐입니다. 작업본 sha가 보존 사본 sha와 같으면(`inherited`) 내보내지 않고 `changed: []`입니다.
3. 작업본 쪽 프레임 해시는 이미 메모리에 있는 `exported.bytes`(1308행)로 구합니다. `PNG.sync.read`로 읽고 프레임마다 잘라 해시하는 방식은 `output()`의 같은 프레임 검사(`animation.ts:729-734`)와 같습니다. `changed`는 `liveSheets` 항목에 함께 넣어, 캐시에 맞으면 다시 계산하지 않습니다.
4. 비교 규칙은 `scope.py:116`과 같게 RGBA 바이트를 그대로 비교합니다. 그래야 무대의 표시가 나중에 `review`가 내릴 판정과 맞습니다. 두 시트 모두 같은 Aseprite 옵션으로 내보냅니다(`maker/asepriteBridge.ts:150`과 `tools/make/aseprite_io.py:254`의 `-b --sheet-type horizontal --sheet`).
5. 시간 바뀜은 무대에 보이지 않습니다. 앱의 내보내기는 `--data`를 쓰지 않아 프레임 시간이 없습니다. 검토 화면의 `retimed`로 충분합니다.
6. 보존 사본 내보내기는 같은 직렬 줄 안에서 작업본 내보내기 다음에 돌립니다. 실패도 sha별로 캐시해서, Aseprite가 멈췄을 때 120초 제한(`asepriteBridge.ts:122`)을 갱신마다 다시 기다리지 않게 합니다.

## 4. 칸 글 [제안]

실행 중 무대의 칸 글은 12px(`renderer/styles.css:156-158`), 높이 16px 한 줄로 고정되고 넘치면 말줄임합니다(`assets/animation.css:12`). 그래서 글이 길어져도 줄은 바뀌지 않지만 뒤쪽이 잘립니다. 칸 폭은 작게는 58px까지 줄어들고(`AnimationPanel.tsx:829`), 12px 글자로 「3 · 수정 대상」은 60–70px쯤이라 가장 좁은 칸에서는 지금도 잘립니다(어림값이고 화면에서 재지는 않았습니다). 「3 · 수정 대상 · 바뀜」은 「바뀜」이 잘리므로, 바뀐 대상 컷은 「바뀜」만 씁니다. 대상 밖에서 바뀐 컷은 드물지만 꼭 알아야 하므로 「범위 밖」을 앞에 둡니다. 좁은 칸에서는 「바뀜」이 잘려도 「범위 밖」은 남습니다.

| 칸 | 지금 | 제안 |
|---|---|---|
| 작업본 없음 | 「3 · 수정 대상」 또는 「3 · 아직」 | 그대로 |
| 대상, 아직 그대로 | 「3 · 수정 대상」 | 그대로 |
| 대상, 바뀜 | 「3 · 수정 대상」 | 「3 · 바뀜」 |
| 대상 밖, 바뀜 | 「3」 | 「3 · 범위 밖 바뀜」 |
| 대상 밖, 그대로 | 「3」 | 그대로 |

`title`에는 「3번 · 수정 대상 · 바뀜」처럼 긴 글을 둡니다. 대상 밖 컷이 바뀌는 일은 실행 중에는 드물어서(1절) 이 이상 다루지 않습니다.

상태 줄(`AnimationPanel.tsx:832-833`)은 `changed`가 있을 때 검토 화면과 같은 말로 바꿉니다. 문장은 `revisionSummary`와 함께 쓰는 순수 함수로 만듭니다.
- 「3, 6번을 새로 그림 · 나머지 14컷은 그대로」 (지금은 「지금까지 만든 프레임 16컷」)
- 대상 밖이 바뀜: 「범위 밖 1번도 바뀜 · 이대로면 검사에서 멈춥니다」
- `inherited`가 아닌데 `changed`가 비었음(시간이나 가려진 레이어만 바뀜): 「아직 그림이 바뀐 컷 없음」
- `changed`가 없는 전체 요청: 지금 글 그대로.

검토 화면의 프레임 띠는 사정이 다릅니다. 칸은 78px, 글은 10px이고(`animation.css:16, 40`), 「3 · 고름 · 표시」 한 줄에는 줄바꿈 막기가 없습니다(`AnimationPanel.tsx:1147`). 「경고 n개」는 화면에 글로 보이지 않습니다. 주황 점의 `title`과 화면 읽기용 글로만 있습니다(1148-1150행). 그래서 「바뀜」을 기존 줄에 붙이면 줄이 바뀌어 버튼 높이가 커질 수 있습니다.
- 버튼 안에 높이를 고정한 둘째 줄(`white-space: nowrap`, 말줄임)을 늘 그려 둡니다. 내용은 `redrawn`이면 「바뀜」, `retimed`에만 있으면 「시간 바뀜」, 나머지는 빈칸입니다. 데이터가 있든 없든, 고르든 재생하든 높이가 같습니다.
- 둘째 줄 글을 경고처럼 `aria-describedby`에 잇습니다. 주황 점은 건드리지 않습니다.

## 5. 겹치는 파일과 위험

고칠 곳:
- `app/src/main/assets/animation.ts`: `exportLiveDraft`, `liveSheets`, `getAnimationScopeBaseline` (22-1 구역)
- `app/src/shared/animation.ts`: `AnimationLiveFrames`
- `app/src/renderer/assets/AnimationPanel.tsx`: `AnimationWorkingStage`, `ClipFrames`, `revisionSummary`
- `app/src/renderer/assets/animation.css`: 검토 띠의 둘째 줄
- `app/tests/unit/animation.test.ts` 821행 이후 `live animation frames`: 848, 850, 887행이 `toEqual({ sheet: null, inherited: false })`이므로 모르는 경우 `changed`를 빼야 그대로 통과합니다. 860, 886행의 가짜 PNG(`'png'`)는 해독에 실패하므로 `changed`가 빠집니다. 비교 시험은 진짜 PNG와 `.baseline`, `previous.json`으로 따로 만듭니다.
- `app/tests/e2e/animation.spec.ts` 876-911행: `patch-frames` 뒤 898행 「지금까지 만든 프레임 16컷」을 새 상태 글로 바꾸고, 「3 · 바뀜」, 「6 · 바뀜」, 「2」를 확인합니다. 911행 뒤에 검토 띠의 「바뀜」 두 칸을 확인합니다.

위험:
- **깜박임.** `changed`는 797행의 `loaded`에 그림과 함께 넣어야 합니다. 따로 상태나 IPC로 받으면 새 글이 옛 그림 밑에 먼저 뜹니다. 해독 실패 때 이전 그림을 두는 규칙(798-800행)도 글에 같이 적용됩니다.
- **늦은 응답.** 보존 사본을 별도 IPC로 받지 않습니다. 받아야 한다면 `ClipReference`처럼 요청 키를 함께 저장해 다른 요청의 응답을 버립니다(`AnimationPanel.tsx:969-982`).
- **첫 표시 지연.** 작업본이 처음 바뀐 순간에는 Aseprite를 두 번 돌리므로 첫 그림이 한 번만큼 늦습니다. 그 뒤로는 캐시에서 바로 나옵니다.
- **sha는 다른데 그림은 같음.** `anim_timing`처럼 시간만 고치면 `inherited`는 거짓, `changed`는 빈 배열입니다. 상태 줄이 「지금까지 만든 프레임」으로 돌아가지 않게 4절의 세 번째 글을 씁니다.
- 22-4의 `.sealed` 사본과 「고치기 전으로」는 `result.json`을 쓰지 않으므로 검토 칸 글과 어긋나지 않습니다.
- **[제안]** 후속: 전체 다시 요청의 비교, 바뀐 컷을 보존 사본 컷과 나란히 보기(`ScopeBaseline`의 그림 재사용).
