# U1 할 일 확인 리뷰 — 5f7c2a2

비교 범위는 `640032c..5f7c2a2`이고 줄 번호는 `5f7c2a2` 기준입니다. 사용자 결정에 따라 전체 가이드를 떠 있는 창으로 유지하는 항목은 제외했습니다.

## 발견 사항

### [P1] 도움말을 키보드로 연 직후 숫자키나 R이 뒤 화면의 결정을 저장함

- `app/src/renderer/App.tsx:196`, `app/src/renderer/ui/help.tsx:85`, `app/src/renderer/ui/decisionKeys.ts:8`, `app/src/renderer/assets/maker/Progress.tsx:243`, `app/tests/e2e/todo.spec.ts:162`

후보를 고르는 화면에서 `?`에 포커스하고 Enter로 도움말을 연 뒤 바로 `1`을 누르면, 도움말이 열려 있는데도 첫 후보가 선택·저장됩니다. 재요청 이유를 이미 적어 둔 화면에서는 같은 순서로 도움말을 연 뒤 R을 누르면 요청이 전송됩니다. 포커스가 `?`에 남아 있어 도움말 안의 키 전파 차단을 거치지 않고, 화면의 전역 단축키가 실행되기 때문입니다. 자동 이어서 실행 설정에 따라 저장 뒤 에이전트도 시작할 수 있습니다.

새 테스트는 `1`과 R을 누르기 전에 도움말 닫기 버튼에 포커스를 직접 옮깁니다. `?`에 포커스가 남는 경우는 Esc만 검사하므로 위 두 저장 경로를 잡지 못합니다.

### [P1] 1100×800에서 후보가 세 장이면 그림을 보고 고르기 어려움

- `app/src/renderer/todo/todo.css:29`, `app/src/renderer/todo/todo.css:34`, `app/src/renderer/todo/todo.css:42`, `app/src/renderer/todo/todo.css:51`, `app/src/renderer/ui/layout.css:28`, `app/src/renderer/assets/maker/progress/MakerImage.tsx:44`

1100px 이하에서는 후보 세 장을 한 열에 쌓으면서 무대는 스크롤하지 않고, 각 후보의 그림 영역은 높이 0까지 줄어들 수 있습니다. 후보별 미리보기 검사 문구 세 단락을 넣은 1100×800 격리 화면에서 그림 영역의 실제 내용 높이는 약 23px이었습니다. 검사 문구가 더 길면 더 줄어듭니다. 그림은 이 공간에 맞춰 축소되므로 실루엣과 차이를 확인하기 어렵습니다. 세 후보는 정상 제작 절차에서 나오는 수입니다(`tools/make/steps/01-design.md:9`).

이 수치는 대상 커밋의 CSS와 후보 구조를 사용한 격리 화면의 측정값이며, 실제 Electron 데이터로 재현한 수치는 아닙니다. 구현 보고도 후보 화면을 실제 데이터로 보지 못했다고 적고 있습니다. 1100×800에서 세 후보와 검사 문구가 있는 경우 그림을 볼 수 있는지 검증이 필요합니다.

### [P2] 관절을 고칠 수 있을 때 빈 이유의 R이 입력 칸으로 이동하지 않음

- `app/src/renderer/assets/maker/Progress.tsx:205`, `app/src/renderer/assets/maker/Progress.tsx:214`, `app/src/renderer/assets/maker/Progress.tsx:255`, `app/src/renderer/assets/maker/progress/RedoRequest.tsx:33`

관절 단계가 확인 중이거나 다시 열려 `canFix`인 상태에서 이유가 비어 있을 때 R을 누르면 고정된 다시 요청 칸은 보이지만 입력 칸에 포커스가 가지 않습니다. `fixInRequest`가 참이면 `focusTarget.field`를 `null`로 정하기 때문입니다. 사용자가 이어서 이유를 입력하려 해도 칸 밖에 남습니다. 이 예외는 이전 코드에도 있었지만, U1 보고의 “이유가 비면 그 칸으로 커서”와 달라진 배치에서는 고쳐졌는지 확인해야 합니다. 새 R 테스트는 고칠 수 없는 디자인 실패 상태만 사용합니다.

### [P2] 재생 중 프레임의 밝은 테두리가 옆 패널의 고른 프레임과 다름

- `app/src/renderer/assets/AnimationPanel.tsx:363`, `app/src/renderer/assets/AnimationPanel.tsx:400`, `app/src/renderer/assets/AnimationPanel.tsx:445`, `app/src/renderer/assets/animation.css:37`

1번 프레임을 고른 뒤 재생하면 옆 패널은 1번의 차이점을 유지하지만, 밝은 테두리와 `aria-pressed`는 재생 중인 프레임을 따라 2번, 3번으로 이동합니다. 사용자는 밝게 표시된 프레임의 차이점을 보고 있다고 오해할 수 있습니다. 보고서에서 정한 “고른 칸은 밝은 테두리”와도 다릅니다. 기존 에셋 화면에서도 쓰는 `ClipFrames`이므로 할 일 화면을 고칠 때 기존 화면의 재생 표시도 함께 확인해야 합니다.

### [P2] 할 일 도움말에서 전체 가이드가 현재 작업이 아닌 시작 주제로 열림

- `app/src/renderer/todo/TodoTab.tsx:57`, `app/src/renderer/todo/TodoTab.tsx:117`, `app/src/renderer/todo/TodoTab.tsx:223`, `app/src/renderer/assets/maker/Progress.tsx:300`, `app/src/renderer/assets/AnimationPanel.tsx:261`, `app/src/renderer/ui/help.tsx:55`

할 일 목록이 `start` 도움말을 먼저 등록하고, 로딩 후 제작 화면은 `make`, 애니메이션 화면은 `motion`을 추가로 등록합니다. 도움말 내용은 합치지만 전체 가이드의 주제는 첫 등록의 `start`를 사용합니다. 따라서 제작이나 동작을 확인하며 `?`에서 전체 가이드를 열어도 해당 주제가 아니라 시작 항목이 열립니다. 이는 가이드 창의 배치가 아니라 현재 화면에 맞는 주제 연결 문제입니다.

### [P2] 후보 선택 화면에 흰 채움 버튼이 여러 개이고 머리에는 없음

- `app/src/renderer/assets/maker/progress/CandidateReview.tsx:22`, `app/src/renderer/assets/maker/progress/CandidateReview.tsx:29`, `app/src/renderer/assets/maker/Progress.tsx:314`, `app/src/renderer/styles.css:305`

디자인 후보가 둘 이상이고 선택을 기다리는 상태에서는 각 후보의 진행 버튼이 모두 흰 채움이고 화면 머리에는 주 버튼이 없습니다. 지시서의 흰 채움 하나와 머리 오른쪽 끝이라는 목표를 충족하지 못합니다. 후보별 버튼과 숫자키로 선택·저장하는 기능은 유지하면서 표현을 조정해야 합니다.

### [P2] 할 일 목록과 옆 패널이 각각 스크롤됨

- `app/src/renderer/todo/todo.css:2`, `app/src/renderer/ui/layout.css:48`, `app/src/renderer/assets/maker/Progress.tsx:388`

1440×928에서 할 일이 많아 목록이 길고 동시에 옆 패널의 `자세히`를 펼치거나 내용이 길면 두 영역이 각각 스크롤됩니다. 지시서는 이 크기에서 스크롤 영역을 최대 하나로 정했습니다. 구현 보고도 목록이 길 때 둘이 됨을 밝혔고 아트보드의 별도 목록 칸을 근거로 들었습니다. 현재 구현이 명시된 목표와 충돌하므로 그 배치를 유지할지 결정이 필요합니다.

### [P3] 애니메이션 R은 이유가 있어도 전송하지 않음

- `app/src/renderer/assets/AnimationPanel.tsx:246`, `app/src/renderer/assets/AnimationPanel.tsx:251`, `app/src/renderer/assets/AnimationPanel.tsx:288`

애니메이션에서 이유를 적고 입력 칸 밖으로 포커스를 옮긴 뒤 R을 누르면 재요청을 보내지 않고 다시 입력 칸에 포커스합니다. 버튼에는 `다시 요청 R`이라고 표시됩니다. 이는 `640032c`의 애니메이션 R 동작을 보존한 것이지만, U1 제작 확인의 “이유가 있으면 R로 전송”과 같은 화면 안에서 다릅니다. 두 동작을 의도적으로 다르게 둘지 정하고 표시와 테스트에 반영해야 합니다.

### [P3] 새 할 일 애니메이션 확정 조건을 통합 테스트하지 않음

- `app/src/renderer/assets/AnimationPanel.tsx:246`, `app/src/renderer/assets/AnimationPanel.tsx:278`, `app/tests/e2e/todo.spec.ts:318`, `app/tests/e2e/animation.spec.ts:97`

코드상 `게임에 넣기` 버튼과 Enter는 모두 `confirmed`를 포함한 `canPublish`를 요구하므로, `재생·정지하며 확인함`을 체크하지 않은 상태에서는 실행되지 않습니다. 그러나 할 일 애니메이션 테스트는 실행 전 상태까지만 확인하고, 기존 애니메이션 테스트의 체크박스 검사는 에셋 화면에서 실행합니다. 새 할 일 화면에서 체크 전 버튼과 Enter가 등록하지 않는지, 체크 후 각각 등록할 수 있는지 확인하는 테스트가 필요합니다.

## 재고침 및 나머지 확인

- U0 재리뷰의 가로 넘침 검사는 목록 스크롤 영역뿐 아니라 바깥 목록까지 다시 확인합니다(`app/tests/e2e/maker-management.spec.ts:102`). 키보드로 도움말을 연 직후 Esc도 닫도록 고쳤고 그 경로의 테스트를 추가했습니다(`app/tests/e2e/todo.spec.ts:203`).
- 이유를 적은 뒤 도움말 **안**에서 R을 눌러도 결정이 저장되지 않는 테스트가 추가됐습니다(`app/tests/e2e/todo.spec.ts:190`). 다만 도움말을 연 직후 `?`에 포커스가 남은 경로는 첫 번째 발견 사항처럼 별도 문제입니다. 전부 비활성인 더 보기 메뉴는 메뉴 자체에 포커스를 주므로 Esc와 키 전파 차단이 가능해졌습니다(`app/src/renderer/ui/ScreenHeader.tsx:53`). 이 경우를 직접 확인하는 새 테스트는 찾지 못했습니다.
- 제작 확인의 일반적인 R 흐름은 빈 이유에서 입력 칸으로 이동하고, 이유를 적고 입력 칸에서 나온 뒤 R을 누르면 이전의 열린 요청과 같은 `makerRedo`를 호출합니다. 새 테스트는 실제 결정 기록의 단계·종류·이유를 확인합니다(`app/tests/e2e/todo.spec.ts:267`). 관절의 예외와 애니메이션의 차이는 위에 적었습니다.
- 공용 부품의 `foot`, `quiet`, `inline`, `tabs` 사용을 대조한 범위에서는 에셋 한 장 제작 화면의 기존 기본 배치를 바꾸는 변경을 찾지 못했습니다. 실행 화면 전체를 검증한 결과는 아닙니다.
- `todo.spec.ts`에서 다시 요청 영역이 없다는 단언과 닫기 버튼 클릭은 삭제됐습니다. U1에서 해당 영역을 항상 표시하고 닫기 버튼을 없앤 변경에 따른 것이며, 삭제만으로 실패를 감추려 했다는 근거는 찾지 못했습니다. 제목과 상태를 나눈 단언과 저장 결과 검사는 남아 있습니다. 다만 위에 적은 도움말·애니메이션 경로는 테스트 공백이 있습니다.
- 변경분에서 새 `any` 타입은 찾지 못했습니다. `git diff --check 640032c 5f7c2a2`는 통과했습니다. Electron E2E는 픽스처와 결과물을 쓰므로 읽기 전용 리뷰에서 재실행하지 않았습니다.
