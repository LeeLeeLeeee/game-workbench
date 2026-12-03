P1 2건, P2 1건, P3 4건

1. **P1 · 낙서로 막은 칸을 ‘걸음’으로 덧칠한 뒤 되돌리면 자동 저장이 멈춥니다.** 낙서 벽을 적용해 저장하고, 같은 칸에 ‘걸음’을 칠해 저장한 뒤 한 번 되돌리면 재현됩니다. 화면에는 막힘이 돌아오지만 저장 검사는 이를 새 낙서 적용으로 처리합니다. 직전에 저장한 ‘걸음’이 보호 대상이어서 복원을 거절하고, 작업 파일에는 ‘걸음’이 남습니다. 이후 편집도 저장되지 않습니다. 되돌리기는 해당 편집 직후의 값이 여전히 일치하는지 검사한 뒤 통행과 출처를 함께 복원해야 합니다. [roomDoodleImport.ts:90](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/roomDoodleImport.ts:90) · [RoomEditor.tsx:488](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/RoomEditor.tsx:488)

2. **P1 · 탑다운 방에서 갈 수 없는 칸에 사선이 표시되지 않습니다.** 8×8 탑다운 방의 `(0,0)`에 출구를 두고 `x=3` 열 전체를 막으면 오른쪽 32칸을 갈 수 없다고 정확히 집계합니다. 하지만 사선 불투명도를 최대로 준 바닥 이미지도 원본과 픽셀이 전부 같습니다. 그리기 함수가 쿼터뷰에서만 사선을 그리고, 레이어 목록에서도 탑다운의 ‘갈 수 없는 칸’ 항목을 숨깁니다. 탑다운에서는 도달할 수 없는 각 사각 타일에 사선을 그리고 해당 레이어를 조절할 수 있어야 합니다. [RoomEditor.tsx:341](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/RoomEditor.tsx:341) · [room.ts:234](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/shared/maker/room.ts:234) · [RoomLayers.tsx:16](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/RoomLayers.tsx:16)

3. **P2 · 방 크기 변경을 되돌리면 이미 끝낸 통행 확인이 풀립니다.** 8×8 방의 `(2,1)`에 낙서 벽을 적용하고 통행을 확인합니다. 위쪽 가운데를 기준으로 너비를 10칸까지 늘렸다가 되돌리면 막힘은 `(3,1)`에서 `(2,1)`로 돌아옵니다. 복원된 통행 전체가 확인 당시와 같은데도 `(2,1)`을 새로 막은 칸으로 판정해 등록 전에 재확인을 요구합니다. 크기 변경을 되돌릴 때는 복원할 통행을 마지막으로 확인한 통행과 비교해야 합니다. [RoomEditor.tsx:562](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/RoomEditor.tsx:562)

4. **P3 · 방 내용을 한 칸 옮긴 뒤 재등록하면 옛 좌표에 낙서를 적용할 수 있습니다.** 위쪽 가운데를 기준으로 너비를 두 칸 늘리고, 왼쪽 위를 기준으로 두 칸 줄입니다. 방은 원래 크기가 되지만 내용은 오른쪽으로 한 칸 밀립니다. 등록 전에는 크기 변경 기록이 가져오기를 막습니다. 재등록이 끝나면 앱이 작업본에서 그 기록을 지우므로, 다시 연 방에서는 옛 좌표가 ‘적용 가능’이 됩니다. 등록 후에도 크기 변경 이력을 대조해 낙서와 방의 좌표가 맞는지 검사해야 합니다. [roomDoodleImport.ts:82](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/shared/maker/roomDoodleImport.ts:82) · [roomEditor.ts:1291](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/roomEditor.ts:1291)

5. **P3 · 두 창의 초안을 병합하면 다른 창에서 가져온 칸의 출처가 사라집니다.** A창에서 `(2,1)`만 가져와 저장한 뒤 B창을 열어 같은 낙서의 `(4,3)`도 가져와 저장합니다. A창에서 첫 적용을 되돌리고 저장 충돌로 남은 초안을 복구하면, `(4,3)`의 막힘은 남지만 `doodleApplied` 전체가 사라집니다. 다시 열면 그 칸을 ‘낙서에서 적용함’으로 식별할 수 없습니다. 두 창의 변경을 칸별로 병합한 뒤 남은 칸의 낙서 판과 출처를 보존해야 합니다. [roomEditor.ts:729](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/roomEditor.ts:729)

6. **P3 · 확정한 02 색상표 파일이 사라지면 사용자가 고친 칸도 일괄 적용으로 막힙니다.** 낙서 벽과 겹치는 칸을 02에서 다른 걸을 수 있는 지형으로 바꾸고 05를 확정합니다. `02-pixel/terrain.json`이 없어진 뒤 방을 다시 열면 해당 칸이 ‘기존 값 유지’에서 ‘적용 가능’으로 바뀌고, 일괄 적용을 누르면 통행이 막힙니다. 02 진행 기록에 색상표가 확정 산출물로 남아 있다면, 파일 누락 시 보호할 칸을 확인할 때까지 일괄 적용을 막아야 합니다. [roomDoodleImport.ts:45](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/roomDoodleImport.ts:45) · [map_terrain.py:390](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/map_terrain.py:390)

7. **P3 · 낙서를 보내지 않은 방에도 요청 목록의 다른 항목이 손상되면 낙서 오류가 뜹니다.** `roomDoodle`이 없는 옆모습 방에서 `requests/manifest.json`의 `steps[0].gate`를 불리언 대신 문자열로 두면 재현됩니다. 방 편집에 ‘낙서에서 가져오기’가 나타나고, 누르면 “보낸 낙서 판을 확인할 수 없습니다”가 뜹니다. 읽을 수 있는 JSON에 낙서 첨부 필드가 없으면 가져오기 버튼을 숨기고, 첨부가 있을 때 전체 요청을 검증해야 합니다. [roomDoodleImport.ts:18](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/roomDoodleImport.ts:18)

## 확인한 동작

- **통과** — Vitest 4파일 13건, `npm run typecheck` 1건. 별도 함수 실행에서 프롭 전체 발판·05 지형·02 지형·직접 지정한 통행·벽·출구·캐릭터 자리 7종이 모두 보호됐습니다. 옆모습 구멍은 통행 도구로, 출입구는 출구 도구로 연결됐고, 탑다운 구멍은 일괄 적용 대상이었습니다. 쿼터뷰는 안내만 반환했습니다.
- **출처 제거** — 등록·제작 폴더 `map.json`이 공유하는 출력 데이터와 장면 내보내기 데이터를 메모리에서 확인했습니다. 두 데이터 모두 적용한 막힘 `#`을 유지하고 `doodleApplied`를 제외했습니다. [roomEditor.ts:1257](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/roomEditor.ts:1257) · [roomEditor.ts:1499](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/roomEditor.ts:1499)
- **실패 7건** — 위 재현 조건을 실제 판정·저장 검사·병합·렌더링 함수에서 확인했습니다. 4번은 등록 완료 코드가 크기 변경 기록을 지운 직후의 작업본을 메모리에서 재현했습니다.
- **건너뜀 3개 시험 묶음** — 읽기 전용 환경이라 임시 게임 파일을 쓰는 `room-editor`·`map-registration` 단위 시험과 `room-editor` Playwright 시험은 실행하지 못했습니다. 같은 이유로 리뷰 파일은 저장하지 않았습니다.