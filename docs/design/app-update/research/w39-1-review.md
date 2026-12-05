# W39-1 리뷰 (`aeb23615`)

## 합치기 전 고칠 것

1. `app/src/shared/maker/map.ts:109`, `tools/make/map_geometry.py:58`, `tools/make/map.py:548` — 이름 끝에 `U+0085`(다음 줄 문자)가 들어간 글을 붙여 넣으면 앱은 저장하지만, 파이썬은 앞뒤 공백이 있는 이름으로 판단해 방 다시 만들기를 멈춥니다. 길이 기준도 달라 이모지 11자는 파이썬이 받지만 앱은 20자를 넘었다고 판단합니다.
2. `app/src/renderer/assets/maker/RoomEditor.tsx:2367` — 붙여 넣을 때 앞뒤 공백을 포함해 먼저 20자로 자릅니다. 앞에 공백 하나가 붙은 20자 이름을 넣으면 저장할 때 공백을 제거해도 마지막 글자가 이미 잘려 있습니다.
3. `app/src/renderer/assets/maker/RoomEditor.tsx:2023`, `app/src/renderer/assets/maker/room.css:29` — 창 너비가 1100px일 때 긴 이름은 지형 목록에서 줄임표 없이 잘립니다. 버튼이 `inline-flex`라 버튼에 준 `text-overflow`가 안쪽 이름에 적용되지 않습니다.
4. `app/src/renderer/assets/maker/RoomEditor.tsx:2323` — 이름을 `물: 깊음`으로 저장한 지형에 마우스를 올리면 하단 상태 줄에는 `물`만 나옵니다. 콜론으로 시작하는 이름은 상태 줄에서 비어 보입니다.

## 다시 리뷰 (a6f681b8)

합치기 전 고칠 것은 없습니다.
