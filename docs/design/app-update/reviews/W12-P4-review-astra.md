P1 0건, P2 5건, P3 4건

## P2

1. **방 밖에 걸친 프롭 칸이 줄어도 크기 변경을 막습니다.** [roomResize.ts:165](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/shared/maker/roomResize.ts:165)  
   **재현** 10×10 방의 `(7, 9)`에 3×2 프롭을 놓고, 왼쪽 위를 고정해 9×11로 바꿉니다. 방 밖에 걸친 칸은 3개에서 2개로 줄지만 프롭이 ‘먼저 옮길 프롭’에 들어갑니다. 가로와 세로를 따로 검사해서 가로로 한 칸 더 걸친 것만으로 차단합니다.  
   **고칠 방향** 이동 전후에 프롭 전체가 방 밖에서 차지하는 칸 수를 비교하세요. 한 축을 줄이고 다른 축을 늘리는 경우를 회귀 시험에 넣으면 이 조건을 검증할 수 있습니다.

2. **합쳐진 옛 방 그림에서는 숨긴 통행 레이어에 칠해도 안내가 없습니다.** [RoomEditor.tsx:1344](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:1344)  
   **재현** 등록된 원본 그림을 한 장으로 표시하는 방에서 `통행`을 선택하고 `통행 기호와 닫힌 경계`를 끕니다. 걸을 수 있는 칸에 `막힘`을 칠하면 `passEdits`는 바뀌지만 무대 아래에 숨김 안내가 뜨지 않습니다. 이 방에서도 통행 버튼은 활성 상태인데 `showOriginal`이 모든 도구의 안내를 끕니다.  
   **고칠 방향** 현재 도구의 레이어가 잠겼는지와 실제로 보이는지를 검사하세요. 편집 가능한 통행 레이어를 숨겼다면 칠하기 전부터 안내가 보여야 합니다.

3. **옛 애드온에서 방 밖 바닥을 50%로 맞추면 일부가 75%로 보입니다.** [RoomEditor.tsx:1219](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:1219) · [RoomEditor.tsx:1235](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:1235)  
   **재현** 뒤 그림이 없는 옛 애드온의 쿼터뷰 방에서 `방 밖 바닥`을 50%로 낮춥니다. 마름모 바깥이면서 방 캔버스 사각형 안에 있는 픽셀은 여백과 방 캔버스가 한 번씩 그립니다. 실제 합성에서 두 알파값은 각각 128이었고, 겹친 결과는 192였습니다.  
   **고칠 방향** 무대와 카메라에서 방 밖 픽셀을 한 번만 합성하세요. 50%에서 방 캔버스 경계 양쪽의 알파값을 비교하는 시험이 필요합니다.

4. **기본 화면 픽셀 시험은 캐릭터가 통째로 사라지는 변경을 잡지 못합니다.** [room-editor.spec.ts:2456](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/e2e/room-editor.spec.ts:2456) · [room-editor.spec.ts:2786](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/e2e/room-editor.spec.ts:2786)  
   **재현** 캐릭터 하나가 있는 무대에서 메모리상의 렌더링 코드만 바꿔 캐릭터 불투명도를 1에서 0으로 내렸습니다. 캐릭터는 사라지지만 첫 시험이 읽는 바닥 캔버스의 이미지와 불투명도는 그대로였습니다. 이 시험은 대상 커밋에서 레이어를 껐다 켠 전후를 비교합니다. 두 번째 시험도 방 밖의 불투명 픽셀만 검사합니다.  
   **고칠 방향** `e22b8adf`에서 얻은 무대·카메라의 최종 합성 RGBA를 기대값으로 두세요. 캐릭터, 높은 단, 뒤 그림 중 하나만 바꿔도 해당 시험이 실패하는지 확인하면 노트의 일곱 화면 비교를 반복해서 검증할 수 있습니다.

5. **축소한 캐릭터의 불투명 픽셀을 눌러도 뒤의 프롭이 선택됩니다.** [RoomEditor.tsx:787](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:787)  
   **재현** 뒤에 프롭을 두고, 오른쪽 아래 픽셀만 불투명한 2×2 캐릭터 그림을 절반 크기로 표시합니다. 결과는 불투명한 1픽셀입니다. 무대를 4배로 확대해 그 픽셀의 왼쪽 위를 누르면 프롭, 오른쪽 아래를 누르면 캐릭터가 선택됩니다. 그대로 끌면 처음 선택된 대상이 움직입니다. 숨긴 벽은 정상적으로 건너뛰지만, 기준 커밋에도 있던 축소 좌표 오류가 이번 `placementAt` 변경 뒤에도 남았습니다.  
   **고칠 방향** 그릴 때 만든 축소 이미지에서 클릭한 픽셀의 알파값을 읽으세요. 원본 이미지를 다시 참조하려면 렌더러와 동일한 픽셀 중심 좌표를 사용해야 합니다.

## P3

1. **높이 불투명도를 0%로 내리면 ‘평면으로 보기’ 안내가 나오지 않습니다.** [RoomEditor.tsx:1745](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/RoomEditor.tsx:1745)  
   **재현** v3 방에서 `높은 바닥·계단`의 눈 버튼을 끄면 안내가 나옵니다. 눈을 켜 둔 채 슬라이더만 0%로 내리면 높은 자리가 똑같이 비지만 안내가 사라집니다.  
   **고칠 방향** 안내 조건도 `layerOpacity('height') === 0`으로 맞추세요.

2. **좌표 안내 기록 파일 하나가 손상되면 정상적인 방도 열 수 없습니다.** [roomEditor.ts:156](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:156) · [roomEditor.ts:406](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:406)  
   **재현** 방 복사본에서 `.workbench/room-resizes/<방 ID>.json`의 내용만 `{}`가 된 상태로 방을 엽니다. 기록을 읽는 예외가 방 열기까지 중단시킵니다.  
   **고칠 방향** 방은 열고 어떤 기록을 읽지 못했는지 표시하세요. 손상된 기록을 덮어쓸 수 있는 확인·추가 동작만 막으면 원본을 보존할 수 있습니다.

3. **두 창에서 저장과 등록이 겹치면 같은 좌표 이동을 두 번 안내합니다.** [roomEditor.ts:1159](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:1159) · [roomEditor.ts:1204](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/roomEditor.ts:1204)  
   **재현** 첫 창에서 크기 변경을 등록하고, 등록 성공 뒤 작업본을 정리하기 직전에 두 번째 창의 편집이 저장되는 순서를 재현했습니다. 첫 기록은 남지만 최신 작업본에는 같은 `resizeChanges`가 남습니다. 다시 등록하면 작업 파일의 식별값이 달라져 같은 이동이 새 기록으로 추가됩니다. 사용자가 첫 안내를 이미 처리했다면 좌표를 한 번 더 옮길 수 있습니다.  
   **고칠 방향** 크기 변경 자체에 재시도해도 유지되는 식별값을 주거나, 최신 작업본에서 등록이 끝난 변경만 제거하세요. 두 번째 창에서 저장한 편집은 보존해야 합니다.

4. **새 프롭 검사에 프로젝트 규칙이 금지한 중첩 `if`가 있습니다.** [roomResize.ts:154](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/shared/maker/roomResize.ts:154)  
   **재현** 프롭의 기준 칸이 삭제되는 분기를 따라가면 `if (!keeps(cell))` 안에서 남은 칸이 있는지 다시 `if`로 검사합니다.  
   **고칠 방향** 완전히 삭제되는 경우를 먼저 반환하고, 일부가 남는 경우만 이동 목록에 추가하세요. 변경분에서 새로 도입한 TypeScript `any`는 발견하지 못했습니다.

## 확인한 동작

- **타입 검사와 단위 시험** `npm run typecheck` 통과. 높이 기하·높이 규칙·벽·조명 단위 시험은 **28건 통과, 0건 실패, 0건 건너뜀**입니다. 방 편집기 시험 파일에서 프롭 경계 시험만 선택한 별도 실행은 **0건 통과, 1건 실패, 121건 건너뜀**입니다. 읽기 전용 환경에서 `mkdtemp`가 거부돼 해당 시험은 검증문까지 도달하지 못했습니다. 위 10×10 사례는 `resizeRoom`을 메모리에서 직접 실행해 확인했습니다.
- **두 커밋의 기본 픽셀 비교** 불씨 광부 `mine_room`의 등록 배치로 다시 그린 옆모습 바닥 960×256과, v3 시험 방의 바닥·높이 그림 15개를 합성한 448×224 이미지는 각각 두 커밋의 RGBA 해시가 같았습니다. **2건 통과, 0건 실패, 0건 건너뜀**입니다. 옆모습 독에서 쿼터뷰 전용 다섯 줄이 빠지는 것도 확인했습니다. 24×18칸·32px 타일의 치수는 쿼터뷰 672×336px, 옆모습 768×576px였습니다.
- **agy-picks 13건 대조** 코드에서 옛 원본의 발밑 점·충돌 잠금, 높은 단 윗면에 통행 무늬 반영, 조명 계산 뒤 불투명도 혼합, 화면 머리 치수, 애드온 갱신 반영, 삭제할 행·열 구간과 표시 이름, 새 방과 좌표 기록의 분리를 확인했습니다. 일반적인 단일 창 경로에서 레이어 조작은 React 보기 상태만 바꾸고, 좌표 안내 확인은 방별 기록 파일만 씁니다. 작업 파일·장면·등록 파일을 다시 쓰는 경로는 발견하지 못했습니다.
- **Electron 실화면과 파일 SHA** 시험용 게임 복사본을 쓸 수 없어 이번 리뷰에서는 실행을 건너뛰었습니다. 노트에 적힌 Electron 64건 통과와 일곱 화면 일치는 작성자의 실행 결과입니다. 위 두 이미지 비교와 한쪽 렌더링 코드만 바꾼 검사는 이번 리뷰에서 직접 수행한 결과입니다.