P1 1건, P2 2건, P3 1건

### P1. 방 배치를 다시 요청하면 제작 폴더에서 그림 PNG가 빠진다

배경 그림을 넣고 배치를 저장한 뒤 `05-map`에서 **다시 요청**을 실행하면 `pictures/` 폴더가 `_attempt-N/pictures/`로 이동한다. 복구한 `placement.json`은 계속 `pictures/<id>.png`를 가리킨다. 다음 제작은 `05-map/pictures/`에서만 파일을 찾으므로 “방 그림을 찾을 수 없습니다” 오류로 멈춘다. 다시 요청할 때 현재 배치가 참조하는 PNG를 제작 폴더에 보존해야 한다. [status.py:251](tools/make/status.py#L251) · [map.py:598](tools/make/map.py#L598)

### P2. 목록에서 배경을 선택해도 겹친 전경이 끌린다

배경과 전경을 같은 위치에 놓고 목록에서 배경을 선택한 뒤, 편집 무대에서 두 그림이 겹친 지점을 오른쪽으로 8px 끌면 **전경의 X 좌표만 8 증가한다.** 전경의 사각형이 포인터 입력을 먼저 받아 드래그 시작과 동시에 선택을 바꾼다. 겹친 영역에서는 목록에서 선택한 그림이 드래그 입력을 먼저 받도록 수정해야 한다. [RoomEditor.tsx:1615](app/src/renderer/assets/maker/RoomEditor.tsx#L1615) · [RoomEditor.tsx:652](app/src/renderer/assets/maker/RoomEditor.tsx#L652)

### P2. 등록 미리보기 PNG에 배경과 전경이 빠진다

바닥 한가운데에 불투명한 전경을 놓아도 등록용 `map-preview.png`의 해당 픽셀은 전경을 넣기 전과 같다. 편집기의 **등록된 방 그림**과 제작 단계의 배치 검토 화면이 이 PNG를 사용하므로, 사용자는 등록 결과에서 그림이 빠졌다고 판단할 수 있다. 앱 등록과 Python 제작 양쪽에서 카메라 `(0, 0)`을 기준으로 배경은 방 바닥 뒤에, 전경은 캐릭터와 프롭 앞에 합성해야 한다. [roomEditor.ts:1178](app/src/main/maker/roomEditor.ts#L1178) · [map.py:629](tools/make/map.py#L629) · [RoomEditor.tsx:1699](app/src/renderer/assets/maker/RoomEditor.tsx#L1699)

### P3. ‘방 그림’ 도구에 ‘통행 붓’이 함께 표시된다

**방 그림**을 열면 **그림 가져오기** 위에 **통행 붓**과 통행 값 버튼이 나타난다. 버튼을 눌러도 방 그림 도구에서는 칸을 칠할 수 없다. 통행 붓을 표시하는 조건을 `tool === 'pass'`로 한정해야 한다. [RoomEditor.tsx:1526](app/src/renderer/assets/maker/RoomEditor.tsx#L1526)

### 확인한 동작

- **통과 6건.** 먹물 서고와 불씨 광부 각각에서 카메라 두 위치의 배경·전경 좌표와 크기를 대조했다. 앱 계산값은 `at + (1 - parallax) × cam` 및 기존 Godot 실행 기록과 8개 조합 모두 일치했다. 나머지 4건은 두 게임에서 `pictures` 생략과 빈 배열의 방 데이터·확인 장면 구성이 같은지, 저장 형식을 다시 읽었을 때 위치·층·순서·해상도가 유지되는지, `PICTURE_API` 없는 애드온이 갱신 안내 대상으로 판별되는지, 원본 PNG 4개와 두 게임 복사본의 등록 PNG 해시가 같은지 확인했다.
- **실패 4건.** 파일 이동을 메모리에서 대신 기록해 다시 요청 시 `pictures/` 전체가 보관 대상으로 잡히는 것을 확인했다. 겹친 그림의 드래그 이벤트, 등록 미리보기 픽셀, 방 그림 도구의 통행 붓 표시도 각각 재현했다.
- **건너뜀 2건.** 읽기 전용 조건으로 창 모드 게임 실행과 파일을 쓰는 가져오기·등록·확인 장면 통합 시험은 재실행하지 않았다. 그림 없는 먹물 서고는 기존 기록에서 캡처 23장이 일치했다. 불씨 광부의 기존 실행 결과를 직접 대조한 결과, 첫 21개 사건은 기준·N3 모두 10회 전부 일치했고 캡처 전체가 일치한 횟수는 기준 9회, N3 8회였다. 기존 통합 시험은 제작·등록·확인 장면의 PNG 바이트와 `registered-v2.json`의 소유권 SHA-256을 검사한다. [N3 애드온 검증 기록](docs/design/app-update/notes/W10-N3-addon.md) · [room-editor.test.ts:1937](app/tests/unit/room-editor.test.ts#L1937)