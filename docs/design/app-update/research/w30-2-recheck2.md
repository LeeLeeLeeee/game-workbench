# W30-2 재확인 · b23236f3

**창에 돌아오면 할 일 머리글과 목록의 상태가 달라질 수 있습니다.** 할 일에서 칸을 옮길 수 있는 06 실패 항목을 열어 둔 채 Aseprite에서 부위 파일을 고쳐 저장하면, 칸 옮기기가 막힙니다. 창에 돌아올 때 상세 화면은 `makerGet`으로 수정 가능 여부를 다시 읽어 머리글을 「멈춤」으로 바꿉니다. 06 부위 파일 저장은 감시 대상에서 빠져 있고 `useTodo`는 창 복귀 때 목록을 다시 읽지 않아, 같은 항목의 왼쪽 줄은 「내 차례」에 남을 수 있습니다. `useTodo`도 창 복귀 때 기존 `load`를 호출하도록 하고 같은 이펙트의 정리 함수에서 `focus` 리스너를 해제해 주세요. (`app/src/renderer/todo/TodoTab.tsx:52`, `app/src/renderer/todo/TodoTab.tsx:87`, `app/src/renderer/todo/TodoTab.tsx:482`, `app/src/main/watch.ts:164`, `app/src/main/maker/partEdits.ts:50`)

에셋과 할 일의 상세 머리글은 고른 단계 탭에 관계없이 `view.partEdit`을 쓰고, 창에 돌아올 때 둘 다 `makerGet`을 다시 부릅니다. 06이 실패한 경우에만 `makerGet`이 부위 파일을 추가로 읽습니다. (`app/src/renderer/assets/maker/Progress.tsx:450`, `app/src/renderer/assets/home/AssetPage.tsx:34`, `app/src/renderer/todo/TodoTab.tsx:485`, `app/src/main/maker/ipc.ts:118`)
