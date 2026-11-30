P1 3건, P2 3건, P3 3건

줄 번호는 모두 `4053e5a` 기준입니다. 지난 리뷰의 직접 이전과 `passCheck: "needed"` 재현은 막혔습니다. 다만 **05를 먼저 다시 만든 뒤 승인하면 사용자 `map.json`을 인수하는 경우**와 **통행을 확인하지 않은 옛 배치를 게시하는 경우**가 각각 남습니다.

## P1

### 1. 05를 먼저 다시 만들면 사용자 `map.json`을 인수하고 다음 등록에서 덮어쓴다

[status.py:198](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/status.py:198) · [registrationState.ts:295](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:295) · [registrationState.ts:332](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:332)

- **재현 순서** — v1이 `map-preview.png`만 등록한 방에서, 사용자가 설치된 `05-map/placement.json`과 내용이 같은 파일을 게임 방의 `map.json`과 제작 폴더의 `05-map/map.json`에 둡니다. 곧바로 이전하면 게임의 `map.json`은 보존됩니다. 먼저 05를 다시 만들면 단계 폴더의 일반 파일도 `_attempt-2/map.json`으로 옮겨집니다. 미리보기는 이를 옛 루트 출력으로 표시합니다. 이전을 승인하고 다시 등록하자 게임의 사용자 파일이 새 제작본으로 교체됐습니다.
- **고칠 방향** — 보관할 때 당시 확정 출력 목록, 원래 상대 경로, 시도 번호를 함께 남기고 등록 당시 기록과 대조해야 합니다. 옛 기록에서 루트 출력이었다는 근거를 찾을 수 없으면 사용자 파일을 보존하고, 충돌 경로를 화면에 표시해야 합니다.

### 2. 작업 배치가 v1이면 통행 확인 전에 ‘할 일’에서 게시할 수 있다

[staticRegistration.ts:381](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:381) · [staticRegistration.ts:385](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:385) · [roomEditor.ts:141](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/maker/roomEditor.ts:141)

- **재현 순서** — 옛 방의 등록 기록을 이전하고 v2 출력 세 파일을 준비합니다. 외부 편집기에서 `05-map/placement.json`만 통행을 확인하기 전의 v1 사본으로 되돌립니다. 방 편집기는 이 배치를 통행 확인 대상으로 읽지만 ‘할 일’의 실제 등록 호출은 성공하고 게임에 v2 맵을 씁니다. 게시 경로는 명시적인 `needed`만 차단하고, 통행 배열은 작업 배치가 v2일 때만 대조합니다.
- **고칠 방향** — 게임 출력을 게시하려면 작업 배치가 유효한 v2이고, 확인을 마쳤으며, 통행 배열이 게시본과 일치해야 합니다. 확인할 수 없는 배치는 기존 ‘방 편집에서 통행 확인’ 동작으로 연결하면 됩니다. 게임 파일을 쓰지 않는 등록 기록 이전은 그대로 허용할 수 있습니다.

### 3. 편집기에서 만든 방은 첫 등록 뒤 한 칸을 고쳐도 앱 안에서 다시 게시할 수 없다

[RoomEditor.tsx:289](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/RoomEditor.tsx:289) · [roomEditor.ts:402](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/maker/roomEditor.ts:402) · [roomEditor.ts:424](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/maker/roomEditor.ts:424)

- **재현 순서** — 방 편집기에서 방을 만들고 처음 등록합니다. 다시 열어 지형 한 칸을 바꾸고 저장하면 작업 배치만 바뀝니다. 등록 이력 때문에 ‘게임에 넣기’ 버튼은 비활성화되고, 게시 함수도 세 파일을 만들기 전에 거절합니다. ‘할 일’에는 마지막 출력이 여전히 최신으로 보입니다. 지난 P1의 순서 그대로입니다.
- **고칠 방향** — 편집기에서 확인한 배치로 세 출력을 만든 뒤 공통 재등록 경로를 호출해야 합니다. 현재 E2E는 앱을 열기 전에 `prepareRevisedRoom()`으로 수정본을 만듭니다. 첫 등록 뒤 화면에서 방을 다시 열고 한 칸을 편집해 게임 파일이 바뀔 때까지 검사해야 합니다. [map-registration-notice.spec.ts:54](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/tests/e2e/map-registration-notice.spec.ts:54)

## P2

### 1. v1 등록기로 v2 형식 맵을 설치한 방은 05를 먼저 다시 만들면 이전을 끝낼 수 없다

[registrationState.ts:291](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts:291) · [map.py:293](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/tools/make/map.py:293)

- **재현 순서** — 구버전 등록기로 v2 형식의 맵 세 파일을 설치한 방을 엽니다. 이때 등록 기록은 v1이고 맵 데이터는 v2입니다. 바로 이전하면 `migrate`가 됩니다. 먼저 05를 다시 만들면 옛 세 출력이 `_attempt`에 있고 게임 파일과 각각 일치해도 `blocked`가 되며 승인 동작이 없습니다. 후보를 인정하는 조건이 `placedMap.version === 1`이고, v2 작업 배치에는 게임용 JSON에 없는 `terrainEdits`도 들어갑니다.
- **고칠 방향** — 등록 기록 버전과 맵 데이터 버전을 구분하고, 등록 당시의 각 출력 경로와 해시로 후보를 검증해야 합니다. 기존 자료로 검증할 수 없는 방은 05를 다시 만들기 전에 앱에서 먼저 이전을 마칠 수 있게 해야 합니다.

### 2. 재등록에서 처음 추가한 바닥 PNG를 중단 중에 편집하면 복구를 끝낼 선택지가 없다

[registrationTransaction.ts:850](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:850) · [registrationTransaction.ts:877](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:877) · [registrationTransaction.ts:906](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:906)

- **재현 순서** — 바닥 PNG가 없던 v1 방을 이전합니다. 첫 재등록에서 `map-ground.png`를 게시한 직후, 새 등록 기록을 쓰기 전에 앱을 중단합니다. 외부 편집기로 그 PNG를 수정해 저장한 뒤 앱을 다시 엽니다. 복구는 존재하지 않는 원본 보관 경로를 안내하고, 편집본 보관이나 등록 취소 버튼을 제공하지 않습니다.
- **고칠 방향** — 기존 방의 재등록도 파일별로는 최초 추가일 수 있습니다. 이전 파일이 없는 출력을 외부에서 고쳤다면 편집본을 보관하고 이번 재등록을 취소해 직전 세대로 돌아갈 수 있게 해야 합니다.

### 3. 게임에서 손본 바닥 PNG 때문에 독립적인 맵 JSON 변경도 게시할 수 없다

[staticRegistration.ts:287](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts:287) · [ownership.md:34](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/registration/ownership.md:34)

- **재현 순서** — v2 방을 등록한 뒤 게임의 `map-ground.png`에서 한 픽셀만 고칩니다. 제작 쪽 바닥 PNG는 그대로 두고 `map.json`의 `seed`만 바꿉니다. 미리보기는 JSON을 ‘교체’, 바닥을 ‘게임에서 변경’으로 정확히 구분하지만 등록은 통째로 거절합니다. 사용자는 앱에서 바닥 손질을 보존하면서 JSON만 반영할 수 없습니다.
- **고칠 방향** — 제작 쪽 바닥이 마지막 설치본과 같고 새 맵과 크기도 맞으면 게임 PNG와 마지막 설치 해시를 유지하고 JSON만 게시해야 합니다. 이는 소유권 설계의 ‘무관한 손질은 그대로 둔다’는 규칙에 해당합니다.

## P3

아래 세 건은 외부 저장이 두 시스템 호출 사이에 들어와야 합니다. `brief-common.md`의 ‘무엇까지 대비하나’에 따라 P3로만 셌습니다. 이번에는 대상 커밋의 호출 순서를 확인했습니다.

| 발견 | 재현 순서 | 고칠 방향 |
|---|---|---|
| **1. 복구가 다른 재질의 폴더에 원본 PNG를 놓을 수 있다.** [registrationTransaction.ts:750](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:750) · [946](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:946) | 재질 A의 원본을 보관한 직후 중단합니다. 복구가 A의 표식을 읽은 직후 외부 프로그램이 같은 폴더의 표식을 B로 바꾸면, 복구가 그 폴더에 A의 PNG를 연결합니다. | 원본을 놓는 시점에도 폴더와 등록 표식이 A의 것인지 검증하고, 바뀌었으면 복원을 중단합니다. |
| **2. 복구가 외부에서 막 저장한 등록 세대를 덮어쓸 수 있다.** [registrationTransaction.ts:700](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:700) | 복구가 기존 `registered-v2.json`의 해시를 확인한 뒤 외부 프로그램이 새 기록을 저장하면, 다음 `renameSync`가 그 기록을 교체합니다. | 기존 기록을 보관 경로로 옮겨 실제로 확보한 파일을 검증하고, 대상 경로가 비어 있을 때 새 기록을 설치합니다. |
| **3. 임시 경로를 정리하면서 사용자 파일을 지울 수 있다.** [registrationTransaction.ts:972](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationTransaction.ts:972) | 복구가 `.registered-v2-<작업 ID>`의 파일과 해시를 확인한 직후 외부 편집기가 같은 경로에 다른 파일을 저장하면, 다음 `unlinkSync`가 사용자 파일을 지웁니다. | 삭제할 파일을 별도 경로로 먼저 확보한 뒤 실제 파일의 식별자와 해시가 모두 일치할 때만 지웁니다. |

## 확인한 것

- **지난 재현 순서** — 3b의 ‘두 번째 중단 중 다른 게임 파일 변경’과 ‘최초 등록 확정 전 PNG 편집’은 복구 선택을 거쳐 끝났습니다. 게임 경로가 비어 있을 때도 화면이 보관된 편집본의 위치와 ‘편집본을 게임에 놓기’를 구분합니다. 맵에서는 직접 이전 시 출력 목록에 없던 사용자 JSON을 보존했고, `passCheck: "needed"`가 있으면 게시를 거절했습니다.
- **`_attempt` 승인** — 실제 v1 방 두 건에서 정상적으로 05 시도가 넘어간 경우는 후보를 승인하고 다시 등록할 수 있었습니다. 지난 리뷰에 적힌 대로 `_attempt-2`에 복사하고 `revise()`만 호출해 시도 번호와 시각을 그대로 두면 여전히 승인할 수 없습니다. 새 시험은 이 두 값도 바꾸므로 지난 재현과 조건이 다릅니다. 승인 범위를 단순히 넓히면 P1-1의 사용자 파일까지 인수합니다.
- **쓰기 범위** — 정상 등록에서는 방 출력 `map.json`, `map-ground.png`, `map-preview.png`와 등록 메타데이터를 확인했습니다. 사용자 자세의 `terrain-ref.png`는 복사하지 않았고, `generated/rooms`와 그 하위 경로를 등록 대상으로 거절했습니다. 변경 없는 미리보기 PNG도 수동 프레임 너비가 다르면 차단했습니다. 게임에 먼저 반영한 JSON은 승인 후 다시 쓰지 않고 나머지 출력을 게시했습니다. 외부 편집이 없는 여섯 중단 지점의 복구 시험도 통과했습니다.
- **수정 전후 시험** — 읽기 전용 조건에서 각 커밋의 실제 등록 코드를 메모리 파일시스템으로 실행했습니다. 맵 단위 시험 24개는 `2592a94`에서 **0통과·24실패**, 첫 맵 구현 `f6c1fa7`에서 **13통과·11실패**, `4053e5a`에서 **24통과·0실패**였습니다. 3b 복구 회귀 시험 5개는 `2592a94`에서 **0통과·5실패**, `4053e5a`에서 **5통과·0실패**였습니다. 각 실행의 건너뜀은 0건입니다. 전체 시험과 Electron E2E는 이번에 실행하지 않았습니다.
- **TypeScript와 작업 트리** — `4053e5a`의 앱·Node 타입 검사 오류는 0건입니다. 변경분에 `any` 타입은 없고 검색된 네 곳은 Vitest의 `expect.any(String)`입니다. `git diff --check`를 통과했고 파일은 수정하지 않았습니다.