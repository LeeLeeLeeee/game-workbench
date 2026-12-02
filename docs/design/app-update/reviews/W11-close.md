닫는 확인 · 안 고쳐짐 0건, 새 P1 0건, 새 P2 1건

### M1 · 방 밖 바닥

- **P1 · 고쳐짐. 방 안쪽 반투명 테두리가 보존된다.** 앱에서 16×12 방을 다시 합성하자 방 안 12,288픽셀 중 달라진 픽셀은 0개였다. 방 가장자리에서 이웃 바닥 사본과 겹치던 반투명 픽셀도 그대로였다. Godot 수정 노트에서도 반투명 테두리를 넣은 방의 안쪽 49,152픽셀이 기준 커밋과 일치했고, 수정 전 로더로 되돌리면 1,336픽셀이 달라졌다. [roomLight.ts:47](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/maker/roomLight.ts:47) · [map.gd:877](/Users/iyeonghyeon/agent-lab/game-workbench-rev/godot/addons/workbench_play/map.gd:877) · [W11-M1-addon.md](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W11-M1-addon.md)
- **P2-1 · 고쳐짐. 편집한 방을 등록하면 미리보기도 새 바닥을 그린다.** 등록 함수가 설치된 애드온의 바닥 규칙인 `room.outsideFloor`를 PNG 합성기에 넘긴다. 수정 노트의 화면 시험에서는 편집 무대와 등록 PNG의 같은 위치를 비교했고, 불투명한 방 밖 바닥 픽셀이 모두 일치했다. [roomEditor.ts:1228](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1228) · [W11-M1-app.md](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W11-M1-app.md)
- **P2-2 · 고쳐짐. 방을 열어 둔 채 애드온을 바꿔도 무대와 카메라가 함께 갱신된다.** ‘그림’에서 교체에 성공하면 편집 중인 배치와 카메라 위치를 유지한 채 바닥 규칙을 바꾼다. 무대와 카메라 미리보기는 그 규칙을 함께 읽고, 예전 규칙으로 만든 확인 장면에는 다시 만들기 안내가 뜬다. [RoomEditor.tsx:1016](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomEditor.tsx:1016) · [RoomEditor.tsx:1199](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomEditor.tsx:1199) · [RoomEditor.tsx:1579](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomEditor.tsx:1579)
- **P2-3 · 고쳐짐 처리. 대상 두 게임에는 재현 조건이 없다.** 먹물 서고와 불씨 광부는 `viewport`와 `keep`을 사용해 창을 키워도 게임의 논리 해상도가 480×270으로 유지된다. 다른 설정의 게임에서는 방을 열 때 실제 뷰포트가 더 크면 그 크기까지 바닥을 그린다. 방을 연 뒤 논리 해상도 자체가 커지는 경우는 이번 수정 범위 밖이다. [map.gd:747](/Users/iyeonghyeon/agent-lab/game-workbench-rev/godot/addons/workbench_play/map.gd:747) · [W11-M1-addon.md](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W11-M1-addon.md)

### M2 · 방 크기 바꾸기

- **P1-1 · 고쳐짐. 가운데 줄을 늘려도 둘레 출구는 한 칸으로 남는다.** 16×12 방을 24×18로 늘리자 오른쪽 출구는 `(23, 12)`로 옮겨졌다. 바로 위에 생긴 여섯 칸은 이웃의 낮은 벽을 이어받아 모두 통행이 막혔고, 사용자가 따로 비운 `(23, 14)`는 그대로 열려 있었다. [roomResize.ts:109](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/maker/roomResize.ts:109)
- **P1-2 · 고쳐짐. 옆모습 방을 늘려도 등록 바닥 PNG의 원본 픽셀이 남는다.** 타일셋 없는 30×8 방의 왼쪽 위를 고정하고 32×8로 늘린 결과, 기존 영역 245,760픽셀의 RGBA가 모두 일치했다. 편집 무대, 등록 바닥, 확인 장면이 같은 함수를 사용해 남은 칸의 픽셀을 복사한다. [roomGround.ts:20](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/maker/roomGround.ts:20) · [RoomEditor.tsx:387](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomEditor.tsx:387) · [roomEditor.ts:1224](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1224) · [roomEditor.ts:1385](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1385)
- **P2-1 · 고쳐짐. 가운데 줄을 늘려도 계단이 단과 이어진다.** 16×12 방을 16×18로 늘렸을 때 `(3, 6)`의 북쪽 계단은 그 자리에 남았고, `(10, 7)`의 계단은 높은 칸을 따라 `(10, 13)`으로 옮겨졌다. 둘 다 삭제 목록에 오르지 않았다. [roomResize.ts:166](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/maker/roomResize.ts:166)
- **P2-2 · 고쳐짐. 프롭의 일부만 잘려도 축소 경고에 나온다.** 너비를 16칸에서 10칸으로 줄이자 가장자리 방식에서는 `(9, 2)`의 2×1 상자가, 가운데 방식에서는 `(4, 2)`의 상자가 `프롭 일부`에 이름과 원래 좌표로 표시됐다. [roomResize.ts:146](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/maker/roomResize.ts:146) · [RoomResizeDialog.tsx:70](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomResizeDialog.tsx:70)
- **P2-3 · 고쳐짐. 줄였다가 다시 늘려도 처음 잘린 좌표를 알 수 있다.** 왼쪽 위를 고정하고 너비를 16→10→16칸으로 바꾼 뒤 안내를 렌더링하자 첫 단계에 `가로 10–15번 삭제, 0–9번 그대로`가 남았다. [RoomResizeDialog.tsx:25](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomResizeDialog.tsx:25)
- **P3 · 고쳐짐. 크기 변경을 되돌리면 마친 통행 확인도 복구된다.** 확인을 마친 16×12 방을 24×18로 늘렸다가 되돌리는 처리 함수를 실행했다. 복구한 통행 격자가 마지막으로 확인한 격자와 같으면 `passCheck: needed`를 지우고 저장 함수에 확인 완료를 전달했다. [RoomEditor.tsx:511](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomEditor.tsx:511) · [roomEditor.ts:1093](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1093)

### 새 P2 · 애드온만 교체하면 이미 등록한 방의 미리보기가 옛 바닥으로 남는다

먹물 서고 복사본의 `archive_room`에서 재현했다. 새 바닥을 지원하는 애드온이 설치된 상태에서 기존 등록 방을 열고, 배치와 재료를 바꾸지 않은 채 `publishRoom`을 다시 호출했다. 함수는 성공을 반환했지만 PNG를 쓰기 전에 종료했다. 기존 `map-preview.png`의 방 밖 77,653픽셀은 옛 바닥과만 일치했다. 예를 들어 `(0, 64)`의 RGBA는 `(29, 19, 11, 255)`였고, 새 규칙으로 그린 값은 `(8, 5, 3, 255)`였다. [roomEditor.ts:368](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:368) · [roomEditor.ts:1203](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1203)

등록을 일찍 끝내는 조건에 미리보기를 만들 때 쓴 바닥 규칙도 포함해야 한다. 기존 등록 기록에 규칙이 없거나 설치된 애드온과 다르면 `map-preview.png`를 다시 만드는 방향이다. [roomEditor.ts:1206](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1206) · [roomEditor.ts:1228](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1228)

### 확인한 동작

**직접 확인한 결과는 통과 23건, 실패 1건, 건너뜀 3건이다.** 검토 범위는 `d6750d61..2120ed44`다.

- **통과 23건** — 타입 검사와 `git diff --check` 2건, `room-light.test.ts` 시험 본문 14건, 앱의 반투명 테두리 합성 비교 1건, M2의 기존 지적 재현 6건.
- **실패 1건** — 배치 변경 없는 재등록에서 미리보기 갱신 검사 실패. 실제 게임 파일을 읽고 등록 잠금만 메모리에서 대체했다. 등록 함수는 쓰기 시도 없이 성공을 반환했다.
- **건너뜀 3건** — 파일을 쓰는 등록 통합 시험, Electron 화면 시험, Godot 실행. 위의 화면·Godot 결과는 수정 노트에 기록된 실행 결과다.