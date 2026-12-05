## 합치기 전 고칠 것

1. `app/src/renderer/assets/maker/RoomEditor.tsx:2076–2081` — 「자세히」에는 연결 타일셋이 빠진 지형 쌍의 이름만 나옵니다. 45쌍이 빠진 방에서 이전 상태 줄에 있던 합계를 알려면 목록을 직접 세어야 합니다.
2. `app/src/renderer/assets/maker/RoomEditor.tsx:475–488,2075` — 타일셋 연결이 없어도 저장된 바닥 그림이나 미리보기를 그대로 보여 주는 등록 방이 있습니다. 이때도 「타일셋 없이 색 블록으로 그립니다.」가 떠서 무대와 안내가 맞지 않습니다.
3. `app/src/renderer/assets/maker/room.css:17,28–31,61–64`, `app/src/renderer/styles.css:72–75` — 닫힌 목록은 왼쪽 칸에 들어가고 「자세히」를 펼쳤을 때만 세로 스크롤이 생기면, 스크롤바가 목록 너비를 8px 차지합니다. 1100px 창에서 긴 지형 이름이 펼치기 전보다 더 잘릴 수 있습니다.
