# U2 고침 리뷰

대상은 `dcc6cf3..debdf8a`이며 줄 번호는 `debdf8a` 기준입니다. 아래 사항은 코드와 테스트를 대조한 결과입니다.

## 발견 사항

### [P1] 편집기를 닫으면 포커스가 사라져 다음 Enter로 제작 결과를 확정할 수 있음

- `app/src/renderer/assets/home/DetailSettings.tsx:108`, `app/src/renderer/assets/home/DetailSettings.tsx:133`, `app/src/renderer/assets/maker/Progress.tsx:263`, `app/src/renderer/ui/decisionKeys.ts:13`

확정할 수 있는 캐릭터 제작 결과에서 `에셋 관리 → 뼈대 고치기`를 열고 편집기 안의 닫기 버튼에 포커스를 둔 뒤 Enter로 닫으면, 버튼이 사라지면서 포커스가 문서 본문으로 떨어집니다. 이 상태의 다음 Enter는 `Progress`의 전역 단축키가 받아 결과를 확정합니다. 마지막 확인 단계에서는 `확정하고 게임에 넣기` 버튼을 누른 것처럼 확정과 게임 등록을 요청합니다. 편집기 안에서 Esc로 닫을 때도 같은 포커스 손실이 생깁니다.

이전 떠 있는 창은 닫힐 때 포커스를 연 버튼으로 돌려줬지만(`app/src/renderer/ui/FloatingPanel.tsx:114`), 새 옆 패널 편집기는 복원하지 않습니다. 또한 키보드로 편집기를 연 직후에는 포커스가 편집기 밖에 남아 Esc가 편집기의 핸들러에 도달하지 않습니다. 열린 직후와 닫힌 직후의 포커스, 닫은 다음 Enter가 결정을 저장하지 않는지 검사가 필요합니다.

### [P2] 열린 편집기를 도움말 뒤에서 다시 요청하면 편집기가 나타나지 않음

- `app/src/renderer/assets/home/AssetPage.tsx:79`, `app/src/renderer/assets/home/DetailSettings.tsx:70`, `app/src/renderer/assets/home/DetailSettings.tsx:107`, `app/src/renderer/ui/SidePanel.tsx:19`, `app/src/renderer/ui/SidePanel.tsx:50`

`뼈대 고치기`를 열고 `?`를 눌러 도움말로 바꾼 다음, 편집기를 닫지 않은 상태에서 머리의 `에셋 관리 → 뼈대 고치기`를 다시 누르면 도움말이 그대로이고 뼈대 편집기는 보이지 않습니다. 도움말을 닫는 `take()`는 `open`이 처음 `true`가 될 때만 실행됩니다. 두 번째 요청은 `openTo`만 바꾸므로 `take()`가 다시 실행되지 않습니다. 새 테스트는 도움말을 열기 전에 편집기가 닫힌 경우만 확인합니다(`app/tests/e2e/maker.spec.ts:941`).

### [P2] 도움말이나 편집기가 열린 채 실행에 실패하면 오류가 가려짐

- `app/src/renderer/assets/maker/Progress.tsx:354`, `app/src/renderer/assets/maker/Progress.tsx:399`, `app/src/renderer/assets/AnimationPanel.tsx:294`, `app/src/renderer/assets/AnimationPanel.tsx:296`, `app/src/renderer/ui/SidePanel.tsx:49`

`?`를 연 채 머리의 `실행`을 누르고 설정한 에이전트 경로가 없거나 IPC 호출이 실패하면 실행은 시작되지 않지만 실패 이유도 보이지 않습니다. 실행 버튼은 항상 보이는 머리로 옮겨졌고 오류는 도움말이나 편집기가 열리면 숨겨지는 옆 패널 본문에 남아 있기 때문입니다. 동작 제작의 실행 실패 안내도 같은 위치에 있습니다. 기존 에이전트 실행 테스트는 도움말을 닫은 상태의 오류만 확인합니다(`app/tests/e2e/agent-runner.spec.ts:208`).

### [P3] 검토 메모 단언이 부모의 CSS 숨김을 놓침

- `app/tests/e2e/maker.spec.ts:326`

메모 자체의 `display`와 조상의 `hidden` 속성을 검사하므로, 메모가 삭제되거나 `hidden`으로 가려진 경우는 잡습니다. 다만 조상에 `display: none`을 주거나 `visibility: hidden`으로 숨기면 현재 단언은 통과할 수 있습니다. 기존 높이 단언은 이런 숨김을 놓치지 않았으므로 실제로 보이는지 확인하는 단언이 필요합니다.

## 이전 항목 확인

- 이름 변경·삭제 모달은 옆 패널 밖으로 옮겨져 도움말이 열려도 나타납니다. 닫힌 상태에서 도움말을 연 뒤 뼈대 편집기를 여는 경우도 새 테스트가 확인합니다. 편집기가 이미 열린 경우는 위 P2에 적었습니다.
- 부위 보기 버튼은 세 개와 나머지 메뉴로 나뉩니다. 1100×800에서 버튼이 가려지는지 확인하고 메뉴의 항목과 선택한 보기의 이름도 검사합니다. 메뉴에서 이름이 긴 보기를 선택하면 버튼의 너비가 바뀔 수 있지만, 선택 후 버튼이 가려지는지는 1100px에서 다시 검사하지 않습니다.
- 에이전트 실행 차례에는 머리 오른쪽 끝에 `실행`이 나옵니다. 실행 중과 대기 중에는 머리의 실행을 감추고 기존 실행 상태와 대기 취소 분기를 유지합니다. 실패 안내의 가시성 문제는 위 P2에 적었습니다.
- 자세히 정하기는 옆 패널로 이동했고, 일괄 생성 결과의 각 줄은 입력 폼 아래로 옮겨졌습니다. 옆 패널에는 건수만 남아 생성 결과가 본문과 옆 패널에 중복 표시되며 양쪽 모두 스크롤되던 원인이 없어졌습니다. 새 스크롤 테스트는 성공·대기 결과를 검사하며 중복 이름으로 실패한 수십 건은 직접 만들지 않습니다.
- 무대와 그림의 상단·하단을 창 및 무대 경계와 비교하는 단언이 추가되어 이전 높이 검사 누락을 다룹니다. 보기 메뉴의 화살표·Esc·포커스 복원은 공통 `MoreMenu` 구현에 있으나 새 보기 메뉴에 대한 키보드 테스트는 없습니다.
- 변경분에 새 `any` 타입은 없고 `git diff --check dcc6cf3 debdf8a`는 통과했습니다. Electron E2E는 실행하지 않았습니다.
