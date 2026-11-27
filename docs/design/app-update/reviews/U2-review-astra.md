P1 0건, P2 3건, P3 3건

### P2 · 일부 후보만 떨어지면 그 그림과 이유가 보이지 않습니다

**재현** — 견본 세 장 중 한 장이 투명도 검사에 떨어지고 두 장이 선택 목록에 오르면 `01-design`은 `needs_review`가 됩니다. 앱은 단계 전체가 `failed`일 때만 탈락 후보를 찾으므로 두 장만 보여 줍니다. 반대로 단계가 다른 이유로 실패하면 미리보기 파일이 있다는 사실만으로 검사를 통과한 그림에도 ‘검사에 떨어짐’을 붙입니다. 현재 단위 테스트는 `needs_review`에서 탈락 목록이 비어야 한다고 단언합니다. [usecases.ts:663](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/maker/usecases.ts:663) · [Progress.tsx:161](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/Progress.tsx:161) · [maker-usecases.test.ts:556](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/unit/maker-usecases.test.ts:556)

**고칠 방향** — 선택 목록에서 빠진 그림의 미리보기와 후보별 검사 기록을 확인해 실패가 기록된 그림을 함께 표시하세요. 선택 버튼과 숫자키는 기존 선택 목록에만 연결하고, 통과·탈락 후보가 섞인 경우를 테스트하세요.

### P2 · 색 값 하나가 잘못되면 제작 기록 전체를 읽지 못합니다

**재현** — 정상 `status.json`의 검사 하나에 `"issues":[{"tile":4,"color":"brown"}]`을 추가했습니다. 파서는 `#rrggbb` 형식이 아닌 색 하나 때문에 `steps` 전체를 거부했습니다. 앱은 빈 작업 상태를 만들고 ‘다시 요청’도 잠급니다. 같은 값을 후보 미리보기에 넣으면 파서가 `null`을 반환해, 정상적으로 기록된 `problems`의 실패 이유까지 화면에서 사라집니다. [files.ts:399](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/shared/maker/files.ts:399) · [files.ts:632](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/shared/maker/files.ts:632) · [usecases.ts:578](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/maker/usecases.ts:578)

**고칠 방향** — 선택 필드인 `candidate`와 `issues`에서 잘못된 값만 제외하세요. 기존 `ok`, `detail`, `problems`와 유효한 타일 정보는 보존하고, 화면에서 원래 실패 이유를 읽고 다시 요청할 수 있는지 검증하세요.

### P2 · 특정 검사 이름에서 후보 화면 렌더링이 중단됩니다

**재현** — 후보 미리보기에 `id`가 `"__proto__"`이고 `issues`에 타일 하나가 있는 실패 검사를 넣었습니다. 파서는 이를 받아들였지만 `checkLabel`이 이름표 객체에서 상속된 객체를 반환했습니다. 실제 `CandidateNote`를 렌더링하자 React가 `Objects are not valid as a React child` 오류를 냈습니다. [ReviewNotes.tsx:58](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/ReviewNotes.tsx:58) · [helpers.ts:256](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/helpers.ts:256)

**고칠 방향** — `Object.hasOwn`으로 직접 등록된 검사 이름만 조회하고, 나머지는 입력 문자열이나 ‘기타 검사’로 표시하세요. 파싱부터 후보 렌더링까지 통과하는 테스트가 필요합니다.

### P3 · ‘디자인 자세히’에서 어느 후보의 검사인지 구별할 수 없습니다

**재현** — 구현 A의 형식대로 두 후보의 `alpha` 검사를 한 단계에 넣고 ‘자세히’를 엽니다. 한 줄은 ‘통과’, 다른 줄은 ‘안 맞음’이어도 어느 후보의 결과인지 표시되지 않습니다. 두 줄의 React 키도 `alpha`로 같습니다. [StepDetails.tsx:18](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/progress/StepDetails.tsx:18)

**고칠 방향** — `candidate`가 있으면 후보 이름을 표시하고 후보 경로와 검사 ID를 행의 키로 쓰세요. `candidate`가 없는 예전 기록은 기존처럼 표시할 수 있습니다.

### P3 · 타일셋의 완전히 빈 칸도 ‘반투명’으로 표시합니다

**재현** — 타일셋 견본의 불투명해야 할 면에 완전히 투명한 칸을 두면 `alpha` 검사가 실패합니다. ‘자세히’는 이 검사를 ‘투명 칸’으로 표시하지만, 새로 추가한 후보 설명은 에셋 종류를 전달하지 않아 ‘반투명에 걸린 곳’이라고 표시합니다. 새 단위 테스트도 이 잘못된 문구를 기대합니다. [ReviewNotes.tsx:58](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/ReviewNotes.tsx:58) · [helpers.ts:254](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/helpers.ts:254) · [maker-review-screens.test.ts:157](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/unit/maker-review-screens.test.ts:157)

**고칠 방향** — 후보와 마무리 화면에서 `checkLabel`에 에셋 종류를 전달하고, 같은 검사가 두 화면에서 같은 이름으로 나오는지 확인하세요.

### P3 · 타일 설명이 줄바꿈되면 아래 조작부가 움직입니다

**재현 조건** — 좁은 창의 ‘타일 모음’에서 정상 타일과 실패 색이 네 개인 타일 사이로 포인터나 키보드 초점을 옮깁니다. 색과 재질 설명이 한 줄을 넘으면 높이 제한이 없는 `<output>`이 늘어나 아래 ‘수정 표시’와 ‘자세히’를 밀어냅니다. 기존 E2E는 호버 뒤 문구만 검사합니다. 이 건은 코드와 CSS에서 확인했으며 창에서 이동 거리를 실측하지는 않았습니다. [TilesetOutput.tsx:102](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/TilesetOutput.tsx:102) · [maker.css:2035](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/maker.css:2035) · [todo.spec.ts:510](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/e2e/todo.spec.ts:510)

**고칠 방향** — 긴 설명을 읽을 수 있게 유지하면서 설명 영역의 높이를 확보하세요. 최소 창 너비에서 두 타일을 오간 뒤 아래 조작부의 세로 좌표가 같은지 E2E로 검증하세요.

## 확인한 동작

- **탈락 후보 선택 차단** — 전부 탈락한 G-069 사례에서는 그림과 실패 이유가 글자로 나오고 선택 버튼이 없습니다. 단위 테스트는 숫자 `1`을 눌러도 선택 함수가 호출되지 않음을 확인합니다. 메인 프로세스에서도 선택 목록 밖 경로를 거부합니다. [maker-review-screens.test.ts:251](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/tests/unit/maker-review-screens.test.ts:251) · [job.ts:245](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/shared/maker/job.ts:245)
- **예전 검사와 새 검사** — 새 필드가 없는 상태 파일을 읽고, 기존 `detail`과 ‘안 맞음’이 렌더링되는 것을 확인했습니다. 새 형식에서는 `#35302f`, ‘아래 재질로 읽힘’, ‘타일 5’가 함께 나왔습니다.
- **막힘 표시** — C는 `blockedReason`이 없는 정상 실행에 ‘막힘’을 붙이지 않습니다. 다만 U2 캡처에 사용한 **B 커밋 `669ee1b`**는 명령 거부 뒤 같은 실행이 다음 단계에 들어가도 이전 사유를 반환할 수 있습니다. 리뷰 중 B 작업 트리에는 거부 이후의 단계 진행을 감지하는 수정과 회귀 테스트가 추가돼 있었습니다. 그 수정과 C를 합친 E2E는 미검증입니다. [TodoTab.tsx:62](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/todo/TodoTab.tsx:62) · [B의 agentTarget.ts:71](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/maker/agentTarget.ts:71)
- **범위와 검증** — `shared/contracts/maker.ts`의 `rejected`는 선택 필드이고 `shared/todo.ts`는 B와 일치합니다. 범위 밖 변경에서 발견한 동작 문제는 위의 후보 분류와 검사 파싱 두 건입니다. 세 커밋에 새 TypeScript `any`는 없습니다. 타입 검사와 관련 단위 테스트 **146개가 통과**했습니다. 파일을 생성하는 Electron E2E는 재실행하지 않고 테스트 본문과 전후 캡처 세 쌍을 확인했습니다. 파일은 수정하지 않았습니다.