P1 1건, P2 6건, P3 0건

### 1. [P1] v1에서 이전한 뒤 게임에서 손질한 벽을 확인 없이 덮어쓴다

**파일** [registrationState.ts:396](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:396), [registrationState.ts:430](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:430), [wall.py:46](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/wall.py:46)

**재현** ① v1으로 벽을 등록한다. ② 게임과 제작 폴더의 `walls-low.png`를 같은 그림으로 손질한다. ③ 벽을 다시 만들어 손질본이 `_attempt-1`에 보관되고 제작 폴더에는 다른 그림이 남게 한다. ④ 앱에서 v2로 이전한 뒤 `게임에 다시 넣기`를 누른다. 앱은 `지난 시도 보관본과 일치`를 근거로 손질본을 마지막 설치본으로 기록한다. 다음 등록에서는 `교체`로 판정해 게임의 손질본을 새 제작본으로 덮어쓴다.

**고칠 방향** `seams.json`에는 검사한 이음 수와 문제 목록만 있어 그림을 손질해도 내용이 같을 수 있다. v1 등록 시점의 PNG 해시를 입증할 수 없는 경로는 게임에 보존하고, 사용자가 게임본 유지 또는 백업 후 교체를 선택하게 한다.

### 2. [P2] 벽을 다시 넣어도 그 벽을 쓰는 기존 방에 ‘재료가 바뀜’이 뜨지 않는다

**파일** [staticRegistration.ts:308](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:308), [agentTarget.ts:106](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/maker/agentTarget.ts:106)

**재현** ① 같은 세트의 높은 벽을 쓴 방, 낮은 벽을 쓴 방, 벽을 쓰지 않은 방을 대상 브랜치에서 등록한다. ② `walls-low.png`를 바꿔 벽 세트를 다시 넣는다. ③ 세 방의 할 일을 확인한다. 대상 커밋은 방을 등록할 때 사용한 벽의 해시를 남기지 않아 세 방 모두 등록 완료로 남는다. A 브랜치의 비교 함수도 기존 등록 기록에 `roomMaterials`가 없으면 변경 목록을 비운다. [roomMaterialRevisions.ts:91](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomMaterialRevisions.ts:91)

**고칠 방향** A와 C를 합칠 때 방을 등록한 시점에 실제로 쓴 벽 세트의 해시를 저장한다. 이미 등록해 비교값이 없는 방에는 앱에서 재확인할 길을 둔다. 벽을 다시 넣으면 앞의 두 방에만 표시가 뜨고, 그중 한 방을 다시 넣으면 그 방의 표시만 사라지는 과정까지 시험한다.

### 3. [P2] 게임 쪽 PNG만 손질하면 할 일이 ‘막힘’에 남는다

**파일** [staticRegistration.ts:457](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:457), [staticRegistration.ts:655](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:655)

**재현** ① v2로 등록한다. ② 제작본은 그대로 두고 게임의 `walls-low.png` 한 픽셀만 바꾼다. ③ 등록 미리보기를 연다. 그림 크기가 설정과 맞아도 `게임에서 변경`으로 막히고, 게임본을 유지하는 버튼도 백업 후 교체하는 버튼도 나오지 않는다.

**고칠 방향** 제작본 해시가 마지막 설치값과 같아도 게임 PNG가 바뀌었으면 선택지를 제공한다. 사용자가 유효한 게임본을 유지하기로 하면 그 결정을 기록해 같은 할 일이 반복되지 않게 한다.

### 4. [P2] 게임 PNG가 손상되면 정상 제작본으로 교체할 수 없다

**파일** [staticRegistration.ts:613](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:613)

**재현** ① 벽을 등록하고 정상적인 새 `walls-low.png`를 제작한다. ② 게임 쪽 동명 PNG를 일부만 저장된 파일로 바꾼다. ③ 다시 넣기 미리보기를 연다. 교체를 준비하는 코드가 크기를 비교하려고 손상된 게임 PNG부터 읽어 `PNG를 읽을 수 없습니다`로 멈춘다.

**고칠 방향** 교체할 때는 게임 파일의 원본 바이트를 백업한다. 새 PNG와 프레임 설정의 호환성은 새 PNG, `wall.json`, 등록 기록으로 검사해 사용자가 앱에서 복구를 끝낼 수 있게 한다.

### 5. [P2] 마지막 설치본이 보관돼 있어도 누락된 벽을 복구하지 못한다

**파일** [staticRegistration.ts:430](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:430)

**재현** ① 벽을 등록한 뒤 다시 제작해 `_attempt-1/walls-low.png`에 최초 설치본을 남긴다. ② 게임 폴더에서 `walls-low.png`를 지운다. ③ 미리보기를 연다. 앱은 현재 제작본이 마지막 설치본과 다르다는 이유로 `마지막 설치본을 찾을 수 없습니다`를 표시한다. 보관된 PNG는 등록 기록의 SHA-256과 일치한다.

**고칠 방향** 현재 제작본이 다르면 지난 시도의 같은 출력 경로도 검사한다. 마지막 설치 해시와 일치하는 파일로 빈 게임 경로를 복구한 뒤, 새 제작본을 다시 넣을 수 있게 한다.

### 6. [P2] 제작용 견본 방 PNG까지 게임에 쓰고 복구 때 지운다

**파일** [registrationOutput.ts:151](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:151), [staticRegistration.ts:369](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:369)

**재현** ① 제작 쪽 `asset.json`에서 `motions.walls.keyPoses.file`이 `05-wall/review/room.png`를 가리키게 한다. ② 최초 등록한다. 게임 폴더에 견본 방 PNG가 복사되고 v2 기록에도 네 번째 파일로 들어간다. ③ 같은 조건에서 파일 게시 직후 등록을 중단하면 자동 복구가 게임 폴더에서 이 PNG까지 제거한다.

**고칠 방향** 벽 등록기가 관리하는 콘텐츠를 `walls.png`, `walls-low.png`, `wall.json`으로 제한한다. 제작 설정에 별도 자세 참조가 있으면 최초 등록 미리보기에서 경로를 알려 주고, 게임용 `asset.json`에 끊어진 참조가 생기지 않게 처리한다.

### 7. [P2] 이번에 확정한 출력 목록에서 빠진 PNG도 게임에 넣는다

**파일** [registrationOutput.ts:114](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:114), [registrationOutput.ts:145](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts:145)

**재현** ① 완료된 `05-wall`의 `outputs`에서 `walls-low.png`만 빼고 제작 폴더에는 이전 PNG를 남긴다. ② 최초 등록한다. 미리보기는 `new`이고 등록은 성공한다. 이번 완료 목록에 없는 낮은 벽이 게임에 복사된다.

**고칠 방향** 벽의 필수 세 파일이 이번 `05-wall.outputs`에 모두 있는지 검사한다. 빠진 이름이 있으면 게임에 쓰기 전에 해당 파일과 다시 확정할 단계를 표시한다.

### 확인한 것

- `app/w5-c-wall`의 `870a933..39cbd6b`를 읽기 전용으로 검토했다. 파일은 수정하지 않았다.
- 새 벽 단위 시험 5건을 메모리 파일시스템에서 같은 입력으로 실행했다. `870a933`에서는 **5건 모두 실패**, `39cbd6b`에서는 **5건 모두 통과**했고 건너뛴 시험은 없었다. 함께 수정된 에셋 개요 시험 2건은 양쪽에서 모두 통과해 벽 수정의 회귀 증거로 세지 않았다.
- 최초 등록 7곳과 다시 넣기 6곳에서 각각 중단을 일으켰다. 13건 모두 등록 기록 확정 전에는 이전 상태로 복구해 재시도할 수 있었고, 확정 후에는 새 등록 상태를 유지했다. 실제 디스크에서 두 창을 동시에 여는 시험과 Electron 화면 시험은 실행하지 않았다.
- 기본 설정의 최초 등록에서는 벽 세 파일, 공용 `asset.json`, 등록 표식만 생겼다. Node와 렌더러 TypeScript 검사는 통과했다. 변경분에 추가된 TypeScript `any` 타입은 없었다. `expect.any(String)`은 시험 매처다.