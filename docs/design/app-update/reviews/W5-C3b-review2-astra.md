P1 0건, P2 2건, P3 3건

지난 두 리뷰의 P1·P2는 **당시 재현 순서 그대로는 모두 막혔다.** 두 번째 중단 뒤에도 사용자가 고른 PNG와 등록 기록의 해시가 일치했다. 남은 P2는 다른 파일까지 바뀌었을 때 복구를 너무 일찍 끝내는 경우와, 최초 등록 기록을 쓰기 전에 중단됐을 때 복구를 끝낼 수 없는 경우다.

### P2-1 · 두 번째 중단 중에 다른 게임 파일이 바뀌면 그 충돌을 건너뛰고 일지를 닫는다

**재현 순서** ① 최초 등록이 `registered-v2.json`을 쓴 직후(`after-commit`) 중단한다. ② 게임의 `tiles.png`를 편집하고 앱에서 **현재 파일 유지**를 고른다. ③ 선택한 PNG의 해시를 `registered-v2.json`에 반영하기 직전에 다시 중단한다. ④ 앱이 꺼진 동안 같은 등록의 게임 `material.json`과 제작 `material.json`을 서로 다르게 편집한 뒤 재시작한다.

선택한 PNG는 남는다. 그러나 복구는 `material.json`을 다시 확인하지 않고 일지를 `complete`로 닫는다. 미리보기에는 `게임에서 변경: assets/characters/archive_floor/material.json`이 뜨고, 사용자는 두 번째 충돌을 앱에서 해결하거나 재등록할 수 없다. [registrationTransaction.ts:748](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:748)

**고칠 방향** 저장된 PNG 선택을 이어서 적용하되, 일지를 닫기 전에 같은 작업이 게시한 나머지 파일도 확인한다. 다른 파일이 바뀌었다면 첫 선택은 유지하고 그 파일에 대한 선택을 받는다.

### P2-2 · 최초 등록 기록을 쓰기 전에 편집한 게임 PNG는 앱에서 복구를 끝낼 수 없다

**재현 순서** ① 빈 목적지에 최초 등록을 시작한다. ② 게임 파일을 게시했지만 `registered-v2.json`은 아직 쓰지 않은 `after-publish`에서 중단한다. ③ 게임의 `tiles.png`를 편집하고 재시작한다. 자동 복구는 `복구 필요`에서 멈추고, 수동 복원도 같은 오류를 낸다. 화면에 선택 버튼이 없고 오류가 가리키는 `originals/0`도 존재하지 않는다.

두 커밋에서 같은 결과였다. 지난 리뷰의 `after-commit` 사례는 고쳤지만, 원본이 없는 파일에 **현재 파일 유지**를 제공하는 조건이 여전히 `committed`인 경우로 한정돼 있다. [registrationTransaction.ts:866](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:866) · [Progress.tsx:593](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx:593)

**고칠 방향** 최초 등록 기록을 쓰기 전에도 사용자가 편집본을 보존할 수 있게 한다. 보관 경로를 보여 주고 확인을 받으면, 해당 작업이 게시한 파일만 되돌린 뒤 일지를 닫는다.

### P3-1 · 복구 도중 등록 표식이 바뀌면 다른 재질의 폴더에 원본 PNG를 쓴다

**재현 순서** ① 재질 A를 다시 등록하다 `after-originals`에서 중단해 게임의 `tiles.png` 경로를 비운다. ② 복구가 A의 표식을 읽은 직후, 폴더는 그대로 두고 표식 파일의 내용만 재질 B의 제작 ID와 등록 ID로 바꾼다. ③ 복구를 계속하면 B의 표식 옆에 A의 원본 PNG가 생기고 A의 일지는 `restored`로 닫힌다. 재시작 **전에** B의 표식을 둔 지난 P1 재현은 차단됐다. [표식을 읽는 지점:738](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:738) · [PNG를 복원하는 지점:931](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:931)

**고칠 방향** 게임 경로에 원본을 연결하기 직전에도 제작 ID와 등록 ID를 대조한다. 달라졌으면 원본을 보관소에 두고 일지를 열어 둔다.

### P3-2 · 복구가 등록 기록을 교체할 때 외부에서 막 저장한 세대를 덮어쓴다

**재현 순서** ① 등록 중단 후 PNG 충돌에서 **현재 파일 유지**를 고른다. ② 복구가 제작 폴더의 `registered-v2.json` 해시를 마지막으로 읽은 직후, 외부 편집기가 같은 경로에 다른 세대의 유효한 등록 기록을 저장한다. ③ 복구가 `renameSync`로 그 기록을 덮어쓰고 성공을 반환한다. 외부에서 저장한 세대는 사라진다. [registrationTransaction.ts:690](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:690)

**고칠 방향** 기존 기록을 작업별 보관 경로로 옮겨 실제로 옮긴 파일의 해시를 검사한다. 새 기록은 목적지가 비어 있을 때만 설치해 두 세대를 보존한다.

### P3-3 · 임시 파일을 확인한 직후 같은 경로에 들어온 사용자 파일을 삭제한다

**재현 순서** ① 재등록 중 제작 폴더에 `.registered-v2-<작업 ID>` 하드 링크가 생긴 직후 중단한다. ② 복구가 이 파일의 식별자와 해시를 확인한 직후, 외부 편집기가 같은 이름에 독립 파일을 저장한다. ③ `unlinkSync`가 새 사용자 파일을 삭제한다. 재시작 전부터 있던 독립 복사본은 수정본에서 보존됐다. [registrationTransaction.ts:956](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:956)

**고칠 방향** 임시 경로의 파일을 작업별 보관 경로로 먼저 옮기고, 실제로 옮긴 파일이 `staged/record`와 같은 파일일 때만 삭제한다.

### 확인한 것

- **지난 회귀 시험** — 추가·수정된 등록 단위 시험 10건의 본문을 두 커밋의 실제 등록·복구 함수에 연결해 메모리 파일시스템에서 실행했다. `7ad6cf3`은 **0 통과·10 단언 실패·0 건너뜀**, `2592a94`는 **10 통과·0 실패·0 건너뜀**이었다. 다른 등록의 표식, 이동한 최초 등록 폴더, 독립 복사본, 열린 파일에 늦게 저장한 편집본, 원본 없는 최초 등록, 선택 뒤 재등록을 확인했다.
- **두 번째 중단과 사용자 선택** — 서로 다른 바이트의 편집본과 원본을 준비해 **현재 파일 유지 / 보관한 원본 복원** 각각에서 **v2 기록 교체 직전 / 일지 종료 직전**에 중단했다. 네 조합 모두 재시작 후 게임 PNG가 선택한 파일과 바이트 단위로 같았고, v2 해시도 일치했으며 외부 편집본은 보관 경로에 남았다. [material-registration.test.ts:1279](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/unit/material-registration.test.ts:1279)
- **설정 저장** — 에셋 폴더 저장을 거절한 뒤 전투 시점을 바꾸는 순서로 두 버전의 저장 함수를 비교했다. 이전 버전은 시점만 전송했고, 수정본은 저장에 실패한 폴더 값도 다시 전송했다. 이번 리뷰에서는 Electron과 전체 시험을 재실행하지 않았다. 작업 노트에는 이전 버전의 설정 E2E 실패와 수정본의 등록 단위 **126건**, E2E **5건** 통과가 기록돼 있다. [SettingsDialog.tsx:108](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/settings/SettingsDialog.tsx:108) · [W5-C3b.md:71](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/docs/design/app-update/notes/W5-C3b.md:71)
- **범위와 정적 검사** — P2 두 건은 앱이 꺼진 동안 일반 게임·제작 파일을 편집해 재현했다. P3 세 건은 복구의 검사와 쓰기·삭제 사이에 외부 저장을 끼워 넣어 재현했으므로 후속 범위로 셌다. 대상 diff에 명시적 TypeScript `any` 추가는 없었고 `npm run typecheck`와 `git diff --check`는 통과했다. 리뷰 중 저장소와 게임 파일은 수정하지 않았다. [Wave 5 대비 범위](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md:34)