# W34-3 리뷰 (`9deee2c3`)

## 합치기 전 고칠 것

1. **관절 끌기를 취소하면 키보드 초점도 되돌리세요.** 관절 A를 고른 뒤 B를 끌다가 Esc를 누르면 선택 표시와 커서는 A로 돌아오지만 키보드 초점은 B에 남습니다. 이 상태에서 방향 키는 B를 옮기고, Delete는 선택된 A를 지웁니다. A가 지울 수 있는 관절이면 원하지 않은 삭제가 일어납니다. 포인터 취소에서도 같은 경로를 탑니다. 선택을 복원할 때 초점도 복원하고, Delete가 초점을 둔 관절과 다른 관절을 지우지 못하게 하세요. (`app/src/renderer/assets/maker/ReviewCanvas.tsx:149–150, 180–189, 202–213, 286–301`)
2. **네 발 캐릭터의 발목 경고에도 우리말 이름을 쓰세요.** 관절이 그림을 벗어나면 경고에 IK 이름이 들어갑니다. 현재 이름 변환은 사람형의 `arm`·`leg`만 알아보므로, 네 발 캐릭터는 경고 목록과 무대에서 `fl_near`나 `hl_far`가 그대로 보입니다. 앞다리와 뒷다리의 가까운 쪽·먼 쪽 발목 이름도 매핑하고, 관절 편집과 경고에서 같은 이름을 쓰세요. (`tools/make/split_pkg/joints.py:269–270, 295–296`, `app/src/renderer/assets/maker/helpers.ts:72–78, 94–100, 270–275`, `app/src/renderer/assets/maker/jointWarnings.ts:17–27`, `app/src/shared/maker/review.ts:82–92`)
3. **W34-1과 합칠 때 두 쪽의 import를 살리세요.** `git merge-tree`에서 `Progress.tsx`의 import가 충돌했습니다. W34-3의 관절 경고 관련 import와 W34-1의 `ImageOverlay` 타입을 함께 남겨야 합니다. (`app/src/renderer/assets/maker/Progress.tsx:40–44`)
