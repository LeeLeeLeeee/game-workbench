P1 0건, P2 3건, P3 2건

### P2 · 게임의 지원 목록을 바꿔도 열린 화면에는 이전 판정이 남습니다

- **재현** — `workbench-map.json`의 `maps`가 `[2,3]`인 게임에서 2판 방을 엽니다. 화면을 연 채 `[3]`으로 바꾸면 방 편집과 제작 화면 모두 등록 버튼 옆에 안내가 나타나지 않습니다. 반대로 2를 추가해도 기존 안내가 남습니다.
- **고칠 방향** — 게임별로 표시 파일의 생성·변경·삭제를 감지해 두 화면의 안내를 갱신하세요. 방 편집에서는 작업 중인 배치를 보존하고 호환 정보만 다시 읽으면 됩니다. [watch.ts:54](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/watch.ts:54) · [RoomEditor.tsx:1080](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:1080) · [TodoTab.tsx:264](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/todo/TodoTab.tsx:264)

### P2 · 중단된 일반 등록을 재시도하면 2판 안내가 빠집니다

- **재현** — 표시 파일이 없는 게임에서 2판 방의 마지막 확정 결정이 저장된 뒤, `05-map`에 반영되기 전에 등록이 중단된 상태로 제작 화면을 다시 엽니다. `게임에 넣기` 버튼은 활성화되지만 안내는 없습니다. 이미 결정이 있어 `canConfirm`은 거짓이고 단계는 여전히 `needs_review`여서, 앱이 지원 목록을 읽지 않습니다.
- **고칠 방향** — 마지막 확정 결정이 처리를 기다리는 상태도 호환 판정에 포함하세요. 재시도 버튼이 활성화되고 그 옆에 안내가 뜨는지 함께 검사하면 이 누락을 잡을 수 있습니다. [ipc.ts:94](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/ipc.ts:94) · [Progress.tsx:694](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/Progress.tsx:694)

### P2 · 제작이 끝난 3판 방에서는 표시 파일이 깨진 이유가 보이지 않습니다

- **재현** — 제작이 끝난 3판 방의 게임 루트에 내용이 `{`인 `workbench-map.json`을 두고, `할 일 → 멈춘 것`에서 방을 엽니다. 높이를 지우라는 기존 안내만 보입니다. 일반 등록이 차단되면 버튼과 호환 안내를 함께 숨기고, 등록 미리보기에는 높이로 인한 차단 사유만 표시합니다.
- **고칠 방향** — C1의 기존 3판 차단은 유지하면서, 비활성 등록 버튼 옆에 호환 안내와 JSON을 읽지 못한 이유를 표시하세요. [Progress.tsx:639](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/Progress.tsx:639) · [Progress.tsx:712](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/Progress.tsx:712) · [Progress.tsx:789](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/Progress.tsx:789)

### P3 · 두 E2E 시험은 안내가 등록 버튼에서 떨어져도 통과합니다

- **재현** — 안내를 방 편집 영역 맨 아래나 제작 화면의 옆 패널로 옮겨도 현재 검사는 통과합니다. 방 편집 시험은 편집 영역 전체에서, 제작 화면 시험은 페이지 전체에서 문구를 찾습니다.
- **고칠 방향** — 해당 등록 버튼과 안내가 같은 버튼 영역에 있는지, 버튼의 `aria-describedby`가 그 안내를 가리키는지 검사하세요. [방 편집 시험:73](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/e2e/map-registration-notice.spec.ts:73) · [제작 화면 시험:186](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/e2e/map-registration-notice.spec.ts:186)

### P3 · 표시 파일 경로가 이름 있는 파이프이면 앱이 응답을 멈춥니다

- **재현** — 게임 루트의 `workbench-map.json`이 쓰기 측이 연결되지 않은 이름 있는 파이프(FIFO)인 상태에서 방을 엽니다. Electron 메인 프로세스가 동기 읽기에서 대기해 오류 안내까지 도달하지 못합니다.
- **고칠 방향** — 읽기 전에 일반 파일인지 확인하세요. 경로가 없으면 기존처럼 빈 목록으로 처리하고, 특수 파일이면 읽을 수 없는 이유를 반환하세요. [mapCompatibility.ts:8](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/mapCompatibility.ts:8)

### 확인한 동작

- `dec2d63d`의 방 편집과 제작 화면은 각각 전달받은 `gameId`에 해당하는 게임 루트를 읽습니다. 판정 함수를 실행해 1판은 목록과 관계없이 조용하고, 2·3판은 목록에 있으면 안내를 생략하며, 깨진 JSON은 빈 목록과 오류 사유를 반환하는 것을 확인했습니다. 최초 로드의 통상 등록 경로에서 호환 안내 자체는 2판 버튼을 비활성화하지 않습니다. 변경분에 명시적 `any`는 없습니다.
- 부모 커밋에는 두 E2E가 찾는 안내 문구가 없습니다. 제작 화면 시험은 변경 전 문구 누락으로 실패했다는 기록이 있습니다. 방 편집 시험의 첫 실패 원인은 Pillow 누락이어서, 같은 이유로 변경 전 실패했는지는 기록으로 확인할 수 없습니다. 이번 읽기 전용 검토에서는 판정 함수와 재시도 상태를 메모리에서 실행했습니다. 단위 시험 5건·E2E 8건·타입 검사 통과는 커밋 노트의 결과이며, 전체 E2E는 재실행하지 않았습니다. [W7-C1.md:9](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/docs/design/app-update/notes/W7-C1.md:9)