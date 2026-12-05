## 합치기 전 고칠 것

1. `app/src/main/maker/roomEditor.ts:447`, `app/src/renderer/assets/maker/RoomEditor.tsx:438,571,621–625` — 게임에 넣은 방에서 크기를 바꾸고 「통행 확인」을 누른 뒤 크기 변경을 되돌리면 배치는 원래대로 돌아오고 통행 확인 표시만 남습니다. 이때는 「게임에 넣음」이지만, 방을 다시 열면 `passCheck` 때문에 「게임에 넣은 것과 다름」으로 바뀝니다. 다시 「통행 확인」을 눌러도 저장된 배치와 비교할 기준이 비어 있어 상태가 돌아오지 않습니다.
2. `app/src/main/maker/roomEditor.ts:346–351,443–451`, `app/src/renderer/assets/maker/RoomEditor.tsx:438`, `godot/addons/workbench_play/map.gd:996–1005` — 그림자를 쓰는 쿼터뷰 방의 요청 팔레트를 바꾸고 다시 열면, 앱은 새 색을 읽지만 등록 여부를 판정할 때 `shadowPalette`를 비교하지 않습니다. 게임의 그림자는 기존 `map.json`의 색을 쓰는데도 앱은 「게임에 넣음」을 표시하고, 새 팔레트를 이미 넣은 배치의 기준으로 기억합니다.
