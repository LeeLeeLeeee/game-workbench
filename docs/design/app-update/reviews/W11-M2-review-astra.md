P1 2건, P2 3건, P3 1건

### P1. 가운데 줄을 늘리면 한 칸짜리 출구 옆 벽까지 열린다

16×12 방의 오른쪽 벽에서 `(15, 6)`만 출구로 비우고, 기본 방식인 ‘가운데 줄 늘이기’로 24×18까지 키웠다. 출구는 `(23, 12)` 한 곳으로 옮겨졌지만, 오른쪽 벽은 `y=6~12` 일곱 칸이 모두 비었고 통행 격자에서도 일곱 칸이 모두 열렸다. 기존 단위 시험은 출구를 둘레 벽 안쪽에 두어서 이 문제를 잡지 못한다.

둘레에 추가한 칸이 출구의 빈칸을 복사할 때는 옆 벽의 종류와 높이를 이어 붙여야 한다. 옮긴 출구 한 칸과 사용자가 따로 비워 둔 틈은 그대로 둔다. [roomResize.ts:95](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/shared/maker/roomResize.ts:95)

### P1. 옆모습 방을 늘리면 기존 바닥 그림의 픽셀이 지형색으로 바뀐다

타일셋 없이 등록한 바닥 PNG를 쓰는 30×8 옆모습 방을 메모리에 구성했다. ‘가장자리에 더하기’에서 왼쪽 위를 고정하고 32×8로 늘리자, 움직이지 않은 왼쪽 위 픽셀이 원래 색 `RGB(11, 22, 33)`에서 지형색 `RGB(104, 94, 87)`로 바뀌었다. 편집기는 지형 격자의 크기가 달라지면 원본 그림을 쓰지 않는다. 등록 코드도 같은 조건에서 지형으로 다시 그린 그림을 `map-ground.png`에 쓴다.

등록 PNG가 바닥 무늬의 유일한 원본인 방에서는 남는 칸의 픽셀을 새 좌표로 복사하고, 새로 생긴 칸만 선택한 방식에 따라 채워야 한다. [RoomEditor.tsx:382](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/RoomEditor.tsx:382) · [roomEditor.ts:331](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/maker/roomEditor.ts:331) · [roomEditor.ts:1221](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/maker/roomEditor.ts:1221)

### P2. 방을 키우기만 해도 단으로 올라가는 계단이 삭제된다

16×12 방에서 `(3, 5)`를 한 단 높이고 바로 아래 `(3, 6)`에 북쪽 계단을 놓았다. 높이 검사를 통과한 이 방을 ‘가운데 줄 늘이기’로 16×18까지 키우자 계단이 삭제 목록에 올랐고, 적용 결과에는 계단이 없었다. 높은 칸은 5행에 남는데 계단 좌표만 12행으로 밀려 두 칸이 떨어지기 때문이다.

이 배치에서는 `(3, 6)`에 계단 하나를 두면 높은 5행과 낮은 7행이 그대로 연결된다. 확대할 때는 복사된 줄에서 두 높이를 잇는 자리를 찾아 계단을 보존해야 한다. [roomResize.ts:124](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/shared/maker/roomResize.ts:124)

### P2. 여러 칸을 차지하는 프롭은 일부가 잘려도 축소 경고에서 빠진다

너비 16칸인 방의 `(9, 2)`에 통행을 막는 2×1 상자를 놓고, 왼쪽 위를 고정한 채 너비를 10칸으로 줄였다. 상자의 기준점인 9열은 남고 10열은 잘렸다. 상자가 막던 두 칸 중 한 칸만 남았지만 경고 목록에는 지형만 나왔다.

축소 전후에 프롭이 차지하는 칸 전체를 비교해, 일부만 잘리는 프롭도 이름과 좌표를 확인할 수 있게 해야 한다. [roomResize.ts:100](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/shared/maker/roomResize.ts:100)

### P2. 가장자리 축소 안내에 게임 데이터에서 잘리는 좌표가 빠진다

왼쪽 위를 고정하고 방 너비를 16칸에서 10칸으로 줄인 뒤 다시 16칸으로 늘렸다. 좌표 안내에는 두 단계 모두 ‘가로 0칸 이동’이라고 나왔다. 게임 데이터에 적힌 시작점이 `x=14`였다면 원래 칸은 첫 단계에서 잘리고, 두 번째 단계에서 같은 번호의 새 칸이 생긴다. 안내만 보면 시작점을 다시 정해야 하는지 알 수 없다.

가장자리를 줄인 단계에는 남은 칸의 이동량과 함께 원래 좌표에서 잘린 범위를 표시해야 한다. 이 예에서는 ‘가로 10–15번 삭제, 0–9번 그대로’다. [RoomResizeDialog.tsx:18](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/RoomResizeDialog.tsx:18)

### P3. 크기 변경을 되돌려도 이미 마친 통행 확인을 다시 요구한다

통행 확인을 마친 방을 늘린 직후 ‘되돌리기’를 실행했다. 원래 크기와 배치가 복구되고 좌표 이동 안내도 사라졌지만, `passCheck`는 `needed`로 남았다. 이 상태에서는 등록 전에 통행을 다시 확인해야 한다. 되돌린 배치의 통행 격자가 마지막으로 확인한 배치와 같으면 저장 단계에서도 그 확인 상태를 복구해야 한다. [RoomEditor.tsx:507](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/RoomEditor.tsx:507) · [roomEditor.ts:1090](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/maker/roomEditor.ts:1090)

### 확인한 동작

**통과 10건, 실패 6건, 건너뜀 2건.**

- **통과 10건** — 타입 검사, 가운데 확대·축소 후 지형과 프롭 복구, 수동 지형·통행 고침 이동, 캐릭터 꼬리표와 방 그림 위치 보존, 가장자리 기준점 아홉 곳의 이동량, 고정한 벽 조각 한 개만 이동, 어두운 테두리 유지, 축소 경고에서 취소, 되돌리기·다시 하기에서 배치와 좌표 안내 복구, 기존 등록 기록 대조. 테두리 시험에서는 24×18 방의 바깥 80칸만 어두웠다. 먹물 서고 복사본에서는 등록 기록의 SHA-256이 설치된 `map.json`, 바닥 PNG, 미리보기 PNG 세 파일과 모두 일치했다.
- **실패 6건** — 위 여섯 재현을 `716d0731`의 크기 변환 함수, 바닥 렌더러, 좌표 안내 또는 편집기 이벤트 처리 함수로 메모리에서 확인했다.
- **건너뜀 2건** — 임시 게임 파일을 쓰는 Vitest 통합 시험과 Electron 화면 시험. 읽기 전용으로 검토했으며 새 등록을 실행하지 않았다.