P1 0건, P2 0건, P3 2건

리뷰 1(claude-a-2, Opus) · D1 두 번째 재확인 · 브랜치 `app/w3-d1`, 커밋 afd7574(기준 2202742). 범위는 세 가지입니다. (1) 제 앞 P2-1이 "쓰기 전에 멈춤"으로 바뀌어 할 일과 화면에서 이유가 보이는지, (2) afd7574가 게임 파일을 잘못 지우거나 덮는 새 경로를 만들었는지(빈 폴더 재사용, 잠금 시작 시각, 설정 저장 잠금), (3) `any`. 리드가 정한 것(추가 PNG 선택을 3a에서 뺌, Python 없는 `mkdir`과 빈 폴더 재사용, P3 두 건 미룸)은 다시 문제 삼지 않습니다. 시험은 두 게임을 임시 HOME에 복사해서만 했습니다.

## 결론

(1) 계약 밖 PNG가 있으면 최초 등록과 재등록 모두 쓰기 전에 멈춥니다. 할 일과 화면에 경로와 해결 방법이 글자로 나옵니다. (2) 지우거나 덮는 새 경로는 없습니다. (3) 새로 쓴 `any`는 0개입니다. 남은 것은 작은 문제 두 건입니다. 하나는 앞 커밋부터 있던 복원의 막다른 길이고, 하나는 설정 저장이 `/bin/ps`에 기대게 된 것입니다.

## (1) 앞 P2-1 → 쓰기 전에 멈춤: 확인됨

worktree 밖의 시험 파일(scratchpad, 별도 vitest 설정)로 했습니다. 먹물 서고 복사본의 `archive_floor`에서 마지막 단계 결과에 `05-material/extra-guide.png`를 더했습니다.

| 경우 | 미리보기 | 할 일 | 등록 | 쓴 파일 |
|---|---|---|---|---|
| 최초 등록 | `blocked` · "계약에 없는 추가 PNG가 있습니다: 05-material/extra-guide.png. 완료 목록에서 빼면 등록할 수 있습니다." | 멈춘 것 · 막힘 · 같은 이유 + "등록 미리보기에서 경로를 확인하세요" | `ok: false`, 같은 문구 | 게임 등록 폴더와 `.workbench/registration` 모두 전후 같음 |
| v1 이전 뒤 재등록 | 같음 | 같음 | 같음 | 같음 |

화면(`Progress.tsx`)은 선택 UI를 걷어냈고, `registration.reason`을 "등록 미리보기" 칸에 그대로 보입니다. `blocked`일 때는 "게임에 넣기" 버튼을 숨깁니다.

## (2) 지우거나 덮는 새 경로: 없음

**원본 옮기기(`captureGameFile`, `saveCapture`).**
- 게임 파일을 `mkdtemp`로 방금 만든 비공개 폴더의 새 UUID 이름으로 옮깁니다.
- inode와 해시가 기록과 같을 때만 `originals/<번호>`에 배타적 `linkSync`로 둡니다.
- 비공개 이름은 그 링크가 생긴 뒤에만 지웁니다. 보관 경로에 다른 파일이 있으면(`EEXIST`) 멈추고 둘 다 남깁니다.
- 편집기 저장본이 끼면 빈 게임 경로에만 배타적 링크로 되돌립니다.

**빈 폴더 재사용(`checkEmptyDestination`).**
- 숨김 파일까지 하나도 없을 때만 최초 등록이 그 폴더를 씁니다. `.DS_Store` 하나만 있어도 막힙니다.
- 이미 있는 폴더라 `parents`에 들고, 폴더를 만든 증거가 기록되지 않습니다. 그래서 복원이 이 폴더를 지우지 않습니다(`entry === undefined`이면 건너뜀).
- 새 폴더는 재귀 없는 `mkdirSync`라, 그 사이 남이 만든 폴더면 `EEXIST`로 멈춥니다.

**잠금 시작 시각.**
- 지우는 것은 `.workbench/registration-locks/` 안에서 주인이 없거나(`ESRCH`) 시작 시각이 다른 claim 파일뿐입니다.
- 시작 시각을 못 읽으면 살아 있는 것으로 보고 멈춥니다. 안전한 쪽입니다.

**설정 저장 잠금(`saveRegistrationSettings`).**
- 설정 쓰기는 같은 잠금 안에서 하고, 등록은 v2 기록 확정 직전에 설정 파일 해시를 다시 봅니다(`publishRecord`).
- 게임 파일을 새로 지우거나 덮는 길은 없습니다. 다만 아래 P3-2가 있습니다.

## P3-1 · 원본을 옮기는 순간 편집기가 저장하면 "중단된 등록 복원"이 끝나지 않습니다

[registrationTransaction.ts `executeLocked`의 원본 옮기기와 `recoverLocked`의 `originalMove`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts) · 기존(0d545c4부터, 이 커밋이 나빠지게 하지 않음)

**재현.** 커밋된 시험 `preserves an editor save made between the last hash check and moving the original`과 같은 오류 주입(`node:fs`의 `renameSync`)으로 scratchpad 시험을 돌렸습니다.
1. 등록이 "등록 중 다른 저장본을 발견했습니다"로 멈춥니다.
2. 게임의 `tiles.png`는 편집기 저장본("new game edit")으로 남습니다. 데이터는 안전합니다.
3. 할 일은 멈춘 것, 미리보기는 `recovery-needed`입니다.
4. "중단된 등록 복원"을 두 번 눌렀더니 두 번 모두 `옮긴 파일이 등록 기록과 다릅니다: …/originals/capture-0-…/<uuid>`로 실패했습니다. 상태는 계속 `recovery-needed`입니다.
5. 이 에셋의 등록, 동작 게시, 등록 폴더 변경, 삭제가 모두 막히고, 앱 안에서는 빠져나갈 길이 없습니다.

**원인.** 등록 쪽은 편집기 저장본을 게임 경로에 되돌리지만 일지에는 아무것도 남기지 않습니다. 반면 복원 쪽 롤백 경로는 `externalRollback`을 남깁니다. 그래서 복원은 `originalMove`의 비공개 폴더에서 그 파일을 찾고, 원본이라고 보고 `saveCapture`에 넘겼다가 inode가 달라 멈춥니다.

**앞 커밋과 비교.** 0d545c4와 2202742에서도 같은 순간에 편집기 저장본이 `originals/<번호>`에 들어가 복원의 해시 검사에서 멈췄습니다. 0d545c4에서는 게임 경로까지 비었습니다. 이 커밋은 게임 경로를 되살렸으니 나아졌고, 막다른 길만 남았습니다.

**왜 낮게 봤나.** 끊기는 창이 해시 검사와 이름 바꾸기 사이로 아주 좁습니다. 앞 리뷰 P3-4(확정 직후 외부 저장)와 같은 "일지를 닫을 길이 없음" 부류입니다.

**고칠 방향.** 편집기 저장본을 되돌릴 때 롤백과 같이 일지에 표시(예: `externalOriginal`의 식별자)를 남기세요. 복원은 비공개 폴더의 파일이 그 표시와 같고, 게임 경로의 파일과 같은 inode이면 "가져간 원본 없음"으로 보고 이어 가세요. 지울 것은 같은 inode의 두 번째 이름뿐이라 데이터는 남습니다. 3b의 "복구 중 외부 저장" 검증에 이 경우를 넣으세요.

## P3-2 · 게임 설정 저장이 `/bin/ps`에 기대게 됐습니다

[registrationTransaction.ts `withRegistrationLock`, `saveRegistrationSettings`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts), [config.ts](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/config.ts) · 이번 변경 · 코드로 확인

이제 모든 게임 설정 저장(팔레트, 기본 fps 등)이 등록 잠금을 거칩니다. 잠금은 먼저 `/bin/ps -o lstart= -p <앱 pid>`로 자기 시작 시각을 읽습니다. 그래서 `/bin/ps`를 못 부르는 환경에서는 등록과 상관없는 설정 저장까지 "등록 잠금의 프로세스 시작 시각을 확인할 수 없습니다"로 실패합니다. 노트에 적힌 구현자의 샌드박스가 그 예입니다. 처음 저장할 때 모든 게임에 `.workbench/registration-locks/` 폴더도 생깁니다.

일반 macOS 앱에서는 `ps`가 됩니다. 제 환경에서도 대역 없이 시험 170개가 돌았습니다.

**고칠 방향.** 자기 시작 시각은 앱이 뜰 때 한 번 읽어 두세요. `characterDir`을 바꾸지 않는 설정 저장은 잠금 실패를 경고로만 다루는 것도 생각해 보세요.

## (3) `any`

커밋 afd7574에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- 두 게임을 `.git`과 `.godot`를 빼고 scratchpad의 임시 HOME에 복사했습니다. 모든 시험을 `HOME=<복사본> WB_REGISTRATION_GAMES=1`로 돌렸습니다. 이 환경에서는 `/bin/ps`가 되어 `ps` 대역 없이 돌렸습니다.
- vitest 11개 파일 170개 중 169개 통과, 1개 건너뜀(worktree에 구버전 파일을 만들어야 하는 `WB_D1_OLD_TRANSFER` 비교라 돌리지 않음).
- `test_registration`은 `/usr/bin/python3`와 `python3` 모두 통과했습니다.
- `npx electron-vite build` 뒤 `asset-registration.spec.ts` 2개 통과.
- 시험 전후로 복사본의 모든 파일 SHA-256이 같았습니다. worktree `git status`도 깨끗했습니다.
- (1)과 P3-1은 scratchpad의 별도 시험 파일로 재현했습니다(worktree는 고치지 않음).
- astra의 재확인 결과는 보지 않았습니다.
