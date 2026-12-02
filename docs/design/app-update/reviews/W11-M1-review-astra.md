P1 1건, P2 3건, P3 0건

### P1. 방 안쪽 테두리의 반투명 픽셀이 바뀝니다

새 픽셀 시험의 16×12 방을 기준 커밋 `8fe89703`과 `d6750d61`에서 각각 합성하면 방 안의 300픽셀이 달라집니다. 바닥 PNG의 `(98, 1)`은 방 안 `(0, 0)`칸에 속합니다. 이 픽셀의 RGBA는 `(63, 91, 154, 128)`에서 `(50, 74, 135, 255)`로 바뀝니다. 앱과 Godot 모두 방의 첫 행과 마지막 행, 첫 열과 마지막 열 **밑에도** 새 바닥을 그리기 때문입니다. [roomLight.ts:47](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/maker/roomLight.ts:47) · [map.gd:790](/Users/iyeonghyeon/agent-lab/game-workbench-rev/godot/addons/workbench_play/map.gd:790)

새 바닥은 방 밖에만 그리고, 방 안은 테두리까지 기존 합성 결과를 보존해야 합니다. 현재 시험은 Godot이 실제로 칠한 픽셀이 1,000개를 넘는지 확인하므로 빈 그림끼리 비교해서 통과하지는 않습니다. 다만 앱과 Godot의 **밖 바닥 레이어**를 서로 비교하므로 두 구현에 생긴 같은 오류는 잡지 못합니다. 같은 시험 방에서 최종 합성한 방 안 전체를 기준 커밋과 비교하면 이 회귀를 잡을 수 있습니다. [room-light.spec.ts:231](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/room-light.spec.ts:231)

### P2. 등록용 미리보기는 새 애드온에서도 옛 바닥을 그립니다

`OUTSIDE_API`가 있는 게임에서 쿼터뷰 방을 편집하고 등록하면, 편집 무대는 새 바닥을 보여 주지만 `map-preview.png`는 방 사본 여덟 장으로 그립니다. 등록 코드가 `roomLitPreview`에 애드온 지원 여부를 넘기지 않아 `modern`이 기본값 `false`로 남습니다. 같은 16×12 시험 방으로 두 경로를 호출했을 때 바닥 PNG 범위 안의 방 밖 12,800픽셀 중 12,799픽셀이 달랐습니다. 등록할 때도 `room.outsideFloor`를 전달하고, 저장된 PNG를 편집 무대의 같은 영역과 비교해야 합니다. [roomEditor.ts:1185](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1185) · [roomLight.ts:216](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/maker/roomLight.ts:216)

### P2. 편집 중 애드온을 교체하면 편집 무대와 새 확인 장면이 서로 다른 바닥을 그립니다

구형 애드온으로 방을 열고 ‘그림’에서 ‘앱 것으로 바꾸기’를 누른 뒤 확인 장면을 새로 만듭니다. 확인 장면은 방을 다시 읽어 새 규칙을 선택하지만, 편집 무대와 카메라 미리보기는 방을 처음 열 때의 `initial.outsideFloor`를 계속 씁니다. ‘그림’의 교체 버튼에는 성공 후 편집기에 알리는 콜백이 없습니다. 교체에 성공하면 현재 편집 내용을 유지하면서 애드온 지원 여부를 다시 읽고, 옛 규칙으로 만든 확인 장면에는 재생성이 필요하다고 표시해야 합니다. [RoomEditor.tsx:1538](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomEditor.tsx:1538) · [RoomEditor.tsx:1161](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/RoomEditor.tsx:1161) · [roomEditor.ts:1353](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/maker/roomEditor.ts:1353)

### P2. 실제 뷰포트가 커지면 추적 카메라 가장자리에서 밖 바닥이 끊깁니다

프로젝트 기본 화면이 480×270이고 칸 너비가 32픽셀인 16×12 방을 1배 추적 카메라로 엽니다. 창 크기에 따라 실제 뷰포트가 640×360으로 늘어나면, 카메라 왼쪽 끝은 방 좌표 `x = -96`까지 갑니다. 반면 Godot은 방을 열 때 프로젝트 기본 너비로 바닥을 한 번만 만들어 `x = -48`에서 끝냅니다. 그 사이의 `(-70, 112)`에서 앱은 불투명한 바닥을 그리지만 Godot에는 표시할 바닥 조각이 없습니다. 실제 뷰포트를 기준으로 바닥 범위를 잡고, 창을 키워 그 범위를 벗어날 때 추가로 그려야 합니다. [map.gd:738](/Users/iyeonghyeon/agent-lab/game-workbench-rev/godot/addons/workbench_play/map.gd:738) · [map.gd:1985](/Users/iyeonghyeon/agent-lab/game-workbench-rev/godot/addons/workbench_play/map.gd:1985)

### 확인한 동작

- 타입 검사와 `git diff --check` 통과. `room-light.test.ts`의 시험 본문을 메모리에서 실행한 결과 **13개 통과, 실패 0개, 건너뜀 0개**였습니다.
- 기준 커밋과 앱 픽셀을 직접 비교했습니다. 구형 애드온 경로, 바탕 지형 후보가 없는 방, 옆모습 방은 **3건 모두 일치**했습니다. 새 규칙의 방 안 보존과 등록 미리보기 일치는 **2건 모두 실패**했습니다.
- M3의 기존 480×270 캡처 8장에서 배경색과 같은 픽셀은 0개였습니다. 저장된 방 데이터에서 높은 벽과 낮은 벽은 24×18 방이 각각 41칸과 39칸, 30×22 방이 51칸과 49칸이었고 두 방 모두 벽 조각 0–5를 사용했습니다.
- 앱에서 32픽셀 타일의 무대 여백을 그리는 시간은 7회 중앙값으로 24×18 방이 기존 3.8ms에서 11.4ms, 30×22 방이 5.2ms에서 15.5ms였습니다. Godot의 방 열기 시간은 구현 노트 기준으로 각각 52ms에서 100–107ms, 77ms에서 137ms입니다. 이번 리뷰에서는 헤드리스 Godot이 초기화 중 두 번 종료되어 새 캡처와 방 열기 시간 재측정을 완료하지 못했습니다. [W11-M1-addon.md:27](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W11-M1-addon.md:27)