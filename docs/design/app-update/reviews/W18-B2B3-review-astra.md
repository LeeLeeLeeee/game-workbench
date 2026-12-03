P1 0건, P2 3건, P3 2건

### P2 · 미리보기로 드래그하면 편집판의 끝 열이 칠해집니다

16×32 쿼터뷰 새 맵에서 `(15, 1)`을 붓으로 누른 채 오른쪽 미리보기로 이동합니다. 미리보기 위에서 편집판의 `(15, 11)`과 같은 높이까지 내려가 놓으면 `(15, 2)`부터 `(15, 11)`까지 10칸이 획에 추가됩니다. 캔버스가 포인터를 계속 캡처하고, 편집판 밖의 좌표를 끝 열로 바꾸기 때문입니다. 편집판을 벗어나면 마지막 유효 칸에서 획을 멈추고, 밖에서 버튼을 놓을 때도 그 칸까지만 확정해야 합니다. [RoomDoodleCanvas.tsx:214](/Users/iyeonghyeon/agent-lab/game-workbench-t9/app/src/renderer/assets/maker/RoomDoodleCanvas.tsx:214)

### P2 · 01 후보에 요청에서 제외한 재질이 다시 표시됩니다

두 재질로 서로 다른 칸을 칠하고, 한 재질을 목록에서 뺀 뒤 요청합니다. [요청문 보기]의 `layout-ref.png`에서는 빠진 재질의 칸이 비어 있습니다. 같은 요청의 01 디자인 후보에서 [낙서 겹쳐 보기]를 켜면 그 칸이 이전 재질 색으로 나타납니다. 후보를 검토하는 사람에게는 생성 요청에도 그 재질이 들어간 것처럼 보입니다. 01은 요청 당시 참조 PNG에 포함한 칸만 그려야 합니다. 제외된 칸을 세는 02·05 비교에는 보관한 낙서 원본을 계속 쓸 수 있습니다. [MakerImage.tsx:142](/Users/iyeonghyeon/agent-lab/game-workbench-t9/app/src/renderer/assets/maker/progress/MakerImage.tsx:142) · [roomDoodle.ts:180](/Users/iyeonghyeon/agent-lab/game-workbench-t9/app/src/main/maker/roomDoodle.ts:180)

### P2 · 01에서 [실루엣]을 눌러도 후보가 원래 색으로 남습니다

경계 검사를 통과한 쿼터뷰 후보에서 [낙서 겹쳐 보기]를 켠 다음 [실루엣]을 누릅니다. 버튼은 선택되지만 후보 이미지에는 `filter: none`이 남아 원래 색으로 표시됩니다. [실루엣]을 선택하면 낙서 겹쳐 보기를 끄고 후보에도 실루엣을 적용해야 합니다. [Progress.tsx:887](/Users/iyeonghyeon/agent-lab/game-workbench-t9/app/src/renderer/assets/maker/Progress.tsx:887) · [MakerImage.tsx:135](/Users/iyeonghyeon/agent-lab/game-workbench-t9/app/src/renderer/assets/maker/progress/MakerImage.tsx:135)

### P3 · 18px 타일에서 마름모 안쪽을 눌러도 칸을 놓칩니다

16×32 맵의 02 칸 색상표에서 `(0, 31)` 칸의 왼쪽 아래 빗변 바로 안쪽을 누릅니다. 그림 좌표 `(5, 146.75)`는 그려진 마름모 안이지만 포인터 판정은 `null`입니다. 05 그림 원점이 `[4, 8]`이면 그림 좌표 `(9, 154.75)`에서 같습니다. 그릴 때 반올림한 마름모 위치를 포인터 판정에도 적용해야 합니다. [RoomDoodleOverlay.tsx:42](/Users/iyeonghyeon/agent-lab/game-workbench-t9/app/src/renderer/assets/maker/RoomDoodleOverlay.tsx:42) · [MapOutput.tsx:218](/Users/iyeonghyeon/agent-lab/game-workbench-t9/app/src/renderer/assets/maker/MapOutput.tsx:218)

### P3 · 01 경계 안내가 늦게 나타나 후보 그림이 밀립니다

앞쪽 경계로 맞춘 후보를 열면 PNG 크기와 해시를 확인한 뒤에야 그림 바로 위에 안내 한 줄이 추가됩니다. 경계 기록이 없는 후보에서는 더 긴 안내가 들어가 좁은 창에서 여러 줄을 차지합니다. 후보마다 안내가 나타나는 시점과 높이가 달라 나란히 비교하던 그림 위치가 바뀝니다. 안내 공간을 처음부터 확보하거나 그림 위치에 영향을 주지 않는 곳에 표시해야 합니다. [MakerImage.tsx:118](/Users/iyeonghyeon/agent-lab/game-workbench-t9/app/src/renderer/assets/maker/progress/MakerImage.tsx:118)

### 확인한 동작

- 기존 낙서·차이 계산 단위 시험은 **통과 11건, 실패 0건, 건너뜀 0건**입니다. 별도 검사에서 02의 다른 재질 칸 수는 칠하기·되돌리기에 따라 `1 → 0 → 1`, 05의 구조 칸 겹침 수는 프롭 이동 후 `1 → 0`이었습니다.
- 16×32와 128×8 마름모 미리보기의 **1,536칸 전체**에서 칸 중심에 포인터를 놓으면 원래 `(x, y)`가 돌아왔습니다. 05 원점 `[4, 8]`에서도 칸 중심이 맞았고, 옆모습·탑다운 편집기의 한 칸 붓은 지정한 칸만 칠했습니다.
- 위 결함 중 **4건은** 포인터 처리, 요청 PNG 픽셀, 후보 렌더링 결과로 재현했습니다. **화면 이동 1건은** 안내가 뒤늦게 삽입되는 시점과 CSS 배치를 확인했습니다. 실제 이동 픽셀 수는 측정하지 않았습니다.
- 읽기 전용 환경이라 임시 게임을 만드는 **Electron E2E 27건은 건너뛰었습니다.** 같은 제약으로 리뷰 파일은 저장하지 못했습니다.