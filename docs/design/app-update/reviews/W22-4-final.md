막을 것 0, 고칠 것 0, 넘길 것 0

# Wave 22-4 최종 리뷰 (손으로 고친 동작 되돌리기)

- 대상: `app/w22-4` 275afdb0 (바탕 main 5c042a84), `git diff main...app/w22-4`
- 기준: `plan-wave22.md` 「22-4」 U1–U3(agy 검증 반영판), `notes/W22-4.md`, `research/w22-directions-undo.md`
- 방법: diff와 브랜치 파일(`git show app/w22-4:…`)만 읽었습니다. 작업 폴더는 건드리지 않았고, 시험과 앱은 돌리지 않았습니다. `app/w22-1`, `app/w22-3`과의 IPC 줄 충돌은 codex-b가 main을 받아 풀 예정이라 보지 않았습니다.
- 줄 번호는 `app/w22-4` 기준입니다.

막을 것, 고칠 것, 넘길 것 모두 없습니다. 아래에서 「봉인 사본」은 검사를 통과한 작업본을 `.sealed/<sha>.aseprite`로 복사한 것이고, 「보관본」은 되돌릴 때 남기는 손수정 작업본(`.sealed/undone-…`)입니다.

## 리드가 특히 보라고 한 것

| 물은 것 | 결과 | 근거 |
| --- | --- | --- |
| U1 봉인 사본이 봉인 때만 생기고 옛 요청을 거슬러 채우지 않는지 | 그렇습니다. 봉인 사본을 만드는 새 함수 `_seal_draft`는 `_review_export` 안의 두 곳에서만 불립니다. 처음 확인에 올릴 때는 `sheet.png`와 `result.json`을 쓰기 직전에, 다시 검사할 때는 시트와 결과를 바꾸기 직전에 부릅니다. 사본 이름은 내보내기 전에 읽은 작업본 sha(`before`)이고, 같은 값이 `result.json`의 `asepriteSha256`에 들어갑니다. 다시 검사가 수정 범위 밖 컷 때문에 실패하면 `_review_export`가 그 전에 멈추므로 사본을 만들지 않습니다. 앱은 사본이 있는지만 볼 뿐 만들지 않으므로, 이번 변경 전에 봉인된 요청에는 「고치기 전으로」가 나오지 않습니다. 그런 요청도 한 번 다시 검사를 통과하면 그때부터 사본이 생깁니다(노트에 적힘) | `review.py:406-421`, `512`, `530`, `animation.ts:612-617`, `724` |
| 봉인 사본 sha 확인 | 양쪽에서 합니다. `review.py`는 복사하기 전과 복사한 뒤에 작업본과 사본의 sha를 확인하고, 임시 폴더에서 `replace`로 사본을 놓습니다. `.sealed`나 사본이 링크면 거절합니다. 앱은 되돌리기 전에 사본을 읽어 sha가 `result.json`의 `asepriteSha256`과 같은지 확인하고, 다르면 「검사한 그림의 사본이 바뀌어 되돌릴 수 없습니다」로 거절합니다 | `review.py:406-421`, `animation.ts:627-630` |
| U2가 다시 검사 잠금을 쓰고 에이전트 실행 중과 stale에서 거절하는지 | 그렇습니다. `animationRevert`는 다시 검사와 같은 `rechecks` 잠금(에셋 단위)을 잡고, 에이전트가 실행 중이거나 대기 중이면 거절합니다. `revertAnimation`은 상태가 `edited`이고 stale이 아닐 때만 진행하고, `status.json`이 `review`가 아니면 거절합니다 | `ipc.ts:134-146`, `animation.ts:620-634` |
| 지금 작업본을 `.sealed/undone-<시각>.aseprite`로 옮겨 손수정을 지우지 않는지 | 지우지 않습니다. 파일을 옮기지는 않고, 같은 내용을 보관본으로 남긴 뒤 작업본 자리를 봉인 사본으로 바꿉니다. 앱은 지금 작업본을 읽어 sha가 검사 때 본 손수정(`draftSha256`)과 같은지 확인한 뒤, 요청 폴더 안 임시 폴더에 복사합니다. 그 복사본을 `.sealed/undone-<밀리초>-<UUID>.aseprite`로 하드 링크합니다. 링크는 이름이 겹치면 실패하므로 앞의 보관본을 덮지 않습니다. 임시 폴더는 끝에 지우지만 보관본은 하드 링크라 남습니다. 단위 시험이 보관본이 남는지 확인합니다(읽기만 함) | `animation.ts:636-646`, `animation.test.ts` 추가분 |
| 원자적 rename | 됩니다. 되돌릴 그림은 요청 폴더 안 임시 폴더에 먼저 쓰고, 같은 파일 시스템 안에서 `renameSync`로 `draft.aseprite`를 바꿉니다. 바꾸기 직전에 작업본 sha를 한 번 더 확인해, 그사이 Aseprite가 저장했으면 바꾸지 않고 거절합니다 | `animation.ts:638-648` |
| `recheck-scope` 상태 정리 | 됩니다. `clip.py recheck`가 수정 범위 밖 컷을 찾으면 상태를 `review`로 두고 `cause: "recheck-scope"`와 컷 목록을 남깁니다. 되돌리기는 이 경우에만 `cause`, `affectedFrames`, `suggestedTargetFrames`를 지우고 `status.json`을 원자적으로 다시 씁니다. 화면 쪽도 막혀 있습니다. 상태가 `edited`가 아니면 수정 범위 실패 표시를 지우므로(`animation.ts:818`), 정리가 빠져도 옛 표시가 남지 않습니다. `status.json` 쓰기가 실패하면 손수정을 작업본 자리로 되돌립니다(그사이 다시 저장되지 않았을 때만) | `cli.py:135`, `animation.ts:649-659`, `299-301` |
| U3 단추 조건이 「고친 그림 다시 검사」와 같고 `revertable`일 때만 보이는지 | 같습니다. 두 단추가 같은 `canRecheck`(`edited && !job.stale && !job.running && !finishing && known`)를 쓰고, 「고치기 전으로」는 거기에 `job.revertable`을 더합니다. `revertable`은 손으로 고친 상태이고 마지막 봉인본의 사본이 `.sealed`에 있을 때만 참입니다 | `AnimationPanel.tsx:596`, `737`, `740`, `animation.ts:724` |
| 되돌린 뒤 안내 문구 | 계획대로입니다. 되돌리기가 성공하면 그 요청과 시도 번호로 표시를 남기고, 확인 화면의 검사 줄에 「고치기 전 그림으로 되돌렸습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.」를 보입니다. 상태가 `edited`에서 `review`로 바뀌어도 이 표시는 지우지 않고, 다시 손으로 고쳐 `edited`가 되면 지웁니다. 이 줄은 `perform`의 `setNotice`와 따로 있어 함께 지워지지 않습니다 | `AnimationPanel.tsx:534`, `555-559`, `758-763` |

## 그 밖에 확인한 것

- **상태 글:** 되돌릴 때 `status.json`의 `message`를 「앱에서 재생 검토 후 등록하세요.」로 씁니다. 봉인본이 초안(`verdict: "draft"`)이어도 그렇게 씁니다. 하지만 확인 중 화면의 상태 글은 `status.json`이 아니라 `result.json`의 판정으로 다시 만들어지므로(`animation.ts:826-828`) 화면에는 맞는 글이 나옵니다.
- **남는 틈:** 마지막 sha 확인과 `renameSync` 사이에 Aseprite가 저장하면 그 저장은 보관되지 않고 덮입니다. 두 호출이 같은 함수 안에서 바로 이어져 틈이 아주 짧고, 화면 안내도 열린 창을 저장하지 말라고 하므로 넘길 것으로도 세지 않았습니다.
- **정리 화면:** 정리 화면은 요청 폴더를 통째로만 다루므로, `.sealed` 안의 파일이 따로 정리 대상으로 나오지 않습니다(`cleanup.ts:76-79`).
- **코드 규칙:** 더한 TS 줄에 `any`는 없습니다.
