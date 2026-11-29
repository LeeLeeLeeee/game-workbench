P1 0건, P2 1건, P3 1건

리뷰 1(claude-a-2, Opus) · Wave 5 구현 C 3b(등록 자동 복구) · 브랜치 `app/w5-c`, `git diff acc994b..7ad6cf3`, 시험 수정 커밋 99f21eb까지. 리드가 짚은 네 가지와 `any`는 이렇습니다.

| 볼 것 | 결과 |
|---|---|
| 복구가 다른 작업이나 사용자 파일을 쓰거나 지우는 경로 | 찾지 못함. 시작 때 자동 복구(`recoverMaterialRegistrations`)는 `prepared` 상태 일지만 고르고, 수동 복원과 같은 `recoverRegistration`을 등록 잠금 안에서 부릅니다. 다른 앱이 아직 등록 중이면 잠금에서 멈추고 경고만 남깁니다(`keeps a second process from restoring a live registration`). 충돌 선택도 파일을 지우지 않습니다. "현재 파일 유지"는 현재 파일을 보관 위치에 링크로 하나 더 두고, "보관한 원본 복원"은 현재 파일을 보관 위치로 옮긴 뒤 원본을 빈 경로에 링크합니다 |
| 두 번 연속 중단 | 지킴. 복구 도중의 두 번째 `SIGKILL`(`resumes after a second SIGKILL during recovery…`), 되돌리기 보관 직후의 중단(`restart-after-capture`), 선택을 일지에 적은 뒤의 중단(`finishes an approved restore after interruption…`)을 단위 시험이 봅니다 |
| 외부 저장 충돌에서 덮지 않고 멈추는지 | 지킴. 현재 파일과 보관한 원본이 둘 다 있고 자동으로 고를 수 없으면, 아무것도 옮기지 않고 두 경로와 선택 버튼을 보입니다. 선택 토큰에 두 파일의 inode와 해시가 들어 있어, 고른 뒤 파일이 또 바뀌면 그 선택은 거절되고 새로 묻습니다(`requires a fresh choice after a new external save`) |
| 앱 안에서 빠져나갈 길 | **복구 필요에서는 빠져나오지만, 그 뒤 재질이 막힘에서 나올 길이 없습니다.** 아래 P2-1 |
| `any` | 0개. `npm run typecheck` 오류 0 |

## P2-1 · 충돌에서 어느 파일을 골라도 재질이 "게임에서 변경 · 막힘"에 머물러 다시 넣을 수 없음

[materialRegistration.ts:278](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/materialRegistration.ts), [registrationTransaction.ts:588](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts) · 이번 변경이 만든 경로(막힘 판정은 3a부터 있음) · 직접 돌려 확인

충돌을 고르면 복구는 파일만 옮기고 일지를 닫습니다. 제작 쪽 v2 기록은 건드리지 않으므로, 마지막 설치 해시는 중단된 등록이 확정한 새 `tiles.png`의 해시로 남습니다. 그래서 고른 파일이 어느 쪽이든 게임 `tiles.png`가 기록과 달라 `게임에서 변경`이 됩니다. 3a의 판정은 이 상태를 막힘으로 보고, 앱에는 "게임 파일을 기준으로 받아들이기" 같은 동작이 없습니다. 제작본을 다시 만들어도 `게임에서 변경`과 새 제작본이 함께 있으면 충돌로 막힙니다. 결국 사용자는 앱 밖에서 게임 파일을 기록과 같은 바이트로 되돌리기 전에는 이 재질을 다시 넣을 수 없습니다.

"보관한 원본 복원"은 더 어색합니다. 게임 파일은 이번 등록 전에 설치돼 있던 바이트로 돌아왔는데, 기록은 이번 등록이 확정한 새 파일을 가리켜 막힙니다. 단위 시험도 선택 뒤 상태를 `blocked`로 기대합니다(`preserves both files and closes recovery using the %s file`). 브리프의 "사용자가 앱 안에서 둘 중 하나를 고르고 일지를 닫을 수 있음"은 문자 그대로는 되지만, 고른 뒤의 상태에서 나갈 길이 없습니다.

**재현**(먹물 서고 복사본의 `archive_floor`, 모두 단위 시험 코드로 함).
1. 이전 뒤 제작 `tiles.png`를 한 픽셀 바꾸고, 등록을 `after-commit`에서 끊습니다.
2. 편집기 저장을 흉내 내 게임 `tiles.png`를 직접 고쳐 쓰고 `recoverMaterialRegistrations`를 부릅니다. 충돌이 나옵니다.
3. `current`와 `original` 각각으로 `restoreMaterialRegistration`을 부릅니다. 둘 다 `ok: true`입니다.
4. 두 경우 모두 미리보기는 `{"state":"blocked","reason":"게임에서 변경: assets/characters/archive_floor/tiles.png"}`이고, `registerMake`는 같은 문장으로 거절합니다. 할 일은 "막힘 · 등록 미리보기에서 경로를 확인하세요"를 보이는데, 등록 미리보기에는 누를 버튼이 없습니다.
5. 제작 `tiles.png`를 또 바꿔도 미리보기는 같은 막힘입니다.

**고칠 방향.** 사용자의 선택은 설계 4절 2항의 "명시적 인수"로 볼 수 있습니다. 선택을 적용한 같은 복구에서 고른 파일의 해시를 v2 기록의 마지막 설치값으로 올리세요. 그러면 다음 미리보기가 `그대로`나 `교체`가 됩니다. 확정 전에 끊긴 일지라면 기록이 이미 이전 세대이므로, "보관한 원본 복원"은 기록과 게임이 다시 맞게 됩니다. 확정 뒤 일지에서 "보관한 원본 복원"을 고르면, 고른 원본의 해시로 기록을 올리는 대신 기록을 이전 세대로 돌리는 방법도 있습니다. 선택 뒤 `registerMake`가 되는지 보는 시험을 두 선택 모두에 더하세요.

## P3-1 · 설정 저장이 실패하면 그 항목의 변경이 다시 보내지지 않음

[SettingsDialog.tsx:109](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/settings/SettingsDialog.tsx), [registrationTransaction.ts:238](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts) · 이번 변경 · 코드로 확인

이제 설정 화면은 바꾼 항목만 보내고, 보내기 전에 모아 둔 항목(`unsaved.current`)을 비웁니다. 저장이 실패해도 그 항목을 되돌려 놓지 않습니다. 그런데 `saveRegistrationSettings`는 이제 최신 설정과 합치려고 팔레트만 바꾸는 저장에서도 등록 잠금을 잡습니다. 그래서 다른 창이나 다른 앱이 등록하는 동안에는 "다른 앱에서 등록 작업을 진행 중입니다."로 실패합니다. 그러면 화면에는 새 팔레트가 보이고 저장 오류가 한 번 뜨지만, 파일에는 옛 값이 남습니다. 다른 항목을 고쳐도 실패한 항목은 다시 보내지 않습니다. 예전에는 폼 전체를 다시 보냈으므로 다음 저장이 실패한 항목까지 실었습니다.

**고칠 방향.** 저장이 실패하면 보낸 항목을 `unsaved.current`에 다시 합쳐 두세요(그 사이에 새로 바꾼 값이 이깁니다).

## 참고(세지 않음)

- macOS의 새 잠금은 `O_EXLOCK`(0x20)으로 연 파일의 잠금으로 주인의 생사를 봅니다. 잠금을 못 거는 파일시스템(일부 네트워크 디스크)에 게임이 있으면 `openSync`가 실패해 등록 자체가 막힐 수 있습니다. 시험하지 않았습니다. 3c(배타적 이름 변경을 못 하는 디스크)를 다룰 때 같이 보면 됩니다.
- 시작 때 자동 복구가 충돌로 멈춘 이유는 그 프로세스의 메모리(`recoveryProblems`)에만 남습니다. 같은 게임을 연 두 번째 앱은 일반 문장 "중단된 등록 작업이 있습니다"를 보이다가, "중단된 등록 복원"을 누르면 두 경로와 선택 버튼을 보입니다. 빠져나갈 길은 있습니다.
- 7ad6cf3의 E2E는 재시작 뒤 에셋 목록을 찾지 못해 실패합니다. 99f21eb의 시험 수정(주 메뉴의 "에셋" 누르기)으로 통과합니다. 병합할 때 두 커밋을 함께 넣어야 합니다.

## 확인한 동작

구현 C가 같은 worktree에서 화면 시험을 돌리고 있어, 7ad6cf3을 임시 폴더에 풀어(`node_modules`만 worktree에 연결) 돌렸습니다. worktree는 고치지 않았습니다. 게임 원본은 시험 도구가 임시 폴더로 복사해서만 썼습니다.
- `WB_REGISTRATION_GAMES=1 WB_D1_OLD_TRANSFER=d1-old-transfer.ts npx vitest run` 등록 단위 시험 7개 파일 119개 통과(`d1-old-transfer.ts`는 구현 C의 노트대로 755ecff의 `transfer.ts`를 임시 복사본에만 둠).
- `npm run typecheck` 오류 0, `npx electron-vite build` 성공.
- `asset-registration.spec.ts`: 7ad6cf3 그대로는 1 통과 1 실패(재시작 뒤 에셋 목록을 못 찾음), 99f21eb의 시험 파일로는 2개 통과.
- P2-1은 복사본의 단위 시험 파일에 임시 시험 두 개를 더해 재현했습니다.
