# W37-1 리뷰 (`524e996f`)

## 합치기 전 고칠 것

- `app/src/renderer/assets/maker/Progress.tsx:502` — 그림 판단으로 캐릭터 후보를 모두 제외한 뒤 에이전트가 아직 돌고 있으면 「이 후보로 진행」 버튼이 잠겨 있는데도 오른쪽 실패 글은 직접 고를 수 있다고 안내합니다.
- `app/src/renderer/assets/maker/progress/CandidateReview.tsx:168`, `app/src/renderer/assets/maker/progress/CandidateReview.tsx:180` — 창 너비가 1100px일 때 젖은 돌바닥처럼 격자 검사 이유가 긴 후보는 두 줄 끝에서 「다시 검사하거나 다시 요청할 수 있습니다」가 잘립니다. 카드에서는 재검사할 수 있다는 안내를 읽으려면 툴팁을 열어야 합니다.
