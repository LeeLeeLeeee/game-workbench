P1 2건, P2 8건, P3 1건

`0d545c4`의 1·2단계 조회는 두 게임 원본의 파일을 바꾸지 않았습니다. 3a는 승인 기준을 충족하지 못했습니다. 수동 복원이 편집기의 새 저장본을 지우는 경로와, 재질 재등록이 별도로 등록한 걷기 동작의 PNG를 덮는 경로를 재현했습니다.

## P1

1. **수동 복원이 편집기가 방금 저장한 PNG를 지웁니다.** [registrationTransaction.ts:319](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:319)  
   **재현** 재등록이 새 `tiles.png`를 게임 폴더에 넣은 직후 중단하고 수동 복원을 시작합니다. 복원이 파일 식별자와 해시를 확인한 직후, 편집기가 같은 이름으로 새 파일을 저장하면 `unlinkSync`가 그 저장본을 지웁니다. 복원은 성공을 반환하고 게임에는 옛 PNG만 남았습니다.  
   **고칠 방향** 대상 파일을 이번 복원 전용의 빈 경로로 먼저 옮기고, 실제로 옮긴 파일을 검사해야 합니다. 편집기 저장본이면 보존하고 위치를 알려야 합니다.

2. **재질 재등록이 별도 동작의 프레임 시트를 덮습니다.** [registrationState.ts:242](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationState.ts:242) · [registrationOutput.ts:170](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationOutput.ts:170)  
   **재현** 게임의 걷기 동작이 `walk.png`를 쓰는 상태에서, 재질 제작본의 `motions.tiles.keyPoses.file`도 `walk.png`를 가리키게 하고 두 PNG의 내용을 맞춥니다. v1 기록에는 이 경로가 없어도 새 앱은 v2로 이전하면서 게임의 `walk.png`를 재질 소유로 기록합니다. 이후 제작본의 픽셀을 바꾸고 재등록하면 게임의 걷기 그림까지 바뀝니다.  
   **고칠 방향** 내용 일치만으로 소유권을 인정할 파일을 종류별 표준 경로로 한정해야 합니다. 참조 PNG에는 별도의 소유 근거가 필요하고, 다른 동작의 시트와 겹치면 이전 전에 충돌을 표시해야 합니다.

## P2

1. **등록과 복원이 모두 성공해도 게임 파일과 등록 기록이 달라집니다.** [registrationTransaction.ts:247](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:247)  
   **재현** 같은 게임을 연 두 앱 프로세스에서, 첫 앱이 새 PNG의 최종 검사를 마치고 v2 기록을 쓰기 직전에 둘째 앱이 수동 복원하는 순서를 재현했습니다. 두 호출 모두 성공했지만 게임에는 옛 PNG가, v2에는 새 PNG의 해시가 남았습니다.  
   **고칠 방향** 등록과 복원이 같은 에셋의 잠금을 공유하고 마지막 일지 저장까지 유지해야 합니다. 다른 프로세스가 등록 중이면 복원 버튼도 열리지 않아야 합니다.

2. **게임 에셋 폴더에서만 하드 링크가 실패하면 원래 PNG를 되돌릴 수 없습니다.** [registrationTransaction.ts:161](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:161)  
   **재현** 보관소 내부의 하드 링크는 허용하고 게임 에셋 폴더에 만드는 링크만 `ENOTSUP`로 실패시켰습니다. 사전 검사를 통과해 옛 PNG를 보관소로 옮긴 뒤 새 PNG 설치와 수동 복원이 모두 실패했습니다. 게임이 읽는 경로는 비었습니다.  
   **고칠 방향** 원본을 옮기기 전에 실제 게임 폴더와 제작 기록 폴더에서도 설치·복원에 사용할 링크 연산을 검사해야 합니다. 하드 링크 미지원 디스크용 복사 기능은 설계대로 3c에 두어도 됩니다.

3. **새 등록 폴더를 만든 직후 종료하면 빈 폴더가 재시도를 막습니다.** [registrationTransaction.ts:212](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:212) · [registrationTransaction.ts:335](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:335)  
   **재현** 최초 등록에서 게임 폴더를 만든 뒤 그 폴더의 식별자를 기록하기 전에 중단합니다. 수동 복원은 성공으로 끝나지만 빈 폴더가 남고, 다시 등록하면 “같은 ID의 에셋이 이미 있습니다”로 막힙니다.  
   **고칠 방향** 이번 작업이 만든 폴더임을 기록한 뒤 최종 경로에 놓아야 합니다. 그러면 복원이 기존 동명 폴더를 건드리지 않고 자기 빈 폴더만 회수할 수 있습니다.

4. **등록 폴더 설정이 외부 공유 폴더 링크로 바뀌면 원래 위치의 복원도 막힙니다.** [transfer.ts:200](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/transfer.ts:200) · [config.ts:287](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/config.ts:287)  
   **재현** 옛 PNG를 보관소로 옮긴 시점에 중단하고 구버전에서 등록 폴더 설정을 외부 공유 폴더로 향하는 링크로 바꿉니다. 새 앱은 현재 설정을 먼저 검사하다 실패해 원래 작업의 복원 일지를 찾지 못합니다. 새 앱에서 설정을 되돌리는 것도 미완료 일지가 막습니다.  
   **고칠 방향** 제작 에셋을 기준으로 미완료 일지를 먼저 찾고, 일지에 기록한 원래 대상 경로와 폴더 식별자를 검증해 복원해야 합니다.

5. **손수정본을 다른 이름으로 옮겨도 원래 PNG를 복원할 수 없습니다.** [registrationTransaction.ts:233](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:233) · [registrationTransaction.ts:295](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:295)  
   **재현** 새 PNG가 게임 폴더에 들어간 뒤 등록을 중단합니다. 그 PNG를 제자리에서 수정하고 `my-backup.png`로 옮깁니다. 게임 PNG와 등록 작업의 준비본은 같은 파일의 하드 링크여서 준비본의 해시도 바뀝니다. 원래 경로가 비었고 보관소의 옛 PNG가 온전한데도 복원이 거부됩니다.  
   **고칠 방향** 대상 경로가 비었고 보관한 원본의 식별자·해시가 일치하면 원본을 복원할 수 있어야 합니다. 다른 이름으로 보관한 손수정본은 그대로 둡니다.

6. **‘게임에 넣은 에셋 보기’가 게임 PNG를 갱신할 수 있습니다.** [Progress.tsx:284](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/renderer/assets/maker/Progress.tsx:284)  
   **재현** 화면에 ‘게임에 넣은 에셋 보기’가 표시된 뒤 제작 PNG를 바꾸고, 화면이 갱신되기 전에 버튼을 누르는 경우입니다. 버튼이 호출하는 `makerRegister`는 변경을 다시 계산합니다. 이 호출에서 게임 PNG가 교체되고 등록 세대가 1에서 2로 올라갔습니다.  
   **고칠 방향** ‘보기’는 등록된 에셋을 여는 함수에 직접 연결하고, 게임 파일 갱신은 재등록 동작에서 시작해야 합니다.

7. **애니메이션 도구가 앱에서 복구가 필요하다고 판단한 v2 기록을 사용합니다.** [request.py:114](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/tools/animate/clip_pkg/request.py:114) · [test_clip.py:36](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/tools/animate/test_clip.py:36)  
   **재현** 표식의 ID는 맞되 v2 기록에서 `files`와 `transactionId`를 뺀 경우, 정상 v2 기록 옆에 미완료 일지를 둔 경우를 각각 확인했습니다. Python의 `made_spec`은 두 경우 모두 제작 명세를 반환합니다. 기존 Python 테스트도 필수 항목이 빠진 기록을 성공 사례로 단언합니다.  
   **고칠 방향** 앱과 Python 도구가 같은 필수 항목을 검사하고 미완료 일지를 먼저 확인하도록 맞춰야 합니다. 두 사례를 양쪽 테스트에서 같은 입력으로 검증할 수 있습니다.

8. **추가 배포용 PNG가 용도 확인 없이 등록에서 빠집니다.** [registrationOutput.ts:82](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationOutput.ts:82) · [설계 2.1절](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/registration/ownership.md:27)  
   **재현** 마지막 제작 단계의 `outputs`에 실제 파일 `05-material/_attempt-guide.png`를 넣고 `keyPoses.file`에서는 참조하지 않습니다. 미리보기에서 이 파일을 표시하지 않고, 최초 등록도 파일을 빠뜨린 채 성공합니다.  
   **고칠 방향** 표준 경로 밖의 추가 그림은 미리보기에서 배포용인지 검토용인지 확인해야 합니다. 배포용으로 선택한 경우 해당 경로에 설치하고 해시를 기록해야 합니다.

## P3

1. **하드 링크 사전 검사가 실패할 때마다 작업 파일이 쌓입니다.** [registrationTransaction.ts:150](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationTransaction.ts:150)  
   **재현** 모든 하드 링크가 실패하도록 하고 재등록을 두 번 시도하면, PNG와 v2 기록을 복사한 작업 폴더가 두 개 남습니다. 일지를 쓰기 전이라 복원 기능에서도 찾을 수 없습니다.  
   **고칠 방향** 큰 파일을 복사하기 전에 링크를 검사하고, 일지 작성 전에 실패하면 해당 호출이 만든 준비 파일을 정리해야 합니다.

## 기존 문제

**구버전의 단계 폴더 교체가 게임에만 있는 Aseprite 작업본을 삭제합니다. 위 건수에서 제외했습니다.** [transfer.ts:149](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/transfer.ts:149)  
**재현** v1·v2 기록이 함께 있는 `rock_crab`의 게임 쪽 `04-touch/my-tiles.aseprite`를 추가하고 구버전으로 등록했습니다. 구버전이 `04-touch` 폴더를 통째로 교체해 작업본이 사라졌습니다. 별도 `registered-v2.json`의 바이트는 보존됐습니다.  
**고칠 방향** 구버전 쓰기 경로까지 보완하려면 단계 폴더 전체 교체를 소유 파일별 갱신으로 바꿔야 합니다.

## 확인한 동작

- **읽기 전용 조회** — `ink-archive`와 `ember-miner`의 등록본 16개를 조회하기 전후로 두 게임 전체의 경로·파일 해시·파일 수정 시각이 같았고 쓰기 호출도 0회였습니다. v1 키 136개는 유지할 단계 파일 31개, 중복 PNG 6개, 제작 기록·중간본 96개, 일반 `.import` 3개로 분류됐습니다. 표준 루트 28개와 기준 그림 6개도 제작본과 일치했습니다.
- **정상 재질 등록** — 메모리 복제본의 `archive_floor`와 `mine_rock`을 이전하자 게임 에셋 폴더에는 `.workbench-registration`만 추가됐습니다. 무변경 재등록은 추가 쓰기 0회였고, 제작본 픽셀을 바꾸면 게임 쪽에서는 루트 `tiles.png`만 바뀌었습니다. `my-tiles.aseprite`와 `.import`는 보존됐습니다.
- **중단과 경로 변경** — 원본 보관·새 파일 설치·v2 기록 확정 전후 여섯 지점에 중단을 주입했습니다. 확정 전 다섯 곳에서는 옛 파일과 세대를 복원했고, 확정 후 한 곳에서는 새 파일과 세대를 유지했습니다. 별도 시험에서 동명 에셋, 등록 폴더 이동·복제, 외부 공유 폴더 링크에 대한 쓰기도 차단됐습니다.
- **구버전 혼용** — `755ecff`의 등록기로 `ore_cart`, `mine_tiles16`, `rock_crab`을 각각 등록한 뒤 세 v2 기록의 바이트가 모두 같았습니다. 구버전이 `rock_crab`의 관리 파일을 바꾸자 새 앱은 미반영으로 판정하고 v1 방식 재등록을 막았습니다.
- **검증 범위** — 저장소와 게임 원본은 읽기만 했습니다. 쓰기·경합·하드 링크 실패는 메모리 파일시스템에서 검증했습니다. 실제 미지원 디스크, 전체 Vitest, Electron 화면은 이번 리뷰에서 실행하지 않았습니다. 저장소의 `SIGKILL` 테스트는 여섯 고정 지점을 검사하며, D1-3a 노트에는 Electron 시작 실패로 화면 시험이 실행되지 않았다고 기록돼 있습니다. 커밋에 추가된 TypeScript `any`는 없었습니다. [중단 테스트](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/tests/unit/material-registration.test.ts:189) · [D1-3a 노트](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/docs/design/app-update/notes/D1-3a.md)