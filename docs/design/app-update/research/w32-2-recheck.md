# W32-2 재검토

`app/w32-2`의 `581b43e6..4d2eef98`을 읽었습니다. 시험은 실행하지 않았습니다.

## 합치기 전 고칠 것

1. **재검사한 01을 다시 열면 후보 자리와 단축키가 바뀝니다.** `design-v2.png`만 통과하면 재검사 직후에는 오른쪽의 「후보 2」를 `2`로 고릅니다. 같은 01을 다시 열면 `Progress`의 `designRecheck`가 초기화되어 일반 후보 화면이 통과한 그림을 맨 앞의 「후보 1」로 표시합니다. 할 일에서는 이제 `1`로 같은 그림을 고르게 됩니다. 화면을 다시 열어도 같은 시도의 `materialDesignFiles` 순서를 그림, 후보 번호, 단축키에 함께 써 주세요. 재검사 진행 상태와 결과 안내는 지금처럼 화면 상태로 둘 수 있습니다. (`app/src/main/maker/usecases.ts:1005–1010`, `app/src/renderer/assets/maker/Progress.tsx:384–413, 873–885`, `app/src/renderer/assets/maker/progress/CandidateReview.tsx:36–66, 75–98`)

## 이전 지적 확인

- **1번 해결.** 에셋과 할 일 모두 갱신 응답을 기다립니다. 그동안 재검사와 다시 요청을 함께 막고, 검사에 성공한 뒤에도 화면에 이전 실패 상태가 남아 있으면 계속 막습니다. (`app/src/renderer/assets/home/AssetPage.tsx:22–43, 129`, `app/src/renderer/todo/TodoTab.tsx:482–489`, `app/src/renderer/assets/maker/Progress.tsx:384–404, 768–774, 873–888`)
- **2번 일부 해결.** 재검사를 누른 화면에서는 전후에 같은 후보 카드와 순서를 쓰고, 검사 글과 선택 단추 자리도 미리 잡습니다. 화면을 다시 열었을 때의 자리와 번호는 위 1건이 남았습니다. (`app/src/renderer/assets/maker/Progress.tsx:1128–1150`, `app/src/renderer/assets/maker/progress/CandidateReview.tsx:75–100`, `app/src/renderer/assets/maker/maker.css:1312–1329`)
