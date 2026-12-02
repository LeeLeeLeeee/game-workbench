P1 1건, P2 4건, P3 1건

## P1

**1. 브러시에서 재질 검사 실패를 보고도 이전 그림을 게임에 넣을 수 있습니다.** 05 검사를 통과한 뒤 Aseprite에서 `05-tileset/tiles.png`만 고쳐 내보내고 브러시를 열면, 브러시는 새 그림을 검사합니다. 그런데 ‘확정하고 게임에 넣기’는 `status.json`에 남은 이전 검사 결과로 확정하고, 등록은 에셋 폴더 최상위의 이전 `tiles.png`를 읽습니다. 작업본의 재질 검사가 실패한 상태에서 확정 함수가 `done`을 반환하는 경우를 재현했습니다. 05 검사 때 작업 PNG의 해시를 기록하고 확정 직전에 대조해야 합니다. 해시가 다르면 현재 작업본을 다시 검사하고 내보낸 뒤 사용자가 확정하도록 하세요. [TilesetOutput.tsx:57](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/TilesetOutput.tsx:57) · [status.py:547](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/make/status.py:547) · [staticRegistration.ts:388](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/assets/staticRegistration.ts:388)

## P2

**1. 아무 보정도 하지 않았는데 ‘보정 후 예상’에서 재질 실패 표시가 사라집니다.** 47장 타일셋에서 재질 검사에 실패한 타일을 열면 전후 그림은 같지만, ‘보정 후 예상’에는 항상 빈 실패 목록을 전달합니다. 실패 타일을 같은 타일과 붙인 예에서 분홍 표시가 왼쪽 2개, 오른쪽 0개로 렌더링됐습니다. 변환 전과 ‘보정 초기화’ 직후에는 같은 실패 위치를 양쪽에 표시하세요. 변환한 뒤에는 바깥 25% 기준선을 그대로 두고 바뀐 픽셀의 재질을 다시 판정해야 합니다. [TilesetTileReview.tsx:77](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/TilesetTileReview.tsx:77)

**2. 타일 모음에서 보정 단추로 마우스를 옮기면 대상 타일이 바뀝니다.** 47장 모음의 가운데 타일에 포인터를 올린 뒤 위쪽 ‘이웃 보기·보정’ 단추로 이동하면, 이동 중 마지막으로 지난 타일이 열립니다. 일반 클릭은 기존대로 수정 표시를 켜고 끄므로 보정 대상을 고정하는 데 쓸 수 없습니다. 기존 클릭 동작을 유지하면서, 보정 단추를 먼저 누른 다음 타일을 한 번 눌러 대상을 고를 수 있게 하세요. [TilesetOutput.tsx:154](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/TilesetOutput.tsx:154) · [TilesetOutput.tsx:183](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/TilesetOutput.tsx:183)

**3. 위·아래 재질의 색을 구별할 수 없을 때 브러시는 모든 칸을 ‘검사 통과’로 표시합니다.** 두 재질 견본과 타일을 같은 색으로 두면 Python은 재질 검사 실패와 그 이유를 반환합니다. 어느 픽셀이 틀렸는지 판정할 수 없어 실패 위치는 0개이고, 이웃 경계 불일치도 0쌍입니다. 앱은 실패 이유를 버리고 빈 위치 목록을 통과로 해석합니다. 타일별 실패 위치를 산출하지 못한 경우에는 브러시와 보정 창에 ‘위·아래 재질의 색을 구별할 수 없어 판정할 수 없습니다’라고 표시하세요. [tileset_edit.py:116](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/make/tileset_edit.py:116) · [TilesetBrush.tsx:151](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/TilesetBrush.tsx:151) · [TilesetTileReview.tsx:71](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/TilesetTileReview.tsx:71)

**4. 16장 쿼터뷰에서 아래 재질 타일의 일부 픽셀을 누르면 실패 타일을 열 수 없습니다.** 한 칸이 10×5px인 8×8 판에서 안쪽 한 칸을 위 재질로 칠했습니다. 판 전체에서 아래 재질의 타일 1이 보이는 126개 픽셀에 연결 값 `0` 대신 `-1`이 기록됐습니다. 포인터를 올리면 ‘연결 값 없음’으로 나오고, 타일 1이 검사에 실패해도 그 위치를 누르면 보정 창이 열리지 않습니다. 바닥을 그릴 때 16장 아래 재질에는 `0`, 별도 아래 바탕 그림이 있는 47장에는 `-1`을 기록하세요. [roomGround.ts:167](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/maker/roomGround.ts:167) · [TilesetBrush.tsx:82](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/TilesetBrush.tsx:82)

## P3

**1. 1100px 화면 시험은 브러시 판 내부의 넘침을 잡지 못합니다.** 문서 너비와 정수 배율은 두 화면 크기에서 모두 검사하지만, 브러시 영역의 가로·세로 스크롤은 1440px에서만 검사합니다. 브러시 영역에 `overflow: auto`가 있어 판이 잘려도 문서 너비 검사는 통과합니다. 1100px에서도 같은 스크롤 검사를 실행하세요. [maker-tileset.spec.ts:93](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/maker-tileset.spec.ts:93) · [maker.css:2275](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/maker.css:2275)

## 확인한 동작

- **기존 검사 28건 통과, 0건 실패.** 앱 타입 검사 1건, 방 바닥 렌더러 단위 시험 6건, Python 타일 연결·경계 시험 21건입니다.
- **앱과 도구 대조 28건 통과, 0건 실패.** 16장·47장의 옆모습·쿼터뷰 4조합에서 좌우 반전 전후의 예상 경계 불일치 픽셀 수가 Python 결과와 일치했습니다. `fix` 입력 24건에서도 TypeScript와 Python의 허용·거부 결과가 일치했습니다. 두 구현 모두 쿼터뷰 90° 회전을 거부했고, 화면 코드에서 그 이유를 안내하는 문구를 확인했습니다.
- **재적용 방지 2건 통과.** 파일 쓰기 없이 적용 전후 해시 기록을 대입해 검사했습니다. 현재 PNG가 적용 후 해시와 같으면 두 번째 변환을 건너뛰었고, 손수정으로 해시가 달라진 PNG에는 적용을 거부했습니다.
- **별도 재현에서 기대 동작 4건 실패.** 이전 검사 결과로 확정, 보정 전후 분홍 표시 불일치, 단색 견본의 재질 판정 누락, 16장 쿼터뷰의 픽셀별 연결 값 오류를 재현했습니다. 불씨 광부의 보관된 47장 견본에서도 재질 실패 27장을 다시 확인했습니다.
- **Electron E2E 2건 건너뜀.** 두 시험 모두 임시 게임과 PNG를 쓰므로 읽기 전용 조건에서 실행하지 않았습니다. 실제 Aseprite 내보내기 뒤 04 원본과 손수정 픽셀 보존, 두 창 크기의 화면 배치와 1배 표시는 이번 리뷰에서 실측하지 않았습니다.