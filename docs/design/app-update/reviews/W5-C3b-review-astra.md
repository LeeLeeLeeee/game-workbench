P1 1건, P2 5건, P3 0건

### 1. P1 · 자동 복구가 다른 재질의 게임 폴더에 이전 재질의 PNG를 쓴다

**재현** 기존 재질 A를 다시 등록하다가 `after-originals`에서 앱을 종료한다. 이때 A의 `tiles.png`는 보관소에 있고 게임 경로에는 없다. 앱이 꺼진 동안 같은 게임 폴더에 재질 B의 등록 표식을 복원하고 `tiles.png`는 없는 상태로 둔다. 앱을 다시 켜면 A의 원본이 B의 폴더에 생기고 A의 일지는 `restored`로 닫힌다. 복구 코드는 새 세대가 이미 확정된 경우에만 표식을 검사한다. [registrationTransaction.ts:669](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:669) · [원본을 게임에 쓰는 지점:831](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:831)

**고칠 방향** 기존 v2 등록을 되돌릴 때도 게임에 쓰기 전에 제작 ID와 등록 ID를 표식과 대조한다. 다른 등록의 표식이면 게임 폴더와 보관본을 그대로 두고 `복구 필요`를 표시한다.

### 2. P2 · 두 번째 중단 뒤 늦게 저장된 편집본을 발견하고도 원본을 자동 선택한다

**재현** 재등록한 PNG를 게시한 직후 앱을 종료하고, 편집기에서 그 게임 PNG를 열어 둔다. 첫 복구가 게시본을 보관소로 옮긴 뒤 열린 파일에 저장하고 복구를 한 번 더 중단한다. 다음 실행에서는 편집본과 등록 전 원본이 모두 남아 있지만, 앱은 원본을 게임에 놓고 일지를 닫는다. 편집본은 `originals/rollback-0`에 남고 사용자는 선택할 기회를 잃는다. 추가된 시험도 이 결과를 통과로 판정한다. [registrationTransaction.ts:730](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:730) · [material-registration.test.ts:1285](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/unit/material-registration.test.ts:1285)

**고칠 방향** 게임 경로가 비어 있어도 보관소에서 외부 편집본과 원본을 모두 찾으면 일지를 열어 둔다. 두 파일의 실제 경로를 보여 주고 사용자가 선택한 뒤에 복구를 마친다.

### 3. P2 · 최초 등록 후 편집한 PNG는 앱 안에서 복구를 마칠 수 없다

**재현** 최초 등록의 `after-commit`에서 앱을 종료하고 게임의 `tiles.png`를 편집기에 저장한 뒤 다시 켠다. 앱은 게시 파일이 바뀌었다며 멈춘다. 최초 등록에는 이전 원본이 없는데, 선택 버튼은 현재 파일과 이전 원본이 모두 있을 때만 나타난다. 화면에서 복원을 재시도해도 같은 오류가 나고 다음 등록은 계속 막힌다. [registrationTransaction.ts:768](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:768) · [Progress.tsx:593](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx:593)

**고칠 방향** 원본이 없는 경우에도 `현재 파일 유지`를 제공한다. 사용자가 확인하면 편집본을 그대로 두고 일지를 닫으며, 등록 화면에는 게임 파일이 바뀌었다는 판정을 유지한다.

### 4. P2 · 최초 등록이 만든 폴더를 옮기면 게시 파일이 남아도 복구 완료로 처리한다

**재현** 게임에 목적지 폴더가 없는 상태에서 최초 등록을 시작한다. `after-publish`에서 앱을 종료하고 새 폴더의 이름을 바꾼 뒤 다시 켠다. 옮긴 폴더에 PNG와 등록 표식이 남아 있는데도 일지는 `restored`가 된다. 폴더 이동 시험은 등록 **전에** 목적지 폴더를 만들어 두므로 이 경우를 놓친다. [registrationTransaction.ts:680](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:680) · [material-registration.test.ts:938](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/unit/material-registration.test.ts:938)

**고칠 방향** 이번 등록이 만든 폴더도 일지에 기록한 파일 식별자로 확인한다. 원래 경로는 사라졌는데 게시 파일의 하드 링크가 보관소 밖에 남았다면, 일지를 닫기 전에 이동한 등록본을 확인하도록 한다.

### 5. P2 · 제작 폴더의 독립된 복사본을 임시 파일로 오인해 삭제한다

**재현** `after-commit`에서 앱을 종료한다. 제작 폴더 `art/make/A`에서 `registered-v2.json`을 `.registered-v2-<중단된 작업 ID>`라는 이름으로 **복사**한 뒤 앱을 다시 켠다. 복사본은 앱이 만든 하드 링크와 파일 식별자가 다르지만 내용의 해시가 같아 삭제된다. 이 경로는 사용자가 편집하는 제작 폴더에 있다. [registrationTransaction.ts:402](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:402) · [삭제 지점:865](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:865)

**고칠 방향** 삭제 전에 `staged/record`와 장치 번호·inode가 같은지 확인한다. 파일 식별자가 다른 복사본은 보존한다.

### 6. P2 · 복구 때문에 거절된 설정이 다음 저장에서 ‘저장됨’으로 보인다

**재현** 미완료 등록이 있는 상태에서 게임 설정의 `에셋 폴더`를 바꾸고 저장 오류가 표시될 때까지 기다린다. 이어 `전투 시점`을 바꾸면 두 번째 저장은 성공한다. 화면에는 새 에셋 폴더가 그대로 보이지만 설정을 다시 열면 예전 폴더다. 첫 저장의 성공 여부를 알기 전에 미저장 항목을 비우기 때문이다. [SettingsDialog.tsx:108](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/settings/SettingsDialog.tsx:108) · [폴더 변경 거절 조건:242](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:242)

**고칠 방향** 저장에 실패한 항목은 미저장 상태로 남기거나 화면 값을 마지막 저장값으로 되돌린다. 다른 항목의 저장 성공으로 앞선 오류 표시가 사라지지 않게 한다.

### 확인한 것

- `acc994b`와 `7ad6cf3`의 실제 등록·복구 함수를 메모리 파일시스템에서 비교했다. 첫 게시 직전에 제작 완료 목록 `status.json`을 바꾸면 수정 전은 PNG를 게시한 뒤 실패했고, 수정 후는 게시 전에 멈췄다. 반면 **외부 편집 없이** 게시 직후와 복구 중 파일 회수 직후에 차례로 중단하면 구버전의 수동 복구 함수도 원본을 복원했다. 이 경우 두 버전의 차이는 앱 시작 시의 자동 호출이다.
- 새 시험의 자식 프로세스 코드를 두 커밋에 각각 연결했다. 구버전에서는 새 함수 `recoverMaterialRegistrations`가 없어 단언에 도달하기 전에 빌드가 실패했고, 신버전에서는 빌드됐다. 따라서 구버전의 시험 실패만으로 개별 회귀가 재현됐다고 볼 수 없다. [material-registration-process.ts:3](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/unit/fixtures/material-registration-process.ts:3)
- 변경된 TypeScript에 명시적 `any` 추가는 없었다. 파일은 수정하지 않았다. 전체 시험은 이번 리뷰에서 재실행하지 않았다. 작업 노트가 기록한 샌드박스 밖 결과는 단위 시험 **119 통과·0 실패·0 건너뜀**, E2E **2 통과·0 실패·0 건너뜀**이다. [W5-C3b.md:47](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/docs/design/app-update/notes/W5-C3b.md:47)