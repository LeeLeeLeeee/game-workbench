# U2 리뷰

대상 코드는 `a38dace..dcc6cf3`이며, 아래 코드와 테스트의 줄 번호는 `dcc6cf3` 기준입니다. 설계 결정은 현재 작업본 `docs/design/ux-redesign/impl-plan.md`를 기준으로 봤습니다. U2 결정 두 항목은 대상 커밋에는 없고 현재 문서 작업본에 있어, 이 결정과 대상 커밋의 차이를 별도로 기록했습니다.

## 발견 사항

### [P1] 도움말을 연 채 이름 변경이나 삭제를 누르면 보이지 않는 모달이 화면을 막음

- `app/src/renderer/assets/home/AssetPage.tsx:77`, `app/src/renderer/assets/home/AssetPage.tsx:89`, `app/src/renderer/assets/maker/MakerActions.tsx:52`, `app/src/renderer/ui/SidePanel.tsx:17`

에셋 한 장 화면에서 `?`를 연 채 `에셋 관리`의 `이름 변경`이나 `삭제`를 누르면 대화상자가 보이지 않고 화면의 다른 버튼도 눌리지 않습니다. 관리 메뉴는 화면 머리에 있지만 대화상자는 도움말을 열 때 숨기는 옆 패널 본문 안에 있습니다. `showModal()`은 숨겨진 대화상자도 모달로 열어 다른 입력을 막습니다. Esc를 누르면 모달이 닫혀 복구되지만, 대화상자가 보이지 않아 사용자가 닫을 방법을 알기 어렵습니다. 같은 상태에서 `뼈대 고치기`를 누르면 편집 창이 숨겨진 옆 패널 안에 열려 보이지 않습니다.

대상 CSS와 같은 숨김 구조를 별도 Chromium 문서에 구성해 확인했습니다. 숨긴 `dialog`에 `showModal()`을 호출하면 크기가 0인데도 모달 상태가 되고 바깥에 포커스를 옮길 수 없었으며, Esc로 닫혔습니다. Electron 앱을 직접 실행한 재현은 아닙니다.

### [P2] 부위 확인 그림이 많으면 보기 버튼이 무대에 가려져 눌리지 않음

- `app/src/renderer/assets/maker/progress/PartsReview.tsx:40`, `app/src/renderer/assets/maker/Progress.tsx:359`, `app/src/renderer/assets/maker/maker.css:1389`, `app/src/renderer/ui/layout.css:28`, `app/src/renderer/ui/layout.css:39`

레이어 기록이 없는 옛 부위 제작 결과에 합친 그림, 기준 그림, 관절 위치, 부위 하나씩, 겹침 순서, 기본 자세 확인 그림이 함께 있으면 각각 보기 버튼이 생깁니다. 보기 줄은 높이가 40px로 고정됐지만 버튼 묶음은 여러 줄로 줄바꿈합니다. 1100×800에서 같은 CSS와 화면 구조를 따로 구성하자 버튼 묶음이 92px 높이가 되어 위쪽은 화면 머리를 덮고 아래쪽 버튼은 무대에 가려졌습니다. `기본 자세로 돌려 보기` 버튼의 가운데를 가리키면 버튼 대신 무대가 잡혔습니다.

`app/tests/e2e/maker.spec.ts:333`은 버튼이 묶음의 좌우 폭 안에 있는지만 확인하므로 이 겹침을 잡지 못합니다. 위 브라우저 검사는 별도 문서에서 재현한 것이고 Electron 앱은 실행하지 않았습니다.

### [P2] 에이전트를 실행할 차례에 머리의 주 버튼이 없음

- `app/src/renderer/assets/maker/Progress.tsx:119`, `app/src/renderer/assets/maker/Progress.tsx:333`, `app/src/renderer/assets/maker/Progress.tsx:402`, `app/src/renderer/ui/AgentHandoff.tsx:132`

요청을 저장한 뒤 자동 이어서 실행이 꺼져 있거나, 결정을 저장한 뒤 에이전트를 수동으로 이어서 실행해야 할 때 `실행`은 옆 패널의 테두리 버튼으로만 나옵니다. 화면 머리의 주 버튼에는 이 상태에 해당하는 `실행`이 없습니다. 실행 기능은 남아 있지만, 에이전트 실행이 다음 할 일이면 머리 오른쪽 끝에 흰 `실행` 버튼을 두기로 한 U2 결정(`impl-plan.md:20`)과 다릅니다. 대기 중에는 실행 대신 대기 취소를 보여 주는 기존 분기를 유지해야 합니다.

### [P2] 새 에셋의 자세히 정하기가 여전히 오른쪽 열을 덮음

- `app/src/renderer/assets/home/NewAsset.tsx:735`, `app/src/renderer/assets/home/DetailSettings.tsx:108`

새 에셋에서 `자세히 정하기`를 열면 옆 패널 대신 떠 있는 창이 열립니다. 창은 초기 폭이 캐릭터에서 최대 1280px, 다른 종류에서 최대 960px이라 두 열의 입력 칸을 덮습니다. 편집과 저장 기능은 남아 있지만, 오른쪽 열을 가리지 않도록 옆 패널에 열기로 한 U2 결정(`impl-plan.md:21`)이 반영되지 않았습니다. `app/tests/e2e/maker.spec.ts:109`의 종류 변경 보조 함수는 떠 있는 창이 버튼을 가리면 창을 닫고 다시 누르므로 이 배치 차이를 통과시킵니다.

### [P2] 새 에셋 일괄 결과가 길어지면 입력 칸과 옆 패널이 함께 스크롤됨

- `app/src/renderer/assets/home/home.css:45`, `app/src/renderer/ui/layout.css:48`, `app/src/renderer/assets/home/NewAsset.tsx:459`, `app/src/renderer/assets/home/NewAsset.tsx:683`, `app/src/renderer/assets/home/NewAsset.tsx:792`

`여러 개 한꺼번에 만들기`에서 같은 유효한 이름과 설명을 수십 줄 입력하고 시작하면 첫 줄 다음의 중복 줄은 실패 결과를 남기고 입력에도 남습니다. 입력 표는 `.na-form` 안에, 각 줄의 결과는 옆 패널 안에 있어 내용이 창보다 길어지면 1440×928에서도 입력 표와 옆 패널이 각각 독립적으로 스크롤됩니다. 지시서는 스크롤 영역을 하나로 제한하고 할 일 목록에만 예외를 두고 있습니다(`impl-plan.md:9`, `impl-plan.md:17`). 이 사례는 코드의 출력과 스크롤 규칙을 대조해 확인했으며 앱에서 일괄 제작을 실행하지는 않았습니다.

### [P3] 공통 크기 테스트가 검토 메모의 존재를 확인하지 않음

- `app/tests/e2e/maker.spec.ts:324`, `app/src/renderer/ui/layout.css:43`, `app/src/renderer/assets/maker/progress/StageNotes.tsx:49`

`expectCompactReview`가 예전에는 `.mk-review-notes`의 높이를 검사했지만 지금은 항상 높이가 있는 `.read-bar`를 검사합니다. 따라서 검토 메모가 제거되거나 숨겨져도 이 단언은 통과합니다. 그림 아래 상태를 보여 주는 읽는 줄과 옆 패널의 검토 메모를 나누어 확인해야 예전의 보장을 유지합니다. 별도 픽스처에서 검토 의견의 텍스트를 확인하는 검사(`maker.spec.ts:1013`)는 남아 있습니다.

### [P3] 부위 그림 높이 테스트가 화면 위로 넘치는 경우를 놓침

- `app/tests/e2e/maker.spec.ts:1024`

기존 테스트는 무대 높이의 상한을 검사했습니다. 새 테스트는 무대의 아래쪽 좌표와 무대에 대한 이미지 높이만 검사합니다. 예를 들어 800px 창에서 무대가 화면 위쪽으로 200px 넘쳐도 아래쪽이 읽는 줄 위에 있고 이미지가 무대보다 작으면 새 두 단언을 통과할 수 있습니다. `toBeVisible()`도 그림 일부만 보여도 통과하므로 그림과 무대의 윗변이 화면 안에 있는지 확인해야 합니다. 이전의 고정 높이 공식 자체를 유지하라는 뜻은 아닙니다. 새 레이아웃에서도 그림 전체가 창 안에 맞는지를 확인해야 합니다.

## 이전 리뷰 항목과 추가 확인

- `b9a363e`는 후보 검사 경고를 줄마다 배치하고 줄바꿈합니다. `app/tests/e2e/todo.spec.ts:163`은 1100×800에서 두 경고가 화면 안에 온전히 있고 각 요소 안에서도 잘리지 않는지 확인합니다.
- 픽셀 그림 변환에 실패한 뒤 후보를 다시 고를 수 있을 때도 머리에 `멈춤`을 표시합니다. `app/tests/unit/maker-review-screens.test.ts:174`는 상태와 후보 재선택 안내를 함께 단언합니다.
- 기존 에셋 화면의 썸네일 선택 표시는 재생 중인 프레임을 따르도록 돌아갔습니다(`app/src/renderer/assets/AnimationPanel.tsx:450`, `:476`). 할 일 화면의 썸네일은 직접 고른 프레임에 선택 표시를 유지합니다. 기존 에셋 화면에서 재생 중 썸네일 표시가 바뀌는지 직접 확인하는 새 테스트는 찾지 못했습니다.
- `app/tests/e2e/assets.spec.ts:244`는 동작 확인 입력 칸을 옆 패널에서 찾고 패널 폭을 1440×928에서 360px, 1100×800에서 300px로 단언합니다. 좁은 창에서 입력 칸도 260px보다 넓은지 확인합니다.
- 뼈대 고치기, 이름 변경, 삭제, 파일 위치 열기, Aseprite 열기는 코드에 남아 있습니다. 제작 기준 편집과 실행, 직접 실행하기, 작업 지시 복사, 대기도 남아 있습니다. 이 중 이름 변경·삭제·뼈대 고치기를 도움말과 함께 쓸 때의 문제는 위 P1에 적었습니다.
- 여섯 에셋 종류의 `만들기 시작` 활성화는 기존 `valid`, 팔레트 색 수, 잠금 상태, 뼈대 검사식을 그대로 사용합니다(`app/src/renderer/assets/home/NewAsset.tsx:560`, `:602`). 이번 변경은 상태 줄의 안내 문구와 배치에 관한 것입니다.
- 확정 버튼 이름에서 `(Enter)`를 뺀 E2E 선택자 변경은 같은 버튼을 찾고 클릭하는 단언을 유지합니다. 단축키 표시는 접근성 속성으로 남고, 별도의 할 일 키보드 테스트도 있습니다. 테스트 변경 중 약해진 크기 단언은 위 P3 두 항목에 적었습니다.
- 변경된 앱 코드에서 새 `any` 타입은 찾지 못했고 `git diff --check a38dace dcc6cf3`는 통과했습니다. Electron E2E는 픽스처와 결과물을 쓰므로 실행하지 않았습니다.
