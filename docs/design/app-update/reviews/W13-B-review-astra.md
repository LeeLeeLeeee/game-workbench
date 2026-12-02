P1 0건, P2 2건, P3 1건

### P2 · 옆모습 방에서 하늘을 바닥으로 추천합니다

10×12 방에서 8번 행에 바위를 놓고, 나머지를 ‘그리지 않음’으로 설정한 하늘로 채웠습니다. 두 지형의 기본 통행이 모두 ‘걸음’이면 ‘기본 통행 바꾸기’는 하늘을 가리킵니다. 안내대로 ‘막힘’을 적용하자 하늘 110칸이 막히고 바위 10칸은 그대로 통과할 수 있었습니다. [RoomEditor.tsx:1324](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/src/renderer/assets/maker/RoomEditor.tsx:1324)

맨 아래 행에 배경 지형만 있으면 다른 행에서 바닥 후보를 찾고, 특정하기 어려우면 기존 ‘통행 붓 열기’로 안내하는 편이 안전합니다.

### P2 · 방 밖 바닥만 지원하지 않는 애드온에서도 방 그림에 업데이트가 필요하다고 표시합니다

현재 `map.gd`에서 `OUTSIDE_API`만 빼고 `PICTURE_API := 1`을 유지하면 방 그림은 계속 쓸 수 있습니다. 그런데 쿼터뷰 방의 교체 안내에는 “방 그림, 쿼터뷰 방 밖 바닥을 게임에서 쓰려면 새 실행 애드온이 필요합니다”라고 나옵니다. 파일 이름만으로 방 그림 지원 여부를 판단하기 때문입니다. Electron 시험도 이 잘못된 문구를 기대합니다. [PlayAddonUpdate.tsx:37](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/src/renderer/gym/PlayAddonUpdate.tsx:37) · [room-editor.spec.ts:2785](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/tests/e2e/room-editor.spec.ts:2785)

방 그림과 방 밖 바닥의 지원 여부를 각각 읽어, 이 조합에서는 ‘쿼터뷰 방 밖 바닥’만 교체 이유로 표시해야 합니다.

### P3 · 축소를 되돌렸다가 다시 하면 프롭을 남겼다는 안내가 사라집니다

10×12 방의 `(3, 2)`에 두 칸 너비 프롭을 놓고 가운데 4·5번 열을 지워 8×12로 줄이면 “프롭 1개도 남았습니다”가 표시됩니다. ‘되돌리기 → 다시 하기’를 누르면 8×12 배치와 프롭은 복원되지만 안내는 사라집니다. 편집 함수가 안내 개수를 0으로 지우고, 최초 축소 때만 그 수를 다시 설정합니다. 크기 변경 이력에 보존한 프롭 수를 함께 두면 다시 하기에서도 같은 결과를 안내할 수 있습니다. [RoomEditor.tsx:500](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/src/renderer/assets/maker/RoomEditor.tsx:500) · [RoomEditor.tsx:529](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/src/renderer/assets/maker/RoomEditor.tsx:529)

### 확인한 동작

`33b6fd53..2899d0ce`에서 **직접 검사 16건 통과, 3건 실패**였습니다. 실패 3건은 위 발견과 각각 대응합니다.

- 불씨 광부의 기존 `mine_room`에서는 `mine_rock`을 정확히 골랐습니다. 맨 아래 줄에 통행을 전부 칠한 경우에는 기본값 대신 통행 붓으로 안내했습니다.
- 등록 파일 입출력을 메모리에서 대체해 v1 등록 기록의 승인 경로를 확인했습니다. v2 기록에 바닥 규칙이 없거나 설치된 판과 다르면 미리보기를 다시 그리는 경로에 진입했고, 규칙이 같으면 일찍 종료했습니다. 미리보기를 준비한 뒤 승인 전에 애드온이 바뀌면 등록을 중단했습니다.
- 두 번 바꾼 크기의 좌표 이동량이 등록 확인 안내와 등록 후 이력에 순서대로 표시됐습니다. 왼쪽 여백은 CSS에서 12px를 확인했습니다. 24×18을 16×12로 줄일 때는 삭제할 240칸을 열·행 범위로 표시했습니다.
- 방을 늘렸다 다시 줄여도 칠한 지형·통행과 옆모습 원본 픽셀이 보존됐습니다. 새 경계에 걸치는 프롭은 축소를 막았고, 가운데 열을 지워도 들어맞는 프롭은 남았습니다. 타입 검사와 `git diff --check`도 통과했습니다.

읽기 전용 환경이라 전체 단위 시험과 Electron 시험 **2개 묶음은 재실행을 건너뛰었습니다**. 실제 등록 PNG의 픽셀 비교, 단위 시험 2,452건 통과·5건 건너뜀, 방 편집 Electron 58건 통과는 구현자가 기록한 결과입니다. [W13-B 구현 노트](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/docs/design/app-update/notes/W13-B.md)