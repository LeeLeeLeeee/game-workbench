# W32-2 리뷰

`app/w32-2`의 `581b43e6`을 바탕 `0402c437`과 비교했습니다. 시험은 실행하지 않았습니다.

## 합치기 전 고칠 것

1. **검사 결과를 읽기 전에 실패 화면의 단추가 다시 켜집니다.** `Progress.tsx:387–402`는 `onChanged()`를 기다리지만 에셋과 할 일 모두 목록을 읽는 Promise를 버립니다(`app/src/renderer/assets/home/AssetPage.tsx:118`, `app/src/renderer/todo/TodoTab.tsx:501`). 성공한 IPC는 01을 `needs_review`로 저장하고 잠금을 풀었는데(`app/src/main/maker/ipc.ts:285–295`), 화면은 새 상태를 받기 전까지 이전 `failed`를 표시합니다. 이때 「현재 후보 다시 검사」를 다시 누르면 거절됩니다. 이유를 이미 써 둔 경우 아래 「다시 요청」은 검사 중에도 활성 상태이고, 잠금이 풀린 뒤에는 새 검토 상태에 재요청을 남길 수 있습니다(`Progress.tsx:1336–1349`). 두 호출부에서 갱신 완료를 돌려주고, 성공한 검사가 화면의 현재 시도에 반영될 때까지 재검사와 다시 요청을 함께 막아 주세요.
2. **성공하면 후보 그림의 자리가 달라집니다.** 재검사 단추와 결과 글 자리는 고정했지만, 01이 검토 상태로 바뀌면 `RejectedDesigns`에서 `CandidateReview`로 바뀝니다(`app/src/renderer/assets/maker/Progress.tsx:1122–1126, 1139–1141, 1158–1166`). 모두 통과한 경우에도 실패 캡션 행이 사라져 첫 행의 그림 영역 높이가 달라집니다(`app/src/renderer/assets/maker/progress/CandidateReview.tsx:65–69, 124–131`, `app/src/renderer/todo/todo.css:59`). 둘째 후보만 통과하면 통과 후보를 먼저 그리므로 두 그림이 좌우 자리를 바꿉니다(`CandidateReview.tsx:35–65`). 재질 후보의 그림과 설명은 같은 위치에 두고, 각 후보의 검사 글과 선택 단추가 들어갈 자리만 미리 잡아 주세요.

## 확인한 것

- 요청 격자가 85%에 못 미칠 때만 정해진 범위의 N을 찾습니다. 반 칸 민 격자와의 차이로 걸러 낸 뒤 최고 맞춤에서 0.03 이내인 가장 작은 N을 고릅니다. 02는 논리 견본에서 16×16 창을 훑으므로 48×48 전체를 16×16으로 축소하지 않습니다. 읽은 격자 안내는 변환 검사와 미리보기에 남습니다(`tools/make/pixel.py:589–678, 890–974, 1192–1198`).
- 단추는 재질의 실패한 01에 현재 시도의 `design-vN.png`가 있을 때 보입니다. 도구는 잠금 안에서 시도와 남은 결정을 확인하고, 통과 후보를 같은 시도의 `needs_review`로 올립니다. `finish`가 단계 입력 해시를 다시 기록하며, 사용자는 기존 후보 고르기 화면에서 선택합니다. 다시 검사는 `decisions.json`을 읽기만 합니다(`app/src/main/maker/usecases.ts:984–1010`, `tools/make/pixel.py:1250–1297`, `tools/make/status.py:55–90, 373–418`, `app/src/shared/maker/job.ts:73–91`). 진행 중과 결과는 상태 글로 표시됩니다(`Progress.tsx:1122–1126`).
- `git merge-tree --write-tree main 581b43e6`은 W32-1이 들어간 `bbe65dc5`에서 충돌 없이 끝났습니다.

## 넘길 것

- 현재 시도의 후보 PNG 하나가 손상되면 나머지 후보까지 검사하지 못할 수 있습니다. 후보별로 읽기 실패를 기록하고 나머지를 계속 검사하는 것은 후속으로 둡니다(`tools/make/pixel.py:1175, 1264, 1293–1297`).
