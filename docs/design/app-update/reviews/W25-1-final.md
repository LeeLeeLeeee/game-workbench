# Wave 25-1 최종 리뷰

합치기 전 꼭 고칠 것 1건, 넘길 것 0건입니다. `git diff main...app/w25-1`로 `8470789b`를 검토했습니다. 앱과 시험은 실행하지 않았습니다.

## 합치기 전 꼭 고칠 것

1. **N4. 실행을 준비하는 동안 제작 상세를 열면 「실행」이 잠깐 보일 수 있습니다.** 준비 중인 제작은 이미 대기열에서 빠져 할 일과 에셋 목록에 대기 순번이 없습니다. 제작 상세는 `agentWaiting`의 첫 응답이 오기 전에도 대기 상태를 `null`로 보고 「실행」을 그립니다. 이때 누르면 main이 중복 실행을 막고 「이미 실행을 준비하고 있습니다.」를 돌려줍니다. (`app/src/main/agents/orchestrator.ts:138–154,245–254,429`, `app/src/main/todo.ts:15–22`, `app/src/renderer/wb/useWorkbenchQuery.ts:20–54`, `app/src/renderer/assets/maker/Progress.tsx:323–349,939`)

   「실행」을 그리기 전에 준비 중인지 확인할 수 있게 해 주세요. 기존 E2E는 대기 중에 상세를 열고 준비 안내가 뜬 뒤 단추를 확인합니다. 준비가 시작된 뒤 상세를 처음 열고 `agentWaiting` 응답을 늦춰도 단추가 나타나지 않는지 확인해 주세요. 좁은 화면에서 대기 안내가 준비 안내로 바뀔 때도 아래 내용의 위치가 유지되는지 함께 확인해 주세요. (`app/tests/e2e/todo.spec.ts:1045–1059`, `app/src/renderer/assets/maker/Progress.tsx:337–340`, `app/src/renderer/assets/maker/maker.css:29–39`)

## 넘길 것

없음.

## 확인한 범위

- N1. 자동 이어서 실행이 꺼져 있으면, 후보 선택이나 중간 확정 뒤 다음 단계가 시작 전이고 그 결정 이후 실행 기록이 없는 제작을 「모두 실행」 후보에 넣습니다. 제작 첫 실행 조건은 유지합니다. `makeEntry` 안에서 바뀐 곳은 `enqueueable` 식뿐입니다. (`app/src/main/maker/agentTarget.ts:53–71,208–211,234–247`, `app/tests/unit/todo-review.test.ts:316–382`)
- N2·N3. 대기열에서 차례가 왔을 때와 `runner.start` 직전에 접수 때 저장한 결정 표식이 현재 표식과 같은지 확인합니다. 준비 중에 결정이 바뀌면 실패를 기록하지 않고 다음 차례를 처리합니다. 자동 이어서 실행 설정이 바뀌어도 사용자가 대기열에 넣은 항목은 남습니다. 같은 제작에서 새 결정으로 자동 실행을 요청하면 대기 중인 옛 결정을 빼고 새 결정을 처리합니다. (`app/src/main/agents/orchestrator.ts:166–175,192–204,237–285,308–329`, `app/tests/unit/agent-queue.test.ts:261–343`)
- 공통 규칙. `rg`로 `app/tests/{unit,e2e}`의 기존 실행 안내와 대기 문구를 대조했습니다. 제작 대기 검사가 있는 `todo.spec.ts`와 `assets.spec.ts`는 두 파일 전체 24건을 통과했다고 작성자 노트에 적혀 있습니다. 제작 상세 안내 문구가 검색된 `agent-runner.spec.ts`의 두 검사는 실행 준비 전 화면을 봅니다. 작성자 노트 기준 단위 46건과 타입 검사도 통과했습니다. (`app/tests/e2e/todo.spec.ts:910–913`, `app/tests/e2e/assets.spec.ts:231–235`, `app/tests/e2e/agent-runner.spec.ts:141,245`, `docs/design/app-update/notes/W25-1.md:14–20`)
