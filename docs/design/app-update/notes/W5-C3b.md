# Wave 5 C3b · 재질 등록 자동 복구

## 문제와 원인

G-110·G-113에서 시작한 등록 소유권 작업 중 E3·R6을 처리했다. 재질 등록 도중 앱이 꺼지면 다음 실행에서 원본을 되돌리거나 확정된 등록의 후처리를 마쳐야 한다. 편집기가 두 파일 중 하나를 바꿨다면 사용자가 게임에서 쓸 파일을 고를 수 있어야 한다.

| 문제 | 3a의 원인 (`acc994b`) |
|---|---|
| 앱을 다시 켜도 `복구 필요`가 남음 | 시작할 때 등록 작업 폴더의 `.gitignore`만 확인했다. 복원 함수는 수동으로 호출해야 했다. `app/src/main/index.ts:84`, `app/src/main/assets/registrationTransaction.ts:516` |
| 외부 저장본과 보관한 원본이 둘 다 있어도 일지를 닫을 수 없음 | 복원 함수가 해시 불일치나 외부 저장을 발견하면 오류로 멈췄다. 등록 화면에는 수동 복원 버튼만 있었다. `app/src/main/assets/registrationTransaction.ts:629`, `app/src/renderer/assets/maker/Progress.tsx:521` |
| 완료 목록을 바꾼 뒤 첫 게임 파일이 게시됨 | 첫 게시 직전에는 폴더 식별자와 대상만 다시 확인했다. `app/src/main/assets/registrationTransaction.ts:466` |
| 시작 시각을 모르는 잠금이 PID 재사용 후에도 남음 | `unknown` 잠금은 같은 PID의 프로세스가 살아 있으면 사용 중으로 판정했다. `app/src/main/assets/registrationTransaction.ts:158` |
| 팔레트 저장이 다른 창에서 방금 바꾼 등록 폴더를 되돌림 | 화면이 폼 전체를 보냈고, 등록 폴더가 같다고 판단하면 저장 함수가 잠금 없이 전체 내용을 썼다. `app/src/renderer/settings/SettingsDialog.tsx:107`, `app/src/main/assets/registrationTransaction.ts:189` |
| 이름만 바꾼 재질을 다시 넣으면 같은 등록 ID가 생기고, 내용만 지운 재질은 다시 넣을 수 없음 | 기존 경로의 존재 여부만으로 제거를 판정했다. `app/src/main/assets/registrationState.ts:152` |

## 변경

- 앱 시작 시 설정에 등록된 게임의 미완료 재질 일지를 읽는다. v2 기록에 이전 세대가 남아 있으면 이번 작업이 게시한 파일을 회수하고 원본을 빈 경로에 되돌린다. 다음 세대가 확정됐으면 게임 파일을 확인한 뒤 기본 폴더 설정 등 후처리를 마치고 일지를 닫는다.
- 현재 파일과 보관한 원본을 자동으로 고를 수 없으면 등록 미리보기에 두 경로를 표시한다. 사용자가 고른 파일을 게임 경로에 두고 두 파일을 보관한다. 선택은 파일을 옮기기 전에 일지에 기록한다. 적용 전에 다시 저장된 파일은 새로 확인해야 한다. 게임 파일이 v2 해시와 달라지면 기존 등록 판정은 그 차이를 계속 표시한다.
- 첫 게시 직전에 완료 목록을 다시 읽는다. macOS에서는 프로세스가 종료되면 해제되는 파일 잠금으로 PID 재사용을 구별한다. 설정 화면은 편집한 항목만 보내고, 저장 함수는 잠금 안에서 최신 설정과 합친다.
- 기존 루트에서 같은 표식을 가진 형제 폴더를 찾으면 연결 확인을 표시한다. 기존 등록 폴더와 하위 폴더가 모두 비어 있으면 다시 넣을 수 있다.

## 검증

두 게임을 임시 폴더에 복사해 시험했다. 수정 전에는 첫 게시 직전 완료 목록 변경이 게시를 막지 못했다. 복원 중에 한 번 더 중단되거나 이미 옮긴 파일에 편집기가 늦게 저장하면 일지가 닫히지 않는 경우도 회귀 시험에서 재현했다.

| 명령 (`app/`에서 실행) | 통과 | 실패 | 건너뜀·미실행 |
|---|---:|---:|---:|
| `HOME="$w5_fixture" WB_REGISTRATION_GAMES=1 WB_D1_OLD_TRANSFER=d1-old-transfer.ts npx vitest run tests/unit/{material-registration,registration-state,registration-output,asset-transfer,game-palette-settings,todo-blocked,map-registration-notice}.test.ts` | 119 | 0 | 0 |
| `npm run typecheck` | 1 | 0 | 0 |
| `npx electron-vite build` | 1 | 0 | 0 |
| `HOME="$w5_fixture" WB_REGISTRATION_GAMES=1 npx playwright test tests/e2e/asset-registration.spec.ts --grep-invert 'gym:' --output "$w5_fixture/playwright-results"` | 0 | 1 | 1 |

단위 시험은 여섯 지점의 `SIGKILL`, 복구 중 두 번째 `SIGKILL`, 이전 백업과 다른 파일의 보존, 외부 저장 충돌에서 두 선택, 열린 핸들의 늦은 저장, 복구 후 할 일 상태를 확인했다. 단위 시험의 구버전 작성기 검사는 `git show 755ecff:app/src/main/assets/transfer.ts`를 일시적으로 `src/main/assets/d1-old-transfer.ts`에 두고 실행했다.

## 화면 시험 재검증

샌드박스에서는 Electron이 창을 열기 전에 `SIGABRT`로 종료됐고, Playwright의 정리는 `EPERM`으로 실패했다. 샌드박스 밖에서는 두 번째 시험이 앱 재시작 후 복구 화면을 열기 전에 멈췄다. 앱이 마지막으로 열었던 등록 상세 화면을 복원했으므로, 시험에 주 메뉴의 **에셋** 버튼으로 목록을 여는 동작을 추가했다.

아래 명령으로 캐릭터 등록과 재질 등록 복구를 확인했다. 재질 시험은 앱을 다시 켰을 때 미완료 등록을 되돌리고, 외부 저장과 충돌한 경우 보관한 원본을 복원한 뒤 외부 저장본도 보존하는지 검사한다. 스펙은 게임에서 필요한 파일을 임시 폴더로 복사한다.

```sh
cd app && npx electron-vite build && WB_REGISTRATION_GAMES=1 npx playwright test tests/e2e/asset-registration.spec.ts --grep-invert 'gym:'
```

| 샌드박스 밖에서 다시 실행 | 통과 | 실패 | 건너뜀 |
|---|---:|---:|---:|
| Electron 빌드 | 1 | 0 | 0 |
| `asset-registration.spec.ts` 전체 | 2 | 0 | 0 |
| 위 등록 관련 단위 시험 7개 파일 | 119 | 0 | 0 |
| `npm run typecheck` | 1 | 0 | 0 |

단위 시험은 Pillow와 NumPy가 설치된 Python 3.13.5를 `PATH` 앞에 두고 실행했다. 기본 `python3`에서는 Pillow를 불러오지 못해 `map-registration-notice.test.ts` 4건이 실패했다.

3a의 빈 `unknown` 잠금은 소유 프로세스가 살아 있는 한 계속 사용 중으로 판단한다. PID 재사용 판별은 파일 잠금 표식을 기록하는 macOS의 새 잠금에 적용했다.

## 3b 리뷰 반영

| 발견 | 변경 |
|---|---|
| Astra P1-1 | 기존 v2 등록을 복구하기 전에 게임 폴더의 제작 ID와 등록 ID를 대조한다. 다른 등록의 표식이면 파일을 쓰지 않고 일지를 열어 둔다. |
| Astra P2-2 | 게임 경로가 비었어도 보관소에서 늦은 편집본과 원본을 찾으면 두 경로를 표시한다. 사용자가 고른 파일을 게임 경로에 두고 두 파일을 보관한다. |
| Astra P2-3 | 확정된 최초 등록 파일에 원본이 없으면 **현재 파일 유지**를 표시한다. 확인하면 편집본을 유지하고 일지를 닫는다. 화면에는 게임에서 변경한 파일을 유지했다는 완료 메시지가 뜬다. |
| Astra P2-4 | 등록이 만든 폴더의 장치 번호와 inode를 확인한다. 폴더가 옮겨져 게시 파일의 하드 링크가 보관소 밖에 남으면 복구를 멈춘다. |
| Astra P2-5 | 제작 폴더의 등록 임시 파일은 스테이징 기록과 장치 번호, inode가 같은 경우에만 지운다. 이름과 내용이 같은 독립 복사본도 남긴다. |
| Astra P2-6, Opus P3-1 | 저장 오류를 설정 창에 표시하고 실패한 항목을 다시 대기열에 넣는다. 같은 항목을 다시 편집했다면 새 입력을 다음 저장에 보낸다. |
| Opus P2-1 | 사용자가 고른 게임 파일의 해시를 v2 기록에 반영해 재등록할 수 있게 한다. 최초 등록에서 선택지가 하나인 경우에도 같은 방식으로 처리한다. 사용자가 고른 뒤에 들어온 편집은 게임에서 변경된 상태로 다시 표시한다. |

v2 기록을 바꾸기 전에 새 기록의 해시를 일지에 남긴다. 기록을 쓰기 직전이나 일지를 닫기 직전에 앱이 꺼져도 다시 켜면 같은 선택을 마무리한다. 두 중단 지점을 단위 시험에서 확인했다.

회귀 시험을 먼저 추가하고 `7ad6cf3`과 앱 소스 차이가 없는 상태에서 실행했다. 등록 단위 시험은 발견을 재현하는 8건을 골라 실행해 0건 통과, 단언 8건 실패, 필터로 78건 제외였다. 설정 E2E 1건은 Electron 빌드와 IPC 호출에 성공한 뒤 디스크의 에셋 폴더 값이 이전 값으로 남아 실패했다.

| 리뷰 반영 뒤 다시 실행 | 통과 | 실패 | 건너뜀 |
|---|---:|---:|---:|
| Electron 빌드 | 1 | 0 | 0 |
| `asset-registration.spec.ts` 전체 (`WB_REGISTRATION_GAMES=1`) | 4 | 0 | 0 |
| `game-production-settings.spec.ts` | 1 | 0 | 0 |
| 등록 관련 단위 시험 7개 파일 | 126 | 0 | 0 |
| `npm run typecheck` | 1 | 0 | 0 |

## 3b 재리뷰 반영

| 발견 | 변경 |
|---|---|
| Astra P2-1 | 복구 중 다시 꺼져도 저장한 선택을 이어서 적용한다. 같은 등록이 게시한 다른 파일도 다시 확인하고, 추가 충돌이 있으면 사용자의 선택을 받은 뒤 일지를 닫는다. |
| Astra P2-2 | 최초 등록 기록을 쓰기 전에 게임 PNG를 편집했다면 **편집본 보관하고 등록 취소**를 제공한다. 편집본의 보관 경로를 보여 주고 해당 등록을 되돌린다. 앱에서 바로 다시 등록할 수 있다. |
| Opus P3-1 | 게임 경로가 비었으면 그 상태를 명시하고 **편집본을 게임에 놓기**를 표시한다. |

`f6c1fa7`에서 회귀 시험을 먼저 실행했다. 등록 단위 시험 4건과 Electron 시험 2건이 예상한 단언에서 실패했다. 편집기가 게임 파일을 통째로 교체한 뒤 보관 도중 다시 꺼지는 경우도 단위 시험에 추가했다.

| 재리뷰 반영 뒤 다시 실행 | 통과 | 실패 | 건너뜀 |
|---|---:|---:|---:|
| 등록 관련 단위 시험 11개 파일 (`WB_REGISTRATION_GAMES=1`) | 187 | 0 | 0 |
| Electron 빌드 | 1 | 0 | 0 |
| `asset-registration.spec.ts` 전체 (`WB_REGISTRATION_GAMES=1`) | 6 | 0 | 0 |
| `map-registration-notice.spec.ts`, `room-editor.spec.ts` | 7 | 0 | 0 |
| `npm run typecheck` | 1 | 0 | 0 |

### 후속

- Astra P3-1. 복구가 등록 표식을 확인한 다음 게임 파일을 쓰기 전에 외부 프로그램이 표식을 교체할 수 있다.
- Astra P3-2. 복구가 v2 기록의 해시를 확인한 다음 교체하기 전에 외부 프로그램이 다른 세대를 저장할 수 있다.
- Astra P3-3. 복구가 제작 폴더의 임시 파일을 확인한 다음 지우기 전에 외부 프로그램이 같은 경로에 독립 파일을 저장할 수 있다.

## 손댄 파일

- `app/src/main/assets/materialRegistration.ts`
- `app/src/main/assets/registrationState.ts`
- `app/src/main/assets/registrationTransaction.ts`
- `app/src/main/assets/transfer.ts`
- `app/src/main/index.ts`
- `app/src/main/maker/ipc.ts`
- `app/src/renderer/assets/maker/Progress.tsx`
- `app/src/renderer/settings/SettingsDialog.tsx`
- `app/src/shared/contracts/api.ts`
- `app/src/shared/contracts/maker.ts`
- `app/tests/e2e/asset-registration.spec.ts`
- `app/tests/unit/fixtures/material-registration-process.ts`
- `app/tests/unit/material-registration.test.ts`
- `docs/design/app-update/notes/W5-C3b.md`
