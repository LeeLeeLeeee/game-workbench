P1 0건, P2 4건, P3 2건

### P2 1. 새로 갈라 만든 입력을 검사하기 전에 다른 입력의 실패가 열립니다

**파일·줄** [GymItemPage.tsx:197](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/gym/GymItemPage.tsx:197) · [InputCard.tsx:115](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/gym/item/InputCard.tsx:115) · [view.ts:328](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/gym/view.ts:328)

**재현 순서** 입력 A에 실패 기록을 만든 뒤, A의 입력 표에서 ‘여기서 갈라 새 기록’으로 B를 만듭니다. 앱은 B의 편집기를 열면서 동시에 결과 탭으로 전환하고 선택한 실행 ID를 지웁니다. 실행 ID가 없으면 장면의 첫 실패를 보여 주므로, 아직 검사하지 않은 B를 만든 직후 A의 실패가 뜹니다.

**고칠 방향** 입력 표에서 기록을 갈랐을 때는 B의 편집기를 유지합니다. 왼쪽 결과 목록에서 B를 눌렀을 때만 B의 이름으로 결과를 조회해 ‘이 입력의 검사 결과가 아직 없습니다’를 표시합니다.

### P2 2. 결과를 고르지 않아도 다른 입력의 실패가 버그 메모 요청에 붙습니다

**파일·줄** [GymItemPage.tsx:227](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/gym/GymItemPage.tsx:227) · [LogicRequest.tsx:47](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/gym/item/LogicRequest.tsx:47)

**재현 순서** A만 실패한 장면을 엽니다. 결과를 선택하지 않은 채 입력 탭에서 B 행의 ‘버그 메모’를 눌러 메모를 저장하고 에이전트에게 맡깁니다. `input.json`의 `logic.bug`는 B를 가리키지만 `logic.run`에는 장면을 열 때 기본값으로 잡힌 A의 실패가 들어갑니다.

**고칠 방향** 화면에 기본으로 보여 주는 실행과 요청에 첨부할 실행을 따로 관리합니다. 사용자가 결과를 골랐거나 시도 저장에서 실패가 재현됐을 때 첨부할 실행 ID를 설정하면, 사용자가 직접 고른 메모와 실패는 함께 보낼 수 있습니다.

### P2 3. ‘다시 요청’에서 첫 요청에 첨부한 실패 근거가 사라집니다

**파일·줄** [experiments.ts:355](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/gym/experiments.ts:355) · [RefinePanel.tsx:173](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/skills/RefinePanel.tsx:173)

**재현 순서** 실패 실행을 골라 맡긴 뒤, 할 일에서 더 고칠 점을 적고 ‘다시 요청’을 누릅니다. 첫 시도 `a1`에는 실행 ID가 있지만 두 번째 시도 `a2`의 `input.json`에는 `logic.run`이 없고, `request.md`에서도 실행 ID가 빠집니다. 에이전트는 두 번째 요청만 읽어서는 어느 입력의 몇 번째 프레임을 고쳐야 하는지 알 수 없습니다.

**고칠 방향** 새 실행을 지정하지 않은 재요청은 해시 검증을 통과한 이전 시도의 `logic.run`을 이어받습니다. 옛 시도에 이 필드가 없으면 새 요청에서도 생략합니다.

### P2 4. 실행 오류와 실패 판정이 함께 기록되면 비교 표가 사라집니다

**파일·줄** [store.ts:253](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/gym/store.ts:253) · [runner.ts:93](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/gym/runner.ts:93) · [ResultCard.tsx:72](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/gym/item/ResultCard.tsx:72)

**재현 순서** Godot가 스크립트 오류를 낸 뒤에도 실행을 계속해 프레임 번호 101에서 실패 결과를 기록한 경우입니다. 실행기는 오류와 유효한 결과 JSON을 모두 보존합니다. 그런데 `failedRunFacts`는 실행 상태가 `error`이면 곧바로 `null`을 반환합니다. 화면에는 오류가 뜨지만 이미 기록된 `velocity_y < 0`과 실제값 `160`은 사라집니다.

**고칠 방향** 결과 JSON에 유효한 실패 판정이 있으면 비교 표를 표시합니다. 실행 오류나 시간 초과는 별도로 표시하고, 그 사유로 그림 생성을 막습니다.

### P3 1. 심볼릭 링크로 연결한 게임 스크립트의 변경은 `codeSha256`에 반영되지 않습니다

**파일·줄** [codeHash.ts:17](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/gym/codeHash.ts:17)

**재현 순서** 게임 밖의 공유 스크립트를 `actors/hero.gd`로 연결해 검사한 뒤 원본 스크립트만 수정합니다. 해시 계산은 일반 파일과 디렉터리만 순회하므로 `codeSha256`이 그대로입니다. 캡처할 프레임의 관측값까지 같으면 바뀐 코드로 만든 그림이 이전 실패에 붙을 수 있습니다.

**고칠 방향** 링크로 연결한 게임 스크립트도 내용 변경을 감지하거나, 해당 코드를 검증할 수 없다는 이유를 표시하고 캡처를 중단합니다.

### P3 2. 자동 검사 중 Godot 창이 추가로 뜨는 회귀를 현재 시험이 놓칩니다

**파일·줄** [logic-failure.spec.ts:83](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/e2e/logic-failure.spec.ts:83) · [gym-service.test.ts:26](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/gym-service.test.ts:26)

**재현 순서** 자동 확인이 정상적으로 끝난 뒤 창 있는 재생이 한 번 더 실행되고 PNG를 남기지 않는 경우를 대입하면, `.frames` 폴더가 없다는 검사는 그대로 통과합니다. 실행기 시험은 검사 명령의 `--headless`를 확인하지만, 서비스 시험은 `--gym-mode=run` 호출만 세므로 추가 재생을 놓칩니다.

**고칠 방향** 실패하는 자동 확인·일괄 확인·시도 저장 각각에서 시작한 **모든** Godot 프로세스의 인자를 검사합니다. 시도 저장은 두 번의 확인을 모두 포함하고, 명시적으로 그림 만들기를 누른 시험에서만 창 있는 캡처 호출을 기대하면 됩니다.

### 확인한 동작

- **직접 실행** — `app/w12-p5`의 `4f6da86b`에서 타입 검사가 통과했습니다. 단위 시험 3개 파일은 **17건 통과, 0건 실패, 0건 건너뜀**이었습니다. 코드와 파일은 수정하지 않았습니다.
- **선택·요청 재현** — UI 콜백을 실행해 B를 만든 뒤 A의 결과가 선택되는 경우와 B 메모에 A 실행이 첨부되는 경우를 확인했습니다. 메모리 파일시스템에서 실제 요청 저장 함수를 두 번 호출해 `a2`에서 실행 ID가 빠지는 것도 확인했습니다. 오류와 유효한 실패 JSON을 함께 넣었을 때 비교 표에 전달할 값은 `null`이었습니다.
- **결과·해시 호환** — 옛 실패 결과에서 `reason.values`의 실제값 `160`이 복원되고 기대값은 `null`이었습니다. `logic.run`이 없는 옛 형식의 `input.json`은 기준 커밋과 대상 커밋에서 같은 SHA-256을 냈습니다. 새 애드온은 `pass`·`not_triggered`·`no_judge`에서 네 실패 필드를 모두 `null`로 쓰며, 앱 검증기도 이 중 하나라도 값이 있으면 거부했습니다.
- **그림·판정** — 메모리 파일시스템에서 `snapshotFile`은 해당 실행의 일반 PNG만 허용했습니다. 다른 실행의 `.frames`, 범위 밖 경로, 중간 폴더나 PNG 자체가 심볼릭 링크인 경우를 모두 거부했습니다. 코드에서 `codeSha256`과 장면·맵 `fingerprint`는 분리돼 있고, 선언형 헬퍼는 앞선 조건이 실패해도 선언한 키를 끝까지 읽습니다. 없는 키는 `null`이며 `min`·`max` 범위를 지원합니다. 옛 애드온에는 교체 안내가 연결돼 있습니다.
- **Godot 실행 경로** — 코드상 자동 확인·일괄 확인·시도 저장은 모두 `runHeadless`와 `--headless`를 사용합니다. 읽기 전용 환경이어서 실제 Godot 창과 Electron 전체 시나리오는 이번 리뷰에서 재실행하지 못했습니다. 구현 노트에 기록된 결과는 전체 단위 **2,450건 통과, 0건 실패, 5건 건너뜀**, Electron **15건 통과, 0건 실패, 0건 건너뜀**입니다. [W12-P5 구현 노트](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/docs/design/app-update/notes/W12-P5.md)