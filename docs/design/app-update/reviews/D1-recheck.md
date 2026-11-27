P1 0건, P2 1건, P3 3건

리뷰 1(claude-a-2, Opus) · D1 리뷰 반영 재확인 · 브랜치 `app/w3-d1`, 커밋 2202742(기준 0d545c4). 범위는 세 가지입니다. (1) 제 앞 리뷰의 P3 4건, (2) astra P1 2건과 P2-8이 게임 파일을 지우거나 덮는 새 경로를 만들었는지, (3) `any` 사용. 시험은 두 게임을 임시 HOME에 복사해서만 했습니다.

## 결론

astra P1-1, P1-2, P2-8의 고침은 게임 파일을 지우거나 덮는 새 경로를 만들지 않았습니다. 다만 P2-8로 새로 생긴 "검토용" 선택이 저장되지 않아, 등록을 마친 재질이 다시 "막힘"으로 보입니다(P2-1). 데이터 문제가 아니라 상태 표시 문제입니다. `any`는 새로 쓰지 않았습니다.

## (1) 앞 리뷰의 P3 4건

| 앞 발견 | 판정 | 확인 |
|---|---|---|
| P3-1 읽기 시험이 게임 원본을 직접 읽음 | 고쳐짐 | 두 시험 모두 `art/make`와 `assets/characters`를 임시 폴더로 복사한 뒤 읽습니다(`registration-output.test.ts`, `registration-state.test.ts`) |
| P3-2 E2E 건너뜀 이유 문구 | 고쳐짐 | 문구가 `WB_REGISTRATION_GAMES=1 is required to copy the archived material fixture`로 바뀌었습니다 |
| P3-3 설계 표의 중복 정의 | 리드에게 넘김(문서) | 노트 표대로 설계 문서에서 정할 일입니다 |
| P3-4 확정 직후 중단 + 외부 저장 | 설계 결정으로 넘김 | `복구 필요`를 유지하고 게임 경로와 보관 위치를 함께 알립니다. 외부 저장본과 원본 보관본은 남깁니다(시험 `retains recovery and the external edit when a committed game file changed`). 앱 안에서 일지를 닫는 길은 아직 없습니다 |

## (2) 지우거나 덮는 새 경로

**P1-1 복원 중 편집기 저장본 삭제 → 새 경로 없음.**
- 복원은 이제 게시 파일을 `unlinkSync`로 지우지 않습니다. `originals/rollback-<번호>`로 이름을 바꿔 옮긴 뒤 inode와 해시를 확인합니다(`registrationTransaction.ts`의 `recoverLocked`).
- 편집기 저장본이 끼었으면 `verifyMovedFile`이 그 파일을 빈 원래 경로에만 되돌립니다. 배타적 `linkSync`라 덮지 않습니다. 그리고 멈춥니다.
- 재등록의 원본 이동에도 같은 확인을 씁니다.
- 새로 생긴 재귀 삭제는 `rmSync(privateFolder)` 하나입니다. 이 호출이 `mkdirSync`로 방금 만든 작업 폴더만 지우고, 일지를 쓰기 전(원본을 옮기기 전)에만 실행됩니다.
- 폴더 회수는 여전히 이번 작업이 만든 증거(식별자 기록)가 있는 빈 폴더만 `rmdirSync`합니다. 새 폴더는 작업 폴더에서 만든 뒤 배타적 이름 변경으로 게임 경로에 놓습니다.

**P1-2 `walk.png` 덮어쓰기 → 막힘.**
- v1 인수에서 참조 파일은 그 실제 경로의 v1 해시가 맞아야 합니다. 바이트만 같은 것으로는 인수하지 않습니다.
- 다른 동작의 시트(`<동작>.png`)나 그 동작의 `keyPoses.file`과 겹치는 경로는 인수하지 않습니다(`registrationState.ts`의 `motionConflict`).
- 재등록에서도 출력 경로가 겹치면 쓰기 전에 멈춥니다(`materialRegistration.ts`의 `protectedSheets`, `registrationOutput.ts`의 `otherMotionSheets`).

**P2-8 추가 PNG 배포용·검토용 선택 → 새 덮어쓰기 경로 없음.**
- "배포용" PNG는 표준 계약 파일과 같은 경로로 들어갑니다. 같은 비교(그대로/교체/추가/게임에서 변경/미관리 충돌)와 같은 배타적 게시를 거칩니다.
- 경로는 `safeRegistrationPath`로 거르고(`..` 불가), 해시는 바로가기를 거부하는 `registrationHash`로 읽습니다.
- 다른 동작 시트와 겹치는지도 위의 `protectedSheets` 검사가 봅니다. 이 검사는 배포용 경로를 계약에 넣은 뒤에 돕니다.
- 선택 토큰은 게임, 제작 폴더, 목적지, 경로, 해시에 묶입니다. PNG가 바뀌면 다시 묻습니다(커밋된 시험).
- v1 상태에서는 선택을 받지 않고 "이전 후 용도 확인"으로만 보여 줍니다.

## P2-1 · "검토용"으로 등록한 재질이 등록 뒤 다시 "막힘"으로 보입니다

[materialRegistration.ts:67-88](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/materialRegistration.ts:67) · 이번 변경(P2-8의 새 기능)

추가 PNG의 선택은 화면이 부를 때마다 넘기는 값(`makerGet`, `makerRegister`의 `pngChoices`)일 뿐 어디에도 저장되지 않습니다. "배포용"은 v2 기록의 `files`에 `role: 'reference'`로 남아 다음에 저절로 결정됩니다. "검토용"은 남는 것이 없습니다. 그래서 등록 뒤 선택 없이 상태를 다시 계산하는 곳은 모두 "추가 PNG의 용도를 선택하세요"로 막힙니다. 할 일(`makeEntries`), 등록 여부 판정(`transfer.ts`의 `05-material` 분기), 앱을 다시 켠 뒤의 제작 화면이 그렇습니다.

**재현.** worktree 밖의 시험 파일(scratchpad, 별도 vitest 설정)로 했습니다.
1. 먹물 서고 복사본의 `archive_floor`에서 등록 폴더와 v1 기록을 지웁니다.
2. `05-material/additional-preview.png`를 마지막 단계 결과에 더합니다.
3. "검토용"으로 `registerMake`를 부르면 `{ ok: true }`입니다.
4. 바로 이어서 선택 없이 부르면 `materialRegistrationPreview`가 `state: blocked`, `추가 PNG의 용도를 선택하세요: 05-material/additional-preview.png`를 냅니다.
5. 할 일 항목은 `group: stopped`, `short: 막힘`입니다.
6. 같은 선택을 넘기면 `current`입니다. 커밋된 시험(`reports an additional final PNG…`)은 등록 성공에서 끝나 이 상태를 보지 않습니다.

**고칠 방향.**
- "검토용" 결정을 v2 기록에 남기세요. 예: 경로와 해시를 담은 제외 목록. 같은 해시면 다시 묻지 않습니다.
- 할 일과 화면은 남은 미결정만 "막힘"으로 보이게 하세요.
- 시험에 "검토용으로 등록한 뒤 선택 없이 `current`, 할 일에 없음"을 더하세요.

## P3-1 · 등록 잠금의 남은 claim과 PID 재사용

[registrationTransaction.ts `registrationWorkInProgress`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts) · 이번 변경 · 코드로 확인(재현은 안 함)

강제 종료된 프로세스의 claim 파일(`.workbench/registration-locks/<제작>.<목적지>.<pid>.<uuid>`)은 지워지지 않고 쌓입니다. 그 PID를 나중에 다른 살아 있는 프로세스가 받으면 `process.kill(pid, 0)`이 성공합니다. 권한이 없어 `EPERM`이 나도 살아 있다고 봅니다. 그러면 그 에셋의 등록과 복원이 "다른 앱에서 등록 작업을 진행 중입니다"로 그 프로세스가 끝날 때까지 막힙니다. 데이터는 안전한 쪽으로 막힙니다.

**고칠 방향.** 주인이 죽은(`ESRCH`) claim은 확인할 때 지우세요. claim에 프로세스 시작 시각이나 앱 실행 ID를 함께 적어 PID 재사용을 구별하세요.

## P3-2 · 새 폴더의 배타적 이름 변경이 앱 실행 중 `python3`를 부릅니다

[registrationTransaction.ts `renameDirectoryExclusively`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts) · 이번 변경 · 코드로 확인

최초 등록이나 새 하위 폴더가 필요한 등록은 Electron 메인에서 `spawnSync('python3', …)`를 부릅니다. Finder로 띄운 앱의 PATH에서 `python3`는 보통 `/usr/bin/python3`입니다. 명령줄 도구가 없는 Mac에서는 설치 안내 창을 띄우고 실패합니다. 이 실패는 `preflight`에서 나므로 원본을 옮기기 전이고, 데이터는 안전합니다. 다만 두 게임 밖의 사용자에게는 "등록 폴더를 빈 경로에 옮길 수 없습니다"로만 보입니다.

**고칠 방향.** 3c(파일시스템별 게시)에서 다룰 일로 적어 두세요. 실패 문구에 원인(`python3` 없음)을 넣으세요.

## P3-3 · `preflight`의 검사 파일이 게임 폴더에 남을 수 있습니다

[registrationTransaction.ts `preflight`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts) · 이번 변경 · 코드로 확인

게임의 대상 폴더(부모가 없으면 게임 루트까지)와 제작 폴더에 `.registration-probe-<uuid>` 링크나 폴더를 만들었다 지웁니다. 둘 사이에 앱이 강제 종료되면, 일지를 쓰기 전이라 어떤 복원도 이 파일을 모릅니다. 사용자 게임 폴더에 이름 모를 파일이 남습니다. 배타적 생성이라 덮어쓰기는 없습니다.

**고칠 방향.** 검사 이름에 작업 ID를 넣고, 다음 등록이나 복원이 그 작업의 남은 검사 파일을 찾아 지우게 하세요(이름과 inode가 작업 폴더의 검사 원본과 같을 때만).

## (3) `any`

커밋 2202742에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- 두 게임을 `.git`과 `.godot`를 빼고 scratchpad의 임시 HOME에 복사했습니다. 모든 시험을 `HOME=<복사본> WB_REGISTRATION_GAMES=1`로 돌렸습니다.
- vitest 11개 파일(`registration-output`, `registration-state`, `material-registration`, `asset-effect-material`, `assets`, `asset-transfer`, `animation`, `maker-management`, `codex-final-management`, `codex-recheck-management`, `codex-recheck-progress`)에서 159개 통과, 1개 건너뜀(worktree에 구버전 파일을 만들어야 하는 `WB_D1_OLD_TRANSFER` 비교라 돌리지 않음).
- `python3 -m unittest test_registration` 통과, `npm run typecheck` 오류 0.
- `npx electron-vite build` 뒤 `asset-registration.spec.ts` 2개 통과(같은 환경).
- 시험 전후로 복사본의 모든 파일 SHA-256이 같았습니다(쓰는 시험은 각자 또 다른 임시 복사본을 씀). worktree `git status`도 깨끗했습니다.
- P2-1은 scratchpad의 별도 시험 파일로 재현했습니다(worktree는 고치지 않음).
- astra의 재확인 결과는 보지 않았습니다.
