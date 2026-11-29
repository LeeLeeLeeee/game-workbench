P1 0건, P2 0건, P3 1건

리뷰 1(claude-a-2, Opus) · Wave 5 구현 C 3b 다시 리뷰 · 브랜치 `app/w5-c`, `git diff 7ad6cf3..2592a94`(커밋 99f21eb, 2592a94). 지난 리뷰 둘([W5-C3b-review.md](W5-C3b-review.md), [W5-C3b-review-astra.md](W5-C3b-review-astra.md))의 P1과 P2는 모두 고쳐졌습니다. 새 시험은 7ad6cf3에서 실패합니다. 고치면서 생긴 문제는 화면 문구 하나(P3-1)입니다.

## 지난 발견

| 지난 발견 | 결과 | 확인한 방법 |
|---|---|---|
| Opus P2-1 충돌에서 어느 파일을 골라도 재질이 "게임에서 변경 · 막힘"에 머묾 | 고침. 복구가 끝날 때 고른 파일의 해시를 v2 기록에 올립니다([registrationTransaction.ts:962](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts)). 새 기록은 먼저 일지 폴더에 쓰고 그 해시를 일지에 적은 뒤 이름 바꾸기로 넣으므로, 중간에 끊겨도 다음 복구가 마무리합니다(`applyRecordAdoption`, 675줄) | 단위 시험 `preserves both files and closes recovery using the %s file`이 이제 두 선택 모두 미리보기 `update`, `registerMake` 성공, 그 뒤 `current`를 봅니다. `resumes selected file recovery %s`가 기록을 넣기 직전과 일지를 닫기 직전의 중단을 봅니다. E2E도 "보관한 원본 복원" 뒤 `update`를 기대합니다 |
| Opus P3-1 설정 저장이 실패하면 그 항목이 다시 보내지지 않음 | 고침. 실패하면 보낸 항목을 미저장 항목에 다시 합치고, 그 사이에 새로 바꾼 값이 이깁니다([SettingsDialog.tsx:114](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/settings/SettingsDialog.tsx)). 저장 오류는 설정 창 아래에 남습니다 | 새 E2E `retries a settings edit rejected during an interrupted registration`이 에셋 폴더 변경 실패, 다른 항목 저장 때 다시 실패, 복구 뒤 저장 성공과 오류 문구 사라짐을 봅니다 |
| Astra P1 자동 복구가 다른 재질의 게임 폴더에 이전 재질의 PNG를 씀 | 고침. 기존 v2 등록을 되돌릴 때도 게임 폴더의 표식을 대조합니다(737줄). 다른 등록의 표식이면 아무것도 쓰지 않고 `복구 필요`로 남습니다 | 단위 시험 `does not restore a prior v2 file into a folder with another registration marker`. v1 기록을 v2로 옮기는 첫 등록은 일지의 `previousRevision`이 0이라 이 검사를 건너뛰므로, 같은 장면을 임시 시험으로 따로 만들었습니다. 이때는 v1 표식 파일도 일지가 보관한 파일이라, 다른 등록의 표식이 그 자리에 있으면 외부 저장 충돌로 보고 멈춥니다. 게임 폴더에 PNG를 쓰지 않습니다 |
| Astra P2-2 두 번째 중단 뒤 늦게 저장된 편집본을 두고 원본을 자동 선택함 | 고침. 게임 경로가 비어 있어도 보관소의 늦은 편집본과 원본을 함께 보이고 사용자가 고르게 합니다(623줄, 865줄) | `offers the %s choice after an editor saves into the archived published file`이 두 선택 모두 고른 파일이 게임에 놓이고 다른 하나는 보관되는지 봅니다. 화면 문구는 아래 P3-1 |
| Astra P2-3 최초 등록 뒤 편집한 PNG는 앱 안에서 복구를 마칠 수 없음 | 고침. 원본이 없으면 "현재 파일 유지"만 보이고, 고르면 편집본을 기록에 올리고 일지를 닫습니다(866줄) | 단위 시험 `offers to keep only the edited game file …`(원본 선택은 거절, 현재 파일 선택 뒤 `update`, `registerMake` 성공)와 같은 내용의 E2E `keeps an edited file when the first registration has no original to restore` |
| Astra P2-4 최초 등록이 만든 폴더를 옮기면 게시 파일이 남아도 복구 완료로 처리함 | 고침. 등록이 만든 폴더의 장치 번호와 inode를 대조하고, 옮겨진 폴더에 게시 파일 링크가 남았으면 멈춥니다(816줄) | `keeps recovery open when a newly created destination moves with its published files`. 폴더를 되돌려 놓으면 복원이 끝나고 폴더가 지워지는 것까지 봅니다. 폴더를 아예 지운 경우는 일지 폴더의 게시본 링크 수가 보관소 안의 링크만 남은 수와 같아, 예전처럼 복원으로 끝납니다(코드로 확인) |
| Astra P2-5 제작 폴더의 독립된 복사본을 임시 파일로 오인해 삭제함 | 고침. 임시 기록 파일은 `staged/record`와 같은 inode일 때만 지웁니다(956줄) | `keeps an independent copy with the contents and name of the registration temporary file` |
| Astra P2-6 거절된 설정이 다음 저장에서 "저장됨"으로 보임 | 고침. Opus P3-1과 같은 수정입니다 | 위 E2E |

## 새 시험이 7ad6cf3에서 실패하는지

7ad6cf3의 앱 코드에 2592a94의 시험 파일만 얹어 돌렸습니다.

- 등록 단위 시험 7개 파일: 126개 가운데 11개 실패, 모두 단언 실패입니다. 새로 더한 시험 4개, 기대를 바꾼 시험 5개, 새 중단 시험 2개입니다. 기대를 바꾼 5개는 시험 코드 3개에서 나옵니다. 그 가운데 둘이 `current`와 `original` 두 선택으로 한 번씩 돌기 때문입니다.
- `asset-registration.spec.ts`: 4개 가운데 3개 실패. 처음 시험(캐릭터 등록)만 통과합니다.

구현 노트(`notes/W5-C3b.md`)의 "8건 실패"는 구현 C가 8건만 골라 돌린 결과이고, 파일 전체로 돌리면 11건입니다.

## P3-1 · 게임 경로가 빈 충돌에서 "현재 파일"이 보관소의 파일을 가리킴

[Progress.tsx:594-597](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx) · 이번 변경 · 코드와 단위 시험으로 확인

Astra P2-2를 고치면서 생긴 충돌은 게임 경로가 빈 상태에서 나옵니다. 편집기가 늦게 저장한 파일은 일지 폴더 `.workbench/registration/<등록>/<작업>/originals/rollback-0`에 있습니다. 그런데 화면은 다른 충돌과 같은 문구를 씁니다. "게임에서 쓸 파일을 고르세요", "현재 파일 `.workbench/registration/…/originals/rollback-0`", 버튼 "현재 파일 유지"입니다. 사용자는 게임에 지금 파일이 없다는 것을 알 수 없고, "유지"를 누르면 게임이 그대로일 것으로 읽습니다. 실제로는 그 편집본이 게임 경로에 새로 놓입니다.

**고칠 방향.** `conflict.current`가 게임 경로가 아니면 "게임 경로가 비어 있습니다. 편집기가 늦게 저장한 파일"과 "편집본을 게임에 놓기" 같은 문구를 쓰세요. 충돌 정보에 게임 경로를 따로 넣으면 화면이 둘을 구분할 수 있습니다.

## 참고(세지 않음)

- "보관한 원본 복원"을 등록 확정 뒤에 고르면 v2 기록은 새 세대(번호, 작업 ID)인데 그 파일의 해시만 원본 것이 됩니다. 기록 안에서 세대와 파일이 어긋나 짚어 둡니다. 미리보기가 `update`를 보여 사용자가 제작본을 다시 넣을 수 있으므로 동작에는 문제가 없습니다.
- 사용자가 고른 뒤 게임 파일이 또 바뀌면 여전히 "게임에서 변경 · 막힘"이고 앱 안에서 나갈 길이 없습니다(`requires a fresh choice after a new external save`가 `blocked`를 기대). 이것은 등록한 파일을 앱 밖에서 고친 모든 경우와 같은 3a의 판정입니다.
- 설정 저장이 실패한 뒤 다른 항목을 고치지 않고 창을 닫으면, 다시 합쳐 둔 항목은 보내지지 않습니다. 오류 문구가 창에 보이므로 사용자는 실패를 압니다.
- worktree에는 커밋하지 않은 변경(`registrationOutput.ts`, `registrationState.ts`, `registrationTransaction.ts`)이 있습니다. 이 리뷰는 2592a94만 봤습니다.

## 확인한 동작

2592a94와 7ad6cf3을 각각 임시 폴더에 풀어(`node_modules`만 worktree에 연결) 돌렸습니다. worktree는 고치지 않았습니다. 게임 원본은 시험 도구가 임시 폴더로 복사해서만 썼습니다.

- `WB_REGISTRATION_GAMES=1 WB_D1_OLD_TRANSFER=d1-old-transfer.ts npx vitest run` 등록 단위 시험 7개 파일 126개 통과(옛 작성기와 함께 쓰는지 보는 시험이 이 파일을 읽으므로, 구현 C의 노트대로 755ecff의 `transfer.ts`를 `d1-old-transfer.ts`로 임시 복사본에만 둠).
- `npm run typecheck` 오류 0. `any` 0개. `npx electron-vite build` 성공.
- `WB_REGISTRATION_GAMES=1 npx playwright test tests/e2e/asset-registration.spec.ts --grep-invert 'gym:'` 4개 통과.
- v1에서 v2로 옮기는 등록을 `after-originals`와 `after-publish`에서 끊고 다른 등록의 표식을 넣는 경우는 복사본에 임시 시험을 더해 돌렸습니다. 둘 다 `복구 필요`로 멈추고 게임 PNG를 쓰지 않았습니다.
