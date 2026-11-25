# U0 공통 뼈대 리뷰 — 0f8fbb8

검토 범위: `main...0f8fbb8`. 아래 줄 번호는 커밋 `0f8fbb8` 기준입니다.

## 발견 사항

### [P1] 도움말을 닫은 다음 Enter가 확정을 실행할 수 있음

- `app/src/renderer/ui/help.tsx:64`, `app/src/renderer/ui/SidePanel.tsx:34`, `app/src/renderer/assets/maker/Progress.tsx:249`, `app/src/renderer/skills/RefinePanel.tsx:143`

할 일의 제작 확인이나 스킬 제안 확인에서 `?`를 열고, 키보드로 `도움말 닫기`에 포커스한 뒤 Enter를 누르면 그 버튼이 제거됩니다. 포커스를 돌려주는 코드가 없어 포커스는 본문으로 빠집니다. 이 상태에서 Enter를 한 번 더 누르면, 버튼에 포커스했던 사용자의 의도와 달리 화면의 전역 단축키가 실행됩니다. 제작 단계가 확정 가능하면 `makerConfirm`이 호출되고, 스킬 제안이 확정 가능하면 채택과 스킬 파일 반영까지 진행될 수 있습니다. 기존 전체 가이드의 `FloatingPanel`은 닫힐 때 포커스가 사라졌으면 연 버튼으로 돌려줍니다(`app/src/renderer/ui/FloatingPanel.tsx:112`). 도움말을 닫을 때도 포커스를 복원하고, 확정 가능한 픽스처에서 연속 Enter를 검사해야 합니다.

### [P2] 도움말 안에서 입력한 단축키가 뒤 화면의 선택·요청을 실행함

- `app/src/renderer/ui/help.tsx:61`, `app/src/renderer/ui/decisionKeys.ts:8`, `app/src/renderer/assets/maker/Progress.tsx:241`

제작 후보를 고를 수 있는 화면에서 도움말의 버튼에 포커스를 둔 채 `1`을 누르면 키가 전역 핸들러까지 전달되어 첫 후보가 바로 저장됩니다. `R`도 뒤 화면으로 전달되어 다시 요청을 열거나, 요청이 이미 열려 있고 이유가 입력되어 있으면 다시 요청을 보냅니다. 기존 전체 가이드는 내부 키를 `isolateKeys`로 차단합니다(`app/src/renderer/guide/GuideDialog.tsx:172`). 새 도움말에는 그 경계가 없고, 도움말 내부에서 Esc로 닫는 동작도 없습니다. 뒤 화면에 포커스한 경우의 기존 단축키는 유지하면서 도움말 안의 키를 분리해야 합니다.

### [P2] 도움말만 열려 있으면 AI가 시도를 보여 주거나 창을 캡처할 때 도움말을 닫지 않음

- `app/src/renderer/App.tsx:154`, `app/src/renderer/control/appControl.ts:94`, `app/src/renderer/control/appControl.ts:146`

`closeGuide` 자체는 전체 가이드와 도움말을 모두 닫지만, 호출자는 `.floating-panel.guide`가 열려 있을 때만 이를 호출합니다. `?` 도움말만 열린 상태에서 `open_attempt` 또는 `capture_attempt`의 `area: window`를 실행하면 성공 응답은 오지만 도움말이 남아 시도 화면의 폭을 차지합니다. 전체 가이드도 함께 열린 경우에는 둘 다 닫힙니다. 실제 커밋의 제어 코드를 메모리 내 스텁으로 실행해 각각 호출 여부를 확인했습니다. 기존 MCP E2E는 전체 가이드를 연 경우만 다루므로 도움말만 열린 경우도 필요합니다.

### [P2] 전체 가이드가 이미 열려 있으면 다른 화면의 주제로 이동하지 않음

- `app/src/renderer/App.tsx:165`, `app/src/renderer/App.tsx:225`, `app/src/renderer/guide/GuideDialog.tsx:91`

에셋 목록의 도움말에서 전체 가이드를 열면 `그림 만들기`가 나옵니다. 가이드를 옆으로 옮겨 둔 채 스킬·이펙트로 이동하고 도움말의 `전체 가이드 열기`를 다시 누르면 `이펙트와 스킬`로 바뀌어야 하지만 이전 주제가 남습니다. `GuideDialog`는 처음 마운트할 때만 `topic` 속성을 내부 상태로 복사하며, 이미 열린 상태에서 속성이 바뀌어도 그 상태를 갱신하지 않습니다.

### [P2] 전체 가이드가 떠 있는 창으로 남아 스크롤 목표를 넘음

- `app/src/renderer/App.tsx:225`, `app/src/renderer/guide/GuideDialog.tsx:172`, `docs/design/ux-redesign/design-notes.md:99`, `docs/design/ux-redesign/impl-plan.md:9`

지시서는 진단 09의 사용자 가이드를 옆 패널로 옮기고 고친 화면의 스크롤 영역을 최대 하나로 제한합니다. 현재는 도움말에서 전체 가이드를 열면 기존 `FloatingPanel`이 뜹니다. 구현 보고의 1440×928 실측에서도 에셋 목록 위 전체 가이드는 스크롤 영역이 2개입니다. 구현 보고에서 이 차이를 명시했지만, 보고된 이유만으로 지시서가 변경된 것은 아닙니다.

### [P2] 에셋 목록의 상태 테두리가 선택 표시와 충돌함

- `app/src/renderer/assets/home/home.css:20`, `app/src/renderer/assets/home/AssetsHome.tsx:178`, `docs/design/ux-redesign/impl-plan.md:36`

U0에서 바꾼 에셋 목록에 기존 스타일이 남아 있어, 선택하지 않은 `내 차례` 카드는 흰 테두리, 멈춘 카드는 점선 테두리로 표시됩니다. 지시서는 상태를 테두리·줄무늬로 말하지 않으며 밝은 테두리는 고른 것의 표시로 정합니다. 상태 글자는 카드에 이미 있으므로 이 테두리는 선택 여부를 오해하게 합니다. 구현 보고에도 남은 문제로 적혀 있습니다.

### [P3] 새 더 보기 메뉴의 키보드 포커스가 빠짐

- `app/src/renderer/ui/ScreenHeader.tsx:49`

`MoreMenu`는 `menu`와 `menuitem` 역할을 쓰지만 열 때 항목으로 포커스를 옮기거나 방향키로 항목을 이동하는 처리가 없습니다. Tab으로 항목에 들어간 뒤 Esc를 누르면 항목이 제거되고 포커스도 더 보기 버튼으로 돌아오지 않습니다. U0에서는 아직 이 부품을 쓰는 화면이 없으므로, U1에서 관리 버튼을 옮기기 전에 키보드 동작을 갖춰야 합니다.

## 확인한 범위

- `gameName` 제거는 두 목록 머리의 게임 이름 표시와 속성 전달에 한정됩니다. 게임 이름은 상단 게임 선택에 남고, `gameId`와 이동 경로는 유지됩니다.
- `SidePanel`은 도움말이 열려도 기존 본문을 언마운트하지 않고 `hidden`으로 감춥니다. 닫으면 본문과 입력 상태가 유지되는 구조입니다. 이 부품은 U0에서 아직 사용처가 없어 실제 화면에서는 검증하지 못했습니다.
- 변경된 테스트에서 기존 행동을 확인하는 단언을 삭제한 흔적은 찾지 못했습니다. E2E는 가이드에 접근하는 단계를 바꾸고 기존 단언을 유지합니다. TypeScript 변경분에 새 `any`도 없습니다.
- 구현자가 보고한 두 목록의 1100px 캡처는 높이가 928px입니다. 지시서의 1100×800 배치는 이 캡처로 확인할 수 없습니다. 테스트와 화면 캡처는 리뷰에서 별도로 재실행하지 않았습니다.
