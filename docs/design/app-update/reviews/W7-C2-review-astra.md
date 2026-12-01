P1 0건, P2 3건, P3 3건

### P2-1. 일반 등록이 저장한 높이 변경을 빠뜨리고 이전 방을 게임에 넣습니다

**재현** — 게임 루트 `workbench-map.json`의 `maps`를 `[2,3]`으로 둡니다. 맵 제작 단계(`05-map`)를 마친 미등록 방에서 통행을 그대로 두고 한 칸만 높여 저장한 뒤, 제작 화면에서 ‘게임에 넣기’를 누릅니다. 방 편집은 `placement.json`에 새 높이를 저장하지만, 일반 등록은 작업본과 제작본의 통행 칸(`pass`)만 비교합니다. 통행이 같으면 이전 `map.json`과 미리보기가 게임에 들어갑니다. [roomEditor.ts:909](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:909) · [staticRegistration.ts:1046](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/assets/staticRegistration.ts:1046)

**고칠 방향** — 일반 등록에서도 판, 단 높이, 높이 칸, 계단, 옆면 재료, 밝기를 대조하고 차이가 있으면 `05-map` 재실행을 안내해야 합니다. 이미 제작한 3판 방에서 높이 한 칸만 바꾼 뒤 `registerMake`를 호출해 이전 제작본이 설치되지 않는지 검사하면 이 결함을 잡을 수 있습니다.

### P2-2. Python으로 제작한 3판 방은 프롭 조명이 바뀌어도 이전 미리보기를 등록합니다

**재현** — 밝기를 낮춘 3판 방에 게임에 등록된 조명 프롭을 놓고 `05-map`을 실행합니다. 등록된 프롭의 `prop.json`에서 빛 반경을 바꾼 뒤 방을 일반 등록합니다. Python은 미리보기에 조명을 그리지만 타일과 벽의 해시만 기록합니다. 앱은 `propLights`가 없으면 현재 조명을 비교 대상에서 빼므로, 예전 반경으로 그린 미리보기가 검사를 통과합니다. [map.py:580](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/map.py:580) · [roomMaterialRevisions.ts:118](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomMaterialRevisions.ts:118)

**고칠 방향** — Python도 방 편집과 같은 규칙으로 배치한 프롭과 문틀의 조명 해시를 기록해야 합니다. Python 제작 후 빛 반경만 바꿨을 때 일반 등록이 다시 그리기를 요구하는지 검사하세요.

### P2-3. 높이를 모두 지워 2판으로 저장한 방도 이전 3판 때문에 등록이 막힙니다

**재현** — `maps`가 `[2]`이고 제작본 `map.json`이 3판인 방을 엽니다. 계단을 지우고 모든 칸의 높이를 0으로 저장한 뒤 방을 다시 엽니다. 작업본은 2판이므로 ‘게임에 넣기’가 활성화됩니다. 누르면 등록 함수가 이전 제작본의 3판을 보고 거부합니다. 설치본만 3판인 경우에도 같은 일이 생깁니다. [roomEditor.ts:419](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:419) · [RoomEditor.tsx:1095](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:1095) · [roomEditor.ts:90](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:90)

**고칠 방향** — 화면과 등록 함수가 이번 작업에서 실제로 게임에 쓸 방의 판을 기준으로 판정해야 합니다. 파일 복구로 기존 3판을 다시 쓰는 경우에는 계속 3을 요구하고, 새 2판으로 교체할 때는 기존 파일 변경·충돌 검사를 거쳐 등록하세요. 현재 단위 시험은 세 파일 중 하나만 3판이어도 거부해야 통과합니다. [room-editor.test.ts:1463](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/room-editor.test.ts:1463)

### P3-1. 열린 등록 확인창은 지원 목록에서 3을 지워도 확인 버튼이 활성 상태입니다

**재현** — 3판 방에서 ‘게임에 넣기’ 확인창을 엽니다. 외부에서 `maps`의 3을 지우고 앱으로 돌아옵니다. 뒤쪽 편집 화면은 새 판정을 반영하지만 확인창의 ‘확인하고 넣기’는 활성 상태이고 옆에 이유도 없습니다. 누르면 등록 함수가 거부합니다. [RoomEditor.tsx:1148](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:1148)

**고칠 방향** — 확인창의 제출 버튼에도 최신 호환 판정과 사유를 연결하세요. 확인창을 연 채 표시 파일을 바꾸고 돌아오는 E2E로 검증할 수 있습니다.

### P3-2. 마지막 확정 직후 중단된 일반 등록은 재시도 버튼에 차단 이유가 없습니다

**재현** — 3판 방의 마지막 확정 결정이 저장되고 `05-map`이 완료되기 전에 등록이 중단된 상태에서 `maps`의 3을 지우고 제작 화면을 엽니다. 이때는 확정 결정이 이미 있어 `canConfirm`이 거짓이고 단계도 아직 `done`이 아닙니다. 화면이 호환 판정을 건너뛰어 ‘게임에 넣기’가 활성화되고, 누른 뒤에야 등록 함수가 거부합니다. [ipc.ts:95](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/ipc.ts:95) · [Progress.tsx:697](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/Progress.tsx:697)

**고칠 방향** — 마지막 확정이 처리를 기다리는 상태도 `mapFinishCheck` 대상에 포함하세요. 같은 재시도 화면에서 미지원 3판은 버튼이 비활성화되고, 미지원 2판은 버튼 옆에 안내만 뜨는지 함께 검사하세요.

### P3-3. 일반 재등록 시험은 안내가 버튼에서 떨어져도 통과합니다

**재현** — 제작 화면의 ‘게임에 다시 넣기’ 버튼에서 `aria-describedby`를 제거하고 안내를 옆 패널로 옮겨도, 해당 E2E는 페이지 전체에서 문구만 찾아 통과합니다. C1 리뷰에서 지적한 방 편집과 최초 확정 시험은 보강됐지만 일반 재등록 시험에는 같은 검사가 빠졌습니다. [map-registration-notice.spec.ts:237](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/e2e/map-registration-notice.spec.ts:237)

**고칠 방향** — 기존 `expectPublishNotice(republish, compatibility)`를 사용하면 안내가 버튼과 같은 영역에 있고 버튼이 그 안내의 ID를 가리키는지 모두 검사할 수 있습니다. [map-registration-notice.spec.ts:44](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/e2e/map-registration-notice.spec.ts:44)

### 확인한 동작

- `3e1fdafd`의 `sameRoom`을 메모리에서 실행했습니다. 같은 3판 방을 다시 읽으면 같다고 판정하고, 높이 칸·계단·옆면·밝기를 하나씩 바꾸면 다르다고 판정했습니다. 밝기 생략과 `100`은 같게 처리합니다. 추가된 등록 시험은 **2판 → 3판** 변경과 재열기를 검사하므로, **3판 → 3판**에서 높이 비교만 빠지는 회귀까지 잡지는 못합니다. [roomEditor.ts:302](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:302) · [room-editor.test.ts:1414](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/room-editor.test.ts:1414)
- 열린 방 편집과 할 일 화면은 창으로 돌아오면 표시 파일을 다시 읽습니다. 일반 등록은 잠금 안에서 파일을 쓰기 직전에 지원 목록을 다시 검사합니다. 복구 승인 뒤 표시 파일을 지우는 단위 시험은 등록 실패와 게임 파일이 생기지 않았다는 점을 모두 확인합니다. [RoomEditor.tsx:245](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:245) · [TodoTab.tsx:267](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/todo/TodoTab.tsx:267) · [transfer.ts:358](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/assets/transfer.ts:358) · [room-editor.test.ts:1432](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/room-editor.test.ts:1432)
- Python 높이 시험은 직접 실행해 **4건 통과**했습니다. Python 제작 코드와 Godot 로더를 대조한 범위에서 높이 행, 계단 좌표·방향, 낮은 벽 그림의 옆면 조각(`mask 65`) 형식은 일치했습니다. Electron 전체 등록과 Godot 장면 로드는 이번 읽기 전용 리뷰에서 재실행하지 않았습니다. [map.py:577](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/map.py:577) · [map_walls.py:79](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/map_walls.py:79) · [map.gd:1003](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/godot/addons/workbench_play/map.gd:1003) · [map.gd:1199](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/godot/addons/workbench_play/map.gd:1199)