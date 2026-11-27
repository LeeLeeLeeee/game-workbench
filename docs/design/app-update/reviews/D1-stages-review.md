P1 0건, P2 0건, P3 4건

리뷰 1(claude-a-2, Opus) · D1 1·2·3a단계 · 브랜치 `app/w3-d1`, 커밋 0d545c4(기준 df0b8d5) · 끝 기준은 `docs/design/registration/ownership.md` 7절의 1, 2, 3a 통과 조건입니다. 게임 파일을 지우거나 덮는 경로를 중심으로 봤고, 시험은 모두 두 게임의 임시 복사본에서 했습니다. 이 커밋의 등록 코드는 새로 들어온 것이라, 아래 발견은 따로 적지 않으면 이번 변경에서 생긴 것입니다.

## 결론

지우거나 덮는 경로에서 데이터를 잃는 경우를 찾지 못했습니다. 근거는 넷입니다.
- **원본을 옮기는 시점.** 게임 원본은 일지를 디스크에 쓰고 하드 링크 지원을 시험한 뒤에만, 이름 바꾸기로 보관소에 옮깁니다(`registrationTransaction.ts:160-199`).
- **게시.** 게시는 `linkSync`로 빈 경로에만 합니다(`:233`). 목적지에 무엇이 있으면 실패하고, 덮지 않습니다.
- **복원.** 복원은 inode와 해시로 이번 작업의 것임이 확인된 파일만 지웁니다(`:316-321`). 폴더는 이번 작업이 만든 증거가 있고 비어 있을 때만 지웁니다(`:329-347`). 외부 파일이 끼면 멈추고 둘 다 남깁니다.
- **다른 쓰기 경로.** 동작 게시, `characterDir` 변경, 에셋 삭제는 미완료 일지가 있으면 멈춥니다(`animation.ts:513`, `config.ts:287`, `management.ts:54`). 설정 경로가 기록과 달라도 쓰기 대상을 옮기지 않고 `link-check`, `moved`, `copied`로 막습니다(`registrationState.ts:139-144`, 설계 4.1).

## 리드가 물은 두 가지

**E2E `asset-registration`의 1개 건너뜀.** 실패가 아니라 환경 변수 조건입니다. `asset-registration.spec.ts:115`가 `WB_REGISTRATION_GAMES !== '1'`이면 건너뜁니다. 그 시험은 실제 먹물 서고에서 재질을 복사해 쓰기 때문입니다. 게임 복사본을 둔 임시 HOME에 `WB_REGISTRATION_GAMES=1`을 주고 돌리면 두 개 모두 통과합니다(재질 이전 근거를 보이고 명시적 승인 뒤 등록하는 시험 포함). 건너뛸 때의 이유 문구 "Requires the archived material fixture"는 무엇을 켜야 하는지 알려 주지 않습니다(P3-2).

**중복 6 대 12.** 분류 결과(유지할 단계 파일 31, 루트와 중복 6, 제작 기록·중간본 96, `.import` 3 = 136)는 설계 표와 정확히 같습니다. "12"는 다른 기준으로 센 수입니다. 96개 안에 정적 에셋의 단계 PNG 6개(`archive_floor`·`mine_rock`의 `tiles.png`, `archive_tiles`·`mine_tiles16`의 `tiles.png`와 `lower.png`)가 루트와 바이트가 같고, 이를 설계의 캐릭터 기준 그림 6개와 합친 수입니다. 복사본에서 직접 세어 보면 바이트 기준으로는 13개입니다. `archive_tiles`의 `05-tileset/_stale-0054/lower.png`도 루트 `lower.png`와 같습니다. 코드 문제는 아니고 설계 문서의 정의를 바로잡을 일입니다(P3-3).

## P3-1 · 읽기 전용 시험 둘이 게임 원본 폴더를 직접 읽습니다

[registration-output.test.ts:119-126](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/tests/unit/registration-output.test.ts:119), [registration-state.test.ts:92-97](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/tests/unit/registration-state.test.ts:92)

`homedir()/agent-lab/games/<게임>`을 그대로 열고, 끝난 뒤 "변경 0"을 확인합니다. 지금 코드는 쓰지 않습니다. 그러나 앞으로 판독 코드가 무엇이든 쓰게 되면, 시험이 알아채기 전에 사용자 원본이 이미 바뀝니다. 같은 커밋의 `material-registration.test.ts:17-24`는 먼저 복사합니다. 계획의 "게임 원본은 고치지 않고 시험은 복사본으로"와도 어긋납니다.

**재현.** 저는 두 게임을 임시 HOME에 복사하고 `HOME=<복사본>`으로 돌렸습니다. 복사본 3127개 파일의 해시가 전후로 같았습니다.

**고칠 방향.** 두 시험도 임시 폴더에 복사한 뒤 읽으세요(16개 등록 폴더와 `art/make`만 복사해도 됩니다). 원본은 해시만 비교하세요.

## P3-2 · 재질 E2E가 조용히 건너뛰어 리드 실행에서 빠졌습니다

[asset-registration.spec.ts:115](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/tests/e2e/asset-registration.spec.ts:115)

3a의 화면 흐름(이전 미리보기 → 승인 → 등록)을 보는 유일한 E2E인데, 기본 실행에서는 건너뜁니다. 노트(`D1-3a.md`)의 명령에는 `WB_REGISTRATION_GAMES=1`이 있지만 이유 문구는 그 조건을 말하지 않습니다.

**고칠 방향.** 둘 중 하나를 고르세요.
- 이유 문구를 "WB_REGISTRATION_GAMES=1이 필요(실제 먹물 서고를 임시 폴더로 복사함)"로 바꾸세요.
- 재질 하나를 저장소의 시험 자료로 넣어 기본 실행에서도 돌게 하세요.

병합 전 전체 테스트에는 이 변수를 켜는 것을 권합니다.

## P3-3 · 설계 표의 "루트와 중복인 단계 PNG 6개"가 실물과 정의가 다릅니다

[ownership.md 7절](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/registration/ownership.md) · 문서

위 "중복 6 대 12" 그대로입니다. 분류 수는 맞지만, "중복"이 "캐릭터 기준 그림의 단계 원본"만 뜻하는지 바이트가 같은 모든 단계 PNG(13개, 낡은 `_stale` 사본 포함)를 뜻하는지가 표에 없습니다. 4단계(나머지 정적 에셋)에서 이 6개(또는 7개)를 어떻게 다룰지와 이어지므로 정의를 적어 두세요.

## P3-4 · 확정 직후 끊기고 그 사이 게임 파일이 바뀌면 "중단된 등록 복원"이 끝나지 않습니다

[registrationTransaction.ts:304-307](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:304) · 코드로 확인(실행 재현은 안 함)

**재현 조건.**
1. 기록 확정(`publishRecord`, `:247`)과 일지 `complete` 쓰기(`:249`) 사이에서 앱이 끊깁니다. 설계의 `after-commit` 지점입니다.
2. 복원을 누르기 전에 사용자가 게임의 `tiles.png`를 편집기로 저장합니다.

**결과.**
- `committed`인데 게시한 파일이 더는 우리 것(`ours`)이 아니므로 `현재 파일과 보관 위치를 확인하세요`로 멈춥니다.
- 일지가 `prepared`로 남아 이 에셋의 등록, 동작 게시, 등록 폴더 변경, 삭제가 모두 막힙니다.
- 앱 안에서는 빠져나갈 방법이 없습니다. 일지를 손으로 지워야 합니다.

**왜 낮게 봤나.** 끊기는 창이 아주 좁고, 3a는 "수동 복원"까지만 약속합니다.

**고칠 방향.** 둘 중 하나를 고르세요.
- 확정된 세대에서는 새 세대가 이미 기준입니다. 게시 뒤 바뀐 파일은 다음 등록에서 `게임에서 변경`으로 다루고, 일지는 `complete`로 마치세요(그 파일과 보관본은 그대로 둡니다).
- 아니면 "복구 필요" 화면에서 사용자가 경로를 확인하고 일지를 닫을 수 있게 하세요. 3b의 "복구 중 외부 저장" 검증에 이 경우를 넣으세요.

## 통과 조건별 판정

| 단계 · 조건 | 판정 | 근거 |
|---|---|---|
| 1 · 136개를 31 / 6 / 96 / 3으로 분류, 표준 루트 28과 기준 그림 6 따로 확인, E2·E4·R1~R5 | 통과 | 복사본에서 `registration-output` 통과. 136개 키와 `.import` 3개를 직접 세어 확인 |
| 2 · 16개를 읽은 뒤 변경 0, v1·v2·혼용·손상·복제·이동 구별, 구버전 실행 뒤 v2 보존과 재검출 | 통과(구버전 비교는 실행 못 함) | 복사본 3127개 해시 전후 동일. `registration-state` 통과. 구버전 `transfer.ts`를 쓰는 시험 1개는 worktree에 파일을 만들어야 해서 돌리지 않았습니다 |
| 3a · 무복사 이전, 무변경 재등록, 픽셀 변경 시 루트만 갱신, `my-tiles.aseprite`와 `.import` 보존, 여섯 지점 중단 뒤 수동 복원 | 통과 | `material-registration` 15개(자식 프로세스 `SIGKILL` 여섯 지점 포함)와 E2E 2개 통과. 쓰기, 게시, 복원 코드를 직접 읽음 |

## 확인한 동작

- 두 게임을 `.git`과 `.godot`를 빼고 scratchpad의 임시 HOME에 복사했습니다. 모든 실제 게임 시험을 `HOME=<복사본> WB_REGISTRATION_GAMES=1`로 돌렸습니다. 원본 게임 폴더는 읽기(복사)만 했습니다.
- vitest 10개 파일(`registration-output`, `registration-state`, `material-registration`, `asset-effect-material`, `assets`, `asset-transfer`, `animation`, `maker-management`, `codex-final-management`, `codex-recheck-management`)에서 139개 통과, 1개 건너뜀(`WB_D1_OLD_TRANSFER`가 필요한 구버전 비교).
- 시험 전후로 복사본의 모든 파일(3127개)의 SHA-256이 같았습니다. 판독과 재질 시험은 별도 임시 복사본에서 썼습니다. worktree의 `git status`도 깨끗했습니다.
- `npx electron-vite build` 뒤 `asset-registration.spec.ts` 2개 통과(위와 같은 환경).
- v1 기록 136개와 단계 PNG와 루트의 바이트 중복을 복사본에서 직접 셌습니다(13개, 위 내용).
- 코드로 확인한 것:
  - 등록 경로 검사(`registrationOutput.ts:12-34`)는 바로가기, 대소문자와 유니코드 이름 겹침, 경로 이탈을 게임 루트부터 거부합니다.
  - 최초 등록은 같은 경로가 있으면 쓰지 않습니다.
  - 재질 재등록은 사용자가 고친 게임 파일을 덮지 않습니다. 다음 결과가 다르면 충돌로 막고(`materialRegistration.ts:175-177`), 교체 목록 밖이면 그대로 둡니다.
  - 미리보기 승인은 파일, 검사, 쓰기의 해시에 묶입니다(`:230-233`, `transfer.ts`의 `registerMake`).
  - 화면은 복원이 남아 있으면 다른 결정을 잠그고 원본 보관 폴더를 열어 줍니다(`Progress.tsx`).
- 파일은 리뷰 문서 말고는 고치지 않았습니다.
